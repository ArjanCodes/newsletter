import { handle } from "hono/aws-lambda";
import { notSending } from "../adapters/email.ts";
import { secureParameter } from "../adapters/parameters.ts";
import { turnstile } from "../adapters/turnstile.ts";
import { createApp } from "../api/app.ts";
import { database, requiredEnv } from "../repo/db.ts";

export const handler = handle(
  createApp({
    database,
    send: notSending,
    isHuman: turnstile(
      secureParameter(requiredEnv("TURNSTILE_SECRET_PARAMETER")),
    ),
    site: requiredEnv("SITE_URL"),
    previewSuffix: process.env.PREVIEW_ORIGIN_SUFFIX || undefined,
    linkKey: secureParameter(requiredEnv("LINK_KEY_PARAMETER")),
  }),
);
