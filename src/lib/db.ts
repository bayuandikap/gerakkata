import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../../generated/prisma/client";

export function resolveDatabaseUrl(raw: string): string {
  if (!raw.startsWith("file:") || raw.startsWith("file:/")) return raw;
  return `file:${path.resolve(/* turbopackIgnore: true */ process.cwd(), raw.slice("file:".length))}`;
}

const url = resolveDatabaseUrl(process.env.DATABASE_URL ?? "file:./storage/gerakkata.db");

// Ensure the parent directory exists before the SQLite driver opens the file.
if (url.startsWith("file:/")) {
  fs.mkdirSync(path.dirname(url.slice("file:".length)), { recursive: true });
}

const adapter = new PrismaBetterSqlite3({ url });

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma = globalForPrisma.prisma ?? new PrismaClient({ adapter });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
