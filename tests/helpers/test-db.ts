import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "../../src/lib/db/schema";

export interface TestDb {
  db: any;
  tempDir: string;
  cleanup: () => Promise<void>;
}

export function createTestDb(prefix = "gerakkata-test-"): TestDb {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const file = path.join(tempDir, "test.db");
  const migrationsDir = path.join(process.cwd(), "prisma", "migrations");
  const sqlite = new Database(file);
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
  const sqlite2 = new Database(file);
  const db = drizzle(sqlite2, { schema });
  return {
    db,
    tempDir,
    cleanup: async () => {
      sqlite2.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    },
  };
}
