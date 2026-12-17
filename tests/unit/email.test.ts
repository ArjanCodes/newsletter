import type { SendEmailCommand } from "@aws-sdk/client-sesv2";
import { expect, test } from "vitest";
import { sesSender } from "../../src/adapters/email.ts";

const options = {
  from: "Sender <news@example.com>",
  replyTo: "help@example.com",
  configurationSet: "transactional",
};

/** A sender whose SES keeps the commands and answers with a message ID. */
function capture() {
  const commands: SendEmailCommand[] = [];
  const send = sesSender(options, {
    send: async (command: SendEmailCommand) => {
      commands.push(command);
      return { MessageId: "m-1", $metadata: {} };
    },
  });
  return { send, inputs: () => commands.map(({ input }) => input) };
}

test("an email goes to SES as plain text, with the transactional set and its label", async () => {
  const { send, inputs } = capture();

  const id = await send({
    to: "ada@example.com",
    subject: "Hello",
    text: "Hi, Ada",
    label: "signup",
  });

  expect(id).toBe("m-1");
  expect(inputs()).toEqual([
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
      ConfigurationSetName: "transactional",
      EmailTags: [
        { Name: "kind", Value: "transactional" },
        { Name: "label", Value: "signup" },
      ],
    },
  ]);
});

test("an HTML part and a reply address of its own go along", async () => {
  const { send, inputs } = capture();

  await send({
    to: "ada@example.com",
    subject: "Your receipt",
    text: "Thanks",
    html: "<p>Thanks</p>",
    replyTo: "billing@example.com",
    label: "b2b-portal",
  });

  const [input] = inputs();
  expect(input?.ReplyToAddresses).toEqual(["billing@example.com"]);
  expect(input?.Content?.Simple?.Body).toEqual({
    Text: { Data: "Thanks", Charset: "UTF-8" },
    Html: { Data: "<p>Thanks</p>", Charset: "UTF-8" },
  });
});

test("a refusal from SES says why, without the address", async () => {
  const send = sesSender(options, {
    send: async () => {
      throw Object.assign(
        new Error("Email address is not verified: ada@example.com"),
        { name: "MessageRejected", $metadata: { requestId: "r-1" } },
      );
    },
  });

  const error = await send({
    to: "ada@example.com",
    subject: "Hello",
    text: "Hi",
    label: "signup",
  }).catch((error: Error) => error);

  expect(error).toBeInstanceOf(Error);
  expect(String(error)).toContain("MessageRejected");
  expect(String(error)).toContain("r-1");
  expect(String(error)).not.toContain("ada@example.com");
});
