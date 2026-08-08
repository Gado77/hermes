import { NextResponse } from "next/server";
import { loadArkanBootstrapContext } from "@/lib/arkan-client";

export async function POST() {
  const result = await loadArkanBootstrapContext();
  if (result.count > 0 || result.chars > 0) {
    global.arkanBootstrapCache = {
      ...result,
      loadedAt: Date.now(),
      source: "fresh"
    };
    return NextResponse.json({ ok: true, cached: true });
  }
  
  // If it failed, we don't clear the old cache (it serves as fallback)
  return NextResponse.json({ ok: false, message: "Refresh yielded no valid context. Old cache retained if any." });
}
