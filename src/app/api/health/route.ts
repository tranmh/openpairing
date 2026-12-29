import { NextResponse } from "next/server";
import { db } from "@/lib/db";

// Health-check endpoint consumed by infrastructure monitoring (load balancers,
// uptime probes); status text is a contract with those tools and stays in
// English on purpose.
export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: "ok" }, { status: 200 });
  } catch {
    return NextResponse.json({ status: "error" }, { status: 503 });
  }
}
