import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Bell,
  BookOpen,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Cloud,
  CloudDownload,
  CloudOff,
  Columns3,
  FileText,
  Flame,
  GanttChart,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Refrigerator,
  RotateCcw,
  Settings,
  ShoppingCart,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  StickyNote,
  Trash2,
  Undo2,
  Utensils,
  Volume2,
  VolumeX,
  X,
  AlertCircle,
} from 'lucide-react';
import type {
  Appliance,
  AppSettings,
  EventClockMode,
  GroceryExtraAdjustment,
  GroceryItemStatus,
  MealEvent,
  MealItem,
  MealStep,
  ScheduledStep,
  ScheduleSnapshot,
  SyncStatus,
  ThymeLineWorkspace,
} from './types';
import { DEFAULT_APPLIANCES, DEFAULT_STEPS } from './defaultData';
import {
  computeRemainingSecFromStart,
  computeSchedule,
  formatCountdownSec,
  formatDuration,
  formatTimeMin,
  getLiveRemainingSec,
  isSystemPreheatItem,
  PREHEAT_ITEM_NAME,
  reconcileAutoPreheats,
} from './scheduler';
import { soundManager } from './audio';
import {
  closeStepNotifications,
  sendBrowserNotification,
  setBrowserNotificationsEnabled,
} from './notifications';
import {
  consolidateGroceryListWithGemini,
  reEvaluateEventWithGemini,
  suggestPrepAheadWithGemini,
  type NewPreheatStepProposal,
  type ScheduleAdjustmentProposal,
} from './gemini';
import {
  cloneItemForEvent,
  DEVICE_ID_STORAGE_KEY,
  flattenEventSteps,
  LAST_SYNCED_WORKSPACE_KEY,
  loadInitialWorkspace,
  SETTINGS_STORAGE_KEY,
  stepsToMealItems,
  WORKSPACE_STORAGE_KEY,
} from './workspace';
import {
  detectLocalPrepAheadCandidates,
  formatDaysBeforeShort,
  isPrepAheadCandidate,
} from './prepAhead';
import { buildGroceryList, getActiveGroceryKeys } from './groceryList';
import { getDishColor, getDishColorByName } from './dishColors';
import { DishBoard } from './components/DishBoard';
import { PrepAheadView } from './components/PrepAheadView';
import { GroceryListView } from './components/GroceryListView';
import { MobileCompanionView, type CompanionTab } from './components/MobileCompanionView';
import { InlineTimeRange } from './components/InlineTimeRange';
import { GanttTimeline } from './components/GanttTimeline';
import { StepModal } from './components/StepModal';
import { MealItemModal } from './components/MealItemModal';
import { MealLibraryModal } from './components/MealLibraryModal';
import { ApplianceModal } from './components/ApplianceModal';
import { GeminiModal } from './components/GeminiModal';
import { SyncModal } from './components/SyncModal';
import { SettingsModal } from './components/SettingsModal';
import { PrintPlanModal } from './components/PrintPlanModal';
import {
  EventManagerModal,
  type DuplicateEventOptions,
  type EventFormData,
} from './components/EventManagerModal';
import {
  checkCloudVersion,
  getDeviceLabel,
  getOrCreateDeviceId,
  pullCloudWorkspace,
  pushCloudWorkspace,
} from './sync';
import { mergeWorkspacesThreeWay, type MergeConflictItem } from './syncMerge';
import { registerServiceWorker } from './pwa';

function getRealNowMin(): number {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

function getRealNowExactMin(): number {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
}

function minToTimeInput(min: number): string {
  const norm = ((Math.round(min) % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
}

function timeInputToMin(val: string): number {
  const [h, m] = val.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return 17 * 60;
  return h * 60 + m;
}

export function App() {
  const initialData = useMemo(() => loadInitialWorkspace(), []);

  const [workspace, setWorkspace] = useState<ThymeLineWorkspace>(initialData.workspace);
  const [settings, setSettings] = useState<AppSettings>(initialData.settings);

  const [realNowMin, setRealNowMin] = useState<number>(getRealNowMin);
  const [undoStack, setUndoStack] = useState<ScheduleSnapshot[]>([]);
  const [pwaUpdateAction, setPwaUpdateAction] = useState<(() => void) | null>(null);

  useEffect(() => {
    registerServiceWorker((applyUpdate) => {
      setPwaUpdateAction(() => applyUpdate);
    });
  }, []);
  const [editingStep, setEditingStep] = useState<{
    step: MealStep | null;
    parentItemId?: string;
    defaultDish?: string;
    returnToItem?: { id: string; target: 'event' | 'library'; returnTo?: 'library' };
  } | null>(null);
  const [editingMealItem, setEditingMealItem] = useState<{
    item: MealItem | null;
    target: 'event' | 'library';
    returnTo?: 'library';
  } | null>(null);
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [selectedDish, setSelectedDish] = useState<string | null>(null);
  const [hoveredDish, setHoveredDish] = useState<string | null>(null);
  const [rightView, setRightView] = useState<'dishes' | 'prep' | 'grocery' | 'gantt'>(() => {
    try {
      const saved = localStorage.getItem('thymeline_right_view_v1');
      if (saved === 'gantt' || saved === 'prep' || saved === 'grocery') return saved;
      return 'dishes';
    } catch {
      return 'dishes';
    }
  });
  const [prepBannerExpanded, setPrepBannerExpanded] = useState<boolean>(true);
  const [prepSuggestLoading, setPrepSuggestLoading] = useState<boolean>(false);
  const [groceryConsolidating, setGroceryConsolidating] = useState<boolean>(false);
  const [isPhoneViewport, setIsPhoneViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 768px)').matches : false
  );
  const [companionOverride, setCompanionOverride] = useState<'auto' | 'companion' | 'full'>(() => {
    try {
      const saved = localStorage.getItem('thymeline_companion_override_v1');
      if (saved === 'companion' || saved === 'full') return saved;
      return 'auto';
    } catch {
      return 'auto';
    }
  });
  const [companionTab, setCompanionTab] = useState<CompanionTab>(() => {
    try {
      const saved = localStorage.getItem('thymeline_companion_tab_v1');
      if (saved === 'recipes' || saved === 'timeline' || saved === 'prep') return saved;
      return 'grocery';
    } catch {
      return 'grocery';
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 768px)');
    const onChange = (e: MediaQueryListEvent) => setIsPhoneViewport(e.matches);
    setIsPhoneViewport(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('thymeline_companion_override_v1', companionOverride);
    } catch {
      // ignore storage errors
    }
  }, [companionOverride]);

  useEffect(() => {
    try {
      localStorage.setItem('thymeline_companion_tab_v1', companionTab);
    } catch {
      // ignore storage errors
    }
  }, [companionTab]);

  const isCompanionMode =
    companionOverride === 'companion' || (companionOverride === 'auto' && isPhoneViewport);
  const [timersExpanded, setTimersExpanded] = useState<boolean>(true);
  const [completedExpanded, setCompletedExpanded] = useState<boolean>(false);
  const [showMoreMenu, setShowMoreMenu] = useState<boolean>(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const [kitchenWidth, setKitchenWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('thymeline_kitchen_width_v1'));
      return Number.isFinite(saved) && saved >= 360 ? saved : 360;
    } catch {
      return 360;
    }
  });
  const [isResizingSplit, setIsResizingSplit] = useState(false);
  const workspaceSplitRef = useRef<HTMLElement | null>(null);
  const [showApplianceModal, setShowApplianceModal] = useState(false);
  const [showGeminiModal, setShowGeminiModal] = useState(false);
  const [showLibraryModal, setShowLibraryModal] = useState(false);
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showPrintPlanModal, setShowPrintPlanModal] = useState(false);
  const [eventModalMode, setEventModalMode] = useState<null | 'list' | 'edit-active'>(null);
  const [scanNotice, setScanNotice] = useState<string | null>(null);
  const [scanAiAdvice, setScanAiAdvice] = useState<string | null>(null);
  const [scanAiLoading, setScanAiLoading] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [cloudUpdateAvailable, setCloudUpdateAvailable] = useState<ThymeLineWorkspace | null>(
    null
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('thymeline_last_synced_at_v1'));
      return Number.isFinite(saved) && saved > 0 ? saved : 0;
    } catch {
      return 0;
    }
  });
  const [deviceId] = useState<string>(() => getOrCreateDeviceId(DEVICE_ID_STORAGE_KEY));
  const deviceLabel = useMemo(() => getDeviceLabel(), []);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncConflict, setSyncConflict] = useState<{
    remote: ThymeLineWorkspace;
    conflicts: MergeConflictItem[];
  } | null>(null);

  const autoSyncEnabled = settings.autoSyncEnabled !== false;
  const hasUnsyncedChanges =
    Boolean(settings.syncPasscode.trim() || workspace.syncVersion > 0) &&
    workspace.updatedAt > lastSyncedAt;

  const lastSyncedWorkspaceRef = useRef<ThymeLineWorkspace | null>(null);
  if (lastSyncedWorkspaceRef.current === null && typeof window !== 'undefined') {
    try {
      const rawBase = localStorage.getItem(LAST_SYNCED_WORKSPACE_KEY);
      if (rawBase) {
        lastSyncedWorkspaceRef.current = JSON.parse(rawBase) as ThymeLineWorkspace;
      }
    } catch {
      lastSyncedWorkspaceRef.current = null;
    }
  }

  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const lastSyncedAtRef = useRef(lastSyncedAt);
  lastSyncedAtRef.current = lastSyncedAt;
  const syncInFlightRef = useRef(false);
  const syncConflictRef = useRef(syncConflict);
  syncConflictRef.current = syncConflict;
  const lastChangeLabelRef = useRef<string | undefined>(undefined);
  const autoPushTimerRef = useRef<number | null>(null);
  const urgentPushRef = useRef(false);
  const pendingUrgentPushRef = useRef(false);
  const reconciledEventIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    try {
      if (lastSyncedAt > 0) {
        localStorage.setItem('thymeline_last_synced_at_v1', String(lastSyncedAt));
      }
    } catch {
      // ignore storage quota errors
    }
  }, [lastSyncedAt]);

  const warned5MinRef = useRef<Set<string>>(new Set());
  const completedAlertedRef = useRef<Set<string>>(new Set());
  const dueAlertedRef = useRef<Set<string>>(new Set());
  const alarmTickRef = useRef<number>(0);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 3200);
  };

  const reconcileAlarmsAfterRemoteSync = (
    prevWs: ThymeLineWorkspace,
    nextWs: ThymeLineWorkspace
  ) => {
    const prevEv = prevWs.events.find((e) => e.id === prevWs.activeEventId) ?? prevWs.events[0];
    const nextEv =
      nextWs.events.find((e) => e.id === (prevEv?.id ?? nextWs.activeEventId)) ?? nextWs.events[0];
    const isUnmutedRinging = (s: MealStep) =>
      s.status === 'running' &&
      s.requiresTimer !== false &&
      s.remainingSec <= 0 &&
      !s.alarmMutedAt;

    const nextStepMap = new Map<string, MealStep>();
    if (nextEv) {
      for (const it of nextEv.mealItems) {
        for (const s of it.steps) {
          nextStepMap.set(s.id, s);
          if (
            s.status === 'running' &&
            s.requiresTimer !== false &&
            s.remainingSec <= 0 &&
            Boolean(s.alarmMutedAt)
          ) {
            completedAlertedRef.current.add(s.id);
          }
        }
      }
    }

    if (prevEv) {
      for (const it of prevEv.mealItems) {
        for (const s of it.steps) {
          if (!isUnmutedRinging(s)) continue;
          const nextStep = nextStepMap.get(s.id);
          if (!nextStep || !isUnmutedRinging(nextStep)) {
            closeStepNotifications(s.id);
          }
        }
      }
    }

    const anyStillRinging = Array.from(nextStepMap.values()).some(isUnmutedRinging);
    if (!anyStillRinging) {
      soundManager.stopAlarm();
    }
  };

  const flushPendingUrgentPush = () => {
    if (!pendingUrgentPushRef.current) return;
    const passcode = settingsRef.current.syncPasscode.trim();
    if (
      !passcode ||
      settingsRef.current.autoSyncEnabled === false ||
      syncConflictRef.current ||
      (typeof navigator !== 'undefined' && navigator.onLine === false)
    ) {
      return;
    }
    pendingUrgentPushRef.current = false;
    window.setTimeout(() => {
      if (!syncInFlightRef.current && !syncConflictRef.current) {
        void performCloudPush({ silent: true });
      }
    }, 0);
  };

  const recordCleanSync = (ws: ThymeLineWorkspace) => {
    lastSyncedWorkspaceRef.current = ws;
    try {
      localStorage.setItem(LAST_SYNCED_WORKSPACE_KEY, JSON.stringify(ws));
    } catch {
      // ignore storage quota errors
    }
    setLastSyncedAt(ws.updatedAt);
    lastSyncedAtRef.current = ws.updatedAt;
    setCloudUpdateAvailable(null);
    setSyncConflict(null);
    syncConflictRef.current = null;
    setSyncError(null);
    setSyncStatus('synced');
  };

  const performCloudPush = async (opts?: {
    force?: boolean;
    label?: string;
    isCheckpoint?: boolean;
    silent?: boolean;
    overrideWorkspace?: ThymeLineWorkspace;
  }): Promise<{ message?: string; error?: string }> => {
    const passcode = settingsRef.current.syncPasscode.trim();
    if (!passcode) return { error: 'Configure your family sync passcode in Settings first.' };
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setSyncStatus('offline');
      return { error: 'Offline — changes stay saved locally and will sync when reconnected.' };
    }
    if (syncInFlightRef.current) return {};
    syncInFlightRef.current = true;
    setSyncStatus('syncing');
    setSyncError(null);

    const prevWs = workspaceRef.current;
    const targetWs = opts?.overrideWorkspace ?? workspaceRef.current;
    const pushedLocalUpdatedAt = targetWs.updatedAt;
    const label = opts?.label ?? lastChangeLabelRef.current;

    try {
      const res = await pushCloudWorkspace(passcode, targetWs, Boolean(opts?.force), {
        deviceId,
        deviceLabel,
        label,
        isCheckpoint: opts?.isCheckpoint,
      });

      if (res.conflict && res.remoteWorkspace) {
        const mergeRes = mergeWorkspacesThreeWay(
          lastSyncedWorkspaceRef.current,
          workspaceRef.current,
          res.remoteWorkspace
        );
        if (mergeRes.status === 'clean') {
          const retryRes = await pushCloudWorkspace(passcode, mergeRes.merged, false, {
            deviceId,
            deviceLabel,
            label: mergeRes.mergedNotes.join(' · ') || 'Auto-merged changes',
          });
          if (retryRes.ok && retryRes.syncVersion !== undefined && retryRes.updatedAt !== undefined) {
            const syncedAt = Math.min(retryRes.updatedAt, Date.now());
            const finalized: ThymeLineWorkspace = {
              ...mergeRes.merged,
              syncVersion: retryRes.syncVersion,
              updatedAt: syncedAt,
            };
            reconcileAlarmsAfterRemoteSync(prevWs, finalized);
            setWorkspace(finalized);
            recordCleanSync(finalized);
            lastChangeLabelRef.current = undefined;
            const noteText =
              mergeRes.mergedNotes.length > 0
                ? mergeRes.mergedNotes.join(' · ')
                : `Merged with Cloud v${res.remoteWorkspace.syncVersion}`;
            showToast(`${noteText} (now v${retryRes.syncVersion})`);
            return { message: `${noteText} (saved as v${retryRes.syncVersion}).` };
          }
        }
        setSyncConflict({
          remote: res.remoteWorkspace,
          conflicts: mergeRes.conflicts,
        });
        setSyncStatus('conflict');
        return {
          error: `Conflicting edits between this device and Cloud v${res.remoteWorkspace.syncVersion}. Choose how to resolve below.`,
        };
      }

      if (res.ok && res.syncVersion !== undefined && res.updatedAt !== undefined) {
        const syncedAt = Math.min(res.updatedAt, Date.now());
        const cleanSnapshot: ThymeLineWorkspace = {
          ...targetWs,
          syncVersion: res.syncVersion,
          updatedAt: syncedAt,
        };
        const editedMidFlight =
          !opts?.overrideWorkspace && workspaceRef.current.updatedAt !== pushedLocalUpdatedAt;
        if (editedMidFlight) {
          // Preserve newer local edits while updating syncVersion baseline
          setWorkspace((prev) => ({
            ...prev,
            syncVersion: res.syncVersion!,
            updatedAt: Math.max(prev.updatedAt, syncedAt + 1),
          }));
          lastSyncedWorkspaceRef.current = cleanSnapshot;
          try {
            localStorage.setItem(LAST_SYNCED_WORKSPACE_KEY, JSON.stringify(cleanSnapshot));
          } catch {
            // ignore storage errors
          }
          setLastSyncedAt(syncedAt);
          lastSyncedAtRef.current = syncedAt;
          setSyncStatus('pending');
        } else {
          setWorkspace(cleanSnapshot);
          recordCleanSync(cleanSnapshot);
          lastChangeLabelRef.current = undefined;
        }
        const msg = opts?.isCheckpoint
          ? `Saved checkpoint "${label || 'Manual Checkpoint'}" (v${res.syncVersion}).`
          : `Saved to cloud (v${res.syncVersion}).`;
        if (!opts?.silent) showToast(msg);
        return { message: msg };
      }

      setSyncStatus('error');
      return { error: 'Cloud save did not return a valid version.' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save to cloud.';
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setSyncStatus('offline');
      } else {
        setSyncStatus('error');
        setSyncError(msg);
      }
      return { error: msg };
    } finally {
      syncInFlightRef.current = false;
      flushPendingUrgentPush();
    }
  };

  const performCloudPull = async (
    silent: boolean
  ): Promise<{ message?: string; error?: string }> => {
    const passcode = settingsRef.current.syncPasscode.trim();
    if (!passcode) return { error: 'Configure your family sync passcode in Settings first.' };
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setSyncStatus('offline');
      return { error: 'Offline — showing your local cached workspace.' };
    }
    if (syncInFlightRef.current) return {};
    syncInFlightRef.current = true;
    if (!silent) setSyncStatus('syncing');

    try {
      const res = await pullCloudWorkspace(passcode);
      if (!res.exists || !res.workspace) {
        if (!silent) {
          setSyncStatus('idle');
          return { message: 'No cloud backup exists yet. Click "Push Now" to create one.' };
        }
        return {};
      }

      const remote = res.workspace;
      const local = workspaceRef.current;
      const remoteVer = res.syncVersion ?? remote.syncVersion ?? 0;
      const localDirty = local.updatedAt > lastSyncedAtRef.current && lastSyncedAtRef.current > 0;

      if (remoteVer > local.syncVersion) {
        const applyRemote = (target: ThymeLineWorkspace) => {
          reconcileAlarmsAfterRemoteSync(local, target);
          const nextActiveId = target.events.some((e) => e.id === local.activeEventId)
            ? local.activeEventId
            : target.activeEventId;
          const nextEv = target.events.find((e) => e.id === nextActiveId) ?? target.events[0];
          const stepStillExists = nextEv?.mealItems.some((it) =>
            it.steps.some((s) => s.id === selectedStepId)
          );
          const dishStillExists = nextEv?.mealItems.some((it) => it.name === selectedDish);
          setWorkspace((prev) => ({
            ...target,
            activeEventId: target.events.some((e) => e.id === prev.activeEventId)
              ? prev.activeEventId
              : target.activeEventId,
          }));
          recordCleanSync(target);
          if (!stepStillExists) setSelectedStepId(null);
          if (!dishStillExists) setSelectedDish(null);
        };

        if (!localDirty && settingsRef.current.autoSyncEnabled !== false) {
          applyRemote(remote);
          if (silent) {
            showToast(`Synced updates from cloud (v${remoteVer})`);
          }
          return { message: `Synced updates from cloud (v${remoteVer}).` };
        }

        if (!localDirty && !silent) {
          applyRemote(remote);
          return { message: `Checked in cloud updates (v${remoteVer}).` };
        }

        if (!localDirty && settingsRef.current.autoSyncEnabled === false) {
          setCloudUpdateAvailable(remote);
          sendBrowserNotification('ThymeLine: Newer cloud backup available', {
            body: `Cloud v${remoteVer} is newer than your local v${local.syncVersion}.`,
            tag: 'thymeline-cloud-update',
          });
          return {};
        }

        // Local is dirty AND remote advanced -> attempt smart 3-way merge
        const mergeRes = mergeWorkspacesThreeWay(lastSyncedWorkspaceRef.current, local, remote);
        if (mergeRes.status === 'clean') {
          const pushRes = await pushCloudWorkspace(passcode, mergeRes.merged, false, {
            deviceId,
            deviceLabel,
            label: mergeRes.mergedNotes.join(' · ') || 'Auto-merged changes',
          });
          if (pushRes.ok && pushRes.syncVersion !== undefined && pushRes.updatedAt !== undefined) {
            const syncedAt = Math.min(pushRes.updatedAt, Date.now());
            const finalized: ThymeLineWorkspace = {
              ...mergeRes.merged,
              syncVersion: pushRes.syncVersion,
              updatedAt: syncedAt,
            };
            reconcileAlarmsAfterRemoteSync(local, finalized);
            setWorkspace(finalized);
            recordCleanSync(finalized);
            const msg = `Auto-merged with Cloud v${remoteVer} (saved v${pushRes.syncVersion})`;
            showToast(msg);
            return { message: msg };
          }
        }

        setSyncConflict({ remote, conflicts: mergeRes.conflicts });
        setSyncStatus('conflict');
        if (silent) {
          sendBrowserNotification('ThymeLine: Sync conflict needs review', {
            body: `Cloud v${remoteVer} conflicts with local edits. Open Sync to choose.`,
            tag: 'thymeline-sync-conflict',
          });
        }
        return {
          error: `Conflicting edits between this device and Cloud v${remoteVer}. Choose how to resolve below.`,
        };
      }

      if (remoteVer === local.syncVersion) {
        if (!localDirty || (lastSyncedAtRef.current === 0 && local.updatedAt <= remote.updatedAt)) {
          recordCleanSync(remote);
        }
        return { message: `Already up to date (v${remoteVer}).` };
      }

      if (!silent) {
        return {
          message: `Local copy (v${local.syncVersion}) is newer than Cloud (v${remoteVer}). Push to update cloud.`,
        };
      }
      return {};
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to check in from cloud.';
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setSyncStatus('offline');
      } else if (!silent) {
        setSyncStatus('error');
        setSyncError(msg);
      }
      return { error: msg };
    } finally {
      syncInFlightRef.current = false;
      flushPendingUrgentPush();
    }
  };

  const activeEvent = useMemo(
    () => workspace.events.find((e) => e.id === workspace.activeEventId) ?? workspace.events[0],
    [workspace]
  );

  const appliances = useMemo(
    () => activeEvent.appliancesOverride ?? workspace.defaultAppliances,
    [activeEvent.appliancesOverride, workspace.defaultAppliances]
  );

  const steps = useMemo(() => flattenEventSteps(activeEvent), [activeEvent]);
  const mutedAlarms = useMemo(
    () => new Set(steps.filter((s) => Boolean(s.alarmMutedAt)).map((s) => s.id)),
    [steps]
  );
  const autoPreheatsEnabled = activeEvent.autoPreheatsEnabled !== false;
  const eventClockMode: EventClockMode =
    activeEvent.clockMode ?? (settings.useSimulatedClock ? 'planning' : 'execution');
  const useSimulatedClock = eventClockMode === 'planning';

  const targetDinnerMin = activeEvent.targetDinnerMin;
  const isAutoSim = useSimulatedClock && !activeEvent.simTimeOverridden;
  const rawNowMin = useSimulatedClock ? activeEvent.simulatedNowMin : realNowMin;

  // Persist workspace & settings to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(workspace));
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // ignore storage quota errors
    }
  }, [workspace, settings]);

  useEffect(() => {
    setBrowserNotificationsEnabled(settings.browserNotificationsEnabled !== false);
  }, [settings.browserNotificationsEnabled]);

  // Initial pull on load / passcode change / Auto-Sync re-enable
  useEffect(() => {
    if (!settings.syncPasscode.trim()) {
      setSyncStatus('idle');
      return;
    }
    void performCloudPull(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.syncPasscode, autoSyncEnabled]);

  const hasUrgentAlarmWatch = useMemo(
    () =>
      steps.some(
        (s) =>
          s.status === 'running' &&
          s.requiresTimer !== false &&
          !s.alarmMutedAt &&
          s.remainingSec <= 10
      ),
    [steps]
  );

  // Debounced auto-push (~3s after edits, or 0ms for urgent alarm/timer actions) when Auto-Sync is enabled
  useEffect(() => {
    const passcode = settings.syncPasscode.trim();
    if (!passcode || !autoSyncEnabled) {
      urgentPushRef.current = false;
      pendingUrgentPushRef.current = false;
      if (autoPushTimerRef.current !== null) {
        window.clearTimeout(autoPushTimerRef.current);
        autoPushTimerRef.current = null;
      }
      return;
    }
    if (!hasUnsyncedChanges || syncConflict) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setSyncStatus('offline');
      return;
    }

    const isUrgent = urgentPushRef.current;
    urgentPushRef.current = false;

    if (isUrgent && syncInFlightRef.current) {
      pendingUrgentPushRef.current = true;
      return;
    }

    if (syncStatus !== 'syncing') {
      setSyncStatus('pending');
    }
    if (autoPushTimerRef.current !== null) {
      window.clearTimeout(autoPushTimerRef.current);
    }
    autoPushTimerRef.current = window.setTimeout(
      () => {
        autoPushTimerRef.current = null;
        void performCloudPush({ silent: true });
      },
      isUrgent ? 0 : 3000
    );

    return () => {
      if (autoPushTimerRef.current !== null) {
        window.clearTimeout(autoPushTimerRef.current);
        autoPushTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace.updatedAt, settings.syncPasscode, autoSyncEnabled, hasUnsyncedChanges, syncConflict]);

  // Focus, visibility, online/offline, and adaptive meta poll (3s including background tabs while ringing/imminent, 30s visible-only otherwise)
  useEffect(() => {
    const passcode = settings.syncPasscode.trim();
    if (!passcode || !autoSyncEnabled) return;

    const handleVisibleOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void performCloudPull(true);
      }
    };
    const handleOnline = () => {
      if (workspaceRef.current.updatedAt > lastSyncedAtRef.current && !syncConflictRef.current) {
        void performCloudPush({ silent: true });
      } else {
        void performCloudPull(true);
      }
    };
    const handleOffline = () => setSyncStatus('offline');

    window.addEventListener('focus', handleVisibleOrFocus);
    document.addEventListener('visibilitychange', handleVisibleOrFocus);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const pollIntervalMs = hasUrgentAlarmWatch ? 3_000 : 30_000;
    const pollId = window.setInterval(async () => {
      if (!hasUrgentAlarmWatch && document.visibilityState !== 'visible') return;
      if (syncInFlightRef.current || syncConflictRef.current) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      try {
        const meta = await checkCloudVersion(passcode);
        if (meta.exists && meta.syncVersion > workspaceRef.current.syncVersion) {
          void performCloudPull(true);
        }
      } catch {
        // Ignore transient polling failures
      }
    }, pollIntervalMs);

    return () => {
      window.removeEventListener('focus', handleVisibleOrFocus);
      document.removeEventListener('visibilitychange', handleVisibleOrFocus);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.clearInterval(pollId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.syncPasscode, autoSyncEnabled, hasUrgentAlarmWatch]);

  // One-time preheat reconciliation per event when loaded/switched (upgrades older events seamlessly)
  useEffect(() => {
    const targetEventId = activeEvent.id;
    if (reconciledEventIdsRef.current.has(targetEventId)) return;
    reconciledEventIdsRef.current.add(targetEventId);
    setWorkspace((prev) => {
      const ev = prev.events.find((e) => e.id === targetEventId);
      if (!ev || ev.autoPreheatsEnabled === false) return prev;
      const apps = ev.appliancesOverride ?? prev.defaultAppliances;
      const res = reconcileAutoPreheats(ev, apps, {
        pullUpEarlyDependents: settingsRef.current.pullUpEarlyDependents !== false,
      });
      if (!res.changed) return prev;
      const now = Date.now();
      return {
        ...prev,
        updatedAt: now,
        events: prev.events.map((e) => (e.id === ev.id ? { ...res.event, updatedAt: now } : e)),
      };
    });
  }, [activeEvent.id]);

  // Helper to update the active event cleanly (optionally running auto-preheat reconciliation)
  const updateActiveEvent = (
    updater: (ev: MealEvent) => MealEvent,
    opts?: { reconcilePreheats?: boolean; forceResetSkips?: boolean }
  ) => {
    const now = Date.now();
    const pullUp = settingsRef.current.pullUpEarlyDependents !== false;
    setWorkspace((prev) => ({
      ...prev,
      updatedAt: now,
      events: prev.events.map((ev) => {
        if (ev.id !== activeEvent.id) return ev;
        const updatedEv = updater(ev);
        const reconciled = opts?.reconcilePreheats
          ? reconcileAutoPreheats(
              updatedEv,
              updatedEv.appliancesOverride ?? prev.defaultAppliances,
              {
                pullUpEarlyDependents: pullUp,
                forceResetSkips: opts.forceResetSkips,
              }
            ).event
          : updatedEv;
        return { ...reconciled, updatedAt: now };
      }),
    }));
  };

  // Helper to mutate steps across activeEvent.mealItems (optionally logging manual edits)
  const mutateEventSteps = (
    stepUpdater: (step: MealStep, item: MealItem) => MealStep,
    logSummary?: (item: MealItem) => string | null,
    opts?: { reconcilePreheats?: boolean }
  ) => {
    updateActiveEvent(
      (ev) => ({
        ...ev,
        mealItems: ev.mealItems.map((item) => {
          let itemChanged = false;
          const nextSteps = item.steps.map((s) => {
            const updated = stepUpdater(s, item);
            if (updated !== s) itemChanged = true;
            return updated;
          });
          if (!itemChanged) return item;
          const summary = logSummary ? logSummary(item) : null;
          const nextLog =
            summary && item.aiProcessedAt
              ? [
                  ...item.manualChangeLog,
                  {
                    id: `chg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                    timestamp: Date.now(),
                    field: 'step',
                    summary,
                  },
                ]
              : item.manualChangeLog;
          return {
            ...item,
            steps: nextSteps,
            manualChangeLog: nextLog,
            updatedAt: Date.now(),
          };
        }),
      }),
      opts
    );
  };

  useEffect(() => {
    try {
      localStorage.setItem('thymeline_kitchen_width_v1', String(kitchenWidth));
    } catch {
      // ignore storage quota errors
    }
  }, [kitchenWidth]);

  useEffect(() => {
    try {
      localStorage.setItem('thymeline_right_view_v1', rightView);
    } catch {
      // ignore storage quota errors
    }
  }, [rightView]);

  useEffect(() => {
    if (!showMoreMenu) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setShowMoreMenu(false);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    return () => window.removeEventListener('pointerdown', handlePointerDown);
  }, [showMoreMenu]);

  useEffect(() => {
    if (!isResizingSplit) return;
    const handlePointerMove = (e: PointerEvent) => {
      const container = workspaceSplitRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const raw = e.clientX - rect.left;
      const maxWidth = Math.max(360, Math.min(Math.floor(rect.width * 0.6), rect.width - 360));
      setKitchenWidth(Math.round(Math.max(360, Math.min(maxWidth, raw))));
    };
    const handlePointerUp = () => {
      setIsResizingSplit(false);
    };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [isResizingSplit]);

  // Wall-clock timer & alarm loop (stays accurate across background tab throttling and device sleep)
  useEffect(() => {
    const syncTick = (allowRepeatBell: boolean) => {
      setRealNowMin(getRealNowMin());
      const nowMs = Date.now();

      setWorkspace((prev) => {
        const ev = prev.events.find((e) => e.id === prev.activeEventId) ?? prev.events[0];
        if (!ev) return prev;

        let changed = false;
        const newlyFinishedOrWarned: MealStep[] = [];

        const nextItems = ev.mealItems.map((item) => {
          let itemChanged = false;
          const nextSteps = item.steps.map((s) => {
            if (s.status !== 'running' || s.requiresTimer === false) return s;
            const endAt =
              typeof s.timerEndAt === 'number' && s.timerEndAt > 0
                ? s.timerEndAt
                : nowMs + s.remainingSec * 1000;
            const nextSec = Math.round((endAt - nowMs) / 1000);

            if (
              settings.warningAt5Min &&
              s.remainingSec > 300 &&
              nextSec <= 300 &&
              nextSec > 0 &&
              !warned5MinRef.current.has(s.id)
            ) {
              warned5MinRef.current.add(s.id);
              if (settings.soundEnabled) soundManager.playWarningChime();
              if (settings.voiceEnabled) soundManager.speak(`5 minutes left for ${s.title}`);
              sendBrowserNotification(`5 minutes left: ${s.title}`, {
                body: s.dish ? `Dish: ${s.dish}` : undefined,
                tag: `warn5-${s.id}`,
              });
            }

            if (
              s.remainingSec > 0 &&
              nextSec <= 0 &&
              !s.alarmMutedAt &&
              !completedAlertedRef.current.has(s.id)
            ) {
              completedAlertedRef.current.add(s.id);
              if (settings.soundEnabled) soundManager.playAlarmBell();
              if (settings.voiceEnabled) soundManager.speak(`${s.title} timer is complete!`);
              sendBrowserNotification(`Timer complete: ${s.title}`, {
                body: s.dish ? `${s.dish} is ready!` : 'Check your kitchen timer!',
                tag: `done-${s.id}`,
                requireInteraction: true,
              });
            }

            const updated =
              nextSec !== s.remainingSec || endAt !== s.timerEndAt
                ? { ...s, remainingSec: nextSec, timerEndAt: endAt }
                : s;
            if (updated !== s) {
              changed = true;
              itemChanged = true;
            }
            newlyFinishedOrWarned.push(updated);
            return updated;
          });

          return itemChanged ? { ...item, steps: nextSteps } : item;
        });

        if (allowRepeatBell && alarmTickRef.current % 4 === 0 && settings.soundEnabled) {
          const hasRinging = newlyFinishedOrWarned.some(
            (s) =>
              s.status === 'running' &&
              s.requiresTimer !== false &&
              s.remainingSec <= 0 &&
              !s.alarmMutedAt
          );
          if (hasRinging) {
            soundManager.playAlarmBell();
          }
        }

        if (!changed) return prev;
        return {
          ...prev,
          events: prev.events.map((e) => (e.id === ev.id ? { ...e, mealItems: nextItems } : e)),
        };
      });
    };

    const interval = setInterval(() => {
      alarmTickRef.current += 1;
      syncTick(true);
    }, 1000);

    const handleWakeSync = () => {
      if (document.visibilityState === 'visible') {
        syncTick(false);
      }
    };

    window.addEventListener('focus', handleWakeSync);
    document.addEventListener('visibilitychange', handleWakeSync);

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', handleWakeSync);
      document.removeEventListener('visibilitychange', handleWakeSync);
    };
  }, [settings.soundEnabled, settings.voiceEnabled, settings.warningAt5Min]);

  const pushUndo = (label: string) => {
    lastChangeLabelRef.current = label;
    setUndoStack((prev) => [
      ...prev.slice(-14),
      {
        label,
        timestamp: Date.now(),
        steps: steps.map((s) => ({ ...s })),
        mealItems: activeEvent.mealItems.map((it) => ({
          ...it,
          steps: it.steps.map((s) => ({ ...s })),
          manualChangeLog: [...it.manualChangeLog],
        })),
        appliances: appliances.map((a) => ({ ...a })),
        targetDinnerMin,
      },
    ]);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    updateActiveEvent((ev) => ({
      ...ev,
      mealItems: last.mealItems,
      targetDinnerMin: last.targetDinnerMin,
      appliancesOverride: ev.appliancesOverride ? last.appliances : null,
    }));
    if (!activeEvent.appliancesOverride) {
      setWorkspace((prev) => ({ ...prev, defaultAppliances: last.appliances }));
    }
  };

  // Partition out steps moved to the dedicated Prep-Ahead workspace so they free Meal-Day capacity
  const mealDaySteps = useMemo(() => steps.filter((s) => !s.movedToPrepAhead), [steps]);
  const prepAheadSteps = useMemo(() => steps.filter((s) => Boolean(s.movedToPrepAhead)), [steps]);

  // Compute deterministic schedule for Meal-Day steps
  const pullUpEarlyDependents = settings.pullUpEarlyDependents !== false;
  const schedule = useMemo(
    () =>
      computeSchedule(
        mealDaySteps,
        appliances,
        targetDinnerMin,
        isAutoSim ? undefined : rawNowMin,
        {
          pullUpEarlyDependents,
        }
      ),
    [mealDaySteps, appliances, targetDinnerMin, isAutoSim, rawNowMin, pullUpEarlyDependents]
  );
  const nowMin = isAutoSim ? schedule.suggestedStartMin : rawNowMin;

  // Alert / announce when a pending step reaches its scheduled start time (in Execution Mode or custom Sim rehearsal)
  useEffect(() => {
    if (isAutoSim) return;
    const dueNow = schedule.steps.filter(
      (s) => s.status === 'pending' && nowMin >= s.startMin && !dueAlertedRef.current.has(s.id)
    );
    if (dueNow.length === 0) return;

    dueNow.forEach((s) => dueAlertedRef.current.add(s.id));
    const first = dueNow[0];
    if (settings.soundEnabled) soundManager.playStartChime();
    if (settings.voiceEnabled) {
      const msg =
        dueNow.length === 1
          ? `Time to start ${first.title}${first.dish ? ` for ${first.dish}` : ''}`
          : `Time to start ${first.title} and ${dueNow.length - 1} more step${dueNow.length > 2 ? 's' : ''}`;
      soundManager.speak(msg);
    }
    showToast(
      dueNow.length === 1
        ? `Time to start: ${first.title}`
        : `Time to start: ${first.title} (+${dueNow.length - 1} more)`
    );
    sendBrowserNotification(
      dueNow.length === 1
        ? `Time to start: ${first.title}`
        : `${dueNow.length} steps due to start`,
      {
        body:
          dueNow.length === 1
            ? first.dish
              ? `Dish: ${first.dish}`
              : undefined
            : dueNow.map((d) => d.title).join(', '),
        tag: 'thymeline-due-now',
      }
    );
  }, [
    schedule.steps,
    nowMin,
    isAutoSim,
    settings.soundEnabled,
    settings.voiceEnabled,
  ]);

  const applianceMap = useMemo(() => new Map(appliances.map((a) => [a.id, a])), [appliances]);

  // Event Management
  const handleCreateEventFromModal = (data: EventFormData) => {
    const now = Date.now();
    const newEv: MealEvent = {
      id: `event-${now}`,
      name: data.name,
      date: data.date,
      notes: data.notes,
      clockMode: 'planning',
      autoPreheatsEnabled: true,
      targetDinnerMin: data.targetDinnerMin,
      simulatedNowMin: Math.max(0, data.targetDinnerMin - 240),
      mealItems: [],
      appliancesOverride: null,
      updatedAt: now,
    };
    setWorkspace((prev) => ({
      ...prev,
      updatedAt: now,
      activeEventId: newEv.id,
      events: [...prev.events, newEv],
    }));
    setSelectedStepId(null);
    setSelectedDish(null);
    setScanNotice(null);
    setScanAiAdvice(null);
    showToast(`Created event "${newEv.name}"`);
  };

  const handleUpdateEventFromModal = (id: string, patch: EventFormData) => {
    const now = Date.now();
    setWorkspace((prev) => ({
      ...prev,
      updatedAt: now,
      events: prev.events.map((ev) =>
        ev.id === id
          ? {
              ...ev,
              name: patch.name,
              date: patch.date,
              notes: patch.notes,
              targetDinnerMin: patch.targetDinnerMin,
              updatedAt: now,
            }
          : ev
      ),
    }));
    showToast(`Updated "${patch.name}"`);
  };

  const handleDuplicateEventFromModal = (sourceId: string, options: DuplicateEventOptions) => {
    const source = workspace.events.find((e) => e.id === sourceId);
    if (!source) return;
    const now = Date.now();
    const rand = Math.random().toString(36).slice(2, 6);

    let clonedItems: MealItem[] = [];
    if (options.copyDishes) {
      const stepIdMap = new Map<string, string>();
      source.mealItems.forEach((it, iIdx) => {
        it.steps.forEach((s, sIdx) => {
          stepIdMap.set(s.id, `step-${now}-${rand}-${iIdx}-${sIdx}`);
        });
      });

      clonedItems = source.mealItems.map((it, iIdx) => ({
        ...it,
        id: `item-${now}-${rand}-${iIdx}`,
        dietaryTags: it.dietaryTags ? [...it.dietaryTags] : undefined,
        ingredients: it.ingredients ? [...it.ingredients] : undefined,
        finishConstraint: { ...it.finishConstraint },
        manualChangeLog: [],
        updatedAt: now,
        steps: it.steps.map((s) => ({
          ...s,
          id: stepIdMap.get(s.id)!,
          dependencies: s.dependencies.map((d) => stepIdMap.get(d)).filter((d): d is string => Boolean(d)),
          readyBeforeIds: s.readyBeforeIds.map((d) => stepIdMap.get(d)).filter((d): d is string => Boolean(d)),
          relativeDeps: s.relativeDeps
            ?.map((r) => {
              const mapped = stepIdMap.get(r.stepId);
              return mapped ? { ...r, stepId: mapped } : null;
            })
            .filter((r): r is NonNullable<typeof r> => Boolean(r)),
          status: 'pending',
          remainingSec: s.durationMin * 60,
          addedMin: 0,
          actualStartMin: undefined,
          actualEndMin: undefined,
          timerEndAt: undefined,
          timerSyncedAt: undefined,
          alarmMutedAt: undefined,
          skipAutoPreheat: undefined,
        })),
      }));
    }

    const newEv: MealEvent = {
      id: `event-${now}-${rand}`,
      name: options.name,
      date: options.date,
      notes: options.copyNotes ? options.notes : undefined,
      clockMode: 'planning',
      autoPreheatsEnabled: source.autoPreheatsEnabled ?? true,
      targetDinnerMin: options.targetDinnerMin,
      simulatedNowMin: source.simulatedNowMin,
      simTimeOverridden: false,
      mealItems: clonedItems,
      appliancesOverride:
        options.copyAppliances && source.appliancesOverride
          ? source.appliancesOverride.map((a) => ({
              ...a,
              supportedModes: a.supportedModes ? [...a.supportedModes] : undefined,
            }))
          : null,
      updatedAt: now,
    };

    setWorkspace((prev) => ({
      ...prev,
      updatedAt: now,
      activeEventId: newEv.id,
      events: [...prev.events, newEv],
    }));
    setSelectedStepId(null);
    setSelectedDish(null);
    setScanNotice(null);
    setScanAiAdvice(null);
    showToast(`Duplicated "${source.name}" → "${newEv.name}"`);
  };

  const handleDeleteEventById = (id: string) => {
    if (workspace.events.length <= 1) return;
    const target = workspace.events.find((e) => e.id === id);
    const remaining = workspace.events.filter((e) => e.id !== id);
    setWorkspace((prev) => ({
      ...prev,
      updatedAt: Date.now(),
      activeEventId: prev.activeEventId === id ? remaining[0].id : prev.activeEventId,
      events: remaining,
    }));
    if (activeEvent.id === id) {
      setSelectedStepId(null);
      setSelectedDish(null);
      setScanNotice(null);
      setScanAiAdvice(null);
    }
    showToast(`Deleted event "${target?.name ?? 'event'}"`);
  };

  const stopAlarmIfNoOtherRinging = (excludeStepId: string) => {
    const anotherRinging = steps.some(
      (s) =>
        s.id !== excludeStepId &&
        s.status === 'running' &&
        s.requiresTimer !== false &&
        s.remainingSec <= 0 &&
        !s.alarmMutedAt
    );
    if (!anotherRinging) {
      soundManager.stopAlarm();
    }
  };

  const setActiveEventClockMode = (mode: EventClockMode, silentToast = false) => {
    if (eventClockMode === mode) return;
    urgentPushRef.current = true;
    lastChangeLabelRef.current =
      mode === 'execution' ? 'Switch to Execution Mode' : 'Switch to Planning Mode';
    updateActiveEvent((ev) => ({ ...ev, clockMode: mode }));
    setSettings((s) => ({ ...s, useSimulatedClock: mode === 'planning' }));
    if (!silentToast) {
      showToast(
        mode === 'execution'
          ? 'Switched to Execution Mode (live clock · synced)'
          : 'Switched to Planning Mode (simulated clock · synced)'
      );
    }
  };

  const muteAlarmStep = (stepId: string) => {
    closeStepNotifications(stepId);
    stopAlarmIfNoOtherRinging(stepId);
    completedAlertedRef.current.add(stepId);
    urgentPushRef.current = true;
    lastChangeLabelRef.current = 'Silence alarm';
    const mutedAt = Date.now();
    mutateEventSteps((s) =>
      s.id === stepId ? { ...s, alarmMutedAt: mutedAt } : s
    );
  };

  const handleToggleAutoPreheats = () => {
    const nextEnabled = !autoPreheatsEnabled;
    pushUndo(nextEnabled ? 'Enable auto-preheats' : 'Disable auto-preheats');
    updateActiveEvent(
      (ev) => ({ ...ev, autoPreheatsEnabled: nextEnabled }),
      { reconcilePreheats: true, forceResetSkips: nextEnabled }
    );
    showToast(
      nextEnabled
        ? 'Auto-Preheats enabled — syncing preheat steps'
        : 'Auto-Preheats disabled — removed pending auto-preheats'
    );
  };

  // Step actions
  const startStep = (id: string) => {
    soundManager.unlock();
    pushUndo('Start timer');
    setTimersExpanded(true);
    const nowMs = Date.now();
    closeStepNotifications(id);
    stopAlarmIfNoOtherRinging(id);
    urgentPushRef.current = true;
    mutateEventSteps((s) => {
      if (s.id !== id) return s;
      const remSec = s.remainingSec > 0 ? s.remainingSec : s.durationMin * 60;
      completedAlertedRef.current.delete(id);
      if (remSec > 300) warned5MinRef.current.delete(id);
      return {
        ...s,
        status: 'running',
        actualStartMin: s.actualStartMin ?? nowMin,
        remainingSec: remSec,
        timerEndAt: s.requiresTimer === false ? undefined : nowMs + remSec * 1000,
        alarmMutedAt: undefined,
      };
    });
  };

  const pauseStep = (id: string) => {
    const nowMs = Date.now();
    closeStepNotifications(id);
    stopAlarmIfNoOtherRinging(id);
    urgentPushRef.current = true;
    lastChangeLabelRef.current = 'Pause timer';
    mutateEventSteps((s) => {
      if (s.id !== id) return s;
      return {
        ...s,
        status: 'paused',
        remainingSec: getLiveRemainingSec(s, nowMs),
        timerEndAt: undefined,
        alarmMutedAt: undefined,
      };
    });
  };

  const extendStep = (id: string, extraMin: number) => {
    soundManager.unlock();
    pushUndo(`Extend +${extraMin}m`);
    const nowMs = Date.now();
    closeStepNotifications(id);
    stopAlarmIfNoOtherRinging(id);
    urgentPushRef.current = true;
    mutateEventSteps((s) => {
      if (s.id !== id) return s;
      const curSec = getLiveRemainingSec(s, nowMs);
      const nextRemSec = Math.max(0, curSec) + extraMin * 60;
      completedAlertedRef.current.delete(id);
      if (nextRemSec > 300) warned5MinRef.current.delete(id);
      return {
        ...s,
        addedMin: (s.addedMin || 0) + extraMin,
        remainingSec: nextRemSec,
        timerEndAt:
          s.status === 'running' && s.requiresTimer !== false
            ? nowMs + nextRemSec * 1000
            : undefined,
        alarmMutedAt: undefined,
      };
    });
  };

  const completeStep = (id: string) => {
    pushUndo('Complete step');
    completedAlertedRef.current.delete(id);
    warned5MinRef.current.delete(id);
    closeStepNotifications(id);
    stopAlarmIfNoOtherRinging(id);
    urgentPushRef.current = true;
    mutateEventSteps((s) =>
      s.id === id
        ? {
            ...s,
            status: 'done',
            actualStartMin: s.actualStartMin ?? Math.max(0, nowMin - s.durationMin),
            actualEndMin: nowMin,
            remainingSec: 0,
            timerEndAt: undefined,
            alarmMutedAt: undefined,
          }
        : s
    );
  };

  const reopenStep = (id: string) => {
    pushUndo('Reopen step');
    completedAlertedRef.current.delete(id);
    warned5MinRef.current.delete(id);
    closeStepNotifications(id);
    urgentPushRef.current = true;
    mutateEventSteps((s) =>
      s.id === id
        ? {
            ...s,
            status: 'pending',
            actualStartMin: undefined,
            actualEndMin: undefined,
            remainingSec: s.durationMin * 60,
            timerEndAt: undefined,
            alarmMutedAt: undefined,
            addedMin: 0,
          }
        : s
    );
  };

  const reopenAndExtendStep = (id: string, extraMin: number) => {
    soundManager.unlock();
    pushUndo(`Needs +${extraMin}m more`);
    const nowMs = Date.now();
    completedAlertedRef.current.delete(id);
    if (extraMin * 60 > 300) warned5MinRef.current.delete(id);
    closeStepNotifications(id);
    stopAlarmIfNoOtherRinging(id);
    urgentPushRef.current = true;
    mutateEventSteps((s) =>
      s.id === id
        ? {
            ...s,
            status: 'running',
            actualStartMin: s.actualStartMin ?? Math.max(0, nowMin - s.durationMin),
            actualEndMin: undefined,
            remainingSec: extraMin * 60,
            timerEndAt: s.requiresTimer === false ? undefined : nowMs + extraMin * 60 * 1000,
            alarmMutedAt: undefined,
            addedMin: (s.addedMin || 0) + extraMin,
          }
        : s
    );
    showToast(`Added +${extraMin}m timer`);
  };

  const handleSaveStep = (saved: MealStep) => {
    const orig = editingStep?.step;
    pushUndo(orig ? 'Edit step' : 'Add step');
    const savedWithMeta: MealStep =
      !orig && saved.stepKind === 'preheat' && saved.autoGeneratedPreheat === undefined
        ? { ...saved, autoGeneratedPreheat: false }
        : saved;
    if (
      orig &&
      (savedWithMeta.durationMin !== orig.durationMin ||
        savedWithMeta.actualStartMin !== orig.actualStartMin ||
        savedWithMeta.remainingSec !== orig.remainingSec ||
        savedWithMeta.timerEndAt !== orig.timerEndAt ||
        savedWithMeta.requiresTimer !== orig.requiresTimer) &&
      savedWithMeta.remainingSec > 0
    ) {
      completedAlertedRef.current.delete(savedWithMeta.id);
      if (savedWithMeta.remainingSec > 300) warned5MinRef.current.delete(savedWithMeta.id);
      savedWithMeta.alarmMutedAt = undefined;
    }
    updateActiveEvent(
      (ev) => {
        // Check if step already exists in any MealItem
        const ownerItem = ev.mealItems.find((it) => it.steps.some((s) => s.id === savedWithMeta.id));
        if (ownerItem) {
          return {
            ...ev,
            mealItems: ev.mealItems.map((it) => {
              if (it.id !== ownerItem.id) return it;
              const nextSteps = it.steps.map((s) => {
                if (s.id !== savedWithMeta.id) return s;
                const manualPreheat =
                  savedWithMeta.stepKind === 'preheat' && savedWithMeta.durationMin !== s.durationMin
                    ? true
                    : s.preheatDurationManual;
                let nextStep: MealStep = savedWithMeta;
                if (orig && (s.status === 'running' || s.status === 'paused')) {
                  const userEditedTimer =
                    savedWithMeta.durationMin !== orig.durationMin ||
                    savedWithMeta.actualStartMin !== orig.actualStartMin ||
                    savedWithMeta.remainingSec !== orig.remainingSec ||
                    savedWithMeta.timerEndAt !== orig.timerEndAt ||
                    savedWithMeta.requiresTimer !== orig.requiresTimer;
                  if (!userEditedTimer) {
                    nextStep = {
                      ...savedWithMeta,
                      status: s.status,
                      remainingSec: s.remainingSec,
                      timerEndAt: s.timerEndAt,
                      timerSyncedAt: s.timerSyncedAt,
                      alarmMutedAt: s.alarmMutedAt,
                      actualStartMin: s.actualStartMin,
                    };
                  }
                }
                return manualPreheat !== undefined
                  ? { ...nextStep, preheatDurationManual: manualPreheat }
                  : nextStep;
              });
              const nextLog = it.aiProcessedAt
                ? [
                    ...it.manualChangeLog,
                    {
                      id: `chg-${Date.now()}`,
                      timestamp: Date.now(),
                      field: 'step:edited',
                      summary: `Edited "${savedWithMeta.title}" (${savedWithMeta.durationMin}m${
                        savedWithMeta.temperature ? ` @ ${savedWithMeta.temperature}°F` : ''
                      })`,
                    },
                  ]
                : it.manualChangeLog;
              return { ...it, steps: nextSteps, manualChangeLog: nextLog, updatedAt: Date.now() };
            }),
          };
        }

        // Otherwise attach to matching dish name or parentItemId, or create a new MealItem
        const targetItem =
          ev.mealItems.find((it) => it.id === editingStep?.parentItemId) ??
          ev.mealItems.find((it) => it.name.toLowerCase() === savedWithMeta.dish.toLowerCase());

        if (targetItem) {
          return {
            ...ev,
            mealItems: ev.mealItems.map((it) => {
              if (it.id !== targetItem.id) return it;
              const nextLog = it.aiProcessedAt
                ? [
                    ...it.manualChangeLog,
                    {
                      id: `chg-${Date.now()}`,
                      timestamp: Date.now(),
                      field: 'step:added',
                      summary: `Added step "${savedWithMeta.title}" (${savedWithMeta.durationMin}m)`,
                    },
                  ]
                : it.manualChangeLog;
              return {
                ...it,
                steps: [...it.steps, { ...savedWithMeta, dish: it.name }],
                manualChangeLog: nextLog,
                updatedAt: Date.now(),
              };
            }),
          };
        }

        const newItems = stepsToMealItems([savedWithMeta]);
        return {
          ...ev,
          mealItems: [...ev.mealItems, ...newItems],
        };
      },
      { reconcilePreheats: true }
    );
    setEditingStep(null);
  };

  const handleDeleteStep = (id: string) => {
    pushUndo('Delete step');
    closeStepNotifications(id);
    stopAlarmIfNoOtherRinging(id);
    updateActiveEvent(
      (ev) => {
        const deletedStep = ev.mealItems
          .flatMap((it) => it.steps)
          .find((s) => s.id === id);
        const deletedIsPreheat = deletedStep?.stepKind === 'preheat';

        return {
          ...ev,
          mealItems: ev.mealItems
            .map((it) => {
              const hadStep = it.steps.some((s) => s.id === id);
              const removedStep = it.steps.find((s) => s.id === id);
              const nextSteps = it.steps
                .filter((s) => s.id !== id)
                .map((s) => {
                  const dependedOnDeleted = s.dependencies.includes(id);
                  return {
                    ...s,
                    ...(deletedIsPreheat && dependedOnDeleted && s.stepKind !== 'preheat'
                      ? { skipAutoPreheat: true }
                      : {}),
                    dependencies: s.dependencies.filter((d) => d !== id),
                    readyBeforeIds: s.readyBeforeIds.filter((d) => d !== id),
                    relativeDeps: s.relativeDeps?.filter((r) => r.stepId !== id),
                  };
                });
              const nextLog =
                hadStep && it.aiProcessedAt && removedStep
                  ? [
                      ...it.manualChangeLog,
                      {
                        id: `chg-${Date.now()}`,
                        timestamp: Date.now(),
                        field: 'step:deleted',
                        summary: `Deleted step "${removedStep.title}"`,
                      },
                    ]
                  : it.manualChangeLog;
              return { ...it, steps: nextSteps, manualChangeLog: nextLog };
            })
            .filter(
              (it) =>
                !isSystemPreheatItem(it)
                  ? it.steps.length > 0 || it.rawNotes || it.convertedNotes
                  : it.steps.length > 0
            ),
        };
      },
      { reconcilePreheats: true }
    );
    setEditingStep(null);
    if (selectedStepId === id) setSelectedStepId(null);
  };

  const handleDuplicateStep = (orig: MealStep) => {
    pushUndo('Duplicate step');
    const copy: MealStep = {
      ...orig,
      id: `step-${Date.now()}`,
      title: `${orig.title} (Copy)`,
      status: 'pending',
      remainingSec: orig.durationMin * 60,
      addedMin: 0,
      actualStartMin: undefined,
      actualEndMin: undefined,
      timerEndAt: undefined,
      timerSyncedAt: undefined,
      alarmMutedAt: undefined,
      skipAutoPreheat: undefined,
      ...(orig.stepKind === 'preheat' ? { autoGeneratedPreheat: false } : {}),
    };
    updateActiveEvent(
      (ev) => ({
        ...ev,
        mealItems: ev.mealItems.map((it) =>
          it.steps.some((s) => s.id === orig.id)
            ? {
                ...it,
                steps: [...it.steps, copy],
                manualChangeLog: it.aiProcessedAt
                  ? [
                      ...it.manualChangeLog,
                      {
                        id: `chg-${Date.now()}`,
                        timestamp: Date.now(),
                        field: 'step:duplicated',
                        summary: `Duplicated step "${orig.title}"`,
                      },
                    ]
                  : it.manualChangeLog,
              }
            : it
        ),
      }),
      { reconcilePreheats: true }
    );
    setEditingStep(null);
  };

  const commitInlineTimeEdit = (
    step: ScheduledStep,
    field: 'start' | 'end',
    value: string
  ) => {
    const parsedMin = timeInputToMin(value);
    const dur = Math.max(1, step.durationMin + (step.addedMin || 0));

    if (step.status === 'running' || step.status === 'paused') {
      if (field === 'start' && parsedMin === step.startMin) return;
      if (field === 'end' && parsedMin === step.endMin) return;
      const nowExactMin = useSimulatedClock ? nowMin : getRealNowExactMin();
      const nowMs = Date.now();
      pushUndo(`Set "${step.title}" ${field} time`);
      urgentPushRef.current = true;

      if (field === 'start') {
        const nextRemSec = computeRemainingSecFromStart(parsedMin, dur, nowExactMin);
        if (nextRemSec > 0) {
          completedAlertedRef.current.delete(step.id);
          closeStepNotifications(step.id);
          stopAlarmIfNoOtherRinging(step.id);
          if (nextRemSec > 300) warned5MinRef.current.delete(step.id);
        }
        mutateEventSteps((s) => {
          if (s.id !== step.id) return s;
          if (s.requiresTimer === false) {
            return {
              ...s,
              actualStartMin: parsedMin,
              pinnedStartMin: undefined,
            };
          }
          return {
            ...s,
            actualStartMin: parsedMin,
            pinnedStartMin: undefined,
            remainingSec: nextRemSec,
            timerEndAt: s.status === 'running' ? nowMs + nextRemSec * 1000 : undefined,
            ...(nextRemSec > 0 ? { alarmMutedAt: undefined } : {}),
          };
        });
        const projEnd =
          step.requiresTimer === false
            ? Math.max(parsedMin + dur, nowMin + 1)
            : Math.max(parsedMin + 1, nowMin + Math.max(1, Math.ceil(nextRemSec / 60)));
        showToast(
          `Updated "${step.title}" to ${formatTimeMin(parsedMin)}–${formatTimeMin(projEnd)}`
        );
        return;
      }

      const startM = step.actualStartMin ?? nowMin;
      if (step.requiresTimer === false) {
        mutateEventSteps((s) =>
          s.id === step.id
            ? {
                ...s,
                durationMin: Math.max(1, parsedMin - startM),
                addedMin: 0,
              }
            : s
        );
      } else {
        const nextRemSec = Math.max(0, Math.round((parsedMin - nowExactMin) * 60));
        if (nextRemSec > 0) {
          completedAlertedRef.current.delete(step.id);
          closeStepNotifications(step.id);
          stopAlarmIfNoOtherRinging(step.id);
          if (nextRemSec > 300) warned5MinRef.current.delete(step.id);
        }
        mutateEventSteps((s) =>
          s.id === step.id
            ? {
                ...s,
                remainingSec: nextRemSec,
                timerEndAt: s.status === 'running' ? nowMs + nextRemSec * 1000 : undefined,
                ...(nextRemSec > 0 ? { alarmMutedAt: undefined } : {}),
              }
            : s
        );
      }
      showToast(`Updated "${step.title}" projected finish to ${formatTimeMin(parsedMin)}`);
      return;
    }

    const nextStartMin =
      field === 'start' ? parsedMin : Math.max(0, parsedMin - dur);
    if (nextStartMin === step.startMin && step.pinnedStartMin !== undefined) return;
    pushUndo(`Set "${step.title}" ${field} time`);
    mutateEventSteps(
      (s) => {
        if (s.id !== step.id) return s;
        if (s.status === 'done') {
          return {
            ...s,
            actualStartMin: nextStartMin,
            actualEndMin: nextStartMin + dur,
          };
        }
        return {
          ...s,
          pinnedStartMin: nextStartMin,
        };
      },
      undefined,
      { reconcilePreheats: step.status === 'pending' }
    );
    showToast(
      `Updated "${step.title}" to ${formatTimeMin(nextStartMin)}–${formatTimeMin(nextStartMin + dur)}`
    );
  };

  const handleUnpinStep = (stepId: string) => {
    pushUndo('Unpin step');
    mutateEventSteps(
      (s) => (s.id === stepId ? { ...s, pinnedStartMin: undefined } : s),
      undefined,
      { reconcilePreheats: true }
    );
    showToast('Unpinned step — returned to auto-schedule');
  };

  const toLibraryStepApplianceId = (applianceId: string): string => {
    if (!applianceId || applianceId.startsWith('category:')) return applianceId;
    const app = appliances.find((a) => a.id === applianceId);
    if (!app?.category) return applianceId;
    const categoryCount = appliances.filter((a) => a.category === app.category).length;
    if (app.category === 'Oven' || categoryCount > 1) {
      return `category:${app.category}`;
    }
    return applianceId;
  };

  const promptScheduleReviewForDish = (dishName: string, addedSteps: MealStep[]) => {
    const unassignedCount = addedSteps.filter((s) => !s.applianceId).length;
    if (unassignedCount > 0) {
      setScanNotice(
        `Added "${dishName}" (${unassignedCount} step${unassignedCount === 1 ? '' : 's'} need a cooking location). Want Gemini to assign appliances and optimize the timeline?`
      );
      setScanAiAdvice(null);
    } else if (activeEvent.mealItems.length > 0) {
      setScanNotice(
        `Added "${dishName}" to ${activeEvent.name}. Want Gemini to check for oven/prep conflicts or timing improvements?`
      );
      setScanAiAdvice(null);
    }
  };

  const handleAssignAppliance = (stepId: string, applianceId: string) => {
    const appLabel = applianceId.startsWith('category:')
      ? `Any ${applianceId.slice(9)}`
      : applianceMap.get(applianceId)?.name ?? 'Needs Location';
    pushUndo(`Assign step to ${appLabel}`);
    updateActiveEvent(
      (ev) => ({
        ...ev,
        mealItems: ev.mealItems.map((it) => ({
          ...it,
          steps: it.steps.map((s) => (s.id === stepId ? { ...s, applianceId } : s)),
        })),
      }),
      { reconcilePreheats: true }
    );
    showToast(`Assigned to ${appLabel}`);
  };

  const handleApplyScheduleUpdates = (
    updates: ScheduleAdjustmentProposal[],
    newPreheats: NewPreheatStepProposal[] = []
  ) => {
    if (updates.length === 0 && newPreheats.length === 0) return;
    const updateMap = new Map(updates.map((u) => [u.stepId, u]));
    const totalCount = updates.length + newPreheats.length;
    pushUndo(`Apply ${totalCount} Gemini schedule adjustment${totalCount === 1 ? '' : 's'}`);
    updateActiveEvent(
      (ev) => {
        const existingIds = new Set(ev.mealItems.flatMap((it) => it.steps.map((s) => s.id)));
        const appMapLocal = new Map(
          (ev.appliancesOverride ?? workspace.defaultAppliances).map((a) => [a.id, a])
        );
        const extraPreheatSteps: MealStep[] = newPreheats
          .filter((p) => !existingIds.has(p.id))
          .map((p) => {
            const app = appMapLocal.get(p.applianceId);
            const dur = Math.max(5, Math.round(p.durationMin));
            return {
              id: p.id,
              title: p.title,
              dish: PREHEAT_ITEM_NAME,
              stepKind: 'preheat',
              autoGeneratedPreheat: false,
              durationMin: dur,
              applianceId: p.applianceId,
              applianceMode: p.applianceMode,
              modePreference: p.applianceMode ? 'preferred' : undefined,
              slotsRequired: app?.capacity ?? 1,
              temperature: p.temperature,
              dependencies: [],
              readyBeforeIds: [],
              mustFinishByDinner: false,
              requiresTimer: true,
              notes: p.reason,
              status: 'pending',
              remainingSec: dur * 60,
              addedMin: 0,
            };
          });

        const extraDepsForStep = new Map<string, string[]>();
        for (const p of newPreheats) {
          for (const depTargetId of p.dependentStepIds) {
            const list = extraDepsForStep.get(depTargetId) ?? [];
            if (!list.includes(p.id)) list.push(p.id);
            extraDepsForStep.set(depTargetId, list);
          }
        }

        const nextItems = ev.mealItems.map((it) => ({
          ...it,
          steps: it.steps.map((s) => {
            const u = updateMap.get(s.id);
            const addedDeps = extraDepsForStep.get(s.id) ?? [];
            if (!u && addedDeps.length === 0) return s;
            const baseDeps = u?.dependencies ?? s.dependencies;
            const mergedDeps = Array.from(new Set([...baseDeps, ...addedDeps]));
            return {
              ...s,
              ...(u?.applianceId !== undefined ? { applianceId: u.applianceId } : {}),
              ...(u?.applianceMode !== undefined
                ? { applianceMode: u.applianceMode || undefined }
                : {}),
              ...(u?.modePreference !== undefined ? { modePreference: u.modePreference } : {}),
              ...(u?.slotsRequired !== undefined
                ? { slotsRequired: Math.max(1, Math.round(u.slotsRequired)) }
                : {}),
              ...(u?.pinnedStartMin !== undefined
                ? { pinnedStartMin: u.pinnedStartMin === null ? undefined : u.pinnedStartMin }
                : {}),
              ...(u?.durationMin !== undefined
                ? { durationMin: Math.max(1, Math.round(u.durationMin)) }
                : {}),
              ...(u?.temperature !== undefined
                ? { temperature: u.temperature === null ? undefined : u.temperature }
                : {}),
              dependencies: mergedDeps,
            };
          }),
        }));

        if (extraPreheatSteps.length > 0) {
          const preheatItemId = `preheats-${ev.id}`;
          const existingItem = nextItems.find((it) => isSystemPreheatItem(it));
          if (existingItem) {
            return {
              ...ev,
              mealItems: nextItems.map((it) =>
                it.id === existingItem.id
                  ? { ...it, steps: [...it.steps, ...extraPreheatSteps], updatedAt: Date.now() }
                  : it
              ),
            };
          }
          const now = Date.now();
          return {
            ...ev,
            mealItems: [
              ...nextItems,
              {
                id: preheatItemId,
                name: PREHEAT_ITEM_NAME,
                course: 'Prep / Other',
                rawNotes: 'Standalone appliance preheat tasks & alerts.',
                convertedNotes: 'Standalone appliance preheat tasks & alerts.',
                finishConstraint: { mode: 'after_target' },
                steps: extraPreheatSteps,
                manualChangeLog: [],
                updatedAt: now,
              },
            ],
          };
        }

        return { ...ev, mealItems: nextItems };
      },
      { reconcilePreheats: true }
    );
    setScanNotice(null);
    setScanAiAdvice(null);
    showToast(`Applied ${totalCount} Gemini schedule update${totalCount === 1 ? '' : 's'}`);
  };

  // Meal Item (Dish) Actions
  const handleSaveMealItem = (saved: MealItem) => {
    const shouldReturnToLibrary = editingMealItem?.returnTo === 'library';

    if (editingMealItem?.target === 'library') {
      const libId = editingMealItem.item?.id ?? `lib-${Date.now()}`;
      const isUpdate = Boolean(editingMealItem.item);
      const filteredLibSteps = saved.steps.filter(
        (s) => !(s.stepKind === 'preheat' && s.autoGeneratedPreheat)
      );
      const libCopy: MealItem = {
        ...saved,
        id: libId,
        libraryItemId: libId,
        steps: filteredLibSteps.map((s) => ({
          ...s,
          applianceId: toLibraryStepApplianceId(s.applianceId),
          alarmMutedAt: undefined,
          skipAutoPreheat: undefined,
        })),
        manualChangeLog: [],
        updatedAt: Date.now(),
      };
      setWorkspace((prev) => {
        const exists = prev.mealLibrary.some((l) => l.id === libId);
        return {
          ...prev,
          updatedAt: Date.now(),
          mealLibrary: exists
            ? prev.mealLibrary.map((l) => (l.id === libId ? libCopy : l))
            : [...prev.mealLibrary, libCopy],
        };
      });
      setEditingMealItem(null);
      if (shouldReturnToLibrary) setShowLibraryModal(true);
      showToast(
        isUpdate
          ? `Updated "${saved.name}" in Meal Library`
          : `Saved "${saved.name}" to Meal Library`
      );
      return;
    }

    const origStepsById = new Map((editingMealItem?.item?.steps ?? []).map((s) => [s.id, s]));
    const isUpdate = Boolean(editingMealItem?.item);
    pushUndo(isUpdate ? 'Update dish' : 'Add dish');
    updateActiveEvent(
      (ev) => {
        const existingItem = ev.mealItems.find((it) => it.id === saved.id);
        const mergedSaved: MealItem = existingItem
          ? {
              ...saved,
              steps: saved.steps.map((ns) => {
                const liveS = existingItem.steps.find((s) => s.id === ns.id);
                const origStep = origStepsById.get(ns.id);
                if (
                  liveS &&
                  origStep &&
                  (liveS.status === 'running' || liveS.status === 'paused') &&
                  ns.durationMin === origStep.durationMin &&
                  ns.actualStartMin === origStep.actualStartMin &&
                  ns.remainingSec === origStep.remainingSec &&
                  ns.timerEndAt === origStep.timerEndAt &&
                  ns.requiresTimer === origStep.requiresTimer &&
                  ns.status === origStep.status
                ) {
                  return {
                    ...ns,
                    status: liveS.status,
                    remainingSec: liveS.remainingSec,
                    timerEndAt: liveS.timerEndAt,
                    timerSyncedAt: liveS.timerSyncedAt,
                    alarmMutedAt: liveS.alarmMutedAt,
                    actualStartMin: liveS.actualStartMin,
                    actualEndMin: liveS.actualEndMin,
                    addedMin: liveS.addedMin,
                  };
                }
                return ns;
              }),
            }
          : saved;
        return {
          ...ev,
          mealItems: existingItem
            ? ev.mealItems.map((it) => (it.id === saved.id ? mergedSaved : it))
            : [...ev.mealItems, mergedSaved],
        };
      },
      { reconcilePreheats: true }
    );
    setEditingMealItem(null);
    if (!isUpdate) {
      promptScheduleReviewForDish(saved.name, saved.steps);
    }
    showToast(isUpdate ? `Saved "${saved.name}"` : `Added "${saved.name}" to ${activeEvent.name}`);
  };

  const handleDeleteMealItem = (itemId: string) => {
    const shouldReturnToLibrary = editingMealItem?.returnTo === 'library';
    const deletedName = editingMealItem?.item?.name ?? 'dish';

    if (editingMealItem?.target === 'library') {
      setWorkspace((prev) => ({
        ...prev,
        updatedAt: Date.now(),
        mealLibrary: prev.mealLibrary.filter((l) => l.id !== itemId),
      }));
      setEditingMealItem(null);
      if (shouldReturnToLibrary) setShowLibraryModal(true);
      showToast(`Removed "${deletedName}" from Meal Library`);
      return;
    }

    pushUndo('Delete dish');
    updateActiveEvent(
      (ev) => ({
        ...ev,
        mealItems: ev.mealItems.filter((it) => it.id !== itemId),
      }),
      { reconcilePreheats: true }
    );
    setEditingMealItem(null);
    setSelectedDish(null);
    showToast(`Removed "${deletedName}"`);
  };

  const handleSaveToLibrary = (item: MealItem) => {
    if (isSystemPreheatItem(item)) return;
    const libId = item.libraryItemId ?? `lib-${Date.now()}`;
    const filteredSteps = item.steps.filter(
      (s) => !(s.stepKind === 'preheat' && s.autoGeneratedPreheat)
    );
    const libCopy: MealItem = {
      ...item,
      id: libId,
      libraryItemId: libId,
      actualWeight: undefined,
      steps: filteredSteps.map((s) => ({
        ...s,
        applianceId: toLibraryStepApplianceId(s.applianceId),
        alarmMutedAt: undefined,
        skipAutoPreheat: undefined,
      })),
      manualChangeLog: [],
      updatedAt: Date.now(),
    };
    setWorkspace((prev) => {
      const exists = prev.mealLibrary.some((l) => l.id === libId);
      return {
        ...prev,
        updatedAt: Date.now(),
        mealLibrary: exists
          ? prev.mealLibrary.map((l) => (l.id === libId ? libCopy : l))
          : [...prev.mealLibrary, libCopy],
      };
    });
    showToast(`Saved "${item.name}" to Meal Library`);
  };

  const handleImportFromLibrary = (libItem: MealItem) => {
    pushUndo(`Import "${libItem.name}" from Library`);
    const cloned = cloneItemForEvent(libItem);
    updateActiveEvent(
      (ev) => ({
        ...ev,
        mealItems: [...ev.mealItems, cloned],
      }),
      { reconcilePreheats: true }
    );
    promptScheduleReviewForDish(libItem.name, cloned.steps);
    showToast(`Added "${libItem.name}" to ${activeEvent.name}`);
  };

  const handleResetDemo = () => {
    pushUndo('Reset sample menu');
    soundManager.stopAlarm();
    const demoItems = stepsToMealItems(DEFAULT_STEPS);
    const now = Date.now();
    const pullUp = settingsRef.current.pullUpEarlyDependents !== false;
    setWorkspace((prev) => ({
      ...prev,
      updatedAt: now,
      defaultAppliances: DEFAULT_APPLIANCES,
      events: prev.events.map((ev) => {
        if (ev.id !== activeEvent.id) return ev;
        const resetEv: MealEvent = {
          ...ev,
          clockMode: 'planning',
          autoPreheatsEnabled: true,
          targetDinnerMin: 17 * 60,
          simulatedNowMin: 12 * 60 + 30,
          mealItems: demoItems,
          appliancesOverride: null,
          updatedAt: now,
        };
        return {
          ...reconcileAutoPreheats(resetEv, DEFAULT_APPLIANCES, { pullUpEarlyDependents: pullUp })
            .event,
          updatedAt: now,
        };
      }),
    }));
  };

  const handleClearAllSteps = () => {
    if (activeEvent.mealItems.length === 0) return;
    pushUndo('Clear all dishes');
    soundManager.stopAlarm();
    for (const s of steps) closeStepNotifications(s.id);
    updateActiveEvent((ev) => ({ ...ev, mealItems: [] }));
    setSelectedStepId(null);
    setSelectedDish(null);
  };

  const handleReorderAppliances = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx) return;
    pushUndo('Reorder appliances');
    const reordered = [...appliances];
    const [moved] = reordered.splice(fromIdx, 1);
    if (!moved) return;
    reordered.splice(toIdx, 0, moved);

    if (activeEvent.appliancesOverride) {
      updateActiveEvent((ev) => ({ ...ev, appliancesOverride: reordered }));
    } else {
      setWorkspace((prev) => ({ ...prev, updatedAt: Date.now(), defaultAppliances: reordered }));
    }
  };

  const handleMoveStep = (stepId: string, newStartMin: number) => {
    pushUndo('Move step on timeline');
    mutateEventSteps(
      (s) => (s.id === stepId ? { ...s, pinnedStartMin: newStartMin } : s),
      (item) => {
        const target = item.steps.find((s) => s.id === stepId);
        return target
          ? `Moved "${target.title}" to ${formatTimeMin(newStartMin)}`
          : null;
      },
      { reconcilePreheats: true }
    );
  };

  const handleScanManualChanges = () => {
    const modifiedItems = activeEvent.mealItems.filter((it) => it.manualChangeLog.length > 0);
    setScanAiAdvice(null);
    if (modifiedItems.length === 0) {
      setScanNotice('All dishes & timeline steps are synced. No pending manual edits.');
    } else {
      setScanNotice(
        `Timeline synced! ${modifiedItems.length} dish(es) have manual edits since AI processing: ${modifiedItems
          .map((m) => m.name)
          .join(', ')}.`
      );
    }
  };

  const handleAiReEvaluate = async () => {
    if (!settings.geminiApiKey.trim()) {
      setShowGeminiModal(true);
      return;
    }
    setScanAiLoading(true);
    try {
      const advice = await reEvaluateEventWithGemini(
        settings.geminiApiKey,
        activeEvent.mealItems,
        appliances,
        targetDinnerMin,
        activeEvent.notes
      );
      setScanAiAdvice(advice);
      sendBrowserNotification('Gemini scan complete', {
        body: advice.slice(0, 140),
        tag: 'thymeline-gemini-scan',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to run AI re-evaluation.';
      setScanNotice(msg);
      sendBrowserNotification('Gemini scan failed', {
        body: msg,
        tag: 'thymeline-gemini-error',
      });
    } finally {
      setScanAiLoading(false);
    }
  };

  // Deterministic dish color map keyed by dish name
  const dishColorMap = useMemo(() => {
    const map = new Map<string, string>();
    activeEvent.mealItems.forEach((item, idx) => {
      map.set(item.name, getDishColor(item, idx));
    });
    return map;
  }, [activeEvent.mealItems]);

  const incompletePrepAheadSteps = useMemo(
    () =>
      prepAheadSteps
        .filter((s) => s.status !== 'done')
        .sort(
          (a, b) =>
            (b.prepAheadDaysBefore ?? 1) - (a.prepAheadDaysBefore ?? 1) ||
            a.dish.localeCompare(b.dish) ||
            a.title.localeCompare(b.title)
        ),
    [prepAheadSteps]
  );

  const prepAheadCandidates = useMemo(
    () =>
      mealDaySteps
        .filter((s) => isPrepAheadCandidate(s))
        .sort(
          (a, b) =>
            (b.prepAheadDaysBefore ?? 1) - (a.prepAheadDaysBefore ?? 1) ||
            a.dish.localeCompare(b.dish) ||
            a.title.localeCompare(b.title)
        ),
    [mealDaySteps]
  );

  const moveStepToPrepAhead = (stepId: string, defaultDays = 1) => {
    const target = steps.find((s) => s.id === stepId);
    if (!target) return;
    pushUndo(`Move "${target.title}" to Prep-Ahead`);
    mutateEventSteps(
      (s) =>
        s.id === stepId
          ? {
              ...s,
              movedToPrepAhead: true,
              canPrepEarly: true,
              prepAheadDaysBefore: s.prepAheadDaysBefore ?? defaultDays,
            }
          : s,
      undefined,
      { reconcilePreheats: true }
    );
    showToast(`Moved "${target.title}" to Prep-Ahead`);
  };

  const moveStepToMealDay = (stepId: string) => {
    const target = steps.find((s) => s.id === stepId);
    if (!target) return;
    pushUndo(`Move "${target.title}" to Meal Day`);
    mutateEventSteps(
      (s) => (s.id === stepId ? { ...s, movedToPrepAhead: false } : s),
      undefined,
      { reconcilePreheats: true }
    );
    showToast(`Moved "${target.title}" back to Meal-Day schedule`);
  };

  const moveAllCandidatesToPrepAhead = () => {
    if (prepAheadCandidates.length === 0) return;
    const ids = new Set(prepAheadCandidates.map((c) => c.id));
    pushUndo(`Move ${ids.size} steps to Prep-Ahead`);
    mutateEventSteps(
      (s) =>
        ids.has(s.id)
          ? {
              ...s,
              movedToPrepAhead: true,
              canPrepEarly: true,
              prepAheadDaysBefore: s.prepAheadDaysBefore ?? 1,
            }
          : s,
      undefined,
      { reconcilePreheats: true }
    );
    showToast(`Moved ${ids.size} step${ids.size === 1 ? '' : 's'} to Prep-Ahead`);
  };

  const updateStepDaysBefore = (stepId: string, days: number) => {
    mutateEventSteps((s) =>
      s.id === stepId ? { ...s, prepAheadDaysBefore: days, canPrepEarly: true } : s
    );
  };

  const handleSuggestPrepAhead = async () => {
    setPrepSuggestLoading(true);
    try {
      let suggestions = detectLocalPrepAheadCandidates(steps);
      if (settings.geminiApiKey.trim()) {
        try {
          const aiSuggestions = await suggestPrepAheadWithGemini(
            settings.geminiApiKey,
            activeEvent.mealItems,
            steps,
            activeEvent.notes
          );
          if (aiSuggestions.length > 0) {
            suggestions = aiSuggestions;
          }
        } catch {
          // Graceful fallback to offline culinary heuristics
        }
      }
      if (suggestions.length === 0) {
        showToast('No additional prep-ahead candidates found');
        return;
      }
      const byId = new Map(suggestions.map((sg) => [sg.stepId, sg]));
      pushUndo('Suggest prep-ahead steps');
      mutateEventSteps((s) => {
        const sg = byId.get(s.id);
        if (!sg) return s;
        return {
          ...s,
          canPrepEarly: true,
          prepAheadDaysBefore: s.prepAheadDaysBefore ?? sg.suggestedDaysBefore,
          preservationNotes: s.preservationNotes?.trim() || sg.preservationNotes,
        };
      });
      showToast(
        `Flagged ${suggestions.length} prep-ahead candidate${suggestions.length === 1 ? '' : 's'}`
      );
    } finally {
      setPrepSuggestLoading(false);
    }
  };

  // Partition steps for Active Timers (Meal-Day + Prep-Ahead), Vertical Timeline, and Completed
  const activeSteps = useMemo(() => {
    const activeScheduled = schedule.steps.filter(
      (s) => s.status === 'running' || s.status === 'paused'
    );
    const activePrep: ScheduledStep[] = prepAheadSteps
      .filter((s) => s.status === 'running' || s.status === 'paused')
      .map((s) => ({
        ...s,
        resolvedApplianceId: s.applianceId,
        startMin: 0,
        endMin: s.durationMin,
        laneRow: 0,
        slackMin: 0,
        isCritical: false,
        effectivePrereqs: [],
        effectiveDependents: [],
        isDelayed: false,
        delayMin: 0,
      }));
    return [...activeScheduled, ...activePrep].sort((a, b) => a.remainingSec - b.remainingSec);
  }, [schedule.steps, prepAheadSteps]);

  const hasRingingTimer = useMemo(
    () =>
      activeSteps.some(
        (s) =>
          s.requiresTimer !== false &&
          s.status === 'running' &&
          s.remainingSec <= 0 &&
          !mutedAlarms.has(s.id)
      ),
    [activeSteps, mutedAlarms]
  );

  const timelineSteps = useMemo(
    () =>
      schedule.steps
        .filter((s) => s.status !== 'done' && (!selectedDish || s.dish === selectedDish))
        .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin),
    [schedule.steps, selectedDish]
  );

  const doneSteps = useMemo(
    () =>
      schedule.steps
        .filter((s) => s.status === 'done' && (!selectedDish || s.dish === selectedDish))
        .sort((a, b) => (b.actualEndMin ?? b.endMin) - (a.actualEndMin ?? a.endMin)),
    [schedule.steps, selectedDish]
  );

  const orderedMealItems = useMemo(() => {
    const startByDish = new Map<string, number>();
    for (const s of schedule.steps) {
      const cur = startByDish.get(s.dish);
      if (cur === undefined || s.startMin < cur) startByDish.set(s.dish, s.startMin);
    }
    return [...activeEvent.mealItems].sort(
      (a, b) =>
        (startByDish.get(a.name) ?? targetDinnerMin) -
          (startByDish.get(b.name) ?? targetDinnerMin) ||
        a.name.localeCompare(b.name)
    );
  }, [activeEvent.mealItems, schedule.steps, targetDinnerMin]);

  const visibleMealItems = useMemo(
    () => orderedMealItems.filter((it) => !isSystemPreheatItem(it)),
    [orderedMealItems]
  );

  const groceryList = useMemo(
    () => buildGroceryList(visibleMealItems, activeEvent.groceryState),
    [visibleMealItems, activeEvent.groceryState]
  );

  const groceryNeedCount = useMemo(() => {
    const gs = activeEvent.groceryState;
    const statuses = gs?.statuses ?? {};
    let need = 0;
    for (const key of getActiveGroceryKeys(groceryList, gs)) {
      if ((statuses[key] ?? 'need') === 'need') need += 1;
    }
    for (const m of gs?.manualItems ?? []) {
      if (m.status === 'need') need += 1;
    }
    return need;
  }, [groceryList, activeEvent.groceryState]);

  const setGroceryItemStatus = (key: string, status: GroceryItemStatus) => {
    pushUndo('Update grocery item status');
    updateActiveEvent((ev) => {
      const prev = ev.groceryState ?? { statuses: {}, extras: {}, manualItems: [] };
      const nextStatuses = { ...prev.statuses };
      const nextOnHand = prev.onHand ? { ...prev.onHand } : undefined;
      if (status === 'need') {
        delete nextStatuses[key];
      } else {
        nextStatuses[key] = status;
        if (status === 'have' && nextOnHand && nextOnHand[key]) {
          delete nextOnHand[key];
        }
      }
      return {
        ...ev,
        groceryState: { ...prev, statuses: nextStatuses, onHand: nextOnHand },
        updatedAt: Date.now(),
      };
    });
  };

  const setGroceryItemExtra = (key: string, extra: GroceryExtraAdjustment | null) => {
    pushUndo(extra ? 'Add extra grocery quantity' : 'Clear extra grocery quantity');
    updateActiveEvent((ev) => {
      const prev = ev.groceryState ?? { statuses: {}, extras: {}, manualItems: [] };
      const nextExtras = { ...prev.extras };
      if (!extra || !extra.amountText.trim()) {
        delete nextExtras[key];
      } else {
        nextExtras[key] = {
          amountText: extra.amountText.trim(),
          note: extra.note?.trim() || undefined,
        };
      }
      return {
        ...ev,
        groceryState: { ...prev, extras: nextExtras },
        updatedAt: Date.now(),
      };
    });
  };

  const setGroceryItemOnHand = (
    key: string,
    amountText: string | null,
    autoMarkHave = false
  ) => {
    pushUndo(amountText ? 'Set partial on-hand amount' : 'Clear partial on-hand amount');
    updateActiveEvent((ev) => {
      const prev = ev.groceryState ?? { statuses: {}, extras: {}, manualItems: [] };
      const nextOnHand = { ...(prev.onHand ?? {}) };
      const nextStatuses = { ...prev.statuses };
      if (!amountText || !amountText.trim()) {
        delete nextOnHand[key];
      } else if (autoMarkHave) {
        delete nextOnHand[key];
        nextStatuses[key] = 'have';
      } else {
        nextOnHand[key] = amountText.trim();
        if (nextStatuses[key] === 'have') {
          delete nextStatuses[key];
        }
      }
      return {
        ...ev,
        groceryState: { ...prev, statuses: nextStatuses, onHand: nextOnHand },
        updatedAt: Date.now(),
      };
    });
  };

  const addManualGroceryItem = (name: string, quantity?: string, note?: string) => {
    pushUndo(`Add grocery item "${name}"`);
    const newItem = {
      id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim(),
      quantity: quantity?.trim() || undefined,
      note: note?.trim() || undefined,
      status: 'need' as const,
    };
    updateActiveEvent((ev) => {
      const prev = ev.groceryState ?? { statuses: {}, extras: {}, manualItems: [] };
      return {
        ...ev,
        groceryState: { ...prev, manualItems: [...prev.manualItems, newItem] },
        updatedAt: Date.now(),
      };
    });
    showToast(`Added "${newItem.name}" to grocery list`);
  };

  const setManualGroceryItemStatus = (id: string, status: GroceryItemStatus) => {
    pushUndo('Update manual grocery item');
    updateActiveEvent((ev) => {
      const prev = ev.groceryState ?? { statuses: {}, extras: {}, manualItems: [] };
      return {
        ...ev,
        groceryState: {
          ...prev,
          manualItems: prev.manualItems.map((m) =>
            m.id === id
              ? { ...m, status, ...(status === 'have' ? { onHand: undefined } : {}) }
              : m
          ),
        },
        updatedAt: Date.now(),
      };
    });
  };

  const setManualGroceryItemOnHand = (
    id: string,
    amountText: string | null,
    autoMarkHave = false
  ) => {
    pushUndo(amountText ? 'Set manual item on-hand amount' : 'Clear manual item on-hand amount');
    updateActiveEvent((ev) => {
      const prev = ev.groceryState ?? { statuses: {}, extras: {}, manualItems: [] };
      return {
        ...ev,
        groceryState: {
          ...prev,
          manualItems: prev.manualItems.map((m) => {
            if (m.id !== id) return m;
            if (!amountText || !amountText.trim()) {
              return { ...m, onHand: undefined };
            }
            if (autoMarkHave) {
              return { ...m, onHand: undefined, status: 'have' };
            }
            return { ...m, onHand: amountText.trim(), status: m.status === 'have' ? 'need' : m.status };
          }),
        },
        updatedAt: Date.now(),
      };
    });
  };

  const deleteManualGroceryItem = (id: string) => {
    pushUndo('Remove manual grocery item');
    updateActiveEvent((ev) => {
      const prev = ev.groceryState ?? { statuses: {}, extras: {}, manualItems: [] };
      return {
        ...ev,
        groceryState: {
          ...prev,
          manualItems: prev.manualItems.filter((m) => m.id !== id),
        },
        updatedAt: Date.now(),
      };
    });
  };

  const handleSmartConsolidateGrocery = async () => {
    if (!settings.geminiApiKey.trim()) {
      showToast('Add a Gemini API key in Settings to use Smart Consolidate');
      setShowSettingsModal(true);
      return;
    }
    setGroceryConsolidating(true);
    try {
      const items = await consolidateGroceryListWithGemini(
        settings.geminiApiKey,
        visibleMealItems,
        activeEvent.notes
      );
      if (items.length === 0) {
        showToast('Gemini found no ingredients to consolidate');
        return;
      }
      pushUndo('Smart consolidate grocery list');
      const sourceHash = groceryList.sourceHash;
      updateActiveEvent((ev) => {
        const prev = ev.groceryState ?? { statuses: {}, extras: {}, manualItems: [] };
        return {
          ...ev,
          groceryState: {
            ...prev,
            smartSnapshot: {
              items,
              generatedAt: Date.now(),
              sourceHash,
            },
          },
          updatedAt: Date.now(),
        };
      });
      showToast(`Smart-consolidated ${items.length} grocery items`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Smart Consolidate failed');
    } finally {
      setGroceryConsolidating(false);
    }
  };

  const clearSmartGrocerySnapshot = () => {
    pushUndo('Revert to live grocery list');
    updateActiveEvent((ev) => {
      const prev = ev.groceryState ?? { statuses: {}, extras: {}, manualItems: [] };
      return {
        ...ev,
        groceryState: { ...prev, smartSnapshot: undefined },
        updatedAt: Date.now(),
      };
    });
    showToast('Reverted to live offline grocery list');
  };

  const delta = schedule.dinnerDeltaMin;
  const totalManualEdits = activeEvent.mealItems.reduce(
    (sum, it) => sum + it.manualChangeLog.length,
    0
  );

  return (
    <div className="app-shell">
      {isCompanionMode ? (
        <MobileCompanionView
          events={workspace.events}
          activeEvent={activeEvent}
          mealItems={visibleMealItems}
          appliances={appliances}
          scheduledSteps={schedule.steps}
          activeSteps={activeSteps}
          prepAheadSteps={prepAheadSteps}
          incompletePrepAheadSteps={incompletePrepAheadSteps}
          dishColorMap={dishColorMap}
          mutedAlarms={mutedAlarms}
          nowMin={nowMin}
          clockMode={eventClockMode}
          isAutoSim={isAutoSim}
          targetDinnerMin={targetDinnerMin}
          dinnerDeltaMin={delta}
          soundEnabled={settings.soundEnabled}
          hasUnsyncedChanges={hasUnsyncedChanges}
          hasRemoteUpdate={Boolean(cloudUpdateAvailable)}
          syncStatus={syncStatus}
          hasApiKey={Boolean(settings.geminiApiKey.trim())}
          groceryList={groceryList}
          groceryNeedCount={groceryNeedCount}
          groceryConsolidating={groceryConsolidating}
          activeTab={companionTab}
          onChangeTab={setCompanionTab}
          onSelectEvent={(id) => {
            setWorkspace((prev) => ({ ...prev, activeEventId: id }));
            setSelectedStepId(null);
            setSelectedDish(null);
          }}
          onChangeClockMode={setActiveEventClockMode}
          onOpenSync={() => setShowSyncModal(true)}
          onOpenSettings={() => setShowSettingsModal(true)}
          onOpenEvents={() => setEventModalMode('list')}
          onSwitchToFullView={() => setCompanionOverride('full')}
          onToggleSound={() => setSettings((s) => ({ ...s, soundEnabled: !s.soundEnabled }))}
          onEditDish={(item) => setEditingMealItem({ item, target: 'event' })}
          onNotify={showToast}
          onSetGroceryStatus={setGroceryItemStatus}
          onSetGroceryExtra={setGroceryItemExtra}
          onSetGroceryOnHand={setGroceryItemOnHand}
          onAddManualGrocery={addManualGroceryItem}
          onSetManualGroceryStatus={setManualGroceryItemStatus}
          onSetManualGroceryOnHand={setManualGroceryItemOnHand}
          onDeleteManualGrocery={deleteManualGroceryItem}
          onSmartConsolidateGrocery={handleSmartConsolidateGrocery}
          onClearSmartGrocerySnapshot={clearSmartGrocerySnapshot}
          onStartStep={startStep}
          onPauseStep={pauseStep}
          onCompleteStep={completeStep}
          onReopenStep={reopenStep}
          onExtendStep={extendStep}
          onMuteAlarm={muteAlarmStep}
          onMoveToMealDay={moveStepToMealDay}
        />
      ) : (
        <>
      {/* Top Command Bar */}
      <header className="top-bar">
        <div className="brand-group">
          <div className="brand-mark">
            <Utensils size={18} />
          </div>
          <div>
            <h1 className="brand-title">ThymeLine</h1>
            <div className="brand-subtitle">
              Family Meal Scheduler · Start by{' '}
              <strong className="mono">{formatTimeMin(schedule.earliestStartMin)}</strong>
            </div>
          </div>
        </div>

        {/* Multi-Event Selector */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            background: 'var(--bg-canvas)',
            border: '1px solid var(--border-light)',
            borderRadius: 'var(--radius-sm)',
            padding: '3px 6px',
          }}
        >
          <Calendar size={14} color="var(--accent-sage)" />
          <select
            aria-label="Select Event"
            value={activeEvent.id}
            onChange={(e) => {
              setWorkspace((prev) => ({ ...prev, activeEventId: e.target.value }));
              setSelectedStepId(null);
              setSelectedDish(null);
              setScanNotice(null);
              setScanAiAdvice(null);
            }}
            style={{
              border: 'none',
              background: 'transparent',
              fontWeight: 600,
              fontSize: '0.8rem',
              color: 'var(--ink-primary)',
              outline: 'none',
            }}
          >
            {workspace.events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn-icon event-notes-btn"
            style={{ padding: 4 }}
            title={
              activeEvent.notes?.trim()
                ? 'View/Edit Event Notes (notes set)'
                : 'Add Event Notes'
            }
            aria-label="Event Notes"
            onClick={() => setEventModalMode('edit-active')}
          >
            <StickyNote
              size={13}
              color={activeEvent.notes?.trim() ? 'var(--accent-brass)' : undefined}
            />
            {activeEvent.notes?.trim() && (
              <span className="event-notes-dot" aria-label="Event has notes" />
            )}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            style={{ padding: '2px 7px', fontSize: '0.74rem', fontWeight: 600 }}
            title="Browse, create, edit notes, duplicate, or delete meal events"
            onClick={() => setEventModalMode('list')}
          >
            Events
          </button>
        </div>

        {/* Serve Target & Projected Status */}
        <div className="dinner-cluster">
          <label className="dinner-field">
            <span>Target Serve</span>
            <input
              type="time"
              value={minToTimeInput(targetDinnerMin)}
              onChange={(e) => {
                pushUndo('Change serve time');
                const nextMin = timeInputToMin(e.target.value);
                updateActiveEvent((ev) => ({ ...ev, targetDinnerMin: nextMin }), {
                  reconcilePreheats: true,
                });
              }}
            />
          </label>
          <span
            className={`status-badge ${delta > 0 ? 'behind' : delta < 0 ? 'ahead' : 'on-time'}`}
          >
            {delta > 0
              ? `Projected ${formatTimeMin(schedule.projectedDinnerMin)} (+${delta}m late)`
              : delta < 0
              ? `Projected ${formatTimeMin(schedule.projectedDinnerMin)} (${Math.abs(delta)}m early)`
              : `On Time (${formatTimeMin(schedule.projectedDinnerMin)})`}
          </span>
        </div>

        {/* Clock & Actions */}
        <div className="toolbar-actions">
          <div className="clock-sim-bar">
            <div
              role="group"
              aria-label="Schedule mode"
              style={{
                display: 'inline-flex',
                borderRadius: 8,
                border: '1px solid var(--border-strong)',
                overflow: 'hidden',
                background: 'var(--bg-canvas)',
              }}
            >
              <button
                type="button"
                className={`btn ${useSimulatedClock ? 'btn-primary' : 'btn-ghost'}`}
                style={{
                  padding: '4px 9px',
                  fontSize: '0.74rem',
                  borderRadius: 0,
                  border: 'none',
                }}
                onClick={() => setActiveEventClockMode('planning')}
                title="Planning Mode (synced): plan ahead without being limited by the current time of day"
              >
                Planning
              </button>
              <button
                type="button"
                className={`btn ${!useSimulatedClock ? 'btn-primary' : 'btn-ghost'}`}
                style={{
                  padding: '4px 9px',
                  fontSize: '0.74rem',
                  borderRadius: 0,
                  border: 'none',
                }}
                onClick={() => setActiveEventClockMode('execution')}
                title="Execution Mode (Day-Of, synced): track live real-world time, timers, and alarms"
              >
                <Clock size={12} />
                {!useSimulatedClock ? `Execution · ${formatTimeMin(nowMin)}` : 'Execution'}
              </button>
            </div>
            {useSimulatedClock && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                <span
                  style={{ fontSize: '0.7rem', color: 'var(--ink-muted)', fontWeight: 600 }}
                  title={
                    isAutoSim
                      ? 'Automatically matches suggested start time for your chosen dishes'
                      : 'Custom simulated start time'
                  }
                >
                  Sim:
                </span>
                <input
                  type="time"
                  aria-label="Simulated current time"
                  value={minToTimeInput(nowMin)}
                  onChange={(e) => {
                    const nextMin = timeInputToMin(e.target.value);
                    updateActiveEvent((ev) => ({
                      ...ev,
                      simulatedNowMin: nextMin,
                      simTimeOverridden: true,
                    }));
                  }}
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: '0.76rem',
                    fontWeight: 600,
                    padding: '3px 6px',
                    borderRadius: 6,
                    border: '1px solid var(--border-strong)',
                    background: 'var(--bg-surface)',
                    color: 'var(--ink-primary)',
                  }}
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '4px 7px', fontSize: '0.72rem' }}
                  onClick={() =>
                    updateActiveEvent((ev) => ({
                      ...ev,
                      simulatedNowMin: nowMin - 15,
                      simTimeOverridden: true,
                    }))
                  }
                >
                  -15m
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '4px 7px', fontSize: '0.72rem' }}
                  onClick={() =>
                    updateActiveEvent((ev) => ({
                      ...ev,
                      simulatedNowMin: nowMin + 15,
                      simTimeOverridden: true,
                    }))
                  }
                >
                  +15m
                </button>
                {activeEvent.simTimeOverridden && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ padding: '4px 6px', fontSize: '0.7rem' }}
                    title={`Reset Sim time to suggested start (${formatTimeMin(schedule.suggestedStartMin)})`}
                    onClick={() =>
                      updateActiveEvent((ev) => ({
                        ...ev,
                        simTimeOverridden: false,
                        simulatedNowMin: schedule.suggestedStartMin,
                      }))
                    }
                  >
                    Auto
                  </button>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            className={`btn-icon ${settings.soundEnabled ? 'active' : ''}`}
            onClick={() => {
              soundManager.unlock();
              setSettings((s) => ({ ...s, soundEnabled: !s.soundEnabled }));
            }}
            title={settings.soundEnabled ? 'Alarms On (click to mute)' : 'Alarms Muted (click to unmute)'}
          >
            {settings.soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
          </button>

          {undoStack.length > 0 && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleUndo}
              title={`Undo: ${undoStack[undoStack.length - 1].label}`}
            >
              <Undo2 size={14} /> Undo
            </button>
          )}

          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setShowLibraryModal(true)}
            title="Browse & import saved dishes"
          >
            <BookOpen size={14} /> Library
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setShowPrintPlanModal(true)}
            title="View, copy, pop out, or print a clean text plan (chronological or per-dish)"
          >
            <FileText size={14} /> Plan Sheet
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setShowApplianceModal(true)}
          >
            <SlidersHorizontal size={14} /> Appliances
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setShowGeminiModal(true)}
          >
            <Sparkles size={14} color="var(--accent-sage)" /> Gemini
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            style={
              syncStatus === 'conflict' || syncStatus === 'error'
                ? {
                    borderColor: 'var(--status-crimson)',
                    background: 'var(--status-crimson-soft)',
                  }
                : hasUnsyncedChanges || syncStatus === 'pending'
                ? {
                    borderColor: 'var(--status-amber)',
                    background: 'var(--status-amber-soft)',
                  }
                : undefined
            }
            onClick={() => setShowSyncModal(true)}
            title={
              syncStatus === 'conflict'
                ? 'Sync conflict — click to review and resolve'
                : syncStatus === 'error'
                ? `Sync error: ${syncError || 'click to inspect'}`
                : syncStatus === 'syncing'
                ? 'Syncing with cloud...'
                : syncStatus === 'offline'
                ? 'Offline — changes are saved locally'
                : syncStatus === 'pending' || hasUnsyncedChanges
                ? autoSyncEnabled && settings.syncPasscode.trim()
                  ? 'Changes queued for Auto-Sync — click for details & version history'
                  : 'Unsynced local changes — click to save to cloud backup'
                : 'Cloud Sync & Version History (in sync)'
            }
          >
            {syncStatus === 'syncing' ? (
              <RefreshCw size={14} className="spin-icon" />
            ) : syncStatus === 'offline' ? (
              <CloudOff size={14} />
            ) : (
              <Cloud size={14} />
            )}{' '}
            Sync
            {(syncStatus === 'conflict' ||
              syncStatus === 'error' ||
              syncStatus === 'pending' ||
              hasUnsyncedChanges) && (
              <span
                className="sync-dirty-dot"
                style={
                  syncStatus === 'conflict' || syncStatus === 'error'
                    ? {
                        background: 'var(--status-crimson)',
                        boxShadow: '0 0 0 2px rgba(185, 28, 28, 0.22)',
                      }
                    : undefined
                }
                aria-label={
                  syncStatus === 'conflict'
                    ? 'Sync conflict'
                    : syncStatus === 'error'
                    ? 'Sync error'
                    : 'Unsynced changes'
                }
              />
            )}
          </button>

          {isPhoneViewport && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setCompanionOverride('companion')}
              title="Switch to Mobile Companion Mode"
            >
              <Smartphone size={14} /> Companion
            </button>
          )}

          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setShowSettingsModal(true)}
            title="API Key, Sync Passcode, Audio/Voice Tests & Clock Settings"
          >
            <Settings size={14} /> Settings
          </button>

          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setEditingMealItem({ item: null, target: 'event' })}
          >
            <Plus size={15} /> Add Dish
          </button>
        </div>
      </header>

      {/* Cycle / Dependency Warning Banner */}
      {schedule.cycleError && (
        <div className="alert-banner">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertCircle size={16} /> {schedule.cycleError}
          </span>
          <button type="button" className="btn btn-secondary" onClick={handleUndo}>
            Undo Last Change
          </button>
        </div>
      )}

      {/* Main Split Workspace */}
      <main
        ref={workspaceSplitRef}
        className="workspace-split"
        style={{ '--kitchen-width': `${kitchenWidth}px` } as React.CSSProperties}
      >
        {/* Left: Collapsible Active Timers + Chronological Vertical Timeline */}
        <aside className="kitchen-panel">
          <div className="panel-header">
            <span className="panel-title">
              <Clock size={15} /> Timeline
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <button
                type="button"
                className={`btn btn-ghost auto-preheat-toggle ${autoPreheatsEnabled ? 'is-active' : ''}`}
                style={{ fontSize: '0.73rem', padding: '3px 7px' }}
                aria-pressed={autoPreheatsEnabled}
                onClick={handleToggleAutoPreheats}
                title={
                  autoPreheatsEnabled
                    ? 'Auto-Preheats is ON — preheat steps stay synced automatically. Click to turn off.'
                    : 'Auto-Preheats is OFF — click to re-enable and regenerate preheat steps.'
                }
              >
                <Flame size={12} /> Auto-Preheats
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                style={{
                  fontSize: '0.73rem',
                  padding: '3px 7px',
                  color: totalManualEdits > 0 ? 'var(--accent-brass)' : undefined,
                }}
                onClick={handleScanManualChanges}
                title="Scan for manual dish edits and sync timeline"
              >
                <RefreshCw size={12} /> Scan{totalManualEdits > 0 ? ` (${totalManualEdits})` : ''}
              </button>
              <div className="overflow-menu-wrap" ref={moreMenuRef}>
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ padding: '4px 6px' }}
                  aria-label="More timeline actions"
                  aria-expanded={showMoreMenu}
                  title="More actions"
                  onClick={() => setShowMoreMenu((v) => !v)}
                >
                  <MoreHorizontal size={15} />
                </button>
                {showMoreMenu && (
                  <div className="overflow-menu-popover" role="menu">
                    <button
                      type="button"
                      className="overflow-menu-item"
                      role="menuitem"
                      onClick={() => {
                        setShowMoreMenu(false);
                        handleResetDemo();
                      }}
                    >
                      <RotateCcw size={13} /> Load Sample Menu
                    </button>
                    {activeEvent.mealItems.length > 0 && (
                      <button
                        type="button"
                        className="overflow-menu-item danger"
                        role="menuitem"
                        onClick={() => {
                          setShowMoreMenu(false);
                          handleClearAllSteps();
                        }}
                      >
                        <Trash2 size={13} /> Clear All Dishes
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Pinned Collapsible & Scrollable Active Timers Drawer */}
          <div className={`active-timers-drawer ${hasRingingTimer ? 'has-ringing' : ''}`}>
            <button
              type="button"
              className="active-timers-header"
              onClick={() => {
                if (activeSteps.length > 0) setTimersExpanded((v) => !v);
              }}
              aria-expanded={activeSteps.length > 0 ? timersExpanded : false}
              disabled={activeSteps.length === 0}
              style={{ cursor: activeSteps.length > 0 ? 'pointer' : 'default' }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Bell
                  size={13}
                  color={hasRingingTimer ? 'var(--status-crimson)' : 'var(--accent-sage)'}
                />
                <span>Active Timers ({activeSteps.length})</span>
                {hasRingingTimer && (
                  <span className="dish-status-tag overdue">OVERTIME</span>
                )}
              </span>
              {activeSteps.length > 0 ? (
                timersExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />
              ) : (
                <span style={{ fontSize: '0.7rem', color: 'var(--ink-muted)', fontWeight: 500, textTransform: 'none', letterSpacing: 'normal' }}>
                  None running
                </span>
              )}
            </button>

            {timersExpanded && activeSteps.length > 0 && (
              <div className="active-timers-scroll">
                {activeSteps.map((s) => {
                  const app = applianceMap.get(s.resolvedApplianceId || s.applianceId);
                  const dishColor = getDishColorByName(s.dish, dishColorMap);
                  const isUntimed = s.requiresTimer === false;
                  const isRinging =
                    !isUntimed &&
                    s.status === 'running' &&
                    s.remainingSec <= 0 &&
                    !mutedAlarms.has(s.id);
                  const isOvertime = !isUntimed && s.status === 'running' && s.remainingSec <= 0;
                  const totalPlannedSec = Math.max(60, (s.durationMin + (s.addedMin || 0)) * 60);
                  const pct = Math.max(
                    0,
                    Math.min(100, ((totalPlannedSec - s.remainingSec) / totalPlannedSec) * 100)
                  );

                  return (
                    <div
                      key={s.id}
                      className={`timer-card ${isRinging ? 'ringing' : ''}`}
                      style={{ borderLeft: `4px solid ${dishColor}` }}
                      onMouseEnter={() => setHoveredDish(s.dish)}
                      onMouseLeave={() => setHoveredDish(null)}
                    >
                      <div className="timer-card-top">
                        <div style={{ minWidth: 0, flex: 1 }}>
                          {s.dish && (
                            <span
                              className="dish-badge"
                              style={{
                                background: `${dishColor}18`,
                                color: dishColor,
                                borderColor: `${dishColor}45`,
                                marginBottom: 4,
                              }}
                            >
                              <span
                                className="dish-badge-dot"
                                style={{ background: dishColor }}
                              />
                              {s.dish}
                            </span>
                          )}
                          <div className="timer-title" title={s.title}>
                            {s.title}
                          </div>
                          <div className="timer-meta">
                            {s.movedToPrepAhead && (
                              <span className="pill prep-ahead">
                                <Refrigerator size={9} /> Prep-Ahead
                              </span>
                            )}
                            <span>{app?.name}</span>
                            {(s.effectiveMode || s.applianceMode) && (
                              <span
                                className={`pill ${s.modeDecisionNote ? 'mode-fallback' : 'mode'}`}
                                title={
                                  s.modeDecisionNote ??
                                  `Mode: ${s.effectiveMode ?? s.applianceMode} (${s.modePreference ?? 'preferred'})`
                                }
                              >
                                {s.effectiveMode || s.applianceMode}
                                {s.modeDecisionNote ? ' ⓘ' : ''}
                              </span>
                            )}
                            {isUntimed && (
                              <span className="pill" style={{ background: 'var(--bg-canvas)' }}>
                                Prep · No Timer
                              </span>
                            )}
                            {s.temperature !== undefined && (
                              <span className="pill temp">
                                <Flame size={10} /> {s.temperature}°F
                              </span>
                            )}
                          </div>
                        </div>
                        {isRinging && (
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ padding: '3px 7px', fontSize: '0.72rem' }}
                            onClick={() => muteAlarmStep(s.id)}
                          >
                            Silence
                          </button>
                        )}
                      </div>

                      {isUntimed ? (
                        <div
                          style={{
                            fontSize: '0.78rem',
                            color: 'var(--ink-secondary)',
                            margin: '6px 0 8px',
                          }}
                        >
                          In progress · Est. {formatDuration(s.durationMin)} (finish by{' '}
                          <span className="mono">{formatTimeMin(s.endMin)}</span>)
                        </div>
                      ) : (
                        <>
                          <div className="timer-readout">
                            {formatCountdownSec(s.remainingSec)}
                            {isOvertime && (
                              <span style={{ fontSize: '0.74rem', marginLeft: 8, fontWeight: 600 }}>
                                OVERTIME
                              </span>
                            )}
                          </div>

                          <div className="progress-track">
                            <div
                              className="progress-fill"
                              style={{
                                width: `${pct}%`,
                                background: isOvertime ? 'var(--status-crimson)' : dishColor,
                              }}
                            />
                          </div>
                        </>
                      )}

                      <div className="timer-controls">
                        <button
                          type="button"
                          className="btn-timer done"
                          onClick={() => completeStep(s.id)}
                        >
                          <Check size={14} /> Done
                        </button>
                        {!isUntimed && (
                          <>
                            <button
                              type="button"
                              className="btn-timer"
                              onClick={() => extendStep(s.id, 2)}
                            >
                              +2m
                            </button>
                            <button
                              type="button"
                              className="btn-timer"
                              onClick={() => extendStep(s.id, 5)}
                            >
                              +5m
                            </button>
                            <button
                              type="button"
                              className="btn-timer"
                              onClick={() => extendStep(s.id, 10)}
                            >
                              +10m
                            </button>
                            <button
                              type="button"
                              className="btn-timer"
                              onClick={() => extendStep(s.id, 15)}
                            >
                              +15m
                            </button>
                            {s.status === 'running' ? (
                              <button
                                type="button"
                                className="btn-timer"
                                onClick={() => pauseStep(s.id)}
                              >
                                <Pause size={13} />
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn-timer"
                                onClick={() => startStep(s.id)}
                              >
                                <Play size={13} />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="kitchen-scroll">
            {/* Newer Cloud Version Available Banner */}
            {cloudUpdateAvailable && (
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--accent-sage-soft)',
                  border: '1px solid var(--accent-sage)',
                  fontSize: '0.76rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <span>
                    Newer cloud backup available (
                    <strong className="mono">v{cloudUpdateAvailable.syncVersion}</strong> vs your{' '}
                    <strong className="mono">v{workspace.syncVersion}</strong>).
                  </span>
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ fontSize: '0.72rem', padding: '0 4px' }}
                    onClick={() => setCloudUpdateAvailable(null)}
                    aria-label="Dismiss cloud update notice"
                  >
                    ✕
                  </button>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ padding: '3px 8px', fontSize: '0.72rem' }}
                    onClick={() => {
                      pushUndo('Sync down newer cloud version');
                      setWorkspace(cloudUpdateAvailable);
                      recordCleanSync(cloudUpdateAvailable);
                      setSelectedStepId(null);
                      setSelectedDish(null);
                      showToast(`Synced from cloud (v${cloudUpdateAvailable.syncVersion})`);
                    }}
                  >
                    <CloudDownload size={12} /> Sync Down (v{cloudUpdateAvailable.syncVersion})
                  </button>
                </div>
              </div>
            )}

            {/* Scan Notification Banner */}
            {scanNotice && (
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 'var(--radius-sm)',
                  background:
                    totalManualEdits > 0 ? 'var(--status-amber-soft)' : 'var(--status-sage-soft)',
                  border: '1px solid var(--border-strong)',
                  fontSize: '0.76rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <span>{scanNotice}</span>
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ fontSize: '0.72rem', padding: '0 4px' }}
                    onClick={() => {
                      setScanNotice(null);
                      setScanAiAdvice(null);
                    }}
                  >
                    ✕
                  </button>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ alignSelf: 'flex-start', padding: '3px 8px', fontSize: '0.72rem' }}
                    onClick={() => setShowGeminiModal(true)}
                  >
                    <Sparkles size={12} />
                    Ask Gemini to Optimize
                  </button>
                  {totalManualEdits > 0 && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ alignSelf: 'flex-start', padding: '3px 8px', fontSize: '0.72rem' }}
                      onClick={handleAiReEvaluate}
                      disabled={scanAiLoading}
                    >
                      <Sparkles size={12} />
                      {scanAiLoading ? 'Evaluating...' : 'Quick AI Summary'}
                    </button>
                  )}
                </div>
                {scanAiAdvice && (
                  <div className="advice-box" style={{ fontSize: '0.75rem', padding: 8 }}>
                    {scanAiAdvice}
                  </div>
                )}
              </div>
            )}

            {/* Focused Dish Filter Banner */}
            {selectedDish && (() => {
              const fc = getDishColorByName(selectedDish, dishColorMap);
              return (
                <div
                  className="timeline-filter-banner"
                  style={{ borderColor: `${fc}55`, background: `${fc}12` }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    <span className="dish-badge-dot" style={{ background: fc }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      Showing: <strong>{selectedDish}</strong>
                    </span>
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ padding: '2px 6px', fontSize: '0.72rem', flexShrink: 0 }}
                    onClick={() => setSelectedDish(null)}
                  >
                    <X size={12} /> Show All
                  </button>
                </div>
              );
            })()}

            {/* Unfinished Prep-Ahead Recovery Banner */}
            {incompletePrepAheadSteps.length > 0 && (
              <div className="prep-ahead-banner" role="region" aria-label="Unfinished Prep-Ahead Steps">
                <button
                  type="button"
                  className="prep-ahead-banner-header"
                  onClick={() => setPrepBannerExpanded((v) => !v)}
                  aria-expanded={prepBannerExpanded}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Refrigerator size={13} color="var(--accent-brass)" />
                    <span>Unfinished Prep-Ahead ({incompletePrepAheadSteps.length})</span>
                  </span>
                  {prepBannerExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>
                {prepBannerExpanded && (
                  <div className="prep-ahead-banner-list">
                    {incompletePrepAheadSteps.map((ps) => {
                      const dishColor = getDishColorByName(ps.dish, dishColorMap);
                      return (
                        <div key={ps.id} className="prep-ahead-banner-item">
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                              <span
                                className="dish-badge-dot"
                                style={{ background: dishColor }}
                              />
                              <span style={{ fontWeight: 600, fontSize: '0.78rem' }}>{ps.title}</span>
                              <span className="pill prep-ahead">
                                {formatDaysBeforeShort(ps.prepAheadDaysBefore ?? 1)}
                              </span>
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: 4, flexShrink: 0, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ padding: '2px 7px', fontSize: '0.7rem' }}
                              title="Already prepared ahead — mark complete"
                              onClick={() => completeStep(ps.id)}
                            >
                              <Check size={11} /> Mark Done
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ padding: '2px 7px', fontSize: '0.7rem' }}
                              title="Couldn't prep early — fold back into today's schedule"
                              onClick={() => moveStepToMealDay(ps.id)}
                            >
                              <ArrowRightLeft size={11} /> Meal Day
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Chronological Vertical Timeline */}
            <div>
              <div className="section-label">
                <span>Upcoming &amp; Live ({timelineSteps.length})</span>
                <span className="mono" style={{ fontSize: '0.68rem', fontWeight: 500, textTransform: 'none', letterSpacing: 'normal' }}>
                  Now {formatTimeMin(nowMin)}
                </span>
              </div>

              {timelineSteps.length === 0 ? (
                <div
                  style={{
                    padding: '20px 14px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px dashed var(--border-strong)',
                    fontSize: '0.82rem',
                    color: 'var(--ink-muted)',
                    textAlign: 'center',
                  }}
                >
                  {selectedDish
                    ? `All steps for "${selectedDish}" are complete!`
                    : activeEvent.mealItems.length === 0
                    ? 'Add a dish to build your meal timeline.'
                    : 'Every step is checked off!'}
                </div>
              ) : (
                <div className="vertical-timeline">
                  {timelineSteps.map((s) => {
                    const app = applianceMap.get(s.resolvedApplianceId || s.applianceId);
                    const dishColor = getDishColorByName(s.dish, dishColorMap);
                    const startsIn = s.startMin - nowMin;
                    const prereqsDone = s.effectivePrereqs.every((pId) =>
                      schedule.steps.some((st) => st.id === pId && st.status === 'done')
                    );
                    const isActive = s.status === 'running' || s.status === 'paused';
                    const isUntimed = s.requiresTimer === false;
                    const isOvertime = !isUntimed && s.status === 'running' && s.remainingSec <= 0;
                    const isRinging = isOvertime && !mutedAlarms.has(s.id);
                    const isReadyNow =
                      !isAutoSim && s.status === 'pending' && prereqsDone && startsIn <= 0;
                    const isOverdue = isReadyNow && s.delayMin > 5;
                    const isHighlighted =
                      (hoveredDish !== null && hoveredDish === s.dish) ||
                      selectedDish === s.dish;
                    const totalPlannedSec = Math.max(60, (s.durationMin + (s.addedMin || 0)) * 60);
                    const pct = Math.max(
                      0,
                      Math.min(100, ((totalPlannedSec - s.remainingSec) / totalPlannedSec) * 100)
                    );

                    return (
                      <div key={s.id} className="timeline-row">
                        <div className="timeline-rail">
                          <span className="timeline-time mono">
                            {formatTimeMin(s.startMin)}
                          </span>
                          <span
                            className={`timeline-dot ${
                              isOvertime || isOverdue
                                ? 'is-danger'
                                : isActive
                                ? 'is-active'
                                : isReadyNow
                                ? 'is-ready'
                                : ''
                            }`}
                            style={{
                              borderColor: isOvertime || isOverdue ? undefined : dishColor,
                              background:
                                isActive && !isOvertime
                                  ? dishColor
                                  : isOvertime || isOverdue
                                  ? undefined
                                  : undefined,
                            }}
                          />
                        </div>

                        <div
                          className={[
                            'timeline-card',
                            isActive ? 'is-active' : '',
                            isRinging ? 'is-ringing' : '',
                            isOverdue ? 'is-overdue' : isReadyNow ? 'is-ready' : '',
                            isHighlighted ? 'is-highlighted' : '',
                          ]
                            .filter(Boolean)
                            .join(' ')}
                          style={{ borderLeft: `4px solid ${dishColor}` }}
                          onMouseEnter={() => setHoveredDish(s.dish)}
                          onMouseLeave={() => setHoveredDish(null)}
                          onClick={() => {
                            setSelectedStepId(s.id);
                            setEditingStep({ step: s });
                          }}
                        >
                          <div className="timeline-card-header">
                            <div style={{ minWidth: 0, flex: 1 }}>
                              {s.dish && (
                                <button
                                  type="button"
                                  className="dish-badge clickable"
                                  style={{
                                    background: `${dishColor}18`,
                                    color: dishColor,
                                    borderColor: `${dishColor}45`,
                                    marginBottom: 4,
                                  }}
                                  title={`Filter timeline to ${s.dish}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedDish((cur) => (cur === s.dish ? null : s.dish));
                                  }}
                                >
                                  <span
                                    className="dish-badge-dot"
                                    style={{ background: dishColor }}
                                  />
                                  {s.dish}
                                </button>
                              )}
                              <div className="upnext-title" title={s.title}>
                                {s.title}
                              </div>
                            </div>

                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 5,
                                flexShrink: 0,
                              }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              {s.status === 'pending' && startsIn <= 0 && (
                                <span
                                  className={`dish-status-tag ${
                                    isOverdue ? 'overdue' : 'ready'
                                  }`}
                                  title={
                                    isOverdue
                                      ? `Overdue by ${s.delayMin}m past scheduled start`
                                      : prereqsDone
                                      ? 'Prerequisites complete — ready to start now'
                                      : 'Waiting for prerequisite step to finish'
                                  }
                                >
                                  {isOverdue
                                    ? `+${s.delayMin}m`
                                    : prereqsDone
                                    ? 'READY'
                                    : 'DUE'}
                                </span>
                              )}
                              {s.status === 'pending' && s.requiresTimer === false && (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-secondary"
                                    style={{ padding: '4px 8px', fontSize: '0.72rem' }}
                                    title="Mark prep in progress (no countdown timer)"
                                    onClick={() => startStep(s.id)}
                                  >
                                    Begin
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-primary"
                                    style={{ padding: '4px 8px', fontSize: '0.72rem' }}
                                    onClick={() => completeStep(s.id)}
                                  >
                                    <Check size={12} /> Done
                                  </button>
                                </>
                              )}
                              {s.status === 'pending' && s.requiresTimer !== false && (
                                <button
                                  type="button"
                                  className="btn btn-primary"
                                  style={{ padding: '4px 9px', fontSize: '0.74rem' }}
                                  onClick={() => startStep(s.id)}
                                >
                                  <Play size={12} /> Start
                                </button>
                              )}
                              {isActive && (
                                <button
                                  type="button"
                                  className="btn btn-primary"
                                  style={{ padding: '4px 8px', fontSize: '0.72rem' }}
                                  onClick={() => completeStep(s.id)}
                                >
                                  <Check size={12} /> Done
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Inline live countdown when active */}
                          {isActive && (
                            <div
                              className="timeline-inline-timer"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {isUntimed ? (
                                <span style={{ fontSize: '0.76rem', color: 'var(--ink-secondary)' }}>
                                  In progress · Est. {formatDuration(s.durationMin)}
                                </span>
                              ) : (
                                <>
                                  <div className="timeline-inline-timer-top">
                                    <span
                                      className="mono"
                                      style={{
                                        fontWeight: 700,
                                        fontSize: '0.96rem',
                                        color: isOvertime
                                          ? 'var(--status-crimson)'
                                          : 'var(--ink-primary)',
                                      }}
                                    >
                                      {formatCountdownSec(s.remainingSec)}
                                      {isOvertime && (
                                        <span style={{ fontSize: '0.68rem', marginLeft: 6 }}>
                                          OVERTIME
                                        </span>
                                      )}
                                    </span>
                                    <div style={{ display: 'flex', gap: 4 }}>
                                      {isRinging && (
                                        <button
                                          type="button"
                                          className="btn btn-secondary"
                                          style={{ padding: '2px 6px', fontSize: '0.69rem' }}
                                          onClick={() => muteAlarmStep(s.id)}
                                        >
                                          Silence
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        className="btn btn-secondary"
                                        style={{ padding: '2px 6px', fontSize: '0.69rem' }}
                                        onClick={() => extendStep(s.id, 5)}
                                      >
                                        +5m
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-secondary"
                                        style={{ padding: '2px 6px', fontSize: '0.69rem' }}
                                        onClick={() =>
                                          s.status === 'running'
                                            ? pauseStep(s.id)
                                            : startStep(s.id)
                                        }
                                        title={s.status === 'running' ? 'Pause' : 'Resume'}
                                      >
                                        {s.status === 'running' ? (
                                          <Pause size={11} />
                                        ) : (
                                          <Play size={11} />
                                        )}
                                      </button>
                                    </div>
                                  </div>
                                  <div className="progress-track" style={{ height: 5, marginTop: 4 }}>
                                    <div
                                      className="progress-fill"
                                      style={{
                                        width: `${pct}%`,
                                        background: isOvertime
                                          ? 'var(--status-crimson)'
                                          : dishColor,
                                      }}
                                    />
                                  </div>
                                </>
                              )}
                            </div>
                          )}

                          <div className="upnext-sub">
                            <InlineTimeRange
                              step={s}
                              onCommitTimeEdit={commitInlineTimeEdit}
                              onUnpinStep={handleUnpinStep}
                            />
                            <span>· {formatDuration(s.durationMin + (s.addedMin || 0))}</span>
                            <span>
                              ·{' '}
                              {app?.name ??
                                (s.applianceId.startsWith('category:')
                                  ? `Any ${s.applianceId.slice(9)}`
                                  : 'Needs Location')}
                            </span>
                            {(s.effectiveMode || s.applianceMode) && (
                              <span
                                className={`pill ${s.modeDecisionNote ? 'mode-fallback' : 'mode'}`}
                                title={
                                  s.modeDecisionNote ??
                                  `Mode: ${s.effectiveMode ?? s.applianceMode} (${s.modePreference ?? 'preferred'})`
                                }
                              >
                                {s.effectiveMode || s.applianceMode}
                                {s.modeDecisionNote ? ' ⓘ' : ''}
                              </span>
                            )}
                            {s.temperature !== undefined && (
                              <span className="pill temp">{s.temperature}°F</span>
                            )}
                            {s.transitionBefore && (
                              <span
                                className={`pill transition-${s.transitionBefore.type}`}
                                title={`${s.transitionBefore.type === 'preheat' ? 'Preheat' : 'Cool down'} ${s.transitionBefore.durationMin}m (${s.transitionBefore.fromTemp}°F → ${s.transitionBefore.toTemp}°F)`}
                              >
                                {s.transitionBefore.type === 'preheat' ? 'Preheat' : 'Cool'} +
                                {s.transitionBefore.durationMin}m
                              </span>
                            )}
                            {s.requiresTimer === false && (
                              <span className="pill" style={{ background: 'var(--bg-canvas)' }}>
                                Start Alert
                              </span>
                            )}
                            {s.pulledUpMin !== undefined && s.pulledUpMin > 0 && s.status !== 'done' && (
                              <span
                                className="pill early"
                                title={`Pulled ${s.pulledUpMin}m earlier than ideal plan because a cooking/preheat prerequisite finished or started early`}
                              >
                                Early -{s.pulledUpMin}m
                              </span>
                            )}
                            {s.isDelayed && <span className="pill delayed">+{s.delayMin}m</span>}
                            {isPrepAheadCandidate(s) && (
                              <span
                                className="pill prep-ahead"
                                title={
                                  s.preservationNotes
                                    ? `Can prep ahead (${formatDaysBeforeShort(s.prepAheadDaysBefore)}): ${s.preservationNotes}`
                                    : 'Can be prepared ahead of meal day'
                                }
                              >
                                <Refrigerator size={9} /> Can Prep Ahead
                              </span>
                            )}
                          </div>
                          {isPrepAheadCandidate(s) && (
                            <div
                              style={{
                                marginTop: 6,
                                paddingTop: 5,
                                borderTop: '1px dashed var(--border-light)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 6,
                              }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <span style={{ fontSize: '0.68rem', color: 'var(--ink-muted)' }}>
                                {formatDaysBeforeShort(s.prepAheadDaysBefore ?? 1)} · off meal-day rush
                              </span>
                              <button
                                type="button"
                                className="btn btn-secondary"
                                style={{ padding: '2px 7px', fontSize: '0.69rem' }}
                                onClick={() => moveStepToPrepAhead(s.id, s.prepAheadDaysBefore ?? 1)}
                              >
                                <Refrigerator size={10} /> Prep Ahead
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Collapsible Completed Section */}
            {doneSteps.length > 0 && (
              <div>
                <button
                  type="button"
                  className="section-label"
                  style={{ width: '100%', cursor: 'pointer', background: 'none', border: 'none', padding: 0 }}
                  onClick={() => setCompletedExpanded((v) => !v)}
                  aria-expanded={completedExpanded}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    {completedExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                    <span>Completed ({doneSteps.length})</span>
                  </span>
                </button>
                {completedExpanded && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {doneSteps.map((s) => {
                      const dishColor = getDishColorByName(s.dish, dishColorMap);
                      return (
                        <div
                          key={s.id}
                          className="upnext-item"
                          style={{
                            opacity: 0.78,
                            background: 'var(--status-sage-soft)',
                            borderLeft: `4px solid ${dishColor}`,
                          }}
                          onMouseEnter={() => setHoveredDish(s.dish)}
                          onMouseLeave={() => setHoveredDish(null)}
                        >
                          <div className="upnext-info">
                            {s.dish && (
                              <span
                                className="dish-badge"
                                style={{
                                  background: `${dishColor}18`,
                                  color: dishColor,
                                  borderColor: `${dishColor}45`,
                                  marginBottom: 3,
                                }}
                              >
                                <span
                                  className="dish-badge-dot"
                                  style={{ background: dishColor }}
                                />
                                {s.dish}
                              </span>
                            )}
                            <div
                              className="upnext-title"
                              title={s.title}
                              style={{ textDecoration: 'line-through' }}
                            >
                              {s.title}
                            </div>
                            <div className="upnext-sub">
                              Finished {formatTimeMin(s.actualEndMin ?? s.endMin)}
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ padding: '3px 7px', fontSize: '0.72rem' }}
                              title="Needs more time — reopen with +5m timer"
                              onClick={() => reopenAndExtendStep(s.id, 5)}
                            >
                              +5m
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ padding: '3px 7px', fontSize: '0.72rem' }}
                              onClick={() => reopenStep(s.id)}
                            >
                              Reopen
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>

        <div
          className={`split-resizer ${isResizingSplit ? 'active' : ''}`}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize Timeline panel"
          title="Drag to resize Timeline panel (double-click to reset)"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            setIsResizingSplit(true);
          }}
          onDoubleClick={() => setKitchenWidth(360)}
        />

        {/* Right: Dish Board (default), Prep-Ahead, or Optional Gantt Timeline */}
        <section className="right-workspace-pane">
          <div className="panel-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <div className="view-segmented-toggle" role="tablist" aria-label="Workspace view">
                <button
                  type="button"
                  role="tab"
                  aria-selected={rightView === 'dishes'}
                  className={`view-toggle-btn ${rightView === 'dishes' ? 'active' : ''}`}
                  onClick={() => setRightView('dishes')}
                >
                  <Columns3 size={14} /> Dish Board
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={rightView === 'prep'}
                  className={`view-toggle-btn ${rightView === 'prep' ? 'active' : ''}`}
                  onClick={() => setRightView('prep')}
                >
                  <Refrigerator size={14} /> Prep-Ahead
                  {prepAheadSteps.length > 0 && (
                    <span
                      className={`view-toggle-badge ${
                        incompletePrepAheadSteps.length > 0 ? 'is-pending' : ''
                      }`}
                    >
                      {incompletePrepAheadSteps.length > 0
                        ? incompletePrepAheadSteps.length
                        : prepAheadSteps.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={rightView === 'grocery'}
                  className={`view-toggle-btn ${rightView === 'grocery' ? 'active' : ''}`}
                  onClick={() => setRightView('grocery')}
                >
                  <ShoppingCart size={14} /> Grocery
                  {groceryNeedCount > 0 && (
                    <span className="view-toggle-badge">{groceryNeedCount}</span>
                  )}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={rightView === 'gantt'}
                  className={`view-toggle-btn ${rightView === 'gantt' ? 'active' : ''}`}
                  onClick={() => setRightView('gantt')}
                >
                  <GanttChart size={14} /> Gantt
                </button>
              </div>
              <span style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                {visibleMealItems.length} dish{visibleMealItems.length === 1 ? '' : 'es'}
                {' · '}
                {steps.filter((s) => s.status === 'done').length}/{steps.length} done
              </span>
            </div>

            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: '4px 10px', fontSize: '0.76rem' }}
              onClick={() => setEditingMealItem({ item: null, target: 'event' })}
            >
              <Plus size={13} /> Add Dish
            </button>
          </div>

          <div className="right-workspace-body">
            {rightView === 'dishes' ? (
              <DishBoard
                mealItems={visibleMealItems}
                scheduledSteps={schedule.steps}
                prepAheadSteps={prepAheadSteps}
                appliances={appliances}
                nowMin={nowMin}
                isAutoSim={isAutoSim}
                selectedDish={selectedDish}
                hoveredDish={hoveredDish}
                mutedAlarms={mutedAlarms}
                dishColorMap={dishColorMap}
                onHoverDish={setHoveredDish}
                onFilterDish={(dishName) => setSelectedDish(dishName)}
                onSelectStep={(step, parentItemId) => {
                  setSelectedStepId(step.id);
                  setEditingStep({ step, parentItemId });
                }}
                onSelectRawStep={(step, parentItemId) => {
                  setSelectedStepId(step.id);
                  setEditingStep({ step, parentItemId });
                }}
                onAddStep={(item) =>
                  setEditingStep({
                    step: null,
                    parentItemId: item.id,
                    defaultDish: item.name,
                  })
                }
                onEditDish={(item) => setEditingMealItem({ item, target: 'event' })}
                onAddDish={() => setEditingMealItem({ item: null, target: 'event' })}
                onStartStep={startStep}
                onPauseStep={pauseStep}
                onCompleteStep={completeStep}
                onReopenStep={reopenStep}
                onExtendStep={extendStep}
                onMuteAlarm={muteAlarmStep}
                onCommitTimeEdit={commitInlineTimeEdit}
                onUnpinStep={handleUnpinStep}
                onMoveToPrepAhead={moveStepToPrepAhead}
                onMoveToMealDay={moveStepToMealDay}
              />
            ) : rightView === 'prep' ? (
              <PrepAheadView
                mealItems={visibleMealItems}
                prepAheadSteps={prepAheadSteps}
                candidateSteps={prepAheadCandidates}
                appliances={appliances}
                dishColorMap={dishColorMap}
                mutedAlarms={mutedAlarms}
                hoveredDish={hoveredDish}
                suggestLoading={prepSuggestLoading}
                hasApiKey={Boolean(settings.geminiApiKey.trim())}
                onHoverDish={setHoveredDish}
                onEditDish={(item) => setEditingMealItem({ item, target: 'event' })}
                onSelectStep={(step) => {
                  setSelectedStepId(step.id);
                  setEditingStep({ step });
                }}
                onStartStep={startStep}
                onPauseStep={pauseStep}
                onCompleteStep={completeStep}
                onReopenStep={reopenStep}
                onExtendStep={extendStep}
                onMuteAlarm={muteAlarmStep}
                onMoveToMealDay={moveStepToMealDay}
                onMoveToPrepAhead={moveStepToPrepAhead}
                onMoveAllCandidates={moveAllCandidatesToPrepAhead}
                onUpdateDaysBefore={updateStepDaysBefore}
                onSuggestPrepAhead={handleSuggestPrepAhead}
              />
            ) : rightView === 'grocery' ? (
              <GroceryListView
                eventName={activeEvent.name}
                mealItems={visibleMealItems}
                listResult={groceryList}
                groceryState={activeEvent.groceryState}
                dishColorMap={dishColorMap}
                hasApiKey={Boolean(settings.geminiApiKey.trim())}
                consolidating={groceryConsolidating}
                onSetStatus={setGroceryItemStatus}
                onSetExtra={setGroceryItemExtra}
                onSetOnHand={setGroceryItemOnHand}
                onAddManualItem={addManualGroceryItem}
                onSetManualStatus={setManualGroceryItemStatus}
                onSetManualOnHand={setManualGroceryItemOnHand}
                onDeleteManualItem={deleteManualGroceryItem}
                onSmartConsolidate={handleSmartConsolidateGrocery}
                onClearSmartSnapshot={clearSmartGrocerySnapshot}
                onEditDish={(item) => setEditingMealItem({ item, target: 'event' })}
                onNotify={showToast}
              />
            ) : (
              <GanttTimeline
                appliances={appliances}
                steps={schedule.steps}
                earliestStartMin={schedule.earliestStartMin}
                projectedDinnerMin={schedule.projectedDinnerMin}
                targetDinnerMin={targetDinnerMin}
                nowMin={nowMin}
                selectedStepId={selectedStepId}
                highlightedDish={hoveredDish ?? selectedDish}
                onSelectStep={(step: ScheduledStep) => {
                  setSelectedStepId(step.id);
                  setEditingStep({ step });
                }}
                onStartStep={startStep}
                onMoveStep={handleMoveStep}
                onReorderAppliances={handleReorderAppliances}
                onAssignAppliance={handleAssignAppliance}
              />
            )}
          </div>
        </section>
      </main>
        </>
      )}

      {/* Modals */}
      {editingStep !== null && (
        <StepModal
          step={editingStep.step}
          defaultDish={editingStep.defaultDish}
          allSteps={
            editingStep.returnToItem?.target === 'library'
              ? workspace.mealLibrary.find((l) => l.id === editingStep.returnToItem?.id)?.steps ?? []
              : steps
          }
          appliances={appliances}
          nowMin={nowMin}
          useSimulatedClock={useSimulatedClock}
          onSave={(saved) => {
            const ret = editingStep.returnToItem;
            if (ret?.target === 'library') {
              const parent = workspace.mealLibrary.find((l) => l.id === ret.id);
              if (parent) {
                const updatedParent: MealItem = {
                  ...parent,
                  steps: parent.steps.some((s) => s.id === saved.id)
                    ? parent.steps.map((s) => (s.id === saved.id ? saved : s))
                    : [...parent.steps, { ...saved, dish: parent.name }],
                  updatedAt: Date.now(),
                };
                setWorkspace((prev) => ({
                  ...prev,
                  updatedAt: Date.now(),
                  mealLibrary: prev.mealLibrary.map((l) => (l.id === ret.id ? updatedParent : l)),
                }));
                setEditingStep(null);
                setEditingMealItem({
                  item: updatedParent,
                  target: 'library',
                  returnTo: ret.returnTo,
                });
              } else {
                setEditingStep(null);
              }
              showToast(`Saved library step "${saved.title}"`);
              return;
            }

            handleSaveStep(saved);
            showToast(`Saved step "${saved.title}"`);
            if (ret) {
              const parent = activeEvent.mealItems.find((it) => it.id === ret.id);
              if (parent) {
                const updatedParent: MealItem = {
                  ...parent,
                  steps: parent.steps.some((s) => s.id === saved.id)
                    ? parent.steps.map((s) => (s.id === saved.id ? saved : s))
                    : [...parent.steps, { ...saved, dish: parent.name }],
                };
                setEditingMealItem({
                  item: updatedParent,
                  target: ret.target,
                  returnTo: ret.returnTo,
                });
              }
            }
          }}
          onDelete={(id) => {
            const ret = editingStep.returnToItem;
            if (ret?.target === 'library') {
              const parent = workspace.mealLibrary.find((l) => l.id === ret.id);
              if (parent) {
                const updatedParent: MealItem = {
                  ...parent,
                  steps: parent.steps
                    .filter((s) => s.id !== id)
                    .map((s) => ({
                      ...s,
                      dependencies: s.dependencies.filter((d) => d !== id),
                      readyBeforeIds: s.readyBeforeIds.filter((d) => d !== id),
                    })),
                  updatedAt: Date.now(),
                };
                setWorkspace((prev) => ({
                  ...prev,
                  updatedAt: Date.now(),
                  mealLibrary: prev.mealLibrary.map((l) => (l.id === ret.id ? updatedParent : l)),
                }));
                setEditingStep(null);
                setEditingMealItem({
                  item: updatedParent,
                  target: 'library',
                  returnTo: ret.returnTo,
                });
              } else {
                setEditingStep(null);
              }
              showToast('Deleted library step');
              return;
            }

            handleDeleteStep(id);
            showToast('Deleted cooking step');
            if (ret) {
              const parent = activeEvent.mealItems.find((it) => it.id === ret.id);
              if (parent) {
                setEditingMealItem({
                  item: { ...parent, steps: parent.steps.filter((s) => s.id !== id) },
                  target: ret.target,
                  returnTo: ret.returnTo,
                });
              }
            }
          }}
          onDuplicate={(orig) => {
            const ret = editingStep.returnToItem;
            if (ret?.target === 'library') {
              const parent = workspace.mealLibrary.find((l) => l.id === ret.id);
              if (parent) {
                const copy: MealStep = {
                  ...orig,
                  id: `step-${Date.now()}`,
                  title: `${orig.title} (Copy)`,
                  status: 'pending',
                  remainingSec: orig.durationMin * 60,
                  addedMin: 0,
                  actualStartMin: undefined,
                  actualEndMin: undefined,
                  timerEndAt: undefined,
                  timerSyncedAt: undefined,
                };
                const updatedParent: MealItem = {
                  ...parent,
                  steps: [...parent.steps, copy],
                  updatedAt: Date.now(),
                };
                setWorkspace((prev) => ({
                  ...prev,
                  updatedAt: Date.now(),
                  mealLibrary: prev.mealLibrary.map((l) => (l.id === ret.id ? updatedParent : l)),
                }));
                setEditingStep(null);
                setEditingMealItem({
                  item: updatedParent,
                  target: 'library',
                  returnTo: ret.returnTo,
                });
              }
              showToast(`Duplicated "${orig.title}"`);
              return;
            }

            handleDuplicateStep(orig);
            showToast(`Duplicated "${orig.title}"`);
          }}
          onClose={() => {
            const ret = editingStep.returnToItem;
            setEditingStep(null);
            if (ret) {
              const sourceList =
                ret.target === 'library' ? workspace.mealLibrary : activeEvent.mealItems;
              const parent = sourceList.find((it) => it.id === ret.id);
              if (parent) {
                setEditingMealItem({
                  item: parent,
                  target: ret.target,
                  returnTo: ret.returnTo,
                });
              }
            }
          }}
        />
      )}

      {editingMealItem !== null && (
        <MealItemModal
          item={editingMealItem.item}
          mode={editingMealItem.target}
          libraryItems={workspace.mealLibrary}
          appliances={appliances}
          otherItems={
            editingMealItem.target === 'event'
              ? activeEvent.mealItems.filter((it) => it.id !== editingMealItem.item?.id)
              : []
          }
          allEventSteps={steps}
          eventNotes={editingMealItem.target === 'event' ? activeEvent.notes : undefined}
          apiKey={settings.geminiApiKey}
          nowMin={nowMin}
          useSimulatedClock={useSimulatedClock}
          onOpenSettings={() => setShowSettingsModal(true)}
          onSave={handleSaveMealItem}
          onDelete={handleDeleteMealItem}
          onSaveToLibrary={handleSaveToLibrary}
          onQuickImportFromLibrary={handleImportFromLibrary}
          onClose={() => {
            const shouldReturnToLibrary = editingMealItem.returnTo === 'library';
            setEditingMealItem(null);
            if (shouldReturnToLibrary) setShowLibraryModal(true);
          }}
        />
      )}

      {showLibraryModal && (
        <MealLibraryModal
          library={workspace.mealLibrary}
          activeEventName={activeEvent.name}
          onImportToEvent={handleImportFromLibrary}
          onEditLibraryItem={(libItem) => {
            setShowLibraryModal(false);
            setEditingMealItem({ item: libItem, target: 'library', returnTo: 'library' });
          }}
          onCreateLibraryItem={() => {
            setShowLibraryModal(false);
            setEditingMealItem({ item: null, target: 'library', returnTo: 'library' });
          }}
          onDeleteFromLibrary={(libId) => {
            const target = workspace.mealLibrary.find((l) => l.id === libId);
            setWorkspace((prev) => ({
              ...prev,
              updatedAt: Date.now(),
              mealLibrary: prev.mealLibrary.filter((l) => l.id !== libId),
            }));
            showToast(`Removed "${target?.name ?? 'dish'}" from Meal Library`);
          }}
          onClose={() => setShowLibraryModal(false)}
        />
      )}

      {showApplianceModal && (
        <ApplianceModal
          appliances={appliances}
          isEventOverride={Boolean(activeEvent.appliancesOverride)}
          onSave={(updated: Appliance[], saveAsDefault: boolean) => {
            pushUndo('Update appliances');
            const now = Date.now();
            const pullUp = settingsRef.current.pullUpEarlyDependents !== false;
            const candidateEv: MealEvent = {
              ...activeEvent,
              appliancesOverride: activeEvent.appliancesOverride ? updated : null,
            };
            const preheatRes = reconcileAutoPreheats(candidateEv, updated, {
              pullUpEarlyDependents: pullUp,
            });
            setWorkspace((prev) => ({
              ...prev,
              updatedAt: now,
              defaultAppliances:
                saveAsDefault || !activeEvent.appliancesOverride
                  ? updated
                  : prev.defaultAppliances,
              events: prev.events.map((ev) =>
                ev.id === activeEvent.id
                  ? {
                      ...preheatRes.event,
                      appliancesOverride: ev.appliancesOverride ? updated : null,
                      updatedAt: now,
                    }
                  : ev
              ),
            }));

            setShowApplianceModal(false);
            if (preheatRes.changed) {
              showToast('Saved appliances · synced preheat timers');
            } else {
              showToast(
                saveAsDefault ? 'Saved permanent kitchen appliances' : 'Saved event appliances'
              );
            }
          }}
          onClose={() => setShowApplianceModal(false)}
        />
      )}

      {eventModalMode !== null && (
        <EventManagerModal
          events={workspace.events}
          activeEventId={activeEvent.id}
          initialView={eventModalMode}
          onSelectEvent={(id) => {
            setWorkspace((prev) => ({ ...prev, activeEventId: id }));
            setSelectedStepId(null);
            setSelectedDish(null);
            setScanNotice(null);
            setScanAiAdvice(null);
          }}
          onCreateEvent={handleCreateEventFromModal}
          onUpdateEvent={handleUpdateEventFromModal}
          onDuplicateEvent={handleDuplicateEventFromModal}
          onDeleteEvent={handleDeleteEventById}
          onClose={() => setEventModalMode(null)}
        />
      )}

      {showGeminiModal && (
        <GeminiModal
          appliances={appliances}
          mealItems={activeEvent.mealItems}
          steps={steps}
          scheduledSteps={schedule.steps}
          targetDinnerMin={targetDinnerMin}
          projectedDinnerMin={schedule.projectedDinnerMin}
          nowMin={isAutoSim ? undefined : nowMin}
          eventNotes={activeEvent.notes}
          apiKey={settings.geminiApiKey}
          onOpenSettings={() => setShowSettingsModal(true)}
          onApplyScheduleUpdates={handleApplyScheduleUpdates}
          onImportMeals={(importedMeals, mode, saveToLibrary) => {
            const totalSteps = importedMeals.reduce((sum, m) => sum + m.steps.length, 0);
            if (mode === 'add') {
              pushUndo(
                `Import ${importedMeals.length} dish${importedMeals.length === 1 ? '' : 'es'} via Gemini`
              );
              updateActiveEvent(
                (ev) => ({
                  ...ev,
                  mealItems: [...ev.mealItems, ...importedMeals],
                }),
                { reconcilePreheats: true }
              );
              promptScheduleReviewForDish(
                importedMeals.length === 1
                  ? importedMeals[0].name
                  : `${importedMeals.length} imported dishes`,
                importedMeals.flatMap((m) => m.steps)
              );
            } else {
              pushUndo('Import schedule');
              soundManager.stopAlarm();
              for (const s of steps) closeStepNotifications(s.id);
              updateActiveEvent(
                (ev) => ({ ...ev, mealItems: importedMeals }),
                { reconcilePreheats: true }
              );
              setSelectedStepId(null);
              setSelectedDish(null);
            }

            if (saveToLibrary && importedMeals.length > 0) {
              const now = Date.now();
              setWorkspace((prev) => {
                const nextLib = [...prev.mealLibrary];
                importedMeals.forEach((m, idx) => {
                  if (isSystemPreheatItem(m)) return;
                  const existingIdx = nextLib.findIndex(
                    (l) => l.name.trim().toLowerCase() === m.name.trim().toLowerCase()
                  );
                  const filteredSteps = m.steps.filter(
                    (s) => !(s.stepKind === 'preheat' && s.autoGeneratedPreheat)
                  );
                  const libEntry: MealItem = {
                    ...m,
                    id: existingIdx >= 0 ? nextLib[existingIdx].id : `lib-${now}-${idx}`,
                    steps: filteredSteps,
                    libraryItemId: undefined,
                    manualChangeLog: [],
                    updatedAt: now,
                  };
                  if (existingIdx >= 0) {
                    nextLib[existingIdx] = libEntry;
                  } else {
                    nextLib.push(libEntry);
                  }
                });
                return { ...prev, mealLibrary: nextLib, updatedAt: now };
              });
            }

            const libNote = saveToLibrary ? ' + saved to Library' : '';
            showToast(
              `${mode === 'add' ? 'Added' : 'Imported'} ${importedMeals.length} dish${
                importedMeals.length === 1 ? '' : 'es'
              } (${totalSteps} steps) ${mode === 'add' ? 'to' : 'into'} ${activeEvent.name}${libNote}`
            );
          }}
          onClose={() => setShowGeminiModal(false)}
        />
      )}

      {showSyncModal && (
        <SyncModal
          workspace={workspace}
          passcode={settings.syncPasscode}
          deviceId={deviceId}
          deviceLabel={deviceLabel}
          autoSyncEnabled={autoSyncEnabled}
          syncStatus={syncStatus}
          syncError={syncError}
          lastSyncedAt={lastSyncedAt}
          hasUnsyncedChanges={hasUnsyncedChanges}
          activeConflict={syncConflict}
          onToggleAutoSync={(enabled) =>
            setSettings((s) => ({ ...s, autoSyncEnabled: enabled }))
          }
          onOpenSettings={() => setShowSettingsModal(true)}
          onManualPull={() => performCloudPull(false)}
          onManualPush={(opts) => performCloudPush({ ...opts, silent: false })}
          onResolveUseCloud={(remote) => {
            pushUndo('Use cloud version');
            reconcileAlarmsAfterRemoteSync(workspaceRef.current, remote);
            setWorkspace(remote);
            recordCleanSync(remote);
            setSelectedStepId(null);
            setSelectedDish(null);
            showToast(`Loaded Cloud v${remote.syncVersion}`);
          }}
          onApplyRestoredWorkspace={(restored, restoredFromVer) => {
            pushUndo(`Restore Cloud v${restoredFromVer}`);
            reconcileAlarmsAfterRemoteSync(workspaceRef.current, restored);
            setWorkspace(restored);
            recordCleanSync(restored);
            setSelectedStepId(null);
            setSelectedDish(null);
            showToast(`Restored v${restoredFromVer} as v${restored.syncVersion}`);
          }}
          onClose={() => setShowSyncModal(false)}
        />
      )}

      {showSettingsModal && (
        <SettingsModal
          settings={settings}
          clockMode={eventClockMode}
          activeEventName={activeEvent.name}
          simulatedNowMin={nowMin}
          simTimeOverridden={Boolean(activeEvent.simTimeOverridden)}
          companionOverride={companionOverride}
          onChangeCompanionOverride={(mode) => {
            setCompanionOverride(mode);
            showToast(
              mode === 'companion'
                ? 'Switched to Mobile Companion Mode'
                : mode === 'full'
                ? 'Switched to Full View'
                : 'Display mode set to Auto (≤ 768px)'
            );
          }}
          onSave={(nextSettings, nextSimMin, nextSimOverridden, nextClockMode) => {
            setSettings(nextSettings);
            if (nextClockMode && nextClockMode !== eventClockMode) {
              urgentPushRef.current = true;
              lastChangeLabelRef.current =
                nextClockMode === 'execution'
                  ? 'Switch to Execution Mode'
                  : 'Switch to Planning Mode';
            }
            updateActiveEvent((ev) => ({
              ...ev,
              ...(nextClockMode ? { clockMode: nextClockMode } : {}),
              ...(typeof nextSimMin === 'number' ? { simulatedNowMin: nextSimMin } : {}),
              ...(nextSimOverridden !== undefined ? { simTimeOverridden: nextSimOverridden } : {}),
            }));
            showToast('Saved settings');
          }}
          onClose={() => setShowSettingsModal(false)}
        />
      )}

      {showPrintPlanModal && (
        <PrintPlanModal
          event={activeEvent}
          scheduledSteps={schedule.steps}
          appliances={appliances}
          onClose={() => setShowPrintPlanModal(false)}
        />
      )}

      {toastMessage && (
        <div
          className={`toast-banner${isCompanionMode ? ' is-companion' : ''}`}
          role="status"
          aria-live="polite"
        >
          <Check size={15} color="var(--accent-sage)" />
          <span>{toastMessage}</span>
        </div>
      )}

      {pwaUpdateAction && (
        <div className="pwa-update-toast" role="status" aria-live="polite">
          <RefreshCw size={14} color="var(--accent-brass)" />
          <span>Update ready</span>
          <button
            type="button"
            className="btn btn-primary"
            style={{ padding: '3px 9px', fontSize: '0.74rem' }}
            onClick={() => pwaUpdateAction()}
          >
            Reload
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            style={{ padding: '3px 7px', fontSize: '0.74rem', color: 'var(--bg-canvas)' }}
            onClick={() => setPwaUpdateAction(null)}
          >
            Later
          </button>
        </div>
      )}
    </div>
  );
}

export default App;
