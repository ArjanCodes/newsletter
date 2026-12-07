import { handle } from "hono/aws-lambda";
import { createApp } from "../api/app.ts";
import { database } from "../repo/db.ts";

export const handler = handle(createApp(database));
