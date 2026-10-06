import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import pg from "pg";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createPrismaClient(): PrismaClient {
  // Prisma 7 需要驱动适配器。PrismaPg 接受 pg.Pool 实例或 PoolConfig。
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL environment variable is not set");
  }

  // 创建 pg.Pool 并强制使用 IPv4（family: 4）
  // 解决 Render 服务器上 IPv6 ENETUNREACH 问题
  const pool = new pg.Pool({
    connectionString,
    ssl: { rejectUnauthorized: false },
    // @ts-expect-error pg.Pool 支持 family 选项
    family: 4, // 强制 IPv4
    connectionTimeoutMillis: 10000,
  });

  const adapter = new PrismaPg(pool);
  return new PrismaClient({ adapter });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
