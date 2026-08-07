/**
 * app/api/live-tools/execute/route.ts
 *
 * POST /api/live-tools/execute
 *
 * Secure tool bridge between Gemini Live function calls and the Arkan Vault API.
 *
 * Security model:
 *  - Closed allowlist: only arkan_recall and arkan_remember accepted.
 *  - All arguments validated server-side before forwarding.
 *  - type="memory" always forced for arkan_remember (client cannot override).
 *  - AbortController timeout: 1000ms.
 *  - If Arkan is offline → 200 with { error: "memory_unavailable" }.
 *    The Live session MUST NOT crash because Arkan is down.
 *  - API key/token never returned to client.
 */

import { NextRequest, NextResponse } from "next/server";

const TOOL_ALLOWLIST = new Set(["arkan_recall", "arkan_remember"]);
const MAX_PAYLOAD_CHARS = 5000;
const RECALL_LIMIT_MAX = 5;
const RECALL_LIMIT_DEFAULT = 4;


// ── Validation helpers ────────────────────────────────────────────────────────

function isString(v: unknown): v is string {
  return typeof v === "string" && v.length > 0;
}

function isUUID(v: unknown): v is string {
  return typeof v === "string" && /^[0-9a-f-]{8,}$/i.test(v);
}

// ── Handler ───────────────────────────────────────────────────────────────────

export async function POST(req: NextRequest): Promise<NextResponse> {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { sessionId, callId, name, args } = body as {
    sessionId: unknown;
    callId: unknown;
    name: unknown;
    args: unknown;
  };

  // Validate envelope.
  if (!isUUID(sessionId)) return NextResponse.json({ error: "Invalid sessionId" }, { status: 400 });
  if (!isString(callId)) return NextResponse.json({ error: "Invalid callId" }, { status: 400 });
  if (!isString(name)) return NextResponse.json({ error: "Invalid name" }, { status: 400 });
  if (!TOOL_ALLOWLIST.has(name)) return NextResponse.json({ error: "Unknown tool" }, { status: 400 });
  if (typeof args !== "object" || args === null || Array.isArray(args))
    return NextResponse.json({ error: "Invalid args" }, { status: 400 });

  const safeArgs = args as Record<string, unknown>;

  if (name === "arkan_recall") return handleRecall(safeArgs, sessionId);
  if (name === "arkan_remember") return handleRemember(safeArgs, sessionId);

  return NextResponse.json({ error: "Unknown tool" }, { status: 400 });
}

import { arkanSearch, arkanCreate } from "@/lib/arkan-client";

// ── arkan_recall ──────────────────────────────────────────────────────────────

async function handleRecall(
  args: Record<string, unknown>,
  _sessionId: string,
): Promise<NextResponse> {
  const query = args.query;
  if (!isString(query)) return NextResponse.json({ error: "query is required" }, { status: 400 });

  const rawLimit = typeof args.limit === "number" ? Math.min(args.limit, RECALL_LIMIT_MAX) : RECALL_LIMIT_DEFAULT;
  const limit = Math.max(1, Math.min(rawLimit, RECALL_LIMIT_MAX));

  try {
    const results = await arkanSearch(query, limit);

    // Enforce combined payload limit.
    let combined = JSON.stringify(results);
    if (combined.length > MAX_PAYLOAD_CHARS) {
      // Drop results until within limit (keep most relevant first).
      while (results.length > 1 && combined.length > MAX_PAYLOAD_CHARS) {
        results.pop();
        combined = JSON.stringify(results);
      }
      // Truncate last result's excerpt if still over.
      if (combined.length > MAX_PAYLOAD_CHARS && results.length > 0) {
        const last = results[results.length - 1];
        const excess = combined.length - MAX_PAYLOAD_CHARS;
        last.excerpt = last.excerpt.slice(0, Math.max(0, last.excerpt.length - excess));
      }
    }

    return NextResponse.json({ results });
  } catch (err: unknown) {
    return NextResponse.json({ error: "memory_unavailable" });
  }
}

// ── arkan_remember ────────────────────────────────────────────────────────────

async function handleRemember(
  args: Record<string, unknown>,
  sessionId: string,
): Promise<NextResponse> {
  const title = args.title;
  const content = args.content;

  if (!isString(title)) return NextResponse.json({ error: "title is required" }, { status: 400 });
  if (!isString(content)) return NextResponse.json({ error: "content is required" }, { status: 400 });

  const project = typeof args.project === "string" ? args.project : undefined;
  const tags = Array.isArray(args.tags)
    ? (args.tags as unknown[]).filter((t): t is string => typeof t === "string")
    : [];

  const arkanBody = {
    type: "memory",   // always force type=memory, never trust client
    title,
    content,
    ...(project ? { project } : {}),
    tags,
    context: {
      source: "gemini-live",
      channel: "voice",
      session_id: sessionId,
    },
  };

  try {
    // arkan_remember uses 1500ms timeout
    const result = await arkanCreate(arkanBody, 1500);
    return NextResponse.json({ id: result.id, saved: true });
  } catch (err: unknown) {
    return NextResponse.json({ error: "memory_unavailable" });
  }
}
