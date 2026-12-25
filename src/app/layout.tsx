import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "GerakKata — Ide jadi video bergerak",
  description: "Pembuat video motion-graphics bernarasi, gratis dan self-hosted.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body className="min-h-screen bg-slate-950 text-slate-100 antialiased">{children}</body>
    </html>
  );
}
