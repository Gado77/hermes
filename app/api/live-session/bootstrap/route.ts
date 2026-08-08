import { NextResponse } from "next/server";
import { loadArkanBootstrapContext } from "@/lib/arkan-client";

declare global {
  var arkanBootstrapCache: {
    text: string;
    count: number;
    chars: number;
    loadedAt: number;
    source: "fresh" | "cache" | "unavailable";
  } | undefined;
}

export async function GET() {
  if (global.arkanBootstrapCache) {
    return NextResponse.json({ ...global.arkanBootstrapCache, source: "cache" });
  }

  const result = await loadArkanBootstrapContext();
  if (result.count > 0 || result.chars > 0) {
    global.arkanBootstrapCache = {
      ...result,
      loadedAt: Date.now(),
      source: "fresh"
    };
    return NextResponse.json(global.arkanBootstrapCache);
  }

  return NextResponse.json({
    text: "",
    count: 0,
    chars: 0,
    loadedAt: Date.now(),
    source: "unavailable"
  });
}
