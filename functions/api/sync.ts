interface R2ObjectLike {
  text(): Promise<string>;
}

interface R2BucketLike {
  get(key: string): Promise<R2ObjectLike | null>;
  put(
    key: string,
    value: string,
    options?: { httpMetadata?: { contentType: string } }
  ): Promise<void>;
  delete?(key: string): Promise<void>;
}

interface KVNamespaceLike {
  get(key: string, type: 'text'): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  delete?(key: string): Promise<void>;
}

interface Env {
  SYNC_PASSCODE?: string;
  THYMELINE_BUCKET?: R2BucketLike;
  THYMELINE_KV?: KVNamespaceLike;
}

interface PagesContext {
  request: Request;
  env: Env;
}

interface HistoryEntry {
  id: string;
  syncVersion: number;
  savedAt: number;
  createdAt: number;
  deviceId?: string;
  deviceLabel?: string;
  label?: string;
  isCheckpoint?: boolean;
  restoredFrom?: number;
  eventCount: number;
  dishCount: number;
  stepCount: number;
  activeEventName?: string;
}

interface PushMeta {
  deviceId?: string;
  deviceLabel?: string;
  label?: string;
  isCheckpoint?: boolean;
  restoredFrom?: number;
}

const STORAGE_OBJECT_KEY = 'thymeline-workspace.json';
const HISTORY_INDEX_KEY = 'thymeline-history-index.json';
const HISTORY_PREFIX = 'thymeline-history/';
const MAX_AUTO_HISTORY = 25;
const MAX_CHECKPOINTS = 15;
const COALESCE_WINDOW_MS = 5 * 60 * 1000;
const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function checkAuth(request: Request, env: Env): Response | null {
  if (!env.SYNC_PASSCODE) {
    return jsonResponse(
      { error: 'SYNC_PASSCODE is not configured in Cloudflare Pages environment variables.' },
      503
    );
  }
  const provided = request.headers.get('X-Sync-Passcode') ?? '';
  if (provided !== env.SYNC_PASSCODE) {
    return jsonResponse({ error: 'Invalid sync passcode.' }, 401);
  }
  return null;
}

async function readKey(env: Env, key: string): Promise<string | null> {
  if (env.THYMELINE_BUCKET) {
    const obj = await env.THYMELINE_BUCKET.get(key);
    return obj ? obj.text() : null;
  }
  if (env.THYMELINE_KV) {
    return env.THYMELINE_KV.get(key, 'text');
  }
  throw new Error('Neither THYMELINE_BUCKET (R2) nor THYMELINE_KV (KV) is bound.');
}

async function writeKey(env: Env, key: string, content: string): Promise<void> {
  if (env.THYMELINE_BUCKET) {
    await env.THYMELINE_BUCKET.put(key, content, {
      httpMetadata: { contentType: 'application/json' },
    });
    return;
  }
  if (env.THYMELINE_KV) {
    await env.THYMELINE_KV.put(key, content);
    return;
  }
  throw new Error('Neither THYMELINE_BUCKET (R2) nor THYMELINE_KV (KV) is bound.');
}

async function deleteKey(env: Env, key: string): Promise<void> {
  try {
    if (env.THYMELINE_BUCKET?.delete) {
      await env.THYMELINE_BUCKET.delete(key);
      return;
    }
    if (env.THYMELINE_KV?.delete) {
      await env.THYMELINE_KV.delete(key);
    }
  } catch {
    // Best-effort cleanup of pruned history snapshots
  }
}

function summarizeWorkspace(ws: Record<string, unknown>): {
  eventCount: number;
  dishCount: number;
  stepCount: number;
  activeEventName?: string;
} {
  const events = Array.isArray(ws.events) ? (ws.events as Array<Record<string, unknown>>) : [];
  let dishCount = 0;
  let stepCount = 0;
  let activeEventName: string | undefined;
  const activeEventId = typeof ws.activeEventId === 'string' ? ws.activeEventId : '';

  for (const ev of events) {
    if (!ev || typeof ev !== 'object') continue;
    if (ev.id === activeEventId && typeof ev.name === 'string') {
      activeEventName = ev.name;
    }
    const items = Array.isArray(ev.mealItems)
      ? (ev.mealItems as Array<Record<string, unknown>>)
      : [];
    dishCount += items.length;
    for (const it of items) {
      if (it && typeof it === 'object' && Array.isArray(it.steps)) {
        stepCount += it.steps.length;
      }
    }
  }

  if (!activeEventName && events[0] && typeof events[0].name === 'string') {
    activeEventName = events[0].name;
  }

  return { eventCount: events.length, dishCount, stepCount, activeEventName };
}

async function readHistoryIndex(env: Env): Promise<HistoryEntry[]> {
  try {
    const raw = await readKey(env, HISTORY_INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as HistoryEntry[]) : [];
  } catch {
    return [];
  }
}

async function pruneHistory(
  env: Env,
  history: HistoryEntry[],
  protectedId?: string
): Promise<HistoryEntry[]> {
  const checkpointIds = history.filter((e) => e.isCheckpoint).map((e) => e.id);
  const droppedIds = new Set<string>();
  if (checkpointIds.length > MAX_CHECKPOINTS) {
    let excess = checkpointIds.length - MAX_CHECKPOINTS;
    for (let i = checkpointIds.length - 1; i >= 0 && excess > 0; i--) {
      if (checkpointIds[i] === protectedId) continue;
      droppedIds.add(checkpointIds[i]);
      excess -= 1;
    }
  }

  let autoKept = 0;
  const kept: HistoryEntry[] = [];
  const dropped: HistoryEntry[] = [];

  for (const entry of history) {
    if (entry.isCheckpoint) {
      if (droppedIds.has(entry.id)) {
        dropped.push(entry);
      } else {
        kept.push(entry);
      }
    } else {
      if (autoKept < MAX_AUTO_HISTORY) {
        kept.push(entry);
        autoKept += 1;
      } else {
        dropped.push(entry);
      }
    }
  }

  for (const d of dropped) {
    await deleteKey(env, `${HISTORY_PREFIX}${d.id}.json`);
  }

  return kept;
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const authErr = checkAuth(context.request, context.env);
  if (authErr) return authErr;

  try {
    const url = new URL(context.request.url);

    // Lightweight version poll
    if (url.searchParams.get('meta') === '1') {
      const raw = await readKey(context.env, STORAGE_OBJECT_KEY);
      if (!raw) {
        return jsonResponse({ exists: false, syncVersion: 0, updatedAt: 0 });
      }
      const ws = JSON.parse(raw) as { syncVersion?: number; updatedAt?: number };
      return jsonResponse({
        exists: true,
        syncVersion: ws.syncVersion ?? 0,
        updatedAt: ws.updatedAt ?? 0,
      });
    }

    // List version history metadata
    if (url.searchParams.get('history') === '1') {
      const history = await readHistoryIndex(context.env);
      return jsonResponse({ history });
    }

    // Fetch specific snapshot by ID for preview
    const versionId = url.searchParams.get('version');
    if (versionId !== null) {
      if (!SAFE_ID_PATTERN.test(versionId)) {
        return jsonResponse({ error: 'Invalid version snapshot ID.' }, 400);
      }
      const [raw, history] = await Promise.all([
        readKey(context.env, `${HISTORY_PREFIX}${versionId}.json`),
        readHistoryIndex(context.env),
      ]);
      const entry = history.find((h) => h.id === versionId) ?? null;
      if (!raw) {
        return jsonResponse({ exists: false, entry, workspace: null }, 404);
      }
      return jsonResponse({
        exists: true,
        entry,
        workspace: JSON.parse(raw),
      });
    }

    // Default: fetch active workspace
    const raw = await readKey(context.env, STORAGE_OBJECT_KEY);
    if (!raw) {
      return jsonResponse({ exists: false, workspace: null }, 200);
    }
    const workspace = JSON.parse(raw) as { syncVersion?: number; updatedAt?: number };
    return jsonResponse({
      exists: true,
      syncVersion: workspace.syncVersion ?? 0,
      updatedAt: workspace.updatedAt ?? 0,
      workspace,
    });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Failed to read cloud workspace.' },
      500
    );
  }
}

export async function onRequestPut(context: PagesContext): Promise<Response> {
  const authErr = checkAuth(context.request, context.env);
  if (authErr) return authErr;

  try {
    const payload = (await context.request.json()) as {
      expectedSyncVersion?: number;
      force?: boolean;
      workspace?: Record<string, unknown>;
      meta?: PushMeta;
    };

    if (!payload.workspace || typeof payload.workspace !== 'object') {
      return jsonResponse({ error: 'Missing workspace payload.' }, 400);
    }

    const existingRaw = await readKey(context.env, STORAGE_OBJECT_KEY);
    const existing = existingRaw
      ? (JSON.parse(existingRaw) as Record<string, unknown> & {
          syncVersion?: number;
          updatedAt?: number;
        })
      : null;
    const remoteVersion = existing?.syncVersion ?? 0;

    if (
      existing &&
      !payload.force &&
      typeof payload.expectedSyncVersion === 'number' &&
      payload.expectedSyncVersion !== remoteVersion
    ) {
      return jsonResponse(
        {
          error: 'Cloud workspace has newer changes from another device.',
          remoteSyncVersion: remoteVersion,
          remoteWorkspace: existing,
        },
        409
      );
    }

    const nextVersion = remoteVersion + 1;
    const updatedAt = Date.now();
    const nextWorkspace = {
      ...payload.workspace,
      syncVersion: nextVersion,
      updatedAt,
    };
    const nextJson = JSON.stringify(nextWorkspace);

    await writeKey(context.env, STORAGE_OBJECT_KEY, nextJson);

    // Update Cloud Version History (best-effort without blocking live save)
    const meta = payload.meta ?? {};
    let history = await readHistoryIndex(context.env);

    // Seed pre-upgrade cloud state into history on first versioned push
    if (existing && history.length === 0) {
      const seedId = `v${remoteVersion}`;
      const seedSavedAt = typeof existing.updatedAt === 'number' ? existing.updatedAt : updatedAt;
      await writeKey(context.env, `${HISTORY_PREFIX}${seedId}.json`, JSON.stringify(existing));
      history = [
        {
          id: seedId,
          syncVersion: remoteVersion,
          savedAt: seedSavedAt,
          createdAt: seedSavedAt,
          label: 'Previous cloud version',
          ...summarizeWorkspace(existing),
        },
      ];
    }

    const summary = summarizeWorkspace(nextWorkspace);
    const cleanDeviceId = meta.deviceId ? String(meta.deviceId).slice(0, 64) : undefined;
    const cleanDeviceLabel = meta.deviceLabel ? String(meta.deviceLabel).slice(0, 64) : undefined;
    const cleanLabel = meta.label ? String(meta.label).trim().slice(0, 120) : undefined;

    if (meta.isCheckpoint) {
      const id = `cp-${nextVersion}-${updatedAt}`;
      await writeKey(context.env, `${HISTORY_PREFIX}${id}.json`, nextJson);
      history.unshift({
        id,
        syncVersion: nextVersion,
        savedAt: updatedAt,
        createdAt: updatedAt,
        deviceId: cleanDeviceId,
        deviceLabel: cleanDeviceLabel,
        label: cleanLabel || 'Manual Checkpoint',
        isCheckpoint: true,
        ...summary,
      });
    } else if (meta.restoredFrom !== undefined) {
      const id = `v${nextVersion}`;
      await writeKey(context.env, `${HISTORY_PREFIX}${id}.json`, nextJson);
      history.unshift({
        id,
        syncVersion: nextVersion,
        savedAt: updatedAt,
        createdAt: updatedAt,
        deviceId: cleanDeviceId,
        deviceLabel: cleanDeviceLabel,
        label: cleanLabel || `Restored from v${meta.restoredFrom}`,
        restoredFrom: meta.restoredFrom,
        ...summary,
      });
    } else {
      const head = history[0];
      const canCoalesce =
        Boolean(head) &&
        !head.isCheckpoint &&
        head.restoredFrom === undefined &&
        Boolean(cleanDeviceId) &&
        head.deviceId === cleanDeviceId &&
        updatedAt - (head.createdAt ?? head.savedAt) <= COALESCE_WINDOW_MS;

      if (canCoalesce && head) {
        await writeKey(context.env, `${HISTORY_PREFIX}${head.id}.json`, nextJson);
        history[0] = {
          ...head,
          syncVersion: nextVersion,
          savedAt: updatedAt,
          deviceLabel: cleanDeviceLabel ?? head.deviceLabel,
          label: cleanLabel || head.label,
          ...summary,
        };
      } else {
        const id = `v${nextVersion}`;
        await writeKey(context.env, `${HISTORY_PREFIX}${id}.json`, nextJson);
        history.unshift({
          id,
          syncVersion: nextVersion,
          savedAt: updatedAt,
          createdAt: updatedAt,
          deviceId: cleanDeviceId,
          deviceLabel: cleanDeviceLabel,
          label: cleanLabel,
          ...summary,
        });
      }
    }

    history = await pruneHistory(context.env, history);
    await writeKey(context.env, HISTORY_INDEX_KEY, JSON.stringify(history));

    return jsonResponse({
      syncVersion: nextVersion,
      updatedAt,
      historyCount: history.length,
    });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Failed to save cloud workspace.' },
      500
    );
  }
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const authErr = checkAuth(context.request, context.env);
  if (authErr) return authErr;

  try {
    const body = (await context.request.json()) as {
      action?: 'restore' | 'pin' | 'deleteSnapshot';
      id?: string;
      label?: string;
      deviceId?: string;
      deviceLabel?: string;
    };

    const id = typeof body.id === 'string' ? body.id.trim() : '';
    if (!SAFE_ID_PATTERN.test(id)) {
      return jsonResponse({ error: 'Invalid version snapshot ID.' }, 400);
    }

    if (body.action === 'restore') {
      const targetRaw = await readKey(context.env, `${HISTORY_PREFIX}${id}.json`);
      if (!targetRaw) {
        return jsonResponse({ error: 'Version snapshot not found.' }, 404);
      }

      const [existingRaw, loadedHistory] = await Promise.all([
        readKey(context.env, STORAGE_OBJECT_KEY),
        readHistoryIndex(context.env),
      ]);
      const existing = existingRaw
        ? (JSON.parse(existingRaw) as Record<string, unknown> & {
            syncVersion?: number;
            updatedAt?: number;
          })
        : null;
      const remoteVersion = existing?.syncVersion ?? 0;

      let history = [...loadedHistory];
      // Preserve current cloud workspace in history before rolling back if not already captured
      if (existing && !history.some((h) => h.syncVersion === remoteVersion)) {
        const preId = `v${remoteVersion}`;
        const preSavedAt = typeof existing.updatedAt === 'number' ? existing.updatedAt : Date.now();
        await writeKey(context.env, `${HISTORY_PREFIX}${preId}.json`, JSON.stringify(existing));
        history.unshift({
          id: preId,
          syncVersion: remoteVersion,
          savedAt: preSavedAt,
          createdAt: preSavedAt,
          label: 'Before rollback',
          ...summarizeWorkspace(existing),
        });
      }

      const targetEntry = history.find((h) => h.id === id);
      const targetWs = JSON.parse(targetRaw) as Record<string, unknown> & {
        syncVersion?: number;
      };
      const restoredFromVer = targetEntry?.syncVersion ?? targetWs.syncVersion ?? 0;
      const nextVersion = remoteVersion + 1;
      const updatedAt = Date.now();
      const nextWorkspace = {
        ...targetWs,
        syncVersion: nextVersion,
        updatedAt,
      };
      const nextJson = JSON.stringify(nextWorkspace);

      await writeKey(context.env, STORAGE_OBJECT_KEY, nextJson);

      const newHistoryId = `v${nextVersion}`;
      await writeKey(context.env, `${HISTORY_PREFIX}${newHistoryId}.json`, nextJson);

      const restoreLabel = targetEntry?.isCheckpoint && targetEntry.label
        ? `Restored "${targetEntry.label}" (v${restoredFromVer})`
        : `Restored from v${restoredFromVer}`;

      history.unshift({
        id: newHistoryId,
        syncVersion: nextVersion,
        savedAt: updatedAt,
        createdAt: updatedAt,
        deviceId: body.deviceId ? String(body.deviceId).slice(0, 64) : undefined,
        deviceLabel: body.deviceLabel ? String(body.deviceLabel).slice(0, 64) : undefined,
        label: restoreLabel,
        restoredFrom: restoredFromVer,
        ...summarizeWorkspace(nextWorkspace),
      });

      history = await pruneHistory(context.env, history);
      await writeKey(context.env, HISTORY_INDEX_KEY, JSON.stringify(history));

      return jsonResponse({
        syncVersion: nextVersion,
        updatedAt,
        workspace: nextWorkspace,
        history,
      });
    }

    if (body.action === 'pin') {
      let history = await readHistoryIndex(context.env);
      const idx = history.findIndex((h) => h.id === id);
      if (idx === -1) {
        return jsonResponse({ error: 'Version snapshot not found.' }, 404);
      }
      const cleanLabel = body.label ? String(body.label).trim().slice(0, 120) : undefined;
      history[idx] = {
        ...history[idx],
        isCheckpoint: true,
        label: cleanLabel || history[idx].label || `Checkpoint v${history[idx].syncVersion}`,
      };
      history = await pruneHistory(context.env, history, id);
      await writeKey(context.env, HISTORY_INDEX_KEY, JSON.stringify(history));
      return jsonResponse({ history });
    }

    if (body.action === 'deleteSnapshot') {
      const history = await readHistoryIndex(context.env);
      const nextHistory = history.filter((h) => h.id !== id);
      await deleteKey(context.env, `${HISTORY_PREFIX}${id}.json`);
      await writeKey(context.env, HISTORY_INDEX_KEY, JSON.stringify(nextHistory));
      return jsonResponse({ history: nextHistory });
    }

    return jsonResponse({ error: 'Unknown sync action.' }, 400);
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Sync action failed.' },
      500
    );
  }
}
