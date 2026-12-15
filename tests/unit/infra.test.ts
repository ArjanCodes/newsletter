import { App } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { expect, test } from "vitest";
import { ApiStack } from "../../infra/api-stack.ts";

function template(testRecipientsOnly: boolean) {
  return Template.fromStack(
    new ApiStack(new App(), "api", {
      databaseName: "test",
      site: "https://site.example",
      emailDomain: "example.com",
      testRecipientsOnly,
    }),
  );
}

/** The statements of the web function's role that allow sending email. */
function sendStatements(stack: Template) {
  return Object.values(stack.findResources("AWS::IAM::Policy"))
    .flatMap(({ Properties }) => Properties.PolicyDocument.Statement)
    .filter(({ Action }) => Action === "ses:SendEmail");
}

test("a stage with test recipients only may email nobody else", () => {
  const stack = template(true);
  const [statement, ...more] = sendStatements(stack);

  expect(more).toEqual([]);
  const allowed = JSON.stringify(
    statement.Condition["ForAllValues:StringLike"]["ses:Recipients"],
  );
  expect(allowed).toContain("*@simulator.amazonses.com");
  const [list] = Object.keys(
    stack.findParameters("*", { Default: "/newsletter/test-recipients" }),
  );
  expect(allowed).toContain(`{"Ref":"${list}"}`);
});

test("production may email anyone, from the domain only", () => {
  const [statement, ...more] = sendStatements(template(false));

  expect(more).toEqual([]);
  expect(statement.Condition).toBeUndefined();
  expect(JSON.stringify(statement.Resource)).toContain(":identity/example.com");
});
