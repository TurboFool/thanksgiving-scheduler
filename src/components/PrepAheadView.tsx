import React, { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  Edit3,
  ExternalLink,
  Flame,
  Pause,
  Play,
  Refrigerator,
  Sparkles,
} from 'lucide-react';
import type { Appliance, MealItem, MealStep } from '../types';
import { formatCountdownSec, formatDuration } from '../scheduler';
import { normalizeRecipeUrl } from '../recipeScaler';
import { getDishColorByName } from '../dishColors';
import { formatDaysBeforeShort } from '../prepAhead';

interface PrepAheadViewProps {
  mealItems: MealItem[];
  prepAheadSteps: MealStep[];
  candidateSteps: MealStep[];
  appliances: Appliance[];
  dishColorMap: Map<string, string>;
  mutedAlarms: Set<string>;
  hoveredDish: string | null;
  suggestLoading: boolean;
  hasApiKey: boolean;
  onHoverDish: (dishName: string | null) => void;
  onEditDish: (item: MealItem) => void;
  onSelectStep: (step: MealStep) => void;
  onStartStep: (stepId: string) => void;
  onPauseStep: (stepId: string) => void;
  onCompleteStep: (stepId: string) => void;
  onReopenStep: (stepId: string) => void;
  onExtendStep: (stepId: string, extraMin: number) => void;
  onMuteAlarm: (stepId: string) => void;
  onMoveToMealDay: (stepId: string) => void;
  onMoveToPrepAhead: (stepId: string, defaultDays?: number) => void;
  onMoveAllCandidates: () => void;
  onUpdateDaysBefore: (stepId: string, days: number) => void;
  onSuggestPrepAhead: () => void;
}

type LeadFilter = 'all' | '2plus' | '1day' | 'flex';

const LEAD_FILTERS: Array<{
  key: LeadFilter;
  label: string;
  match: (days: number | undefined) => boolean;
}> = [
  { key: 'all', label: 'All', match: () => true },
  { key: '2plus', label: '2+ Days', match: (d) => (d ?? 1) >= 2 },
  { key: '1day', label: '1 Day', match: (d) => (d ?? 1) === 1 },
  { key: 'flex', label: 'Flexible', match: (d) => (d ?? 1) <= 0 },
];

function leadSortRank(days: number | undefined): number {
  const val = days ?? 1;
  if (val >= 2) return 0;
  if (val === 1) return 1;
  return 2;
}

interface PrepAheadLane {
  key: string;
  dishName: string;
  item: MealItem | null;
  steps: MealStep[];
  allDishPrepSteps: MealStep[];
}

export const PrepAheadView: React.FC<PrepAheadViewProps> = ({
  mealItems,
  prepAheadSteps,
  candidateSteps,
  appliances,
  dishColorMap,
  mutedAlarms,
  hoveredDish,
  suggestLoading,
  hasApiKey,
  onHoverDish,
  onEditDish,
  onSelectStep,
  onStartStep,
  onPauseStep,
  onCompleteStep,
  onReopenStep,
  onExtendStep,
  onMuteAlarm,
  onMoveToMealDay,
  onMoveToPrepAhead,
  onMoveAllCandidates,
  onUpdateDaysBefore,
  onSuggestPrepAhead,
}) => {
  const [candidatesExpanded, setCandidatesExpanded] = useState(true);
  const [leadFilter, setLeadFilter] = useState<LeadFilter>('all');

  const applianceMap = useMemo(
    () => new Map(appliances.map((a) => [a.id, a])),
    [appliances]
  );

  const doneCount = prepAheadSteps.filter((s) => s.status === 'done').length;

  const filterCounts = useMemo(() => {
    const counts: Record<LeadFilter, number> = {
      all: prepAheadSteps.length,
      '2plus': 0,
      '1day': 0,
      flex: 0,
    };
    for (const s of prepAheadSteps) {
      const rank = leadSortRank(s.prepAheadDaysBefore);
      if (rank === 0) counts['2plus'] += 1;
      else if (rank === 1) counts['1day'] += 1;
      else counts.flex += 1;
    }
    return counts;
  }, [prepAheadSteps]);

  const activeFilterDef = LEAD_FILTERS.find((f) => f.key === leadFilter) ?? LEAD_FILTERS[0];

  const lanes = useMemo<PrepAheadLane[]>(() => {
    const byDishAll = new Map<string, MealStep[]>();
    for (const s of prepAheadSteps) {
      const dishKey = s.dish || 'Other Prep';
      const arr = byDishAll.get(dishKey) ?? [];
      arr.push(s);
      byDishAll.set(dishKey, arr);
    }

    const sortSteps = (list: MealStep[]) =>
      [...list].sort((a, b) => {
        const rankDiff = leadSortRank(a.prepAheadDaysBefore) - leadSortRank(b.prepAheadDaysBefore);
        if (rankDiff !== 0) return rankDiff;
        if (a.status === 'done' && b.status !== 'done') return 1;
        if (a.status !== 'done' && b.status === 'done') return -1;
        return a.title.localeCompare(b.title);
      });

    const result: PrepAheadLane[] = [];
    const seenDishes = new Set<string>();

    for (const item of mealItems) {
      const allForDish = byDishAll.get(item.name) ?? [];
      seenDishes.add(item.name);
      const matching = sortSteps(allForDish.filter((s) => activeFilterDef.match(s.prepAheadDaysBefore)));
      if (matching.length > 0) {
        result.push({
          key: item.id,
          dishName: item.name,
          item,
          steps: matching,
          allDishPrepSteps: allForDish,
        });
      }
    }

    for (const [dishName, allForDish] of byDishAll.entries()) {
      if (seenDishes.has(dishName)) continue;
      const matching = sortSteps(allForDish.filter((s) => activeFilterDef.match(s.prepAheadDaysBefore)));
      if (matching.length > 0) {
        result.push({
          key: `fallback-${dishName}`,
          dishName,
          item: null,
          steps: matching,
          allDishPrepSteps: allForDish,
        });
      }
    }

    return result;
  }, [mealItems, prepAheadSteps, activeFilterDef]);

  const filteredStepCount = lanes.reduce((sum, lane) => sum + lane.steps.length, 0);

  return (
    <div className="prep-ahead-view" role="region" aria-label="Prep-Ahead Workspace">
      {/* Header Toolbar with Lead-Time Filter Bar */}
      <div className="prep-ahead-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: '0.9rem' }}>
            <Refrigerator size={16} color="var(--accent-sage)" />
            Pre-Meal-Day Prep
          </span>
          <span className="mono" style={{ fontSize: '0.76rem', color: 'var(--ink-secondary)' }}>
            {doneCount}/{prepAheadSteps.length} done
          </span>
          <span style={{ fontSize: '0.74rem', color: 'var(--ink-muted)' }}>
            Runs off your Meal-Day timeline with full live timers &amp; alarms.
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {prepAheadSteps.length > 0 && (
            <div className="prep-lead-filter" role="tablist" aria-label="Filter by target lead time">
              {LEAD_FILTERS.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  role="tab"
                  aria-selected={leadFilter === f.key}
                  className={`prep-lead-filter-btn ${leadFilter === f.key ? 'active' : ''}`}
                  onClick={() => setLeadFilter(f.key)}
                >
                  {f.label}
                  <span className="mono" style={{ opacity: 0.78 }}>
                    {filterCounts[f.key]}
                  </span>
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: '5px 11px', fontSize: '0.76rem' }}
            onClick={onSuggestPrepAhead}
            disabled={suggestLoading}
            title={
              hasApiKey
                ? 'Scan Meal-Day steps with Gemini (falls back to local heuristics) to flag safe prep-ahead tasks'
                : 'Scan Meal-Day steps using offline culinary heuristics to flag safe prep-ahead tasks'
            }
          >
            <Sparkles size={13} color="var(--accent-sage)" />
            {suggestLoading ? 'Scanning...' : 'Suggest Prep-Ahead'}
          </button>
        </div>
      </div>

      {/* Categorized Vertical Dish Lanes */}
      {prepAheadSteps.length === 0 ? (
        <div className="prep-ahead-empty">
          <CalendarClock size={28} color="var(--ink-muted)" />
          <div style={{ fontWeight: 600, fontSize: '0.95rem', marginTop: 6 }}>
            No steps moved to Prep-Ahead yet
          </div>
          <div style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', maxWidth: 420 }}>
            Move make-ahead steps (like sauces, overnight brining, or chopped veggies) off your
            Meal-Day schedule. They stay synced with live timers, audio bells, and your Dish Board.
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
            <button
              type="button"
              className="btn btn-primary"
              style={{ fontSize: '0.78rem' }}
              onClick={onSuggestPrepAhead}
              disabled={suggestLoading}
            >
              <Sparkles size={13} />
              {suggestLoading ? 'Scanning...' : 'Suggest Prep-Ahead'}
            </button>
            {candidateSteps.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ fontSize: '0.78rem' }}
                onClick={onMoveAllCandidates}
              >
                Move All {candidateSteps.length} Flagged Step{candidateSteps.length === 1 ? '' : 's'}
              </button>
            )}
          </div>
        </div>
      ) : filteredStepCount === 0 ? (
        <div className="prep-ahead-empty" style={{ padding: '24px 18px' }}>
          <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>
            No Prep-Ahead steps in “{activeFilterDef.label}”
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ fontSize: '0.76rem', marginTop: 8 }}
            onClick={() => setLeadFilter('all')}
          >
            Show All ({prepAheadSteps.length})
          </button>
        </div>
      ) : (
        <div className="prep-ahead-board-scroll" role="region" aria-label="Prep-Ahead Dish Lanes">
          <div className="dish-board-grid">
            {lanes.map((lane) => {
              const dishColor = getDishColorByName(lane.dishName, dishColorMap);
              const isHovered = hoveredDish === lane.dishName;
              const laneDone = lane.steps.filter((s) => s.status === 'done').length;
              const laneTotal = lane.steps.length;
              const lanePct = laneTotal > 0 ? Math.round((laneDone / laneTotal) * 100) : 0;
              const recipeUrl = normalizeRecipeUrl(lane.item?.sourceUrl);

              return (
                <section
                  key={lane.key}
                  className={`dish-col ${isHovered ? 'is-hovered' : ''}`}
                  onMouseEnter={() => onHoverDish(lane.dishName)}
                  onMouseLeave={() => onHoverDish(null)}
                >
                  {/* Sticky Dish Lane Header */}
                  <header
                    className="dish-col-header"
                    style={{ borderTop: `4px solid ${dishColor}` }}
                  >
                    <div className="dish-col-title-row">
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <h3 className="dish-col-title" title={lane.dishName}>
                          {lane.dishName}
                        </h3>
                        <div className="dish-col-subtitle">
                          {lane.item && (
                            <span
                              className="dish-course-chip"
                              style={{
                                background: `${dishColor}18`,
                                color: dishColor,
                                borderColor: `${dishColor}40`,
                              }}
                            >
                              {lane.item.course}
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
                      {lane.item && (
                        <button
                          type="button"
                          className="btn btn-ghost"
                          style={{ padding: '3px 7px', fontSize: '0.72rem', flexShrink: 0 }}
                          onClick={() => lane.item && onEditDish(lane.item)}
                          title="Edit dish details"
                        >
                          <Edit3 size={12} /> Edit
                        </button>
                      )}
                    </div>

                    <div className="dish-col-progress-wrap">
                      <div className="dish-col-progress-meta">
                        <span className="mono">
                          {laneDone}/{laneTotal} done
                        </span>
                        <span style={{ color: 'var(--ink-muted)' }}>
                          {leadFilter === 'all'
                            ? 'Earliest first'
                            : `${lane.allDishPrepSteps.length} total prep`}
                        </span>
                      </div>
                      <div className="dish-col-progress-track">
                        <div
                          className="dish-col-progress-fill"
                          style={{ width: `${lanePct}%`, background: dishColor }}
                        />
                      </div>
                    </div>
                  </header>

                  {/* Cascading Prep-Ahead Step Cards */}
                  <div className="dish-col-steps">
                    {lane.steps.map((s) => {
                      const app = applianceMap.get(s.applianceId);
                      const isActive = s.status === 'running' || s.status === 'paused';
                      const isUntimed = s.requiresTimer === false;
                      const isOvertime = !isUntimed && s.status === 'running' && s.remainingSec <= 0;
                      const isRinging = isOvertime && !mutedAlarms.has(s.id);
                      const totalPlannedSec = Math.max(60, (s.durationMin + (s.addedMin || 0)) * 60);
                      const pct = Math.max(
                        0,
                        Math.min(100, ((totalPlannedSec - s.remainingSec) / totalPlannedSec) * 100)
                      );

                      return (
                        <article
                          key={s.id}
                          className={[
                            'prep-ahead-card',
                            s.status === 'done' ? 'is-done' : '',
                            isActive ? 'is-active' : '',
                            isRinging ? 'is-ringing' : '',
                          ]
                            .filter(Boolean)
                            .join(' ')}
                          style={{ borderLeft: `3px solid ${dishColor}` }}
                          onClick={() => onSelectStep(s)}
                        >
                          <div className="prep-ahead-card-top">
                            <button
                              type="button"
                              className={`dish-step-check ${s.status === 'done' ? 'checked' : ''}`}
                              style={
                                s.status === 'done'
                                  ? { background: dishColor, borderColor: dishColor }
                                  : undefined
                              }
                              aria-label={
                                s.status === 'done' ? `Reopen ${s.title}` : `Mark ${s.title} done`
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                if (s.status === 'done') onReopenStep(s.id);
                                else onCompleteStep(s.id);
                              }}
                            >
                              {s.status === 'done' && <Check size={11} strokeWidth={3} />}
                            </button>

                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div
                                className="prep-ahead-title"
                                style={{
                                  textDecoration: s.status === 'done' ? 'line-through' : undefined,
                                }}
                              >
                                {s.title}
                              </div>
                            </div>

                            <div onClick={(e) => e.stopPropagation()}>
                              <select
                                aria-label="Target lead time"
                                value={
                                  (s.prepAheadDaysBefore ?? 1) >= 2
                                    ? 2
                                    : (s.prepAheadDaysBefore ?? 1) === 1
                                    ? 1
                                    : 0
                                }
                                onChange={(e) => onUpdateDaysBefore(s.id, Number(e.target.value))}
                                className="prep-days-select"
                              >
                                <option value={2}>2+ days</option>
                                <option value={1}>1 day</option>
                                <option value={0}>Flexible</option>
                              </select>
                            </div>
                          </div>

                          <div className="dish-step-meta">
                            <span>{formatDuration(s.durationMin + (s.addedMin || 0))}</span>
                            {app && <span>· {app.name}</span>}
                            {s.temperature !== undefined && (
                              <span className="pill temp">
                                <Flame size={9} /> {s.temperature}°F
                              </span>
                            )}
                            {isUntimed && (
                              <span className="pill" style={{ background: 'var(--bg-subtle)' }}>
                                No Timer
                              </span>
                            )}
                          </div>

                          {s.preservationNotes && (
                            <div className="prep-storage-note">
                              <Refrigerator size={12} style={{ flexShrink: 0, marginTop: 2 }} />
                              <span>{s.preservationNotes}</span>
                            </div>
                          )}

                          {/* Live Timer Controls (Synced with Active Timers drawer) */}
                          {isActive && (
                            <div className="dish-step-timer" onClick={(e) => e.stopPropagation()}>
                              {isUntimed ? (
                                <div className="dish-step-timer-row">
                                  <span style={{ fontSize: '0.76rem', color: 'var(--ink-secondary)' }}>
                                    In progress · Est. {formatDuration(s.durationMin)}
                                  </span>
                                  <button
                                    type="button"
                                    className="btn btn-primary"
                                    style={{ padding: '3px 9px', fontSize: '0.72rem' }}
                                    onClick={() => onCompleteStep(s.id)}
                                  >
                                    <Check size={12} /> Done
                                  </button>
                                </div>
                              ) : (
                                <>
                                  <div className="dish-step-timer-row">
                                    <span className="mono dish-step-countdown">
                                      {formatCountdownSec(s.remainingSec)}
                                      {isOvertime && (
                                        <span
                                          style={{
                                            fontSize: '0.68rem',
                                            marginLeft: 6,
                                            color: 'var(--status-crimson)',
                                          }}
                                        >
                                          OVERTIME
                                        </span>
                                      )}
                                    </span>
                                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                                      {isRinging && (
                                        <button
                                          type="button"
                                          className="btn btn-secondary"
                                          style={{ padding: '2px 6px', fontSize: '0.68rem' }}
                                          onClick={() => onMuteAlarm(s.id)}
                                        >
                                          Silence
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        className="btn btn-secondary"
                                        style={{ padding: '2px 6px', fontSize: '0.68rem' }}
                                        onClick={() => onExtendStep(s.id, 2)}
                                      >
                                        +2m
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-secondary"
                                        style={{ padding: '2px 6px', fontSize: '0.68rem' }}
                                        onClick={() => onExtendStep(s.id, 5)}
                                      >
                                        +5m
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-secondary"
                                        style={{ padding: '2px 6px', fontSize: '0.68rem' }}
                                        onClick={() => onExtendStep(s.id, 10)}
                                      >
                                        +10m
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-secondary"
                                        style={{ padding: '2px 6px', fontSize: '0.68rem' }}
                                        onClick={() =>
                                          s.status === 'running'
                                            ? onPauseStep(s.id)
                                            : onStartStep(s.id)
                                        }
                                        title={s.status === 'running' ? 'Pause' : 'Resume'}
                                        aria-label={s.status === 'running' ? 'Pause timer' : 'Resume timer'}
                                      >
                                        {s.status === 'running' ? (
                                          <Pause size={11} />
                                        ) : (
                                          <Play size={11} />
                                        )}
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-primary"
                                        style={{ padding: '2px 8px', fontSize: '0.68rem' }}
                                        onClick={() => onCompleteStep(s.id)}
                                      >
                                        <Check size={11} /> Done
                                      </button>
                                    </div>
                                  </div>
                                  <div className="progress-track" style={{ height: 5, marginTop: 5 }}>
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
                            </div>
                          )}

                          <div className="prep-ahead-card-footer" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              className="btn btn-ghost"
                              style={{ padding: '3px 7px', fontSize: '0.72rem' }}
                              onClick={() => onMoveToMealDay(s.id)}
                              title="Move this step back into the Meal-Day schedule"
                            >
                              <ArrowRightLeft size={11} /> Move to Meal Day
                            </button>

                            {s.status === 'pending' && (
                              <div style={{ display: 'flex', gap: 5 }}>
                                {isUntimed ? (
                                  <>
                                    <button
                                      type="button"
                                      className="btn btn-secondary"
                                      style={{ padding: '3px 8px', fontSize: '0.72rem' }}
                                      onClick={() => onStartStep(s.id)}
                                    >
                                      Begin
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-primary"
                                      style={{ padding: '3px 8px', fontSize: '0.72rem' }}
                                      onClick={() => onCompleteStep(s.id)}
                                    >
                                      <Check size={11} /> Done
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn btn-primary"
                                    style={{ padding: '3px 10px', fontSize: '0.72rem' }}
                                    onClick={() => onStartStep(s.id)}
                                  >
                                    <Play size={11} /> Start
                                  </button>
                                )}
                              </div>
                            )}

                            {s.status === 'done' && (
                              <button
                                type="button"
                                className="btn btn-secondary"
                                style={{ padding: '3px 8px', fontSize: '0.72rem' }}
                                onClick={() => onReopenStep(s.id)}
                              >
                                Reopen
                              </button>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}

      {/* Collapsible Suggested Prep-Ahead Candidates */}
      {candidateSteps.length > 0 && (
        <section className="prep-ahead-candidates">
          <div className="section-label" style={{ marginBottom: 8 }}>
            <button
              type="button"
              onClick={() => setCandidatesExpanded((v) => !v)}
              aria-expanded={candidatesExpanded}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                font: 'inherit',
                textTransform: 'inherit',
                letterSpacing: 'inherit',
                color: 'inherit',
                cursor: 'pointer',
              }}
            >
              {candidatesExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              <span>Suggested Prep-Ahead Candidates ({candidateSteps.length})</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              style={{
                padding: '3px 9px',
                fontSize: '0.72rem',
                textTransform: 'none',
                letterSpacing: 'normal',
              }}
              onClick={onMoveAllCandidates}
            >
              Move All to Prep-Ahead
            </button>
          </div>

          {candidatesExpanded && (
            <div className="prep-ahead-grid">
              {candidateSteps.map((s) => {
                const dishColor = getDishColorByName(s.dish, dishColorMap);
                return (
                  <div
                    key={s.id}
                    className="prep-ahead-card is-candidate"
                    style={{ borderLeft: `4px solid ${dishColor}` }}
                    onMouseEnter={() => onHoverDish(s.dish)}
                    onMouseLeave={() => onHoverDish(null)}
                    onClick={() => onSelectStep(s)}
                  >
                    <div className="prep-ahead-card-top">
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', marginBottom: 4 }}>
                          {s.dish && (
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
                          )}
                          <span className="pill prep-ahead">
                            {formatDaysBeforeShort(s.prepAheadDaysBefore ?? 1)}
                          </span>
                        </div>
                        <div className="prep-ahead-title">{s.title}</div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ padding: '4px 9px', fontSize: '0.72rem', flexShrink: 0 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onMoveToPrepAhead(s.id, s.prepAheadDaysBefore ?? 1);
                        }}
                      >
                        Move
                      </button>
                    </div>
                    <div className="dish-step-meta">
                      <span>{formatDuration(s.durationMin)}</span>
                    </div>
                    {s.preservationNotes && (
                      <div className="prep-storage-note">
                        <Refrigerator size={12} style={{ flexShrink: 0, marginTop: 2 }} />
                        <span>{s.preservationNotes}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
