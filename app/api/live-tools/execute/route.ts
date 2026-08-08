/**
 * app/api/live-tools/execute/route.ts
 *
 * POST /api/live-tools/execute
 *
 * Secure tool bridge between Gemini Live function calls and the Arkan Vault API.
 */

import { NextRequest, NextResponse } from "next/server";
import { 
  arkanSearch, 
  arkanCreate, 
  arkanGet, 
  arkanList, 
  arkanUpdate, 
  arkanDelete 
} from "@/lib/arkan-client";
import { getPendingDelete, setPendingDelete, removePendingDelete } from "@/lib/pending-delete-store";

const TOOL_ALLOWLIST = new Set([
  "arkan_recall", 
  "arkan_remember",
  "arkan_get",
  "arkan_list",
  "arkan_update",
  "arkan_delete",
  "arkan_profile_update"
]);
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

function triggerBootstrapRefresh(reqUrl: string) {
  // Fire and forget refresh to update the global cache
  const url = new URL("/api/live-session/bootstrap/refresh", reqUrl);
  fetch(url.toString(), { method: "POST" }).catch(() => {});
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
  if (name === "arkan_remember") return handleRemember(safeArgs, sessionId, req.url);
  if (name === "arkan_get") return handleGet(safeArgs, sessionId);
  if (name === "arkan_list") return handleList(safeArgs, sessionId);
  if (name === "arkan_update") return handleUpdate(safeArgs, sessionId, req.url);
  if (name === "arkan_delete") return handleDelete(safeArgs, sessionId, req.url);
  if (name === "arkan_profile_update") return handleProfileUpdate(safeArgs, sessionId, req.url);

  return NextResponse.json({ error: "Unknown tool" }, { status: 400 });
}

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

    let combined = JSON.stringify(results);
    if (combined.length > MAX_PAYLOAD_CHARS) {
      while (results.length > 1 && combined.length > MAX_PAYLOAD_CHARS) {
        results.pop();
        combined = JSON.stringify(results);
      }
      if (combined.length > MAX_PAYLOAD_CHARS && results.length > 0) {
        const last = results[results.length - 1];
        const excess = combined.length - MAX_PAYLOAD_CHARS;
        last.content = last.content.slice(0, Math.max(0, last.content.length - excess));
      }
    }

    return NextResponse.json({ ok: true, count: results.length, results });
  } catch (err: any) {
    if (err.name === "ArkanClientError") {
      return NextResponse.json({ 
        error: "memory_unavailable", 
        errorType: err.errorType, 
        status: err.httpStatus || 502, 
        elapsedMs: err.elapsedMs || 0 
      }, { status: 502 });
    }
    return NextResponse.json({ error: "memory_unavailable" }, { status: 502 });
  }
}

// ── arkan_remember ────────────────────────────────────────────────────────────

async function handleRemember(
  args: Record<string, unknown>,
  sessionId: string,
  reqUrl: string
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
    type: "memory",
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
    const result = await arkanCreate(arkanBody, 1500);
    triggerBootstrapRefresh(reqUrl);
    return NextResponse.json({ 
      id: result.id, 
      saved: true,
      profileContextChanged: true,
      profileUpdate: { action: "created", title, project, tags } 
    });
  } catch (err: unknown) {
    return NextResponse.json({ error: "memory_unavailable" });
  }
}

// ── arkan_get ─────────────────────────────────────────────────────────────────

async function handleGet(args: Record<string, unknown>, _sessionId: string): Promise<NextResponse> {
  const memoryId = args.memory_id;
  if (!isString(memoryId)) return NextResponse.json({ error: "memory_id is required" }, { status: 400 });

  try {
    const result = await arkanGet(memoryId);
    if (!result) return NextResponse.json({ error: "not_found" });
    return NextResponse.json({ ok: true, memory: result });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "memory_unavailable" }, { status: 502 });
  }
}

// ── arkan_list ────────────────────────────────────────────────────────────────

async function handleList(args: Record<string, unknown>, _sessionId: string): Promise<NextResponse> {
  const project = typeof args.project === "string" ? args.project : undefined;
  const type = typeof args.type === "string" ? args.type : undefined;
  const tags = Array.isArray(args.tags) ? (args.tags as string[]) : undefined;
  const limit = typeof args.limit === "number" ? args.limit : 20;

  try {
    const results = await arkanList({ project, type, tags, limit });
    return NextResponse.json({ ok: true, count: results.length, results });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "memory_unavailable" }, { status: 502 });
  }
}

// ── arkan_update ──────────────────────────────────────────────────────────────

async function handleUpdate(args: Record<string, unknown>, _sessionId: string, reqUrl: string): Promise<NextResponse> {
  const memoryId = args.memory_id;
  if (!isString(memoryId)) return NextResponse.json({ error: "memory_id is required" }, { status: 400 });

  const rawPatch = args.patch as Record<string, any>;
  if (typeof rawPatch !== "object" || rawPatch === null) return NextResponse.json({ error: "patch is required" }, { status: 400 });

  const patch: Record<string, any> = {};
  if (typeof rawPatch.title === "string") patch.title = rawPatch.title;
  if (typeof rawPatch.summary === "string") patch.summary = rawPatch.summary;
  if (typeof rawPatch.content === "string") patch.content = rawPatch.content;
  if (typeof rawPatch.project === "string") patch.project = rawPatch.project;
  if (Array.isArray(rawPatch.tags)) patch.tags = rawPatch.tags.filter((t: any) => typeof t === "string");

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "empty_patch" }, { status: 400 });
  }

  try {
    await arkanUpdate(memoryId, patch);
    
    // VERIFY POST-CONDITION
    const updated = await arkanGet(memoryId);
    if (!updated) {
       return NextResponse.json({ ok: false, verified: false, error: "mutation_not_applied" });
    }

    let verified = true;
    if (patch.title !== undefined && patch.title !== updated.title) verified = false;
    if (patch.summary !== undefined && patch.summary !== updated.summary) verified = false;
    if (patch.content !== undefined && patch.content !== updated.content) verified = false;
    if (patch.project !== undefined && patch.project !== updated.project) verified = false;
    if (patch.tags !== undefined) {
      const pTags = [...patch.tags].sort();
      const uTags = [...updated.tags].sort();
      if (pTags.join(",") !== uTags.join(",")) verified = false;
    }

    if (!verified) {
      return NextResponse.json({ ok: false, verified: false, error: "mutation_not_applied" });
    }

    triggerBootstrapRefresh(reqUrl);
    return NextResponse.json({ 
      ok: true,
      verified: true,
      profileContextChanged: true,
      profileUpdate: { action: "updated", memoryId, patch }
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "memory_unavailable" }, { status: 502 });
  }
}

// ── arkan_delete ──────────────────────────────────────────────────────────────

async function handleDelete(args: Record<string, unknown>, sessionId: string, reqUrl: string): Promise<NextResponse> {
  const memoryId = args.memory_id;
  if (!isString(memoryId)) return NextResponse.json({ error: "memory_id is required" }, { status: 400 });

  const pending = getPendingDelete(sessionId);

  // If a pending delete matches this memory and is confirmed, perform real delete
  if (pending && pending.memoryId === memoryId) {
    if (pending.confirmed) {
      try {
        await arkanDelete(memoryId);
        
        let check: any;
        let verificationFailed = false;
        try {
          check = await arkanGet(memoryId);
        } catch (err) {
          verificationFailed = true;
        }

        if (verificationFailed) {
          return NextResponse.json({ ok: false, verified: false, error: "delete_verification_failed" });
        }
        
        if (check !== null) {
          return NextResponse.json({ ok: false, verified: false, error: "delete_not_applied" });
        }

        removePendingDelete(sessionId);
        triggerBootstrapRefresh(reqUrl);
        return NextResponse.json({ 
          ok: true,
          verified: true,
          deleted: true,
          profileContextChanged: true,
          profileUpdate: { action: "deleted", memoryId }
        });
      } catch (err: any) {
        return NextResponse.json({ error: err.message || "memory_unavailable" }, { status: 502 });
      }
    }
    // If it exists but is not confirmed yet, just ask again
    return NextResponse.json({
      ok: false,
      confirmation_required: true,
      memory_id: memoryId,
      title: pending.title
    });
  }

  // Otherwise, it's a new delete request. Fetch memory to get title.
  try {
    const memory = await arkanGet(memoryId);
    if (!memory) {
      return NextResponse.json({ ok: true, verified: true, deleted: true }); // already deleted
    }

    setPendingDelete({
      sessionId,
      memoryId,
      title: memory.title,
      requestedAt: Date.now(),
      confirmed: false
    });

    return NextResponse.json({
      ok: false,
      confirmation_required: true,
      memory_id: memoryId,
      title: memory.title
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "memory_unavailable" }, { status: 502 });
  }
}

// ── arkan_profile_update ──────────────────────────────────────────────────────

async function handleProfileUpdate(args: Record<string, unknown>, _sessionId: string, reqUrl: string): Promise<NextResponse> {
  const patch = args.patch as Record<string, any> || args;
  
  try {
    const existing = await arkanList({ project: "hermes-profile", tags: ["always-context", "profile", "profile-base"], limit: 10 });
    const canonicals = existing.filter(m => m.title === "Hermes — Perfil Base do Usuário");
    
    if (canonicals.length > 1) {
      return NextResponse.json({ error: "profile_conflict", count: canonicals.length });
    }

    const canonical = canonicals[0];
    let currentData: Record<string, any> = {};
    
    if (canonical && canonical.content) {
      const lines = canonical.content.split('\n');
      for (const line of lines) {
        const match = line.match(/^([^:]+):\s*(.*)$/);
        if (match) {
          const key = match[1].trim();
          const val = match[2].trim();
          if (key === "Nome") currentData.name = val;
          else if (key === "Como chamar") currentData.preferred_name = val;
          else if (key === "Idioma") currentData.language = val;
          else if (key === "Estilo") currentData.conversation_style = val;
          else if (key === "Preferências") currentData.preferences = val;
        }
      }
    }

    if (patch.name !== undefined) currentData.name = patch.name;
    if (patch.preferred_name !== undefined) currentData.preferred_name = patch.preferred_name;
    if (patch.language !== undefined) currentData.language = patch.language;
    if (patch.conversation_style !== undefined) currentData.conversation_style = patch.conversation_style;
    if (Array.isArray(patch.preferences)) currentData.preferences = patch.preferences.join(", ");
    else if (patch.preferences !== undefined) currentData.preferences = patch.preferences;

    const newContent = `# Perfil Base\n\nNome: ${currentData.name || ""}\nComo chamar: ${currentData.preferred_name || ""}\nIdioma: ${currentData.language || "pt-BR"}\nEstilo: ${currentData.conversation_style || "direto"}\nPreferências: ${currentData.preferences || ""}`;

    let finalId = "";
    if (canonical) {
      await arkanUpdate(canonical.id, { content: newContent });
      finalId = canonical.id;
    } else {
      const created = await arkanCreate({
        type: "memory",
        title: "Hermes — Perfil Base do Usuário",
        project: "hermes-profile",
        tags: ["always-context", "profile", "profile-base"],
        content: newContent
      }, 2000);
      if (!created.id) throw new Error("memory_unavailable");
      finalId = created.id;
    }

    // VERIFY POST-CONDITION
    const verifiedMem = await arkanGet(finalId);
    if (!verifiedMem || verifiedMem.content !== newContent || verifiedMem.project !== "hermes-profile") {
      return NextResponse.json({ ok: false, verified: false, error: "mutation_not_applied" });
    }

    triggerBootstrapRefresh(reqUrl);
    return NextResponse.json({ 
      ok: true, 
      verified: true,
      profileContextChanged: true,
      profile: patch
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "memory_unavailable" }, { status: 502 });
  }
}
