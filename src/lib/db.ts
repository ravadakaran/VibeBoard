import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const globalDatabase = globalThis as typeof globalThis & { prisma?: PrismaClient };

export const prisma = globalDatabase.prisma ?? new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

if (process.env.NODE_ENV !== "production") globalDatabase.prisma = prisma;
