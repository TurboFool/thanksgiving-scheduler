import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  BookOpen,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Cloud,
  CloudOff,
  ExternalLink,
  Flame,
  Monitor,
  MoreHorizontal,
  Pause,
  Play,
  RefreshCw,
  Refrigerator,
  Search,
  Settings,
  ShoppingCart,
  StickyNote,
  Thermometer,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  Appliance,
  EventClockMode,
  GroceryExtraAdjustment,
  GroceryItemStatus,
  MealEvent,
  MealItem,
  MealStep,
  ScheduledStep,
  SyncStatus,
} from '../types';
import { formatCountdownSec, formatDuration, formatTimeMin } from '../scheduler';
import {
  formatWeightLabel,
  normalizeRecipeUrl,
  scaleIngredients,
} from '../recipeScaler';
import { getDishColorByName } from '../dishColors';
import { formatDaysBeforeShort } from '../prepAhead';
import type { GroceryListResult } from '../groceryList';
import { GroceryListView } from './GroceryListView';

export type CompanionTab = 'grocery' | 'recipes' | 'timeline' | 'prep';

interface MobileCompanionViewProps {
  events: MealEvent[];
  activeEvent: MealEvent;
  mealItems: MealItem[];
  appliances: Appliance[];
  scheduledSteps: ScheduledStep[];
  activeSteps: ScheduledStep[];
  prepAheadSteps: MealStep[];
  incompletePrepAheadSteps: MealStep[];
  dishColorMap: Map<string, string>;
  mutedAlarms: Set<string>;
  nowMin: number;
  clockMode: EventClockMode;
  isAutoSim: boolean;
  targetDinnerMin: number;
  dinnerDeltaMin: number;
  soundEnabled: boolean;
  hasUnsyncedChanges: boolean;
  hasRemoteUpdate: boolean;
  syncStatus?: SyncStatus;
  hasApiKey: boolean;
  groceryList: GroceryListResult;
  groceryNeedCount: number;
  groceryConsolidating: boolean;
  activeTab: CompanionTab;
  onChangeTab: (tab: CompanionTab) => void;
  onSelectEvent: (eventId: string) => void;
  onChangeClockMode: (mode: EventClockMode) => void;
  onOpenSync: () => void;
  onOpenSettings: () => void;
  onOpenEvents: () => void;
  onSwitchToFullView: () => void;
  onToggleSound: () => void;
  onEditDish: (item: MealItem) => void;
  onNotify: (msg: string) => void;
  onSetGroceryStatus: (key: string, status: GroceryItemStatus) => void;
  onSetGroceryExtra: (key: string, extra: GroceryExtraAdjustment | null) => void;
  onSetGroceryOnHand: (key: string, amountText: string | null, autoMarkHave?: boolean) => void;
  onAddManualGrocery: (name: string, quantity?: string, note?: string) => void;
  onSetManualGroceryStatus: (id: string, status: GroceryItemStatus) => void;
  onSetManualGroceryOnHand: (id: string, amountText: string | null, autoMarkHave?: boolean) => void;
  onDeleteManualGrocery: (id: string) => void;
  onSmartConsolidateGrocery: () => void;
  onClearSmartGrocerySnapshot: () => void;
  onStartStep: (stepId: string) => void;
  onPauseStep: (stepId: string) => void;
  onCompleteStep: (stepId: string) => void;
  onReopenStep: (stepId: string) => void;
  onExtendStep: (stepId: string, extraMin: number) => void;
  onMuteAlarm: (stepId: string) => void;
  onMoveToMealDay: (stepId: string) => void;
}

type PrepLeadFilter = 'all' | '2plus' | '1day' | 'flex';

const PREP_FILTERS: Array<{
  key: PrepLeadFilter;
  label: string;
  match: (days: number | undefined) => boolean;
}> = [
  { key: 'all', label: 'All', match: () => true },
  { key: '2plus', label: '2+ Days', match: (d) => (d ?? 1) >= 2 },
  { key: '1day', label: '1 Day', match: (d) => (d ?? 1) === 1 },
  { key: 'flex', label: 'Flexible', match: (d) => (d ?? 1) <= 0 },
];

function leadRank(days: number | undefined): number {
  const val = days ?? 1;
  if (val >= 2) return 0;
  if (val === 1) return 1;
  return 2;
}

export const MobileCompanionView: React.FC<MobileCompanionViewProps> = ({
  events,
  activeEvent,
  mealItems,
  appliances,
  scheduledSteps,
  activeSteps,
  prepAheadSteps,
  incompletePrepAheadSteps,
  dishColorMap,
  mutedAlarms,
  nowMin,
  clockMode,
  isAutoSim,
  targetDinnerMin,
  dinnerDeltaMin,
  soundEnabled,
  hasUnsyncedChanges,
  hasRemoteUpdate,
  syncStatus = 'idle',
  hasApiKey,
  groceryList,
  groceryNeedCount,
  groceryConsolidating,
  activeTab,
  onChangeTab,
  onSelectEvent,
  onChangeClockMode,
  onOpenSync,
  onOpenSettings,
  onOpenEvents,
  onSwitchToFullView,
  onToggleSound,
  onEditDish,
  onNotify,
  onSetGroceryStatus,
  onSetGroceryExtra,
  onSetGroceryOnHand,
  onAddManualGrocery,
  onSetManualGroceryStatus,
  onSetManualGroceryOnHand,
  onDeleteManualGrocery,
  onSmartConsolidateGrocery,
  onClearSmartGrocerySnapshot,
  onStartStep,
  onPauseStep,
  onCompleteStep,
  onReopenStep,
  onExtendStep,
  onMuteAlarm,
  onMoveToMealDay,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [simPopoverOpen, setSimPopoverOpen] = useState(false);
  const simPopoverRef = useRef<HTMLDivElement | null>(null);

  // Recipes state
  const [recipeQuery, setRecipeQuery] = useState('');
  const [expandedDishId, setExpandedDishId] = useState<string | null>(
    mealItems[0]?.id ?? null
  );
  const [checkedIngKeys, setCheckedIngKeys] = useState<Set<string>>(() => new Set());
  const [notesExpanded, setNotesExpanded] = useState(false);

  // Timeline state
  const [timelineFilter, setTimelineFilter] = useState<'upcoming' | 'done'>('upcoming');
  const [prepBannerOpen, setPrepBannerOpen] = useState(true);

  // Prep state
  const [prepFilter, setPrepFilter] = useState<PrepLeadFilter>('all');

  useEffect(() => {
    if (!menuOpen && !simPopoverOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuOpen && menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
      if (
        simPopoverOpen &&
        simPopoverRef.current &&
        !simPopoverRef.current.contains(e.target as Node)
      ) {
        setSimPopoverOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setSimPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen, simPopoverOpen]);

  const applianceMap = useMemo(
    () => new Map(appliances.map((a) => [a.id, a])),
    [appliances]
  );

  const itemByDishName = useMemo(
    () => new Map(mealItems.map((it) => [it.name, it])),
    [mealItems]
  );

  const filteredRecipes = useMemo(() => {
    const q = recipeQuery.trim().toLowerCase();
    if (!q) return mealItems;
    return mealItems.filter((it) => {
      if (it.name.toLowerCase().includes(q) || it.course.toLowerCase().includes(q)) return true;
      if ((it.ingredients ?? []).some((l) => l.toLowerCase().includes(q))) return true;
      if ((it.recipeInstructions || it.convertedNotes || it.rawNotes).toLowerCase().includes(q)) {
        return true;
      }
      return false;
    });
  }, [mealItems, recipeQuery]);

  const timelineUpcoming = useMemo(
    () =>
      scheduledSteps
        .filter((s) => s.status !== 'done')
        .sort((a, b) => {
          const aAct = a.status === 'running' || a.status === 'paused' ? 0 : 1;
          const bAct = b.status === 'running' || b.status === 'paused' ? 0 : 1;
          if (aAct !== bAct) return aAct - bAct;
          return a.startMin - b.startMin || a.endMin - b.endMin;
        }),
    [scheduledSteps]
  );

  const timelineDone = useMemo(
    () =>
      scheduledSteps
        .filter((s) => s.status === 'done')
        .sort((a, b) => a.startMin - b.startMin),
    [scheduledSteps]
  );

  const prepCounts = useMemo(() => {
    const c: Record<PrepLeadFilter, number> = {
      all: prepAheadSteps.length,
      '2plus': 0,
      '1day': 0,
      flex: 0,
    };
    for (const s of prepAheadSteps) {
      const r = leadRank(s.prepAheadDaysBefore);
      if (r === 0) c['2plus'] += 1;
      else if (r === 1) c['1day'] += 1;
      else c.flex += 1;
    }
    return c;
  }, [prepAheadSteps]);

  const visiblePrepSteps = useMemo(() => {
    const def = PREP_FILTERS.find((f) => f.key === prepFilter) ?? PREP_FILTERS[0];
    return [...prepAheadSteps]
      .filter((s) => def.match(s.prepAheadDaysBefore))
      .sort((a, b) => {
        const rd = leadRank(a.prepAheadDaysBefore) - leadRank(b.prepAheadDaysBefore);
        if (rd !== 0) return rd;
        if (a.status === 'done' && b.status !== 'done') return 1;
        if (a.status !== 'done' && b.status === 'done') return -1;
        return a.dish.localeCompare(b.dish) || a.title.localeCompare(b.title);
      });
  }, [prepAheadSteps, prepFilter]);

  const toggleIngChecked = (key: string) => {
    setCheckedIngKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const timelineBadge =
    activeSteps.length > 0 ? activeSteps.length : timelineUpcoming.length;

  return (
    <div className="companion-shell" data-testid="companion-mode">
      {/* Slim Mobile Top Header */}
      <header className="companion-top-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 }}>
          <select
            className="companion-event-select"
            aria-label="Active event"
            value={activeEvent.id}
            onChange={(e) => onSelectEvent(e.target.value)}
          >
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.name}
              </option>
            ))}
          </select>
          <span
            className={`pill mono companion-serve-pill ${
              dinnerDeltaMin > 0 ? 'delayed' : 'ontime'
            }`}
          >
            {formatTimeMin(targetDinnerMin)}
            {dinnerDeltaMin > 0 ? ` +${dinnerDeltaMin}m` : ''}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
          {clockMode === 'planning' && (
            <div ref={simPopoverRef} style={{ position: 'relative' }}>
              <button
                type="button"
                className="companion-sim-pill"
                aria-expanded={simPopoverOpen}
                onClick={() => {
                  setMenuOpen(false);
                  setSimPopoverOpen((v) => !v);
                }}
                title="Event is in Planning (simulated clock) mode — tap to view or switch to live"
              >
                <Clock size={11} />
                <span>Planning</span>
              </button>
              {simPopoverOpen && (
                <div
                  className="companion-sim-popover"
                  aria-label="Planning mode details"
                >
                  <div className="companion-sim-popover-title">Planning Mode</div>
                  <div className="companion-sim-popover-meta">
                    Simulated time:{' '}
                    <strong className="mono">{formatTimeMin(nowMin)}</strong>{' '}
                    <span>({isAutoSim ? 'Auto' : 'Custom'})</span>
                  </div>
                  <div className="companion-sim-popover-note">
                    Clock mode syncs across all devices for this event.
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ width: '100%', justifyContent: 'center', fontSize: '0.78rem' }}
                    onClick={() => {
                      setSimPopoverOpen(false);
                      onChangeClockMode('execution');
                    }}
                  >
                    <Clock size={13} /> Switch to Execution (Live)
                  </button>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            className={`btn btn-secondary companion-icon-btn ${
              syncStatus === 'conflict' || syncStatus === 'error'
                ? 'sync-conflict'
                : hasUnsyncedChanges || hasRemoteUpdate || syncStatus === 'pending'
                ? 'sync-dirty'
                : ''
            }`}
            onClick={onOpenSync}
            aria-label="Cloud Sync"
            title={
              syncStatus === 'conflict'
                ? 'Sync conflict — tap to resolve'
                : syncStatus === 'syncing'
                ? 'Syncing...'
                : syncStatus === 'offline'
                ? 'Offline — changes queued locally'
                : hasRemoteUpdate
                ? 'Newer cloud backup available'
                : hasUnsyncedChanges
                ? 'Unsynced local changes'
                : 'Cloud Sync (in sync)'
            }
          >
            {syncStatus === 'syncing' ? (
              <RefreshCw size={16} className="spin-icon" />
            ) : syncStatus === 'offline' ? (
              <CloudOff size={16} />
            ) : (
              <Cloud size={16} />
            )}
            {(hasUnsyncedChanges ||
              hasRemoteUpdate ||
              syncStatus === 'conflict' ||
              syncStatus === 'error' ||
              syncStatus === 'pending') && (
              <span
                className="sync-dirty-dot"
                style={
                  syncStatus === 'conflict' || syncStatus === 'error'
                    ? { background: 'var(--status-crimson)' }
                    : undefined
                }
              />
            )}
          </button>

          <div ref={menuRef} style={{ position: 'relative' }}>
            <button
              type="button"
              className="btn btn-secondary companion-icon-btn"
              onClick={() => {
                setSimPopoverOpen(false);
                setMenuOpen((v) => !v);
              }}
              aria-label="Companion menu"
              aria-expanded={menuOpen}
            >
              <MoreHorizontal size={16} />
            </button>
            {menuOpen && (
              <div className="companion-menu-popover" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  className="companion-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onChangeClockMode(clockMode === 'planning' ? 'execution' : 'planning');
                  }}
                >
                  <Clock size={15} />
                  {clockMode === 'planning'
                    ? 'Switch to Execution (Live)'
                    : 'Switch to Planning Mode'}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="companion-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onSwitchToFullView();
                  }}
                >
                  <Monitor size={15} /> Switch to Full View
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="companion-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenEvents();
                  }}
                >
                  <Calendar size={15} /> Events &amp; Notes
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="companion-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onToggleSound();
                  }}
                >
                  {soundEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
                  {soundEnabled ? 'Sound On' : 'Sound Muted'}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="companion-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenSettings();
                  }}
                >
                  <Settings size={15} /> Settings
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Pinned Mini Active Timers Strip (visible across all tabs) */}
      {activeSteps.length > 0 && (
        <div className="companion-timer-strip" role="region" aria-label="Active Timers">
          {activeSteps.map((s) => {
            const dishColor = getDishColorByName(s.dish, dishColorMap);
            const isUntimed = s.requiresTimer === false;
            const isOvertime = !isUntimed && s.status === 'running' && s.remainingSec <= 0;
            const isRinging = isOvertime && !mutedAlarms.has(s.id);
            return (
              <div
                key={s.id}
                className={`companion-timer-chip ${isRinging ? 'is-ringing' : ''}`}
                style={{ borderLeft: `3px solid ${dishColor}` }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="companion-timer-title">{s.title}</div>
                  <div className="mono companion-timer-clock">
                    {isUntimed ? 'In progress' : formatCountdownSec(s.remainingSec)}
                    {isOvertime && <span style={{ marginLeft: 5, color: 'var(--status-crimson)' }}>OVER</span>}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                  {isRinging && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: '4px 7px', fontSize: '0.7rem' }}
                      onClick={() => onMuteAlarm(s.id)}
                    >
                      Silence
                    </button>
                  )}
                  {!isUntimed && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: '4px 7px', fontSize: '0.7rem' }}
                      onClick={() => onExtendStep(s.id, 5)}
                    >
                      +5m
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ padding: '4px 7px', fontSize: '0.7rem' }}
                    aria-label={s.status === 'running' ? 'Pause timer' : 'Resume timer'}
                    onClick={() =>
                      s.status === 'running' ? onPauseStep(s.id) : onStartStep(s.id)
                    }
                  >
                    {s.status === 'running' ? <Pause size={12} /> : <Play size={12} />}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ padding: '4px 8px', fontSize: '0.7rem' }}
                    onClick={() => onCompleteStep(s.id)}
                  >
                    <Check size={12} /> Done
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Main Scrollable Tab Content */}
      <main className="companion-body">
        {activeTab === 'grocery' && (
          <GroceryListView
            eventName={activeEvent.name}
            mealItems={mealItems}
            listResult={groceryList}
            groceryState={activeEvent.groceryState}
            dishColorMap={dishColorMap}
            hasApiKey={hasApiKey}
            consolidating={groceryConsolidating}
            onSetStatus={onSetGroceryStatus}
            onSetExtra={onSetGroceryExtra}
            onSetOnHand={onSetGroceryOnHand}
            onAddManualItem={onAddManualGrocery}
            onSetManualStatus={onSetManualGroceryStatus}
            onSetManualOnHand={onSetManualGroceryOnHand}
            onDeleteManualItem={onDeleteManualGrocery}
            onSmartConsolidate={onSmartConsolidateGrocery}
            onClearSmartSnapshot={onClearSmartGrocerySnapshot}
            onEditDish={onEditDish}
            onNotify={onNotify}
          />
        )}

        {activeTab === 'recipes' && (
          <div className="companion-section" role="region" aria-label="Recipes">
            <div className="companion-search-wrap">
              <Search size={14} color="var(--ink-muted)" />
              <input
                type="search"
                value={recipeQuery}
                onChange={(e) => setRecipeQuery(e.target.value)}
                placeholder="Search dishes or ingredients..."
                aria-label="Search recipes"
              />
            </div>

            {activeEvent.notes?.trim() && (
              <div className="companion-notes-box">
                <button
                  type="button"
                  className="companion-notes-toggle"
                  onClick={() => setNotesExpanded((v) => !v)}
                  aria-expanded={notesExpanded}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <StickyNote size={13} color="var(--accent-brass)" />
                    Event Notes
                  </span>
                  {notesExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>
                {notesExpanded && (
                  <div className="companion-notes-body">{activeEvent.notes}</div>
                )}
              </div>
            )}

            {filteredRecipes.length === 0 ? (
              <div className="prep-ahead-empty" style={{ padding: '24px 16px' }}>
                <BookOpen size={24} color="var(--ink-muted)" />
                <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>No matching dishes</div>
              </div>
            ) : (
              filteredRecipes.map((item) => {
                const dishColor = getDishColorByName(item.name, dishColorMap);
                const isExpanded = expandedDishId === item.id;
                const mult =
                  item.portionMultiplier && item.portionMultiplier > 0
                    ? item.portionMultiplier
                    : 1;
                const scaledIngs = scaleIngredients(
                  (item.ingredients ?? []).filter((l) => l.trim()),
                  mult
                );
                const recipeUrl = normalizeRecipeUrl(item.sourceUrl);
                const dishSteps = scheduledSteps
                  .filter((s) => s.dish === item.name)
                  .sort((a, b) => a.startMin - b.startMin);
                const instructionsText = (
                  item.recipeInstructions ||
                  item.convertedNotes ||
                  item.rawNotes ||
                  ''
                ).trim();

                return (
                  <article
                    key={item.id}
                    className="companion-recipe-card"
                    style={{ borderLeft: `4px solid ${dishColor}` }}
                  >
                    <button
                      type="button"
                      className="companion-recipe-header"
                      aria-expanded={isExpanded}
                      onClick={() => setExpandedDishId(isExpanded ? null : item.id)}
                    >
                      <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                        <div className="companion-recipe-title">{item.name}</div>
                        <div className="dish-col-subtitle" style={{ marginTop: 4 }}>
                          <span
                            className="dish-course-chip"
                            style={{
                              background: `${dishColor}18`,
                              color: dishColor,
                              borderColor: `${dishColor}40`,
                            }}
                          >
                            {item.course}
                          </span>
                          {Math.abs(mult - 1) > 1e-4 && (
                            <span className="pill mono" style={{ background: 'var(--bg-subtle)' }}>
                              {mult}x
                            </span>
                          )}
                          {item.servings && <span>{item.servings}</span>}
                          {(item.actualWeight || item.baseWeight) && (
                            <span className="pill mono" style={{ background: 'var(--bg-subtle)' }}>
                              {formatWeightLabel(item.actualWeight ?? item.baseWeight, item.weightUnit)}
                            </span>
                          )}
                          {item.safeInternalTempF !== undefined && (
                            <span className="pill temp">
                              <Thermometer size={9} /> {item.safeInternalTempF}°F
                            </span>
                          )}
                          {recipeUrl && (
                            <a
                              href={recipeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="dish-recipe-link"
                              title={`Open recipe: ${recipeUrl}`}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <ExternalLink size={10} /> Recipe
                            </a>
                          )}
                        </div>
                      </div>
                      {isExpanded ? (
                        <ChevronDown size={16} color="var(--ink-muted)" />
                      ) : (
                        <ChevronRight size={16} color="var(--ink-muted)" />
                      )}
                    </button>

                    {isExpanded && (
                      <div className="companion-recipe-body">
                        {scaledIngs.length > 0 && (
                          <div>
                            <div className="section-label" style={{ marginBottom: 6 }}>
                              <span>Ingredients ({scaledIngs.length})</span>
                              <span style={{ textTransform: 'none', letterSpacing: 'normal', fontWeight: 500 }}>
                                Tap to check off
                              </span>
                            </div>
                            <ul className="companion-ing-list">
                              {scaledIngs.map((line, idx) => {
                                const ingKey = `${item.id}:${idx}`;
                                const checked = checkedIngKeys.has(ingKey);
                                return (
                                  <li key={ingKey}>
                                    <button
                                      type="button"
                                      className={`companion-ing-item ${checked ? 'is-checked' : ''}`}
                                      onClick={() => toggleIngChecked(ingKey)}
                                    >
                                      <span
                                        className={`dish-step-check ${checked ? 'checked' : ''}`}
                                        style={
                                          checked
                                            ? { background: dishColor, borderColor: dishColor }
                                            : undefined
                                        }
                                      >
                                        {checked && <Check size={10} strokeWidth={3} />}
                                      </span>
                                      <span>{line}</span>
                                    </button>
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        )}

                        {instructionsText && (
                          <div>
                            <div className="section-label" style={{ marginBottom: 4 }}>
                              Instructions / Notes
                            </div>
                            <div className="companion-recipe-text">{instructionsText}</div>
                          </div>
                        )}

                        {item.prepAheadNotes?.trim() && (
                          <div className="prep-storage-note">
                            <Refrigerator size={13} style={{ flexShrink: 0, marginTop: 2 }} />
                            <span>{item.prepAheadNotes}</span>
                          </div>
                        )}

                        {dishSteps.length > 0 && (
                          <div>
                            <div className="section-label" style={{ marginBottom: 6 }}>
                              Scheduled Steps ({dishSteps.length})
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                              {dishSteps.map((s) => {
                                const app = applianceMap.get(s.resolvedApplianceId || s.applianceId);
                                return (
                                  <div key={s.id} className="companion-mini-step">
                                    <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--ink-secondary)', flexShrink: 0 }}>
                                      {formatTimeMin(s.startMin)}
                                    </span>
                                    <span
                                      style={{
                                        flex: 1,
                                        minWidth: 0,
                                        fontSize: '0.78rem',
                                        textDecoration: s.status === 'done' ? 'line-through' : undefined,
                                        color: s.status === 'done' ? 'var(--ink-muted)' : 'var(--ink-primary)',
                                      }}
                                    >
                                      {s.title}
                                      {app ? ` · ${app.name}` : ''}
                                      {s.temperature !== undefined ? ` (${s.temperature}°F)` : ''}
                                    </span>
                                    <span className="mono" style={{ fontSize: '0.7rem', color: 'var(--ink-muted)' }}>
                                      {formatDuration(s.durationMin)}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>
        )}

        {activeTab === 'timeline' && (
          <div className="companion-section" role="region" aria-label="General Timeline">
            {incompletePrepAheadSteps.length > 0 && (
              <div className="prep-ahead-banner">
                <button
                  type="button"
                  className="prep-ahead-banner-header"
                  onClick={() => setPrepBannerOpen((v) => !v)}
                  aria-expanded={prepBannerOpen}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Refrigerator size={13} color="var(--accent-brass)" />
                    Unfinished Prep-Ahead ({incompletePrepAheadSteps.length})
                  </span>
                  {prepBannerOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>
                {prepBannerOpen && (
                  <div className="prep-ahead-banner-list">
                    {incompletePrepAheadSteps.map((ps) => {
                      const c = getDishColorByName(ps.dish, dishColorMap);
                      return (
                        <div key={ps.id} className="prep-ahead-banner-item">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', flex: 1, minWidth: 0 }}>
                            <span className="dish-badge-dot" style={{ background: c }} />
                            <span style={{ fontWeight: 600, fontSize: '0.78rem' }}>{ps.title}</span>
                          </div>
                          <div style={{ display: 'flex', gap: 5 }}>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ padding: '4px 8px', fontSize: '0.72rem' }}
                              onClick={() => onCompleteStep(ps.id)}
                            >
                              <Check size={11} /> Mark Done
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ padding: '4px 8px', fontSize: '0.72rem' }}
                              onClick={() => onMoveToMealDay(ps.id)}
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

            <div className="companion-subtoolbar">
              <div className="grocery-mode-toggle" role="tablist" aria-label="Timeline filter">
                <button
                  type="button"
                  role="tab"
                  aria-selected={timelineFilter === 'upcoming'}
                  className={`grocery-mode-btn ${timelineFilter === 'upcoming' ? 'active' : ''}`}
                  onClick={() => setTimelineFilter('upcoming')}
                >
                  Upcoming &amp; Live ({timelineUpcoming.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={timelineFilter === 'done'}
                  className={`grocery-mode-btn ${timelineFilter === 'done' ? 'active' : ''}`}
                  onClick={() => setTimelineFilter('done')}
                >
                  Done ({timelineDone.length})
                </button>
              </div>
              <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
                Now {formatTimeMin(nowMin)}
              </span>
            </div>

            {(timelineFilter === 'upcoming' ? timelineUpcoming : timelineDone).length === 0 ? (
              <div className="prep-ahead-empty" style={{ padding: '24px 16px' }}>
                <Clock size={24} color="var(--ink-muted)" />
                <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                  {timelineFilter === 'upcoming'
                    ? 'All meal-day steps complete!'
                    : 'No completed steps yet'}
                </div>
              </div>
            ) : (
              (timelineFilter === 'upcoming' ? timelineUpcoming : timelineDone).map((s) => {
                const dishColor = getDishColorByName(s.dish, dishColorMap);
                const app = applianceMap.get(s.resolvedApplianceId || s.applianceId);
                const isActive = s.status === 'running' || s.status === 'paused';
                const isUntimed = s.requiresTimer === false;
                const isOvertime = !isUntimed && s.status === 'running' && s.remainingSec <= 0;
                const isRinging = isOvertime && !mutedAlarms.has(s.id);
                const prereqsDone = s.effectivePrereqs.every(
                  (id) => scheduledSteps.find((p) => p.id === id)?.status === 'done'
                );
                const isReady = s.status === 'pending' && prereqsDone && nowMin >= s.startMin;
                const isOverdue = isReady && nowMin > s.startMin + 5;

                return (
                  <article
                    key={s.id}
                    className={[
                      'companion-step-card',
                      s.status === 'done' ? 'is-done' : '',
                      isActive ? 'is-active' : '',
                      isRinging ? 'is-ringing' : '',
                      !isActive && isOverdue ? 'is-overdue' : !isActive && isReady ? 'is-ready' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    style={{ borderLeft: `4px solid ${dishColor}` }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                      <span
                        className="dish-badge"
                        style={{
                          background: `${dishColor}18`,
                          color: dishColor,
                          borderColor: `${dishColor}45`,
                        }}
                      >
                        <span className="dish-badge-dot" style={{ background: dishColor }} />
                        {s.dish}
                      </span>
                      <span className="mono" style={{ fontSize: '0.74rem', color: 'var(--ink-secondary)', fontWeight: 600 }}>
                        {formatTimeMin(s.startMin)} – {formatTimeMin(s.endMin)}
                      </span>
                    </div>

                    <div style={{ fontWeight: 700, fontSize: '0.9rem', textDecoration: s.status === 'done' ? 'line-through' : undefined }}>
                      {s.title}
                    </div>

                    <div className="dish-step-meta">
                      <span>{formatDuration(s.durationMin + (s.addedMin || 0))}</span>
                      {app && <span>· {app.name}</span>}
                      {s.temperature !== undefined && (
                        <span className="pill temp">
                          <Flame size={9} /> {s.temperature}°F
                        </span>
                      )}
                      {isOverdue && (
                        <span className="pill delayed">OVERDUE +{nowMin - s.startMin}m</span>
                      )}
                      {!isOverdue && isReady && (
                        <span className="pill ontime">READY</span>
                      )}
                      {s.pulledUpMin && s.pulledUpMin > 0 && s.status === 'pending' && (
                        <span className="pill early">Early -{s.pulledUpMin}m</span>
                      )}
                      {s.isDelayed && s.status !== 'done' && (
                        <span className="pill delayed">+{s.delayMin}m</span>
                      )}
                    </div>

                    {s.notes && (
                      <div style={{ fontSize: '0.76rem', color: 'var(--ink-secondary)', lineHeight: 1.35 }}>
                        {s.notes}
                      </div>
                    )}

                    <div className="companion-step-actions">
                      {isActive && (
                        <>
                          <span className="mono" style={{ fontSize: '0.92rem', fontWeight: 700, marginRight: 'auto' }}>
                            {isUntimed ? 'In progress' : formatCountdownSec(s.remainingSec)}
                          </span>
                          {isRinging && (
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ padding: '6px 10px', fontSize: '0.76rem' }}
                              onClick={() => onMuteAlarm(s.id)}
                            >
                              Silence
                            </button>
                          )}
                          {!isUntimed && (
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ padding: '6px 10px', fontSize: '0.76rem' }}
                              onClick={() => onExtendStep(s.id, 5)}
                            >
                              +5m
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ padding: '6px 10px', fontSize: '0.76rem' }}
                            onClick={() =>
                              s.status === 'running' ? onPauseStep(s.id) : onStartStep(s.id)
                            }
                          >
                            {s.status === 'running' ? <Pause size={13} /> : <Play size={13} />}
                            {s.status === 'running' ? 'Pause' : 'Resume'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary"
                            style={{ padding: '6px 12px', fontSize: '0.76rem' }}
                            onClick={() => onCompleteStep(s.id)}
                          >
                            <Check size={13} /> Done
                          </button>
                        </>
                      )}

                      {s.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            className="btn btn-primary"
                            style={{ padding: '6px 12px', fontSize: '0.76rem' }}
                            onClick={() => onStartStep(s.id)}
                          >
                            <Play size={13} /> {isUntimed ? 'Begin' : 'Start'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ padding: '6px 12px', fontSize: '0.76rem' }}
                            onClick={() => onCompleteStep(s.id)}
                          >
                            <Check size={13} /> Done
                          </button>
                        </>
                      )}

                      {s.status === 'done' && (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: '6px 12px', fontSize: '0.76rem' }}
                          onClick={() => onReopenStep(s.id)}
                        >
                          Reopen
                        </button>
                      )}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        )}

        {activeTab === 'prep' && (
          <div className="companion-section" role="region" aria-label="Prep-Ahead">
            <div className="prep-lead-filter" role="tablist" aria-label="Filter by target lead time" style={{ alignSelf: 'flex-start', flexWrap: 'wrap' }}>
              {PREP_FILTERS.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  role="tab"
                  aria-selected={prepFilter === f.key}
                  className={`prep-lead-filter-btn ${prepFilter === f.key ? 'active' : ''}`}
                  onClick={() => setPrepFilter(f.key)}
                >
                  {f.label}
                  <span className="mono" style={{ opacity: 0.78 }}>
                    {prepCounts[f.key]}
                  </span>
                </button>
              ))}
            </div>

            {prepAheadSteps.length === 0 ? (
              <div className="prep-ahead-empty" style={{ padding: '24px 16px' }}>
                <Refrigerator size={26} color="var(--ink-muted)" />
                <div style={{ fontWeight: 600, fontSize: '0.92rem', marginTop: 4 }}>
                  No Prep-Ahead steps yet
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)' }}>
                  Move make-ahead steps from Full View to track them here before meal day.
                </div>
              </div>
            ) : visiblePrepSteps.length === 0 ? (
              <div className="prep-ahead-empty" style={{ padding: '20px 16px' }}>
                <div style={{ fontWeight: 600, fontSize: '0.88rem' }}>
                  No Prep-Ahead steps in this filter
                </div>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ fontSize: '0.76rem', marginTop: 6 }}
                  onClick={() => setPrepFilter('all')}
                >
                  Show All ({prepAheadSteps.length})
                </button>
              </div>
            ) : (
              visiblePrepSteps.map((s) => {
                const dishColor = getDishColorByName(s.dish, dishColorMap);
                const parentItem = itemByDishName.get(s.dish);
                const recipeUrl = normalizeRecipeUrl(parentItem?.sourceUrl);
                const isActive = s.status === 'running' || s.status === 'paused';
                const isUntimed = s.requiresTimer === false;
                const isOvertime = !isUntimed && s.status === 'running' && s.remainingSec <= 0;
                const isRinging = isOvertime && !mutedAlarms.has(s.id);

                return (
                  <article
                    key={s.id}
                    className={[
                      'companion-step-card',
                      s.status === 'done' ? 'is-done' : '',
                      isActive ? 'is-active' : '',
                      isRinging ? 'is-ringing' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    style={{ borderLeft: `4px solid ${dishColor}` }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span
                        className="dish-badge"
                        style={{
                          background: `${dishColor}18`,
                          color: dishColor,
                          borderColor: `${dishColor}45`,
                        }}
                      >
                        <span className="dish-badge-dot" style={{ background: dishColor }} />
                        {s.dish}
                      </span>
                      <span className="pill prep-ahead">
                        {formatDaysBeforeShort(s.prepAheadDaysBefore ?? 1)}
                      </span>
                      {recipeUrl && (
                        <a
                          href={recipeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="dish-recipe-link"
                          title={`Open recipe: ${recipeUrl}`}
                        >
                          <ExternalLink size={10} /> Recipe
                        </a>
                      )}
                    </div>

                    <div style={{ fontWeight: 700, fontSize: '0.9rem', textDecoration: s.status === 'done' ? 'line-through' : undefined }}>
                      {s.title}
                    </div>

                    <div className="dish-step-meta">
                      <span>{formatDuration(s.durationMin + (s.addedMin || 0))}</span>
                      {s.temperature !== undefined && (
                        <span className="pill temp">
                          <Flame size={9} /> {s.temperature}°F
                        </span>
                      )}
                    </div>

                    {s.preservationNotes && (
                      <div className="prep-storage-note">
                        <Refrigerator size={12} style={{ flexShrink: 0, marginTop: 2 }} />
                        <span>{s.preservationNotes}</span>
                      </div>
                    )}

                    <div className="companion-step-actions">
                      {isActive && (
                        <>
                          <span className="mono" style={{ fontSize: '0.92rem', fontWeight: 700, marginRight: 'auto' }}>
                            {isUntimed ? 'In progress' : formatCountdownSec(s.remainingSec)}
                          </span>
                          {!isUntimed && (
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ padding: '6px 10px', fontSize: '0.76rem' }}
                              onClick={() => onExtendStep(s.id, 5)}
                            >
                              +5m
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ padding: '6px 10px', fontSize: '0.76rem' }}
                            onClick={() =>
                              s.status === 'running' ? onPauseStep(s.id) : onStartStep(s.id)
                            }
                          >
                            {s.status === 'running' ? <Pause size={13} /> : <Play size={13} />}
                            {s.status === 'running' ? 'Pause' : 'Resume'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary"
                            style={{ padding: '6px 12px', fontSize: '0.76rem' }}
                            onClick={() => onCompleteStep(s.id)}
                          >
                            <Check size={13} /> Done
                          </button>
                        </>
                      )}

                      {s.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            className="btn btn-primary"
                            style={{ padding: '6px 12px', fontSize: '0.76rem' }}
                            onClick={() => onStartStep(s.id)}
                          >
                            <Play size={13} /> {isUntimed ? 'Begin' : 'Start'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ padding: '6px 12px', fontSize: '0.76rem' }}
                            onClick={() => onCompleteStep(s.id)}
                          >
                            <Check size={13} /> Done
                          </button>
                        </>
                      )}

                      {s.status === 'done' && (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: '6px 12px', fontSize: '0.76rem' }}
                          onClick={() => onReopenStep(s.id)}
                        >
                          Reopen
                        </button>
                      )}

                      <button
                        type="button"
                        className="btn btn-ghost"
                        style={{ padding: '6px 8px', fontSize: '0.74rem', marginLeft: isActive ? undefined : 'auto' }}
                        onClick={() => onMoveToMealDay(s.id)}
                      >
                        <ArrowRightLeft size={12} /> Meal Day
                      </button>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        )}
      </main>

      {/* Fixed Bottom Navigation Bar */}
      <nav className="companion-bottom-nav" role="tablist" aria-label="Companion navigation">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'grocery'}
          className={`companion-nav-btn ${activeTab === 'grocery' ? 'active' : ''}`}
          onClick={() => onChangeTab('grocery')}
        >
          <span className="companion-nav-icon-wrap">
            <ShoppingCart size={19} />
            {groceryNeedCount > 0 && (
              <span className="companion-nav-badge">{groceryNeedCount}</span>
            )}
          </span>
          <span>Grocery</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'recipes'}
          className={`companion-nav-btn ${activeTab === 'recipes' ? 'active' : ''}`}
          onClick={() => onChangeTab('recipes')}
        >
          <span className="companion-nav-icon-wrap">
            <BookOpen size={19} />
            {mealItems.length > 0 && (
              <span className="companion-nav-badge muted">{mealItems.length}</span>
            )}
          </span>
          <span>Recipes</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'timeline'}
          className={`companion-nav-btn ${activeTab === 'timeline' ? 'active' : ''}`}
          onClick={() => onChangeTab('timeline')}
        >
          <span className="companion-nav-icon-wrap">
            <Clock size={19} />
            {timelineBadge > 0 && (
              <span
                className={`companion-nav-badge ${activeSteps.length > 0 ? 'live' : 'muted'}`}
              >
                {timelineBadge}
              </span>
            )}
          </span>
          <span>Timeline</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'prep'}
          className={`companion-nav-btn ${activeTab === 'prep' ? 'active' : ''}`}
          onClick={() => onChangeTab('prep')}
        >
          <span className="companion-nav-icon-wrap">
            <Refrigerator size={19} />
            {incompletePrepAheadSteps.length > 0 && (
              <span className="companion-nav-badge pending">
                {incompletePrepAheadSteps.length}
              </span>
            )}
          </span>
          <span>Prep</span>
        </button>
      </nav>
    </div>
  );
};
