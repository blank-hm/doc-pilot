import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import dns from "node:dns";

// 强制 Node.js DNS 解析使用 IPv4（避免 IPv6 ENETUNREACH 错误）
dns.setDefaultResultOrder("ipv4first");

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createPrismaClient(): PrismaClient {
  // Prisma 7 需要驱动适配器。PrismaPg 接受 pg.PoolConfig，
  // 并为我们管理底层连接池。
  // 强制使用 IPv4 以避免 Render 服务器上的 IPv6 网络不可达问题
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL environment variable is not set");
  }
  
  // 解析连接字符串并添加 IPv4 强制参数
  const url = new URL(connectionString);
  // 添加 sslmode=require 确保连接稳定
  if (!url.searchParams.has("sslmode")) {
    url.searchParams.set("sslmode", "require");
  }
  
  const adapter = new PrismaPg({ 
    connectionString: url.toString(),
    connectionTimeoutMillis: 10000,
  });
  return new PrismaClient({ adapter });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
