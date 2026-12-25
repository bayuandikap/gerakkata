import { NextResponse } from "next/server";
import { ZodError } from "zod";

export function apiError(error: unknown, status = 400): NextResponse {
  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: "Data storyboard tidak valid.",
        issues: error.issues.map((issue) => `${issue.path.map(String).join(".") || "data"}: ${issue.message}`),
      },
      { status },
    );
  }
  const message = error instanceof Error ? error.message : String(error);
  const known = message.includes("sedang dirender");
  return NextResponse.json({ error: message }, { status: known ? 409 : status });
}
