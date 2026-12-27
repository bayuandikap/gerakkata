import { NextResponse } from "next/server";
import { listStyleCards } from "../../../lib/styles/registry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** List every validated style data file as UI cards (with pre-rendered previews). */
export async function GET() {
  return NextResponse.json({ styles: listStyleCards() });
}
