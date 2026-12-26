import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../../generated/prisma/client";

export interface TestDb {
  db: PrismaClient;
  tempDir: string;
  cleanup: () => Promise<void>;
}

/** Create an isolated SQLite test database with every repo migration applied. */
export function createTestDb(prefix = "gerakkata-test-"): TestDb {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const file = path.join(tempDir, "test.db");
  const migrationsDir = path.join(process.cwd(), "prisma", "migrations");
  const sqlite = new DatabaseSync(file);
  try {
    const migrationDirs = fs
      .readdirSync(migrationsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    for (const dir of migrationDirs) {
      const migrationSql = fs.readFileSync(
        path.join(migrationsDir, dir, "migration.sql"),
        "utf8",
      );
      sqlite.exec(migrationSql);
    }
  } finally {
    sqlite.close();
  }
  const db = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: `file:${file}` }) });
  return {
    db,
    tempDir,
    cleanup: async () => {
      await db.$disconnect();
      fs.rmSync(tempDir, { recursive: true, force: true });
    },
  };
}
