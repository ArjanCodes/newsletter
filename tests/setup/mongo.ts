import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  interface ProvidedContext {
    mongoUri: string;
  }
}

/**
 * One real MongoDB for the whole run, on this machine: the first run
 * downloads it. A replica set of one member, because transactions need one.
 */
export default async function setup(project: TestProject) {
  const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  project.provide("mongoUri", mongo.getUri());
  return () => mongo.stop();
}
