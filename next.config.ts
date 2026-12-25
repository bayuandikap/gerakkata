import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // SQLite/Prisma and FFmpeg run in Node server routes only.
  serverExternalPackages: ["@prisma/client", "@prisma/adapter-better-sqlite3"],
};

export default nextConfig;
