import type { NextConfig } from "next";

// The Prisma libSQL adapter (and its libsql client) run only on the server,
// and webpack cannot bundle libsql's dynamic requires. Marking them as
// "server external" makes Next load them with plain Node require instead.
const nextConfig: NextConfig = {
  serverExternalPackages: ["@prisma/adapter-libsql", "@libsql/client"],
};

export default nextConfig;
