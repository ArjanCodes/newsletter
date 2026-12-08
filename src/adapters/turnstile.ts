/** Whether the answer of a Turnstile widget comes from a person. */
export type HumanCheck = (token: string) => Promise<boolean>;

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** Asks Cloudflare whether the widget's answer is valid, with the site's secret. */
export function turnstile(secret: () => Promise<string>): HumanCheck {
  return async (token) => {
    const response = await fetch(SITEVERIFY, {
      method: "POST",
      body: new URLSearchParams({ secret: await secret(), response: token }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok)
      throw new Error(`Turnstile answered with status ${response.status}`);
    const { success } = (await response.json()) as { success?: boolean };
    return success === true;
  };
}
