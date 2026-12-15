import type { SendEmailCommand } from "@aws-sdk/client-sesv2";
import { expect, test } from "vitest";
import { sesSender } from "../../src/adapters/email.ts";

test("an email goes to SES as plain text, from the sender with its reply address", async () => {
  const commands: SendEmailCommand[] = [];
  const send = sesSender(
    { from: "Sender <news@example.com>", replyTo: "help@example.com" },
    { send: async (command: SendEmailCommand) => commands.push(command) },
  );

  await send({ to: "ada@example.com", subject: "Hello", text: "Hi, Ada" });

  expect(commands.map(({ input }) => input)).toEqual([
    {
      FromEmailAddress: "Sender <news@example.com>",
      ReplyToAddresses: ["help@example.com"],
      Destination: { ToAddresses: ["ada@example.com"] },
      Content: {
        Simple: {
          Subject: { Data: "Hello", Charset: "UTF-8" },
          Body: { Text: { Data: "Hi, Ada", Charset: "UTF-8" } },
        },
      },
    },
  ]);
});

test("a refusal from SES says why, without the address", async () => {
  const send = sesSender(
    { from: "news@example.com", replyTo: "help@example.com" },
    {
      send: async () => {
        throw Object.assign(
          new Error("Email address is not verified: ada@example.com"),
          { name: "MessageRejected", $metadata: { requestId: "r-1" } },
        );
      },
    },
  );

  const error = await send({
    to: "ada@example.com",
    subject: "Hello",
    text: "Hi",
  }).catch((error: Error) => error);

  expect(error).toBeInstanceOf(Error);
  expect(String(error)).toContain("MessageRejected");
  expect(String(error)).toContain("r-1");
  expect(String(error)).not.toContain("ada@example.com");
});
