import type {
  Appliance,
  EventGroceryState,
  GroceryExtraAdjustment,
  GroceryItemStatus,
  ManualGroceryItem,
  MealEvent,
  MealItem,
  MealStep,
  ThymeLineWorkspace,
} from './types';

export interface MergeConflictItem {
  scope: 'workspace' | 'event' | 'dish' | 'step' | 'grocery' | 'library' | 'appliance';
  label: string;
  detail: string;
}

export interface MergeResult {
  status: 'clean' | 'conflict';
  merged: ThymeLineWorkspace;
  mergedNotes: string[];
  conflicts: MergeConflictItem[];
}

const VOLATILE_KEYS = new Set(['updatedAt', 'timerSyncedAt', 'syncVersion', 'activeEventId']);

function canonicalize(value: unknown): unknown {
  if (value === undefined || value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((v) => canonicalize(v));
  }
  const obj = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(obj).sort()) {
    if (VOLATILE_KEYS.has(key)) continue;
    const v = obj[key];
    if (v === undefined) continue;
    sorted[key] = canonicalize(v);
  }
  return sorted;
}

export function stableEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(canonicalize(a)) === JSON.stringify(canonicalize(b));
}

function mergeScalar<T>(
  baseVal: T,
  localVal: T,
  remoteVal: T,
  label: string,
  scope: MergeConflictItem['scope'],
  conflicts: MergeConflictItem[]
): T {
  const localChanged = !stableEqual(localVal, baseVal);
  const remoteChanged = !stableEqual(remoteVal, baseVal);
  if (!localChanged) return remoteVal;
  if (!remoteChanged) return localVal;
  if (stableEqual(localVal, remoteVal)) return remoteVal;
  conflicts.push({
    scope,
    label,
    detail: 'Changed on both this device and the cloud.',
  });
  return localVal;
}

function mergeRecord<T>(
  baseRec: Record<string, T> | undefined,
  localRec: Record<string, T> | undefined,
  remoteRec: Record<string, T> | undefined,
  labelPrefix: string,
  scope: MergeConflictItem['scope'],
  conflicts: MergeConflictItem[]
): { merged: Record<string, T>; anyLocal: boolean; anyRemote: boolean } {
  const b = baseRec ?? {};
  const l = localRec ?? {};
  const r = remoteRec ?? {};
  const keys = new Set([...Object.keys(b), ...Object.keys(l), ...Object.keys(r)]);
  const merged: Record<string, T> = {};
  let anyLocal = false;
  let anyRemote = false;

  for (const key of keys) {
    const bv = b[key];
    const lv = l[key];
    const rv = r[key];
    const localChanged = !stableEqual(lv, bv);
    const remoteChanged = !stableEqual(rv, bv);
    if (localChanged && !remoteChanged) {
      anyLocal = true;
      if (lv !== undefined) merged[key] = lv;
    } else if (remoteChanged && !localChanged) {
      anyRemote = true;
      if (rv !== undefined) merged[key] = rv;
    } else if (localChanged && remoteChanged) {
      if (stableEqual(lv, rv)) {
        if (rv !== undefined) merged[key] = rv;
      } else {
        conflicts.push({
          scope,
          label: `${labelPrefix}: ${key}`,
          detail: 'Updated differently on both devices.',
        });
        if (lv !== undefined) merged[key] = lv;
      }
    } else {
      if (rv !== undefined) merged[key] = rv;
    }
  }

  return { merged, anyLocal, anyRemote };
}

function mergeById<T extends { id: string }>(
  baseArr: T[] | undefined,
  localArr: T[] | undefined,
  remoteArr: T[] | undefined,
  scope: MergeConflictItem['scope'],
  nameOf: (item: T) => string,
  mergeItem: (baseItem: T, localItem: T, remoteItem: T) => T,
  conflicts: MergeConflictItem[]
): { merged: T[]; localTouched: boolean; remoteTouched: boolean } {
  const baseMap = new Map((baseArr ?? []).map((x) => [x.id, x]));
  const localMap = new Map((localArr ?? []).map((x) => [x.id, x]));
  const remoteMap = new Map((remoteArr ?? []).map((x) => [x.id, x]));

  const order: string[] = [];
  const pushUnique = (id: string) => {
    if (!order.includes(id)) order.push(id);
  };
  for (const x of remoteArr ?? []) pushUnique(x.id);
  for (const x of localArr ?? []) pushUnique(x.id);
  for (const x of baseArr ?? []) pushUnique(x.id);

  const merged: T[] = [];
  let localTouched = false;
  let remoteTouched = false;

  for (const id of order) {
    const b = baseMap.get(id);
    const l = localMap.get(id);
    const r = remoteMap.get(id);

    if (b && l && r) {
      const localChanged = !stableEqual(l, b);
      const remoteChanged = !stableEqual(r, b);
      if (!localChanged) {
        if (remoteChanged) remoteTouched = true;
        merged.push(r);
      } else if (!remoteChanged) {
        localTouched = true;
        merged.push(l);
      } else if (stableEqual(l, r)) {
        merged.push(r);
      } else {
        localTouched = true;
        remoteTouched = true;
        merged.push(mergeItem(b, l, r));
      }
    } else if (!b && l && r) {
      if (stableEqual(l, r)) {
        merged.push(r);
      } else {
        conflicts.push({
          scope,
          label: nameOf(l),
          detail: 'Added differently on both devices.',
        });
        merged.push(l);
      }
    } else if (!b && l && !r) {
      localTouched = true;
      merged.push(l);
    } else if (!b && !l && r) {
      remoteTouched = true;
      merged.push(r);
    } else if (b && !l && r) {
      if (!stableEqual(r, b)) {
        conflicts.push({
          scope,
          label: nameOf(r),
          detail: 'Deleted here, but edited on another device.',
        });
        merged.push(r);
      } else {
        localTouched = true;
      }
    } else if (b && l && !r) {
      if (!stableEqual(l, b)) {
        conflicts.push({
          scope,
          label: nameOf(l),
          detail: 'Edited here, but deleted on another device.',
        });
        merged.push(l);
      } else {
        remoteTouched = true;
      }
    }
  }

  return { merged, localTouched, remoteTouched };
}

function mergeGroceryState(
  base: EventGroceryState | undefined,
  local: EventGroceryState | undefined,
  remote: EventGroceryState | undefined,
  eventName: string,
  conflicts: MergeConflictItem[],
  notes: Set<string>
): EventGroceryState | undefined {
  if (!base && !local && !remote) return undefined;
  if (stableEqual(local, base)) return remote;
  if (stableEqual(remote, base)) return local;
  if (stableEqual(local, remote)) return remote;

  const statusesRes = mergeRecord<GroceryItemStatus>(
    base?.statuses,
    local?.statuses,
    remote?.statuses,
    `${eventName} grocery`,
    'grocery',
    conflicts
  );
  const extrasRes = mergeRecord<GroceryExtraAdjustment>(
    base?.extras,
    local?.extras,
    remote?.extras,
    `${eventName} extra`,
    'grocery',
    conflicts
  );
  const onHandRes = mergeRecord<string>(
    base?.onHand,
    local?.onHand,
    remote?.onHand,
    `${eventName} pantry`,
    'grocery',
    conflicts
  );
  const manualRes = mergeById<ManualGroceryItem>(
    base?.manualItems,
    local?.manualItems,
    remote?.manualItems,
    'grocery',
    (m) => `${eventName} manual item "${m.name}"`,
    (bm, lm, rm) => {
      return {
        ...lm,
        name: mergeScalar(bm.name, lm.name, rm.name, `Manual item "${lm.name}"`, 'grocery', conflicts),
        quantity: mergeScalar(bm.quantity, lm.quantity, rm.quantity, `Manual item "${lm.name}" qty`, 'grocery', conflicts),
        note: mergeScalar(bm.note, lm.note, rm.note, `Manual item "${lm.name}" note`, 'grocery', conflicts),
        onHand: mergeScalar(bm.onHand, lm.onHand, rm.onHand, `Manual item "${lm.name}" on-hand`, 'grocery', conflicts),
        status: mergeScalar(bm.status, lm.status, rm.status, `Manual item "${lm.name}" status`, 'grocery', conflicts),
      };
    },
    conflicts
  );

  const smartSnapshot = mergeScalar(
    base?.smartSnapshot,
    local?.smartSnapshot,
    remote?.smartSnapshot,
    `${eventName} smart grocery list`,
    'grocery',
    conflicts
  );

  if (
    (statusesRes.anyLocal || extrasRes.anyLocal || onHandRes.anyLocal || manualRes.localTouched) &&
    (statusesRes.anyRemote || extrasRes.anyRemote || onHandRes.anyRemote || manualRes.remoteTouched)
  ) {
    notes.add('Merged grocery changes');
  }

  return {
    statuses: statusesRes.merged,
    extras: extrasRes.merged,
    ...(Object.keys(onHandRes.merged).length > 0 ? { onHand: onHandRes.merged } : {}),
    manualItems: manualRes.merged,
    ...(smartSnapshot ? { smartSnapshot } : {}),
  };
}

function mergeStep(
  b: MealStep,
  l: MealStep,
  r: MealStep,
  dishName: string,
  conflicts: MergeConflictItem[]
): MealStep {
  const keys = new Set([...Object.keys(b), ...Object.keys(l), ...Object.keys(r)]) as Set<
    keyof MealStep
  >;
  const out = { ...r } as Record<string, unknown>;
  const stepLabel = `${dishName}: ${l.title || r.title}`;

  const timerOnlyFields = new Set<keyof MealStep>([
    'status',
    'remainingSec',
    'timerEndAt',
    'timerSyncedAt',
    'alarmMutedAt',
  ]);
  const onlyChangedLiveTimerOrMute = (cand: MealStep, base: MealStep): boolean => {
    const allKeys = new Set([...Object.keys(base), ...Object.keys(cand)]) as Set<keyof MealStep>;
    for (const k of allKeys) {
      if (timerOnlyFields.has(k)) continue;
      if (!stableEqual(cand[k], base[k])) return false;
    }
    return cand.status === 'running' || cand.status === 'paused';
  };

  const lNewlyDone = l.status === 'done' && b.status !== 'done';
  const rNewlyDone = r.status === 'done' && b.status !== 'done';
  const lDoneWins = lNewlyDone && !rNewlyDone && onlyChangedLiveTimerOrMute(r, b);
  const rDoneWins = rNewlyDone && !lNewlyDone && onlyChangedLiveTimerOrMute(l, b);
  const bothNewlyDone = lNewlyDone && rNewlyDone;

  const lExtended =
    l.status === 'running' &&
    r.status === 'running' &&
    ((l.addedMin || 0) > (b.addedMin || 0) ||
      (typeof b.timerEndAt === 'number' &&
        typeof l.timerEndAt === 'number' &&
        l.timerEndAt - b.timerEndAt > 5000));
  const rExtended =
    l.status === 'running' &&
    r.status === 'running' &&
    ((r.addedMin || 0) > (b.addedMin || 0) ||
      (typeof b.timerEndAt === 'number' &&
        typeof r.timerEndAt === 'number' &&
        r.timerEndAt - b.timerEndAt > 5000));
  const lExtendWins = lExtended && !rExtended;
  const rExtendWins = rExtended && !lExtended;

  const skipFields = new Set<keyof MealStep>(['id', 'timerSyncedAt', 'timerEndAt']);

  for (const key of keys) {
    if (skipFields.has(key)) continue;

    // Done beats Silence/Pause/live tick updates without conflict
    if (lDoneWins || rDoneWins) {
      const winner = lDoneWins ? l : r;
      if (
        key === 'status' ||
        key === 'actualStartMin' ||
        key === 'actualEndMin' ||
        key === 'remainingSec' ||
        key === 'alarmMutedAt'
      ) {
        if (key === 'alarmMutedAt' || winner[key] === undefined) {
          delete out[key];
        } else {
          out[key] = winner[key];
        }
        continue;
      }
    }

    if (bothNewlyDone) {
      if (key === 'status') {
        out.status = 'done';
        continue;
      }
      if (key === 'remainingSec') {
        out.remainingSec = 0;
        continue;
      }
      if (key === 'alarmMutedAt') {
        delete out.alarmMutedAt;
        continue;
      }
      if (key === 'actualEndMin') {
        if (typeof l.actualEndMin === 'number' && typeof r.actualEndMin === 'number') {
          out.actualEndMin = Math.min(l.actualEndMin, r.actualEndMin);
        } else {
          out.actualEndMin = l.actualEndMin ?? r.actualEndMin;
        }
        continue;
      }
      if (key === 'actualStartMin') {
        if (typeof l.actualStartMin === 'number' && typeof r.actualStartMin === 'number') {
          out.actualStartMin = Math.min(l.actualStartMin, r.actualStartMin);
        } else {
          out.actualStartMin = l.actualStartMin ?? r.actualStartMin;
        }
        continue;
      }
    }

    // Extend (+5m) beats Silence cleanly on running steps
    if (lExtendWins || rExtendWins) {
      const winner = lExtendWins ? l : r;
      if (key === 'remainingSec' || key === 'addedMin' || key === 'alarmMutedAt') {
        if (winner[key] === undefined) {
          delete out[key];
        } else {
          out[key] = winner[key];
        }
        if (key === 'remainingSec') {
          if (winner.timerEndAt !== undefined) out.timerEndAt = winner.timerEndAt;
          else delete out.timerEndAt;
          if (winner.timerSyncedAt !== undefined) out.timerSyncedAt = winner.timerSyncedAt;
          else delete out.timerSyncedAt;
        }
        continue;
      }
    }

    // Concurrent Silence: pick newer timestamp cleanly without conflict
    if (key === 'alarmMutedAt') {
      if (typeof l.alarmMutedAt === 'number' && typeof r.alarmMutedAt === 'number') {
        out.alarmMutedAt = Math.max(l.alarmMutedAt, r.alarmMutedAt);
        continue;
      }
    }

    // Allow running remainingSec ticks to take the newer timestamp or intentional shift, or yield to status transitions without flagging a conflict
    if (key === 'remainingSec') {
      const localStatusChanged = l.status !== b.status;
      const remoteStatusChanged = r.status !== b.status;
      if (l.status === 'running' && r.status === 'running') {
        const lShifted =
          typeof b.timerEndAt === 'number' &&
          typeof l.timerEndAt === 'number' &&
          Math.abs(l.timerEndAt - b.timerEndAt) > 5000;
        const rShifted =
          typeof b.timerEndAt === 'number' &&
          typeof r.timerEndAt === 'number' &&
          Math.abs(r.timerEndAt - b.timerEndAt) > 5000;
        let pick: MealStep;
        if (lShifted && !rShifted) {
          pick = l;
        } else if (rShifted && !lShifted) {
          pick = r;
        } else {
          const lTime = l.timerSyncedAt ?? 0;
          const rTime = r.timerSyncedAt ?? 0;
          pick = lTime >= rTime ? l : r;
        }
        out[key] = pick.remainingSec;
        if (pick.timerEndAt !== undefined) out.timerEndAt = pick.timerEndAt;
        else delete out.timerEndAt;
        if (pick.timerSyncedAt !== undefined) out.timerSyncedAt = pick.timerSyncedAt;
        else delete out.timerSyncedAt;
        continue;
      }
      if (remoteStatusChanged && !localStatusChanged) {
        out[key] = r.remainingSec;
        if (r.timerEndAt !== undefined) out.timerEndAt = r.timerEndAt;
        else delete out.timerEndAt;
        if (r.timerSyncedAt !== undefined) out.timerSyncedAt = r.timerSyncedAt;
        else delete out.timerSyncedAt;
        continue;
      }
      if (localStatusChanged && !remoteStatusChanged) {
        out[key] = l.remainingSec;
        if (l.timerEndAt !== undefined) out.timerEndAt = l.timerEndAt;
        else delete out.timerEndAt;
        if (l.timerSyncedAt !== undefined) out.timerSyncedAt = l.timerSyncedAt;
        else delete out.timerSyncedAt;
        continue;
      }
    }

    out[key] = mergeScalar(
      b[key],
      l[key],
      r[key],
      `${stepLabel} (${String(key)})`,
      'step',
      conflicts
    );
  }

  if (out.status !== 'running') {
    delete out.timerEndAt;
    delete out.alarmMutedAt;
  }

  return out as unknown as MealStep;
}

function mergeMealItem(
  b: MealItem,
  l: MealItem,
  r: MealItem,
  conflicts: MergeConflictItem[],
  notes: Set<string>
): MealItem {
  const stepsRes = mergeById<MealStep>(
    b.steps,
    l.steps,
    r.steps,
    'step',
    (s) => `${l.name}: ${s.title}`,
    (bs, ls, rs) => mergeStep(bs, ls, rs, l.name, conflicts),
    conflicts
  );

  const metaKeys = new Set([
    ...Object.keys(b),
    ...Object.keys(l),
    ...Object.keys(r),
  ]) as Set<keyof MealItem>;

  const out = { ...r } as Record<string, unknown>;
  let metaLocal = false;
  let metaRemote = false;

  for (const key of metaKeys) {
    if (key === 'id' || key === 'steps' || key === 'updatedAt') continue;
    const lc = !stableEqual(l[key], b[key]);
    const rc = !stableEqual(r[key], b[key]);
    if (lc) metaLocal = true;
    if (rc) metaRemote = true;
    out[key] = mergeScalar(
      b[key],
      l[key],
      r[key],
      `${l.name} (${String(key)})`,
      'dish',
      conflicts
    );
  }

  out.steps = stepsRes.merged;
  out.updatedAt = Math.max(l.updatedAt ?? 0, r.updatedAt ?? 0, Date.now());

  if ((metaLocal || stepsRes.localTouched) && (metaRemote || stepsRes.remoteTouched)) {
    notes.add(`Merged "${l.name}"`);
  }

  return out as unknown as MealItem;
}

function mergeEvent(
  b: MealEvent,
  l: MealEvent,
  r: MealEvent,
  conflicts: MergeConflictItem[],
  notes: Set<string>
): MealEvent {
  const itemsRes = mergeById<MealItem>(
    b.mealItems,
    l.mealItems,
    r.mealItems,
    'dish',
    (it) => `${l.name} / ${it.name}`,
    (bi, li, ri) => mergeMealItem(bi, li, ri, conflicts, notes),
    conflicts
  );

  const groceryState = mergeGroceryState(
    b.groceryState,
    l.groceryState,
    r.groceryState,
    l.name,
    conflicts,
    notes
  );

  const eventMetaFields: Array<keyof MealEvent> = [
    'name',
    'date',
    'notes',
    'clockMode',
    'autoPreheatsEnabled',
    'targetDinnerMin',
    'simulatedNowMin',
    'simTimeOverridden',
    'appliancesOverride',
  ];

  const out = { ...r } as Record<string, unknown>;
  for (const key of eventMetaFields) {
    out[key] = mergeScalar(
      b[key],
      l[key],
      r[key],
      `${l.name} (${String(key)})`,
      'event',
      conflicts
    );
  }

  out.mealItems = itemsRes.merged;
  if (groceryState !== undefined) out.groceryState = groceryState;
  else delete out.groceryState;
  out.updatedAt = Date.now();

  if (itemsRes.localTouched && itemsRes.remoteTouched) {
    notes.add(`Merged dishes in "${l.name}"`);
  }

  return out as unknown as MealEvent;
}

export function mergeWorkspacesThreeWay(
  base: ThymeLineWorkspace | null,
  local: ThymeLineWorkspace,
  remote: ThymeLineWorkspace
): MergeResult {
  const keepLocalActiveId = (events: MealEvent[]) =>
    events.some((e) => e.id === local.activeEventId)
      ? local.activeEventId
      : events.some((e) => e.id === remote.activeEventId)
      ? remote.activeEventId
      : events[0]?.id ?? local.activeEventId;

  if (stableEqual(local, remote)) {
    return {
      status: 'clean',
      merged: {
        ...remote,
        activeEventId: keepLocalActiveId(remote.events),
      },
      mergedNotes: [],
      conflicts: [],
    };
  }

  if (!base) {
    return {
      status: 'conflict',
      merged: local,
      mergedNotes: [],
      conflicts: [
        {
          scope: 'workspace',
          label: 'Workspace',
          detail: 'Both devices have changes without a shared baseline snapshot to auto-merge.',
        },
      ],
    };
  }

  const conflicts: MergeConflictItem[] = [];
  const notes = new Set<string>();

  const eventsRes = mergeById<MealEvent>(
    base.events,
    local.events,
    remote.events,
    'event',
    (ev) => ev.name,
    (be, le, re) => mergeEvent(be, le, re, conflicts, notes),
    conflicts
  );

  const libraryRes = mergeById<MealItem>(
    base.mealLibrary,
    local.mealLibrary,
    remote.mealLibrary,
    'library',
    (it) => `Library: ${it.name}`,
    (bi, li, ri) => mergeMealItem(bi, li, ri, conflicts, notes),
    conflicts
  );

  const appliancesRes = mergeById<Appliance>(
    base.defaultAppliances,
    local.defaultAppliances,
    remote.defaultAppliances,
    'appliance',
    (a) => `Appliance: ${a.name}`,
    (ba, la, ra) => {
      const merged = { ...ra } as Record<string, unknown>;
      const keys = new Set([
        ...Object.keys(ba),
        ...Object.keys(la),
        ...Object.keys(ra),
      ]) as Set<keyof Appliance>;
      for (const k of keys) {
        if (k === 'id') continue;
        merged[k] = mergeScalar(
          ba[k],
          la[k],
          ra[k],
          `Appliance "${la.name}" (${String(k)})`,
          'appliance',
          conflicts
        );
      }
      return merged as unknown as Appliance;
    },
    conflicts
  );

  if (conflicts.length > 0) {
    return {
      status: 'conflict',
      merged: local,
      mergedNotes: Array.from(notes),
      conflicts,
    };
  }

  if (eventsRes.localTouched && eventsRes.remoteTouched && notes.size === 0) {
    notes.add('Merged changes across events');
  }
  if (libraryRes.localTouched && libraryRes.remoteTouched) {
    notes.add('Merged Meal Library');
  }
  if (appliancesRes.localTouched && appliancesRes.remoteTouched) {
    notes.add('Merged appliances');
  }

  return {
    status: 'clean',
    merged: {
      schemaVersion: Math.max(local.schemaVersion, remote.schemaVersion),
      syncVersion: remote.syncVersion,
      updatedAt: Date.now(),
      activeEventId: keepLocalActiveId(eventsRes.merged),
      events: eventsRes.merged,
      mealLibrary: libraryRes.merged,
      defaultAppliances: appliancesRes.merged,
    },
    mergedNotes: Array.from(notes),
    conflicts: [],
  };
}

export function summarizeWorkspaceDiff(
  current: ThymeLineWorkspace,
  target: ThymeLineWorkspace
): {
  currentSummary: string;
  targetSummary: string;
  changes: string[];
} {
  const countTotals = (ws: ThymeLineWorkspace) => {
    const dishes = ws.events.reduce((s, e) => s + e.mealItems.length, 0);
    const steps = ws.events.reduce(
      (s, e) => s + e.mealItems.reduce((sd, it) => sd + it.steps.length, 0),
      0
    );
    return { events: ws.events.length, dishes, steps, library: ws.mealLibrary.length };
  };

  const c = countTotals(current);
  const t = countTotals(target);
  const changes: string[] = [];

  const curEvMap = new Map(current.events.map((e) => [e.id, e]));
  const tgtEvMap = new Map(target.events.map((e) => [e.id, e]));

  for (const [id, tEv] of tgtEvMap.entries()) {
    const cEv = curEvMap.get(id);
    if (!cEv) {
      changes.push(`Restores event "${tEv.name}"`);
      continue;
    }
    if (!stableEqual(cEv.mealItems, tEv.mealItems)) {
      const diff = tEv.mealItems.length - cEv.mealItems.length;
      const dishNote =
        diff > 0 ? ` (+${diff} dish${diff === 1 ? '' : 'es'})` : diff < 0 ? ` (${diff} dish${diff === -1 ? '' : 'es'})` : '';
      changes.push(`Reverts dishes/steps in "${tEv.name}"${dishNote}`);
    }
    if (!stableEqual(cEv.groceryState, tEv.groceryState)) {
      changes.push(`Reverts grocery list in "${tEv.name}"`);
    }
    if (cEv.notes !== tEv.notes || cEv.targetDinnerMin !== tEv.targetDinnerMin) {
      changes.push(`Reverts event details/notes in "${tEv.name}"`);
    }
    if ((cEv.clockMode ?? 'planning') !== (tEv.clockMode ?? 'planning')) {
      changes.push(
        `Changes clock mode in "${tEv.name}" (${cEv.clockMode ?? 'planning'} → ${tEv.clockMode ?? 'planning'})`
      );
    }
  }
  for (const [id, cEv] of curEvMap.entries()) {
    if (!tgtEvMap.has(id)) {
      changes.push(`Removes event "${cEv.name}" (added later)`);
    }
  }
  if (!stableEqual(current.mealLibrary, target.mealLibrary)) {
    changes.push(`Changes Meal Library (${c.library} → ${t.library} dishes)`);
  }
  if (!stableEqual(current.defaultAppliances, target.defaultAppliances)) {
    changes.push('Changes default kitchen appliances');
  }
  if (changes.length === 0) {
    changes.push('No content differences detected from your current local workspace.');
  }

  return {
    currentSummary: `${c.events} event(s) · ${c.dishes} dish(es) · ${c.steps} step(s)`,
    targetSummary: `${t.events} event(s) · ${t.dishes} dish(es) · ${t.steps} step(s)`,
    changes: changes.slice(0, 8),
  };
}
