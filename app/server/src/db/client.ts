import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "../env.js";
import * as schema from "./schema.js";

const client = postgres(env.databaseUrl, { max: 10 });

export const db = drizzle(client, { schema });

/** Verify connectivity at boot; surfaces a clear error if Postgres is down. */
export async function pingDatabase(): Promise<void> {
  await client`select 1`;
}

export { client };
