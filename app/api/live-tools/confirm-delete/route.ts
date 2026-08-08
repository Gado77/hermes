import { NextRequest, NextResponse } from "next/server";
import { confirmPendingDelete, removePendingDelete } from "@/lib/pending-delete-store";

function isString(v: unknown): v is string {
  return typeof v === "string" && v.length > 0;
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  let body: Record<string, unknown>;
  try {
    body = await req.json() as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { sessionId, confirmed } = body;

  if (!isString(sessionId)) {
    return NextResponse.json({ error: "sessionId is required" }, { status: 400 });
  }

  if (typeof confirmed !== "boolean") {
    return NextResponse.json({ error: "confirmed (boolean) is required" }, { status: 400 });
  }

  if (confirmed) {
    const success = confirmPendingDelete(sessionId);
    if (!success) {
      return NextResponse.json({ error: "no_pending_delete_found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, confirmed: true });
  } else {
    // If not confirmed, we remove it immediately (cancel)
    removePendingDelete(sessionId);
    return NextResponse.json({ ok: true, cancelled: true });
  }
}
