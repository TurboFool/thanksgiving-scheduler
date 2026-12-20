import React, { useState } from 'react';
import {
  ArrowRightLeft,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  Flame,
  Pause,
  Play,
  Refrigerator,
  Sparkles,
} from 'lucide-react';
import type { Appliance, MealStep } from '../types';
import { formatCountdownSec, formatDuration } from '../scheduler';
import { getDishColorByName } from '../dishColors';
import { formatDaysBeforeShort } from '../prepAhead';

interface PrepAheadViewProps {
  prepAheadSteps: MealStep[];
  candidateSteps: MealStep[];
  appliances: Appliance[];
  dishColorMap: Map<string, string>;
  mutedAlarms: Set<string>;
  hoveredDish: string | null;
  suggestLoading: boolean;
  hasApiKey: boolean;
  onHoverDish: (dishName: string | null) => void;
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

const LEAD_GROUPS: Array<{ key: '2plus' | '1day' | 'flex'; label: string; match: (days: number | undefined) => boolean }> = [
  { key: '2plus', label: '2+ Days Before', match: (d) => (d ?? 1) >= 2 },
  { key: '1day', label: '1 Day Before', match: (d) => (d ?? 1) === 1 },
  { key: 'flex', label: 'Earlier / Flexible', match: (d) => (d ?? 1) <= 0 },
];

export const PrepAheadView: React.FC<PrepAheadViewProps> = ({
  prepAheadSteps,
  candidateSteps,
  appliances,
  dishColorMap,
  mutedAlarms,
  hoveredDish,
  suggestLoading,
  hasApiKey,
  onHoverDish,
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
  const applianceMap = new Map(appliances.map((a) => [a.id, a]));
  const doneCount = prepAheadSteps.filter((s) => s.status === 'done').length;

  return (
    <div className="prep-ahead-view" role="region" aria-label="Prep-Ahead Workspace">
      {/* Header Strip */}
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
            Steps here run off your Meal-Day timeline with full live timers &amp; alarms.
          </span>
        </div>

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

      {/* Grouped Prep-Ahead Steps */}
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
      ) : (
        <div className="prep-ahead-groups">
          {LEAD_GROUPS.map((group) => {
            const groupSteps = prepAheadSteps
              .filter((s) => group.match(s.prepAheadDaysBefore))
              .sort((a, b) => {
                if (a.status === 'done' && b.status !== 'done') return 1;
                if (a.status !== 'done' && b.status === 'done') return -1;
                return a.dish.localeCompare(b.dish) || a.title.localeCompare(b.title);
              });
            if (groupSteps.length === 0) return null;

            return (
              <section key={group.key} className="prep-ahead-group">
                <div className="section-label" style={{ marginBottom: 6 }}>
                  <span>
                    {group.label} ({groupSteps.length})
                  </span>
                </div>
                <div className="prep-ahead-grid">
                  {groupSteps.map((s) => {
                    const app = applianceMap.get(s.applianceId);
                    const dishColor = getDishColorByName(s.dish, dishColorMap);
                    const isActive = s.status === 'running' || s.status === 'paused';
                    const isUntimed = s.requiresTimer === false;
                    const isOvertime = !isUntimed && s.status === 'running' && s.remainingSec <= 0;
                    const isRinging = isOvertime && !mutedAlarms.has(s.id);
                    const isHovered = hoveredDish === s.dish;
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
                          isHovered ? 'is-hovered' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        style={{ borderLeft: `4px solid ${dishColor}` }}
                        onMouseEnter={() => onHoverDish(s.dish)}
                        onMouseLeave={() => onHoverDish(null)}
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
                                <span className="dish-badge-dot" style={{ background: dishColor }} />
                                {s.dish}
                              </span>
                            )}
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
