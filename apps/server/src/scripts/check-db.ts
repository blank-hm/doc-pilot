import { prisma } from "../db/client.js";

async function checkDatabase() {
  try {
    console.log("Checking database connection...");
    
    // 检查用户总数
    const userCount = await prisma.user.count();
    console.log(`Total users: ${userCount}`);
    
    // 检查是否有系统用户
    const systemUser = await prisma.user.findUnique({
      where: { email: "system@doc-pilot.local" },
    });
    
    if (systemUser) {
      console.log(`System user exists: ${systemUser.id}`);
    }
    
    // 列出所有用户
    const users = await prisma.user.findMany({
      select: { id: true, email: true, name: true, role: true, createdAt: true },
    });
    
    console.log("\nAll users:");
    users.forEach((u) => {
      console.log(`  - ${u.email} (${u.role}) - ${u.name}`);
    });
    
    process.exit(0);
  } catch (error) {
    console.error("Database check failed:", error);
    process.exit(1);
  }
}

checkDatabase();
