import path from "node:path";
import { defineConfig, env } from "prisma/config";

// Prisma 7 不再从 schema.prisma 读取连接 URL，也不会自动加载 .env。
// package 中的脚本用 `dotenv -e ../../.env` 包裹 CLI，
// 因此这里 process.env 中已存在 DATABASE_URL。
export default defineConfig({
  schema: path.join(import.meta.dirname, "prisma", "schema.prisma"),
  datasource: {
    url: process.env.DATABASE_URL || "postgresql://dummy:dummy@localhost:5432/dummy",
  },
});
