import fs from "node:fs";
import path from "node:path";
import type { PrismaClient } from "@prisma/client";

// Shared throwaway-database setup for the DB-backed tests: a fresh
// prisma/<name>.db per suite, so tests never touch the development
// database and parallel suites never share a file.

// The same tables `prisma db push` creates from prisma/schema.prisma,
// written out so `npm test` needs no Prisma CLI/engine download. Keep in
// sync with the schema if it changes.
const CREATE_ORDER_TABLE = `
CREATE TABLE "Order" (
  "reference" TEXT NOT NULL PRIMARY KEY,
  "customerName" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "service" TEXT NOT NULL,
  "receivedOn" TEXT NOT NULL,
  "stage" TEXT NOT NULL,
  "stageSince" TEXT NOT NULL,
  "neededBy" TEXT,
  "heldFrom" TEXT,
  "holdReason" TEXT
)`;
const CREATE_HISTORY_TABLE = `
CREATE TABLE "History" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "orderReference" TEXT NOT NULL REFERENCES "Order"("reference") ON DELETE CASCADE,
  "action" TEXT NOT NULL,
  "fromStage" TEXT NOT NULL,
  "toStage" TEXT NOT NULL,
  "reason" TEXT,
  "actor" TEXT NOT NULL,
  "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "businessDate" TEXT NOT NULL
)`;

const KNOWN_TEST_FILES = ["test.db", "test-actions.db", "test-status.db"];

export function removeTestDbFiles(file?: string) {
  const files = file ? [file] : KNOWN_TEST_FILES;
  for (const name of files) {
    const target = path.join(process.cwd(), "prisma", name);
    for (const suffix of ["", "-journal", "-wal", "-shm"]) {
      fs.rmSync(target + suffix, { force: true });
    }
  }
}

// Creates a fresh test database and returns its Prisma client. Call once
// from beforeAll with a per-suite file name, e.g. "test-actions.db".
//
// lib/db.ts reads DATABASE_URL when it is first imported, so it is
// imported dynamically here, after the env var is set — never import
// lib/db statically in a test file that uses this helper. Any client a
// previous file cached on globalThis is cleared first, so this suite can
// never inherit a client pointing at another suite's (or the dev) database.
export async function createTestDb(dbFile = "test.db"): Promise<PrismaClient> {
  process.env.DATABASE_URL = `file:./${dbFile}`;

  removeTestDbFiles(dbFile);
  const { DatabaseSync } = await import("node:sqlite");
  const sqlite = new DatabaseSync(path.join(process.cwd(), "prisma", dbFile));
  sqlite.exec(`${CREATE_ORDER_TABLE};${CREATE_HISTORY_TABLE};`);
  sqlite.close();

  (globalThis as { prisma?: unknown }).prisma = undefined;
  const { db } = await import("@/lib/db");
  return db;
}
