import type { SyncHistoryEntry, ThymeLineWorkspace } from './types';

export interface PullResult {
  exists: boolean;
  syncVersion: number;
  updatedAt: number;
  workspace: ThymeLineWorkspace | null;
}

export interface CloudMetaResult {
  exists: boolean;
  syncVersion: number;
  updatedAt: number;
}

export interface PushMeta {
  deviceId?: string;
  deviceLabel?: string;
  label?: string;
  isCheckpoint?: boolean;
  restoredFrom?: number;
}

export interface PushResult {
  ok: boolean;
  conflict?: boolean;
  syncVersion?: number;
  updatedAt?: number;
  historyCount?: number;
  remoteWorkspace?: ThymeLineWorkspace;
}

export interface SnapshotResult {
  exists: boolean;
  entry: SyncHistoryEntry | null;
  workspace: ThymeLineWorkspace | null;
}

export interface RestoreResult {
  syncVersion: number;
  updatedAt: number;
  workspace: ThymeLineWorkspace;
  history: SyncHistoryEntry[];
}

export function getOrCreateDeviceId(storageKey = 'thymeline_device_id_v1'): string {
  try {
    const existing = localStorage.getItem(storageKey);
    if (existing && existing.length >= 6) return existing;
    const generated = `dev-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(storageKey, generated);
    return generated;
  } catch {
    return `dev-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function getDeviceLabel(): string {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'Browser';
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return window.innerWidth <= 768 ? 'Android Phone' : 'Android Tablet';
  if (/Macintosh/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'Windows';
  return window.innerWidth <= 768 ? 'Mobile Browser' : 'Desktop Browser';
}

/** Stamps `timerEndAt` and `timerSyncedAt` on running timed steps so other devices stay anchored to wall-clock time */
export function prepareWorkspaceForPush(ws: ThymeLineWorkspace): ThymeLineWorkspace {
  const now = Date.now();
  let changed = false;
  const events = ws.events.map((ev) => {
    let evChanged = false;
    const mealItems = ev.mealItems.map((it) => {
      let itChanged = false;
      const steps = it.steps.map((s) => {
        if (s.status === 'running' && s.requiresTimer !== false) {
          const endAt =
            typeof s.timerEndAt === 'number' && s.timerEndAt > 0
              ? s.timerEndAt
              : now + s.remainingSec * 1000;
          const remSec = Math.round((endAt - now) / 1000);
          changed = true;
          evChanged = true;
          itChanged = true;
          return { ...s, remainingSec: remSec, timerEndAt: endAt, timerSyncedAt: now };
        }
        if (
          s.timerSyncedAt !== undefined ||
          s.timerEndAt !== undefined ||
          s.alarmMutedAt !== undefined
        ) {
          changed = true;
          evChanged = true;
          itChanged = true;
          const next = { ...s };
          delete next.timerSyncedAt;
          delete next.timerEndAt;
          delete next.alarmMutedAt;
          return next;
        }
        return s;
      });
      return itChanged ? { ...it, steps } : it;
    });
    return evChanged ? { ...ev, mealItems } : ev;
  });
  return changed ? { ...ws, events } : ws;
}

/** Compensates `remainingSec` on running timed steps using `timerEndAt` (or fallback `timerSyncedAt`) */
export function hydrateWorkspaceAfterPull(ws: ThymeLineWorkspace): ThymeLineWorkspace {
  const now = Date.now();
  let changed = false;
  const events = ws.events.map((ev) => {
    let evChanged = false;
    const mealItems = ev.mealItems.map((it) => {
      let itChanged = false;
      const steps = it.steps.map((s) => {
        if (s.status === 'running' && s.requiresTimer !== false) {
          if (typeof s.timerEndAt === 'number' && s.timerEndAt > 0) {
            changed = true;
            evChanged = true;
            itChanged = true;
            return {
              ...s,
              remainingSec: Math.round((s.timerEndAt - now) / 1000),
              timerSyncedAt: now,
            };
          }
          if (typeof s.timerSyncedAt === 'number' && s.timerSyncedAt > 0) {
            const elapsedSec = Math.max(0, Math.round((now - s.timerSyncedAt) / 1000));
            const nextRem = s.remainingSec - elapsedSec;
            changed = true;
            evChanged = true;
            itChanged = true;
            return {
              ...s,
              remainingSec: nextRem,
              timerEndAt: now + nextRem * 1000,
              timerSyncedAt: now,
            };
          }
        }
        return s;
      });
      return itChanged ? { ...it, steps } : it;
    });
    return evChanged ? { ...ev, mealItems } : ev;
  });
  return changed ? { ...ws, events } : ws;
}

export async function checkCloudVersion(passcode: string): Promise<CloudMetaResult> {
  const res = await fetch('/api/sync?meta=1', {
    method: 'GET',
    headers: { 'X-Sync-Passcode': passcode.trim() },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error || `Sync check failed (${res.status})`);
  }
  return (await res.json()) as CloudMetaResult;
}

export async function pullCloudWorkspace(passcode: string): Promise<PullResult> {
  const res = await fetch('/api/sync', {
    method: 'GET',
    headers: {
      'X-Sync-Passcode': passcode.trim(),
    },
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error || `Sync check-in failed (${res.status})`);
  }

  const data = (await res.json()) as PullResult;
  if (data.workspace) {
    data.workspace = hydrateWorkspaceAfterPull(data.workspace);
  }
  return data;
}

export async function pushCloudWorkspace(
  passcode: string,
  workspace: ThymeLineWorkspace,
  force = false,
  meta?: PushMeta
): Promise<PushResult> {
  const prepared = prepareWorkspaceForPush(workspace);
  const res = await fetch('/api/sync', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'X-Sync-Passcode': passcode.trim(),
    },
    body: JSON.stringify({
      expectedSyncVersion: workspace.syncVersion,
      force,
      workspace: prepared,
      ...(meta ? { meta } : {}),
    }),
  });

  if (res.status === 409) {
    const body = await res.json();
    return {
      ok: false,
      conflict: true,
      syncVersion: body.remoteSyncVersion,
      remoteWorkspace: body.remoteWorkspace
        ? hydrateWorkspaceAfterPull(body.remoteWorkspace as ThymeLineWorkspace)
        : undefined,
    };
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error || `Cloud save failed (${res.status})`);
  }

  const data = (await res.json()) as {
    syncVersion: number;
    updatedAt: number;
    historyCount?: number;
  };
  return {
    ok: true,
    syncVersion: data.syncVersion,
    updatedAt: data.updatedAt,
    historyCount: data.historyCount,
  };
}

export async function fetchSyncHistory(passcode: string): Promise<SyncHistoryEntry[]> {
  const res = await fetch('/api/sync?history=1', {
    method: 'GET',
    headers: { 'X-Sync-Passcode': passcode.trim() },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error || `Failed to load version history (${res.status})`);
  }
  const data = (await res.json()) as { history?: SyncHistoryEntry[] };
  return Array.isArray(data.history) ? data.history : [];
}

export async function fetchSyncVersionSnapshot(
  passcode: string,
  id: string
): Promise<SnapshotResult> {
  const res = await fetch(`/api/sync?version=${encodeURIComponent(id)}`, {
    method: 'GET',
    headers: { 'X-Sync-Passcode': passcode.trim() },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error || `Failed to load snapshot (${res.status})`);
  }
  return (await res.json()) as SnapshotResult;
}

export async function restoreSyncVersion(
  passcode: string,
  id: string,
  meta?: { deviceId?: string; deviceLabel?: string }
): Promise<RestoreResult> {
  const res = await fetch('/api/sync', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Sync-Passcode': passcode.trim(),
    },
    body: JSON.stringify({
      action: 'restore',
      id,
      ...(meta ?? {}),
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error || `Failed to restore version (${res.status})`);
  }
  const data = (await res.json()) as RestoreResult;
  return {
    ...data,
    workspace: hydrateWorkspaceAfterPull(data.workspace),
  };
}

export async function pinSyncHistoryEntry(
  passcode: string,
  id: string,
  label?: string
): Promise<SyncHistoryEntry[]> {
  const res = await fetch('/api/sync', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Sync-Passcode': passcode.trim(),
    },
    body: JSON.stringify({ action: 'pin', id, label }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error || `Failed to pin snapshot (${res.status})`);
  }
  const data = (await res.json()) as { history?: SyncHistoryEntry[] };
  return Array.isArray(data.history) ? data.history : [];
}

export async function deleteSyncHistoryEntry(
  passcode: string,
  id: string
): Promise<SyncHistoryEntry[]> {
  const res = await fetch('/api/sync', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Sync-Passcode': passcode.trim(),
    },
    body: JSON.stringify({ action: 'deleteSnapshot', id }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error || `Failed to delete snapshot (${res.status})`);
  }
  const data = (await res.json()) as { history?: SyncHistoryEntry[] };
  return Array.isArray(data.history) ? data.history : [];
}
