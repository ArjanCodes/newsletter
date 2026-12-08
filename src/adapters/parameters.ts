import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";

/**
 * A SecureString from Parameter Store, read on first use and kept for the
 * life of the function instance. A failure is tried again on the next use.
 */
export function secureParameter(name: string): () => Promise<string> {
  let value: Promise<string> | undefined;
  return () => {
    value ??= new SSMClient()
      .send(new GetParameterCommand({ Name: name, WithDecryption: true }))
      .then(({ Parameter }) => {
        if (!Parameter?.Value) throw new Error(`Parameter ${name} is empty`);
        return Parameter.Value;
      })
      .catch((error) => {
        value = undefined;
        throw error;
      });
    return value;
  };
}
