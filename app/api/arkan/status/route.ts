/**
 * app/api/arkan/status/route.ts
 * 
 * Exposes the Arkan Vault real health status.
 * Replaces the old proxy intercept in local-preview.mjs.
 */

import { NextResponse } from "next/server";
import { arkanHealth } from "@/lib/arkan-client";

export async function GET() {
  const isOnline = await arkanHealth();
  return NextResponse.json({ arkanOnline: isOnline });
}
