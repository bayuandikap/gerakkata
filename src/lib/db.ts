import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { drizzle as drizzleD1 } from "drizzle-orm/d1";
import { drizzle as drizzleSqlite } from "drizzle-orm/better-sqlite3";
import Database from "better-sqlite3";
import { getD1 } from "./d1";
import * as schema from "./db/schema";

export type Db = ReturnType<typeof drizzleD1> | ReturnType<typeof drizzleSqlite>;

let _db: Db | null = null;

export function createDb(): Db {
  if (_db) return _db;

  // Cloudflare Workers: use D1.
  const d1 = getD1();
  if (d1) {
    _db = drizzleD1(d1, { schema });
    return _db;
  }

  // Node.js: use better-sqlite3.
  const url = process.env.DATABASE_URL ?? "file:./storage/gerakkata.db";
  let filePath = url;
  if (filePath.startsWith("file:")) {
    filePath = filePath.slice("file:".length);
    if (!filePath.startsWith("/")) {
      filePath = path.resolve(process.cwd(), filePath);
    }
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const sqlite = new Database(filePath);
  _db = drizzleSqlite(sqlite, { schema });
  return _db;
}

export const db = new Proxy({} as any, {
  get(_target, prop) {
    const instance = createDb();
    const value = (instance as any)[prop];
    if (typeof value === "function") {
      return value.bind(instance);
    }
    return value;
  },
});

// Re-export schema for convenience.
export * from "./db/schema";
