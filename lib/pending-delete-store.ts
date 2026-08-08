/**
 * lib/pending-delete-store.ts
 *
 * Stores pending memory deletions that await user verbal confirmation.
 * The cache is in-memory and lost upon server restart (fail-closed behavior).
 */

export type PendingDelete = {
  sessionId: string;
  memoryId: string;
  title: string;
  requestedAt: number;
  confirmed: boolean;
};

// Use globalThis to persist across hot reloads in development
const globalForPendingDelete = globalThis as unknown as {
  __hermesPendingDeletes: Map<string, PendingDelete> | undefined;
};

export const pendingDeletes =
  globalForPendingDelete.__hermesPendingDeletes ?? new Map<string, PendingDelete>();

if (process.env.NODE_ENV !== "production") {
  globalForPendingDelete.__hermesPendingDeletes = pendingDeletes;
}

const PENDING_DELETE_TTL_MS = 60 * 1000; // 60 seconds

export function setPendingDelete(pending: PendingDelete): void {
  pendingDeletes.set(pending.sessionId, pending);
}

export function getPendingDelete(sessionId: string): PendingDelete | undefined {
  const pending = pendingDeletes.get(sessionId);
  if (!pending) return undefined;

  if (Date.now() - pending.requestedAt > PENDING_DELETE_TTL_MS) {
    pendingDeletes.delete(sessionId);
    return undefined;
  }
  return pending;
}

export function removePendingDelete(sessionId: string): void {
  pendingDeletes.delete(sessionId);
}

export function confirmPendingDelete(sessionId: string): boolean {
  const pending = getPendingDelete(sessionId);
  if (pending) {
    pending.confirmed = true;
    return true;
  }
  return false;
}
