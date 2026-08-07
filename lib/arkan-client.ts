/**
 * lib/arkan-client.ts
 *
 * Centralized Arkan Vault API client.
 * Enforces strict timeouts and sanitizes errors for diagnostics.
 */

const ARKAN_BASE = process.env.ARKAN_VAULT_URL ?? "http://127.0.0.1:8765";

export interface ArkanMemoryResult {
  id: string;
  title: string;
  summary: string | null;
  excerpt: string;
  project: string | null;
  tags: string[];
  created_at: string;
  score: number;
}

/**
 * Diagnostic logger.
 * Never logs raw memory content or credentials.
 */
function logDiagnostic(path: string, method: string, status: number, elapsedMs: number, errorType: string) {
  console.log(
    `[Arkan Vault] ${method} ${path} | status=${status} | elapsed=${Math.round(elapsedMs)}ms | err=${errorType}`
  );
}

/**
 * GET /health
 * Timeout: 500ms
 */
export async function arkanHealth(): Promise<boolean> {
  const start = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 500);

  try {
    const res = await fetch(`${ARKAN_BASE}/health`, { signal: controller.signal });
    clearTimeout(timer);

    const elapsed = performance.now() - start;
    const ok = res.ok;
    
    if (!ok) {
      logDiagnostic("/health", "GET", res.status, elapsed, "http_error");
      return false;
    }

    try {
      const data = await res.json();
      const statusOk = data?.status === "ok";
      logDiagnostic("/health", "GET", res.status, elapsed, statusOk ? "none" : "bad_payload");
      return statusOk;
    } catch {
      logDiagnostic("/health", "GET", res.status, elapsed, "json_parse_error");
      return false;
    }
  } catch (err: any) {
    clearTimeout(timer);
    const elapsed = performance.now() - start;
    const errType = err.name === "AbortError" ? "timeout" : "network_error";
    logDiagnostic("/health", "GET", 0, elapsed, errType);
    return false;
  }
}

/**
 * GET /memories/search?q=...&limit=...
 * Timeout: 1500ms
 * Max 5 results.
 */
export async function arkanSearch(query: string, limit: number): Promise<ArkanMemoryResult[]> {
  const start = performance.now();
  const safeLimit = Math.max(1, Math.min(limit, 5));
  const params = new URLSearchParams({ q: query, limit: String(safeLimit) });
  const path = `/memories/search?${params}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);

  try {
    const res = await fetch(`${ARKAN_BASE}${path}`, { signal: controller.signal });
    clearTimeout(timer);
    
    const elapsed = performance.now() - start;
    if (!res.ok) {
      logDiagnostic("/memories/search", "GET", res.status, elapsed, "http_error");
      throw new Error("memory_unavailable");
    }

    const data = await res.json();
    logDiagnostic("/memories/search", "GET", res.status, elapsed, "none");
    
    const results = data?.results;
    if (!Array.isArray(results)) return [];

    return results.map((r: any) => {
      const mem = r.memory || {};
      const score = typeof r.score === "number" ? r.score : 0;
      const content = typeof mem.content === "string" ? mem.content : "";
      
      return {
        id: mem.id ?? "",
        title: mem.title ?? "",
        summary: mem.summary ?? null,
        excerpt: content.slice(0, 200),
        project: mem.project ?? null,
        tags: Array.isArray(mem.tags) ? mem.tags : [],
        created_at: mem.created_at ?? "",
        score
      };
    });
  } catch (err: any) {
    clearTimeout(timer);
    const elapsed = performance.now() - start;
    if (err.message !== "memory_unavailable") {
      const errType = err.name === "AbortError" ? "timeout" : "network_error";
      logDiagnostic("/memories/search", "GET", 0, elapsed, errType);
    }
    throw new Error("memory_unavailable");
  }
}

/**
 * POST /memories
 * Timeout: dynamically passed (1500ms for remember, 2000ms for persist)
 */
export async function arkanCreate(
  memory: Record<string, any>, 
  timeoutMs: number
): Promise<{ id: string | null, saved: boolean }> {
  const start = performance.now();
  const path = "/memories";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${ARKAN_BASE}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(memory),
      signal: controller.signal,
    });
    clearTimeout(timer);
    
    const elapsed = performance.now() - start;
    if (!res.ok) {
      logDiagnostic(path, "POST", res.status, elapsed, "http_error");
      throw new Error("memory_unavailable");
    }

    const data = await res.json();
    logDiagnostic(path, "POST", res.status, elapsed, "none");
    return { id: data.id ?? null, saved: true };
  } catch (err: any) {
    clearTimeout(timer);
    const elapsed = performance.now() - start;
    if (err.message !== "memory_unavailable") {
      const errType = err.name === "AbortError" ? "timeout" : "network_error";
      logDiagnostic(path, "POST", 0, elapsed, errType);
    }
    throw new Error("memory_unavailable");
  }
}
