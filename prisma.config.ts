import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "prisma/config";

const storageDir = path.join(process.cwd(), "storage");
fs.mkdirSync(storageDir, { recursive: true });

// Resolve relative file: URLs against the project root (not prisma/).
function resolveSqliteUrl(raw: string): string {
  if (!raw.startsWith("file:") || raw.startsWith("file:/")) return raw;
  return `file:${path.resolve(process.cwd(), raw.slice("file:".length))}`;
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: resolveSqliteUrl(process.env.DATABASE_URL ?? "file:./storage/gerakkata.db"),
  },
});
