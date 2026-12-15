import { App } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { expect, test } from "vitest";
import { ApiStack } from "../../infra/api-stack.ts";

function template(simulatorOnly: boolean) {
  return Template.fromStack(
    new ApiStack(new App(), "api", {
      databaseName: "test",
      site: "https://site.example",
      emailDomain: "example.com",
      simulatorOnly,
    }),
  );
}

/** The statements of the web function's role that allow sending email. */
function sendStatements(stack: Template) {
  return Object.values(stack.findResources("AWS::IAM::Policy"))
    .flatMap(({ Properties }) => Properties.PolicyDocument.Statement)
    .filter(({ Action }) => Action === "ses:SendEmail");
}

test("a stage for the simulator only may email nobody else", () => {
  const [statement, ...more] = sendStatements(template(true));

  expect(more).toEqual([]);
  expect(statement.Condition).toEqual({
    "ForAllValues:StringLike": {
      "ses:Recipients": "*@simulator.amazonses.com",
    },
  });
});

test("production may email anyone, from the domain only", () => {
  const [statement, ...more] = sendStatements(template(false));

  expect(more).toEqual([]);
  expect(statement.Condition).toBeUndefined();
  expect(JSON.stringify(statement.Resource)).toContain(":identity/example.com");
});
