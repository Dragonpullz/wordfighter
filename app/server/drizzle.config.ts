import { config } from "drizzle-kit";

export default config({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "postgres://wordfighter:wordfighter@localhost:5432/wordfighter",
  },
});
