import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // SQLite/Prisma and FFmpeg run in Node server routes only.
  serverExternalPackages: ["@prisma/client", "@prisma/adapter-better-sqlite3"],
  // Dev-only: allow cross-origin access through tunnels so the client hydrates
  // and the UI stays interactive when served via ngrok/Cloudflare/Freebuff.
  allowedDevOrigins: [
    "*.trycloudflare.com",
    "*.freebuff.site",
    "*.ngrok-free.app",
    "*.ngrok.io",
  ],
};

export default nextConfig;
