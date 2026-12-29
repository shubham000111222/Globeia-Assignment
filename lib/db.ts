import { PrismaClient } from "@prisma/client";
import { PrismaLibSQL } from "@prisma/adapter-libsql";
import path from "node:path";

// Next.js loads .env automatically, but scripts run with tsx do not — fall
// back to the local development database if DATABASE_URL is not set.
process.env.DATABASE_URL ??= "file:./dev.db";

// Prisma resolves a relative SQLite path (file:./dev.db) against the prisma/
// folder. The libSQL driver resolves relative paths against the working
// directory instead, so resolve the path the Prisma way first.
function databaseUrl(): string {
  const url = process.env.DATABASE_URL ?? "file:./dev.db";
  if (!url.startsWith("file:")) {
    return url;
  }
  const filePath = url.slice("file:".length).split("?")[0];
  const resolved = path.isAbsolute(filePath)
    ? filePath
    : path.resolve(process.cwd(), "prisma", filePath);
  return `file:${resolved}`;
}

// A driver adapter is how Prisma's client engine talks to SQLite: the engine
// sends it SQL and it runs the SQL against the local database file.
const adapter = new PrismaLibSQL({ url: databaseUrl() });

// Reuse one client across hot reloads in development, so we do not open a new
// connection on every edit.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const db =
  globalForPrisma.prisma ?? new PrismaClient({ adapter });

// Cache globally ONLY in development (Next dev hot reloads re-import this
// module). Under Vitest (NODE_ENV=test) each test file must get a fresh
// client for its own DATABASE_URL — a cached client from another file
// would silently point at the wrong database file.
if (process.env.NODE_ENV === "development") {
  globalForPrisma.prisma = db;
}
