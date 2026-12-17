import { HTTPException } from "hono/http-exception";
import type { Db } from "mongodb";
import type { EmailSender } from "../adapters/email.ts";
import type { HumanCheck } from "../adapters/turnstile.ts";
import { Refusal, type RefusalCode } from "../domain/refusal.ts";
import type { LinkKey } from "../services/links.ts";
import { apiKeyAuth } from "./auth.ts";
import { categoryRoutes } from "./categories.ts";
import { emailRoutes } from "./emails.ts";
import { formRoutes } from "./forms.ts";
import { type Api, createApi } from "./openapi.ts";
import { publicRoutes } from "./public.ts";
import { subscriberRoutes } from "./subscribers.ts";
import { suppressionRoutes } from "./suppressions.ts";
import { transactionalRoutes } from "./transactional.ts";

/** A refusal that isn't listed is a conflict with what is there: a 409. */
const refusalStatus: Partial<Record<RefusalCode, 400 | 404>> = {
  not_found: 404,
  unknown_category: 400,
  not_human: 400,
  invalid_link: 400,
};

/** What the API works with, passed in so the tests can put in their own. */
export interface Services {
  database: () => Promise<Db>;
  send: EmailSender;
  isHuman: HumanCheck;
  /**
   * The website, for example https://www.arjancodes.com: the subscriber pages are
   * on it, and only its pages may call /public from a browser.
   */
  site: string;
  /**
   * The development stage only: the end of the address of the website's
   * preview deploys (for example website-1cp.pages.dev). Their pages, and a
   * local dev server, may call /public from a browser too.
   */
  previewSuffix?: string;
  /** The secret that signs the unsubscribe and preferences links. */
  linkKey: LinkKey;
}

export function createApp(services: Services): Api {
  const { database } = services;
  const app = createApi();

  // The API serves no pages: someone who opens its domain lands on the site.
  app.get("/", (c) => c.redirect(services.site));

  app.get("/health", async (c) => {
    try {
      await (await database()).command({ ping: 1 });
    } catch (error) {
      // The reason goes to the log only: the endpoint is public.
      console.error("Health check: the database is unreachable", error);
      return c.json({ status: "unavailable" }, 503);
    }
    return c.json({ status: "ok" });
  });

  app.use("/v1/*", apiKeyAuth(database));
  categoryRoutes(app);
  formRoutes(app);
  subscriberRoutes(app, services);
  suppressionRoutes(app);
  emailRoutes(app, services);
  transactionalRoutes(app, services);
  publicRoutes(app, services);

  app.openAPIRegistry.registerComponent("securitySchemes", "apiKey", {
    type: "http",
    scheme: "bearer",
  });
  app.doc31("/v1/openapi.json", {
    openapi: "3.1.0",
    info: { title: "Newsletter API", version: "1" },
    security: [{ apiKey: [] }],
  });

  app.notFound((c) =>
    c.json({ error: "not_found", message: "There is no such route" }, 404),
  );
  app.onError((error, c) => {
    if (error instanceof Refusal) {
      const status = refusalStatus[error.code] ?? 409;
      return c.json({ error: error.code, message: error.message }, status);
    }
    // A body that isn't JSON, or isn't sent as JSON.
    if (error instanceof HTTPException)
      return c.json({ error: "invalid", message: error.message }, error.status);
    console.error("Request failed", error);
    return c.json(
      { error: "internal", message: "Something went wrong on our side" },
      500,
    );
  });

  return app;
}
