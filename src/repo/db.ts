import { type Db, MongoClient } from "mongodb";

let client: MongoClient | undefined;

/**
 * This stage's database. The client is made on first use and kept for the
 * life of the function instance, so later invocations reuse its connection.
 * It signs in with the function's AWS role (MONGODB-AWS in the URI): there
 * is no database password.
 */
export function db(): Db {
  client ??= new MongoClient(requiredEnv("MONGODB_URI"), {
    // Fail well inside API Gateway's 30 seconds when the cluster is unreachable.
    serverSelectionTimeoutMS: 5000,
  });
  return client.db(requiredEnv("MONGODB_DB"));
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Environment variable ${name} is not set`);
  return value;
}
