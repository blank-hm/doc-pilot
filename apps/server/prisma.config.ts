import path from "node:path";
import { defineConfig, env } from "prisma/config";

// Prisma 7 no longer reads the connection URL from schema.prisma, and it does
// not auto-load .env. The package scripts wrap the CLI with
// `dotenv -e ../../.env`, so DATABASE_URL is present in process.env here.
export default defineConfig({
  schema: path.join(import.meta.dirname, "prisma", "schema.prisma"),
  datasource: {
    url: env("DATABASE_URL"),
  },
});
