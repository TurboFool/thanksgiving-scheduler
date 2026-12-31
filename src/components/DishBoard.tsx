import React from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  Edit3,
  ExternalLink,
  Filter,
  Flame,
  Pause,
  Play,
  Plus,
  Refrigerator,
  Thermometer,
  Utensils,
} from 'lucide-react';
import type { Appliance, MealItem, MealStep, ScheduledStep } from '../types';
import { formatCountdownSec, formatDuration, PREHEAT_ITEM_NAME } from '../scheduler';
import { formatWeightLabel, normalizeRecipeUrl } from '../recipeScaler';
import { getDishColorByName } from '../dishColors';
import { formatDaysBeforeShort, isPrepAheadCandidate } from '../prepAhead';
import { InlineTimeRange } from './InlineTimeRange';

interface DishBoardProps {
  mealItems: MealItem[];
  scheduledSteps: ScheduledStep[];
  prepAheadSteps: MealStep[];
  appliances: Appliance[];
  nowMin: number;
  isAutoSim: boolean;
  selectedDish: string | null;
  hoveredDish: string | null;
  mutedAlarms: Set<string>;
  dishColorMap: Map<string, string>;
  onHoverDish: (dishName: string | null) => void;
  onFilterDish: (dishName: string | null) => void;
  onSelectStep: (step: ScheduledStep, parentItemId?: string) => void;
  onSelectRawStep: (step: MealStep, parentItemId?: string) => void;
  onAddStep: (item: MealItem) => void;
  onEditDish: (item: MealItem) => void;
  onAddDish: () => void;
  onStartStep: (stepId: string) => void;
  onPauseStep: (stepId: string) => void;
  onCompleteStep: (stepId: string) => void;
  onReopenStep: (stepId: string) => void;
  onExtendStep: (stepId: string, extraMin: number) => void;
  onMuteAlarm: (stepId: string) => void;
  onCommitTimeEdit: (step: ScheduledStep, field: 'start' | 'end', value: string) => void;
  onUnpinStep: (stepId: string) => void;
  onMoveToPrepAhead: (stepId: string, defaultDays?: number) => void;
  onMoveToMealDay: (stepId: string) => void;
}

function formatFinishLabel(item: MealItem): string {
  const fc = item.finishConstraint;
  switch (fc.mode) {
    case 'before_target':
      return `${fc.offsetMin ?? 30}m before serve`;
    case 'window':
      return `Window: ${fc.windowMaxBeforeMin ?? 180}–${fc.windowMinBeforeMin ?? 30}m early`;
    case 'after_target':
      return 'Post-meal / flexible';
    default:
      return 'At serve time';
  }
}

export const DishBoard: React.FC<DishBoardProps> = ({
  mealItems,
  scheduledSteps,
  prepAheadSteps,
  appliances,
  nowMin,
  isAutoSim,
  selectedDish,
  hoveredDish,
  mutedAlarms,
  dishColorMap,
  onHoverDish,
  onFilterDish,
  onSelectStep,
  onSelectRawStep,
  onAddStep,
  onEditDish,
  onAddDish,
  onStartStep,
  onPauseStep,
  onCompleteStep,
  onReopenStep,
  onExtendStep,
  onMuteAlarm,
  onCommitTimeEdit,
  onUnpinStep,
  onMoveToPrepAhead,
  onMoveToMealDay,
}) => {
  const applianceMap = new Map(appliances.map((a) => [a.id, a]));
  const stepById = new Map(scheduledSteps.map((s) => [s.id, s]));
  const prepStepById = new Map(prepAheadSteps.map((s) => [s.id, s]));
  const preheatStepById = new Map(
    scheduledSteps.filter((s) => s.stepKind === 'preheat').map((s) => [s.id, s])
  );
  const preheatSharedDishes = new Map<string, string[]>();
  for (const s of scheduledSteps) {
    if (s.stepKind === 'preheat') continue;
    for (const depId of s.dependencies) {
      if (!preheatStepById.has(depId)) continue;
      let list = preheatSharedDishes.get(depId);
      if (!list) {
        list = [];
        preheatSharedDishes.set(depId, list);
      }
      if (s.dish && s.dish !== PREHEAT_ITEM_NAME && !list.includes(s.dish)) {
        list.push(s.dish);
      }
    }
  }

  if (mealItems.length === 0) {
    return (
      <div className="dish-board-empty">
        <Utensils size={32} color="var(--ink-muted)" />
        <div style={{ fontWeight: 600, fontSize: '1rem', marginTop: 8 }}>No dishes in this meal yet</div>
        <div style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)', marginBottom: 14 }}>
          Add dishes to see their steps, live timers, and cascading schedule side by side.
        </div>
        <button type="button" className="btn btn-primary" onClick={onAddDish}>
          <Plus size={15} /> Add First Dish
        </button>
      </div>
    );
  }

  return (
    <div className="dish-board-scroll" role="region" aria-label="Dish Board">
      {mealItems.map((item) => {
        const dishColor = getDishColorByName(item.name, dishColorMap);
        const itemStepIds = new Set(item.steps.map((s) => s.id));
        const colPrepSteps = prepAheadSteps
          .filter((s) => itemStepIds.has(s.id))
          .sort((a, b) => (b.prepAheadDaysBefore ?? 1) - (a.prepAheadDaysBefore ?? 1));
        const colSteps = scheduledSteps
          .filter((s) => itemStepIds.has(s.id))
          .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
        const doneCount =
          colSteps.filter((s) => s.status === 'done').length +
          colPrepSteps.filter((s) => s.status === 'done').length;
        const totalCount = colSteps.length + colPrepSteps.length;
        const progressPct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
        const maxSlipMin = colSteps
          .filter((s) => s.status !== 'done' && s.isDelayed)
          .reduce((max, s) => Math.max(max, s.delayMin), 0);
        const isFiltered = selectedDish === item.name;
        const isHovered = hoveredDish === item.name;

        return (
          <section
            key={item.id}
            className={`dish-col ${isFiltered ? 'is-filtered' : ''} ${isHovered ? 'is-hovered' : ''}`}
            onMouseEnter={() => onHoverDish(item.name)}
            onMouseLeave={() => onHoverDish(null)}
            aria-label={item.name}
          >
            {/* Sticky Dish Column Header */}
            <header
              className="dish-col-header"
              style={{ borderTop: `4px solid ${dishColor}` }}
            >
              <div className="dish-col-title-row">
                <div style={{ minWidth: 0, flex: 1 }}>
                  <h3 className="dish-col-title" title={item.name}>
                    {item.name}
                  </h3>
                  <div className="dish-col-subtitle">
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
                    <span>{formatFinishLabel(item)}</span>
                    {(item.actualWeight || item.baseWeight) && (
                      <span
                        className="pill mono"
                        style={{
                          background: 'var(--bg-subtle)',
                          color: 'var(--ink-primary)',
                          fontWeight: 600,
                        }}
                        title={
                          item.actualWeight &&
                          item.baseWeight &&
                          Math.abs(item.actualWeight - item.baseWeight) > 1e-4
                            ? `Actual ${formatWeightLabel(item.actualWeight, item.weightUnit)} (recipe base: ${formatWeightLabel(item.baseWeight, item.weightUnit)})`
                            : `Weight: ${formatWeightLabel(item.actualWeight ?? item.baseWeight, item.weightUnit)}`
                        }
                      >
                        {formatWeightLabel(item.actualWeight ?? item.baseWeight, item.weightUnit)}
                      </span>
                    )}
                    {item.safeInternalTempF !== undefined && (
                      <span
                        className="pill temp"
                        title={`Safe minimum internal temperature: ${item.safeInternalTempF}°F`}
                      >
                        <Thermometer size={9} /> Safe: {item.safeInternalTempF}°F
                      </span>
                    )}
                    {(() => {
                      const recipeUrl = normalizeRecipeUrl(item.sourceUrl);
                      if (!recipeUrl) return null;
                      return (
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
                      );
                    })()}
                  </div>
                </div>
                {maxSlipMin > 0 && (
                  <span
                    className="pill delayed"
                    title={`Latest pending step is pushed ${maxSlipMin}m behind ideal plan`}
                  >
                    Pushed +{maxSlipMin}m
                  </span>
                )}
              </div>

              {/* Progress row */}
              <div className="dish-col-progress-wrap">
                <div className="dish-col-progress-meta">
                  <span className="mono">
                    {doneCount}/{totalCount} done
                  </span>
                  {item.servings && (
                    <span style={{ color: 'var(--ink-muted)' }}>{item.servings}</span>
                  )}
                </div>
                <div className="dish-col-progress-track">
                  <div
                    className="dish-col-progress-fill"
                    style={{ width: `${progressPct}%`, background: dishColor }}
                  />
                </div>
              </div>

              {/* Quick actions */}
              <div className="dish-col-actions">
                <button
                  type="button"
                  className={`btn ${isFiltered ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ padding: '3px 8px', fontSize: '0.72rem' }}
                  onClick={() => onFilterDish(isFiltered ? null : item.name)}
                  title={isFiltered ? 'Clear timeline filter' : 'Focus this dish in Vertical Timeline'}
                >
                  <Filter size={11} />
                  {isFiltered ? 'Focused' : 'Focus'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '3px 8px', fontSize: '0.72rem' }}
                  onClick={() => onAddStep(item)}
                  title="Add a step to this dish"
                >
                  <Plus size={11} /> Step
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ padding: '3px 7px', fontSize: '0.72rem', marginLeft: 'auto' }}
                  onClick={() => onEditDish(item)}
                  title="Edit dish details"
                >
                  <Edit3 size={12} /> Edit
                </button>
              </div>
            </header>

            {/* Vertically Scrollable Cascading Steps */}
            <div className="dish-col-steps">
              {colPrepSteps.map((ps) => {
                const isActive = ps.status === 'running' || ps.status === 'paused';
                const isUntimed = ps.requiresTimer === false;
                const isOvertime = !isUntimed && ps.status === 'running' && ps.remainingSec <= 0;
                const isRinging = isOvertime && !mutedAlarms.has(ps.id);
                const totalPlannedSec = Math.max(60, (ps.durationMin + (ps.addedMin || 0)) * 60);
                const timerPct = Math.max(
                  0,
                  Math.min(100, ((totalPlannedSec - ps.remainingSec) / totalPlannedSec) * 100)
                );
                return (
                  <div
                    key={ps.id}
                    className={[
                      'dish-step-card',
                      'is-prep-ahead',
                      ps.status === 'done' ? 'is-done' : '',
                      isActive ? 'is-active' : '',
                      isRinging ? 'is-ringing' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onClick={() => onSelectRawStep(ps, item.id)}
                  >
                    <div className="dish-step-top">
                      <button
                        type="button"
                        className={`dish-step-check ${ps.status === 'done' ? 'checked' : ''}`}
                        style={
                          ps.status === 'done'
                            ? { background: dishColor, borderColor: dishColor }
                            : undefined
                        }
                        aria-label={
                          ps.status === 'done' ? `Reopen ${ps.title}` : `Mark ${ps.title} done`
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          if (ps.status === 'done') onReopenStep(ps.id);
                          else onCompleteStep(ps.id);
                        }}
                      >
                        {ps.status === 'done' && <Check size={11} strokeWidth={3} />}
                      </button>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          className="dish-step-title"
                          style={{
                            textDecoration: ps.status === 'done' ? 'line-through' : undefined,
                          }}
                        >
                          {ps.title}
                        </div>
                      </div>
                      <span className="pill prep-ahead">
                        <Refrigerator size={9} /> {formatDaysBeforeShort(ps.prepAheadDaysBefore ?? 1)}
                      </span>
                    </div>

                    {isActive && !isUntimed && (
                      <div className="dish-step-timer" onClick={(e) => e.stopPropagation()}>
                        <div className="dish-step-timer-row">
                          <span className="mono dish-step-countdown">
                            {formatCountdownSec(ps.remainingSec)}
                          </span>
                          <div style={{ display: 'flex', gap: 4 }}>
                            {isRinging && (
                              <button
                                type="button"
                                className="btn btn-secondary"
                                style={{ padding: '2px 6px', fontSize: '0.68rem' }}
                                onClick={() => onMuteAlarm(ps.id)}
                              >
                                Silence
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ padding: '2px 6px', fontSize: '0.68rem' }}
                              onClick={() => onExtendStep(ps.id, 5)}
                            >
                              +5m
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ padding: '2px 6px', fontSize: '0.68rem' }}
                              onClick={() =>
                                ps.status === 'running' ? onPauseStep(ps.id) : onStartStep(ps.id)
                              }
                            >
                              {ps.status === 'running' ? <Pause size={11} /> : <Play size={11} />}
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary"
                              style={{ padding: '2px 7px', fontSize: '0.68rem' }}
                              onClick={() => onCompleteStep(ps.id)}
                            >
                              <Check size={11} /> Done
                            </button>
                          </div>
                        </div>
                        <div className="progress-track" style={{ height: 5, marginTop: 5 }}>
                          <div
                            className="progress-fill"
                            style={{
                              width: `${timerPct}%`,
                              background: isOvertime ? 'var(--status-crimson)' : dishColor,
                            }}
                          />
                        </div>
                      </div>
                    )}

                    <div className="dish-step-meta">
                      <span>Prep-Ahead · {formatDuration(ps.durationMin + (ps.addedMin || 0))}</span>
                      {ps.preservationNotes && (
                        <span style={{ color: 'var(--ink-muted)' }}>· {ps.preservationNotes}</span>
                      )}
                    </div>

                    <div className="dish-step-footer" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        style={{ padding: '2px 6px', fontSize: '0.69rem' }}
                        onClick={() => onMoveToMealDay(ps.id)}
                        title="Couldn't prep ahead? Move back to Meal-Day timeline"
                      >
                        <ArrowRightLeft size={10} /> Meal Day
                      </button>
                      {ps.status === 'pending' && (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: '2px 8px', fontSize: '0.69rem' }}
                          onClick={() => onStartStep(ps.id)}
                        >
                          <Play size={10} /> Start
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              {colSteps.length === 0 && colPrepSteps.length === 0 ? (
                <div className="dish-col-empty">
                  <span>No steps yet.</span>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ padding: '3px 9px', fontSize: '0.74rem' }}
                    onClick={() => onAddStep(item)}
                  >
                    <Plus size={12} /> Add Step
                  </button>
                </div>
              ) : (
                (() => {
                  const renderedPreheatIds = new Set<string>();
                  return colSteps.map((s) => {
                    const linkedPreheats: ScheduledStep[] = [];
                    const seenForStep = new Set<string>();
                    for (const depId of [...s.dependencies, ...s.effectivePrereqs]) {
                      if (seenForStep.has(depId) || renderedPreheatIds.has(depId)) continue;
                      const ph = preheatStepById.get(depId);
                      if (ph) {
                        seenForStep.add(depId);
                        renderedPreheatIds.add(depId);
                        linkedPreheats.push(ph);
                      }
                    }

                    const app = applianceMap.get(s.resolvedApplianceId || s.applianceId);
                    const prereqSteps = s.effectivePrereqs
                      .map((id) => stepById.get(id))
                      .filter((p): p is ScheduledStep => Boolean(p));
                    const incompletePrereqs = prereqSteps.filter((p) => p.status !== 'done');
                    const incompletePrepPrereqs = s.dependencies
                      .map((id) => prepStepById.get(id))
                      .filter((p): p is MealStep => Boolean(p) && p!.status !== 'done');
                    const prereqsDone = incompletePrereqs.length === 0;
                    const delayedPrereq = incompletePrereqs.find(
                      (p) => p.isDelayed || (p.status === 'running' && p.remainingSec <= 0)
                    );
                    const isActive = s.status === 'running' || s.status === 'paused';
                    const isUntimed = s.requiresTimer === false;
                    const isRinging =
                      !isUntimed &&
                      s.status === 'running' &&
                      s.remainingSec <= 0 &&
                      !mutedAlarms.has(s.id);
                    const isOvertime = !isUntimed && s.status === 'running' && s.remainingSec <= 0;
                    const isReadyNow =
                      !isAutoSim && s.status === 'pending' && prereqsDone && s.startMin <= nowMin;
                    const isOverdue = isReadyNow && s.delayMin > 5;
                    const totalPlannedSec = Math.max(60, (s.durationMin + (s.addedMin || 0)) * 60);
                    const timerPct = Math.max(
                      0,
                      Math.min(100, ((totalPlannedSec - s.remainingSec) / totalPlannedSec) * 100)
                    );

                    return (
                      <React.Fragment key={s.id}>
                        {linkedPreheats.map((ph) => {
                          const sharedDishes = preheatSharedDishes.get(ph.id) ?? [];
                          const phActive = ph.status === 'running' || ph.status === 'paused';
                          const phOvertime = ph.status === 'running' && ph.remainingSec <= 0;
                          const phRinging = phOvertime && !mutedAlarms.has(ph.id);
                          const phPrereqsDone = ph.effectivePrereqs
                            .map((id) => stepById.get(id))
                            .every((p) => !p || p.status === 'done');
                          const phReadyNow =
                            !isAutoSim &&
                            ph.status === 'pending' &&
                            phPrereqsDone &&
                            ph.startMin <= nowMin;
                          const phTotalSec = Math.max(
                            60,
                            (ph.durationMin + (ph.addedMin || 0)) * 60
                          );
                          const phPct = Math.max(
                            0,
                            Math.min(100, ((phTotalSec - ph.remainingSec) / phTotalSec) * 100)
                          );

                          return (
                            <div
                              key={`${s.id}-${ph.id}`}
                              className={[
                                'dish-preheat-card',
                                ph.status === 'done' ? 'is-done' : '',
                                phActive ? 'is-active' : '',
                                phRinging ? 'is-ringing' : '',
                                phReadyNow ? 'is-ready' : '',
                              ]
                                .filter(Boolean)
                                .join(' ')}
                              onClick={() => onSelectStep(ph)}
                            >
                              <div className="dish-step-top">
                                <button
                                  type="button"
                                  className={`dish-step-check ${ph.status === 'done' ? 'checked' : ''}`}
                                  aria-label={
                                    ph.status === 'done'
                                      ? `Reopen ${ph.title}`
                                      : `Mark ${ph.title} done`
                                  }
                                  title={
                                    ph.status === 'done'
                                      ? 'Click to reopen preheat'
                                      : 'Mark preheat done'
                                  }
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (ph.status === 'done') onReopenStep(ph.id);
                                    else onCompleteStep(ph.id);
                                  }}
                                >
                                  {ph.status === 'done' && <Check size={10} strokeWidth={3} />}
                                </button>
                                <Flame
                                  size={12}
                                  color="var(--accent-terracotta)"
                                  style={{ flexShrink: 0 }}
                                />
                                <div
                                  className="dish-step-title dish-preheat-title"
                                  style={{
                                    flex: 1,
                                    minWidth: 0,
                                    textDecoration:
                                      ph.status === 'done' ? 'line-through' : undefined,
                                  }}
                                  title={ph.notes || ph.title}
                                >
                                  {ph.title}
                                </div>
                                {sharedDishes.length > 1 && (
                                  <span
                                    className="pill transition-preheat"
                                    title={`Shared preheat for: ${sharedDishes.join(', ')}`}
                                    style={{ flexShrink: 0, fontSize: '0.62rem' }}
                                  >
                                    Shared
                                  </span>
                                )}
                                {ph.status === 'pending' && phReadyNow && (
                                  <span className="dish-status-tag ready">READY</span>
                                )}
                                {ph.status === 'running' && (
                                  <span
                                    className={`dish-status-tag ${phOvertime ? 'overdue' : 'running'}`}
                                  >
                                    {phOvertime ? 'OVERTIME' : 'LIVE'}
                                  </span>
                                )}
                                {ph.status === 'paused' && (
                                  <span className="dish-status-tag paused">PAUSED</span>
                                )}
                              </div>

                              {phActive && (
                                <div
                                  className="dish-step-timer"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <div className="dish-step-timer-row">
                                    <span className="mono dish-step-countdown">
                                      {formatCountdownSec(ph.remainingSec)}
                                    </span>
                                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                                      {phRinging && (
                                        <button
                                          type="button"
                                          className="btn btn-secondary"
                                          style={{ padding: '2px 6px', fontSize: '0.68rem' }}
                                          onClick={() => onMuteAlarm(ph.id)}
                                        >
                                          Silence
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        className="btn btn-secondary"
                                        style={{ padding: '2px 6px', fontSize: '0.68rem' }}
                                        onClick={() => onExtendStep(ph.id, 5)}
                                      >
                                        +5m
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-secondary"
                                        style={{ padding: '2px 6px', fontSize: '0.68rem' }}
                                        onClick={() =>
                                          ph.status === 'running'
                                            ? onPauseStep(ph.id)
                                            : onStartStep(ph.id)
                                        }
                                        title={
                                          ph.status === 'running'
                                            ? 'Pause preheat timer'
                                            : 'Resume preheat timer'
                                        }
                                      >
                                        {ph.status === 'running' ? (
                                          <Pause size={11} />
                                        ) : (
                                          <Play size={11} />
                                        )}
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-primary"
                                        style={{ padding: '2px 7px', fontSize: '0.68rem' }}
                                        onClick={() => onCompleteStep(ph.id)}
                                      >
                                        <Check size={11} /> Done
                                      </button>
                                    </div>
                                  </div>
                                  <div className="progress-track" style={{ height: 4, marginTop: 4 }}>
                                    <div
                                      className="progress-fill"
                                      style={{
                                        width: `${phPct}%`,
                                        background: phOvertime
                                          ? 'var(--status-crimson)'
                                          : 'var(--accent-terracotta)',
                                      }}
                                    />
                                  </div>
                                </div>
                              )}

                              <div className="dish-preheat-meta">
                                <InlineTimeRange
                                  step={ph}
                                  onCommitTimeEdit={onCommitTimeEdit}
                                  onUnpinStep={onUnpinStep}
                                  compact
                                />
                                <span>· {formatDuration(ph.durationMin + (ph.addedMin || 0))}</span>
                                {ph.temperature !== undefined && (
                                  <span className="pill temp">
                                    <Flame size={9} /> {ph.temperature}°F
                                  </span>
                                )}
                                {ph.status === 'pending' && (
                                  <button
                                    type="button"
                                    className="btn btn-secondary"
                                    style={{
                                      marginLeft: 'auto',
                                      padding: '1px 7px',
                                      fontSize: '0.66rem',
                                    }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onStartStep(ph.id);
                                    }}
                                  >
                                    <Play size={9} /> Start
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}

                        <div
                          className={[
                            'dish-step-card',
                            s.status === 'done' ? 'is-done' : '',
                            isActive ? 'is-active' : '',
                            isRinging ? 'is-ringing' : '',
                            isOverdue ? 'is-overdue' : isReadyNow ? 'is-ready' : '',
                          ]
                            .filter(Boolean)
                            .join(' ')}
                          onClick={() => onSelectStep(s, item.id)}
                        >
                          <div className="dish-step-top">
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
                              title={s.status === 'done' ? 'Click to reopen step' : 'Mark step done'}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (s.status === 'done') {
                                  onReopenStep(s.id);
                                } else {
                                  onCompleteStep(s.id);
                                }
                              }}
                            >
                              {s.status === 'done' && <Check size={11} strokeWidth={3} />}
                            </button>

                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div
                                className="dish-step-title"
                                style={{
                                  textDecoration: s.status === 'done' ? 'line-through' : undefined,
                                }}
                              >
                                {s.title}
                              </div>
                            </div>

                            {s.status === 'pending' && isReadyNow && (
                              <span
                                className={`dish-status-tag ${isOverdue ? 'overdue' : 'ready'}`}
                              >
                                {isOverdue ? `+${s.delayMin}m` : 'READY'}
                              </span>
                            )}
                            {s.status === 'running' && (
                              <span
                                className={`dish-status-tag ${isOvertime ? 'overdue' : 'running'}`}
                              >
                                {isOvertime ? 'OVERTIME' : 'LIVE'}
                              </span>
                            )}
                            {s.status === 'paused' && (
                              <span className="dish-status-tag paused">PAUSED</span>
                            )}
                          </div>

                          {/* Synced Live Timer Bar */}
                          {isActive && !isUntimed && (
                            <div className="dish-step-timer" onClick={(e) => e.stopPropagation()}>
                              <div className="dish-step-timer-row">
                                <span className="mono dish-step-countdown">
                                  {formatCountdownSec(s.remainingSec)}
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
                                    onClick={() => onExtendStep(s.id, 5)}
                                  >
                                    +5m
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-secondary"
                                    style={{ padding: '2px 6px', fontSize: '0.68rem' }}
                                    onClick={() =>
                                      s.status === 'running' ? onPauseStep(s.id) : onStartStep(s.id)
                                    }
                                    title={s.status === 'running' ? 'Pause timer' : 'Resume timer'}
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
                                    style={{ padding: '2px 7px', fontSize: '0.68rem' }}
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
                                    width: `${timerPct}%`,
                                    background: isOvertime ? 'var(--status-crimson)' : dishColor,
                                  }}
                                />
                              </div>
                            </div>
                          )}

                          {/* Meta Row */}
                          <div className="dish-step-meta">
                            <InlineTimeRange
                              step={s}
                              onCommitTimeEdit={onCommitTimeEdit}
                              onUnpinStep={onUnpinStep}
                              compact
                            />
                            <span>· {formatDuration(s.durationMin + (s.addedMin || 0))}</span>
                        <span>
                          ·{' '}
                          {app?.name ??
                            (s.applianceId.startsWith('category:')
                              ? `Any ${s.applianceId.slice(9)}`
                              : 'Unassigned')}
                        </span>
                        {(s.effectiveMode || s.applianceMode) && (
                          <span className={`pill ${s.modeDecisionNote ? 'mode-fallback' : 'mode'}`}>
                            {s.effectiveMode || s.applianceMode}
                          </span>
                        )}
                        {s.temperature !== undefined && (
                          <span className="pill temp">
                            <Flame size={9} /> {s.temperature}°F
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

                      {/* Dependency & Push Callouts */}
                      {(s.isDelayed ||
                        incompletePrereqs.length > 0 ||
                        incompletePrepPrereqs.length > 0 ||
                        s.transitionBefore) &&
                        s.status !== 'done' && (
                          <div className="dish-push-callouts">
                            {s.isDelayed && (
                              <div className="dish-push-callout delayed">
                                <AlertTriangle size={11} />
                                <span>
                                  Pushed +{s.delayMin}m
                                  {delayedPrereq ? ` by "${delayedPrereq.title}"` : ''}
                                </span>
                              </div>
                            )}
                            {incompletePrepPrereqs.map((pp) => (
                              <div
                                key={pp.id}
                                className="dish-push-callout prep-needed"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                  <Refrigerator size={11} style={{ flexShrink: 0 }} />
                                  <span>
                                    Prep-Ahead not done: <strong>{pp.title}</strong>
                                  </span>
                                </div>
                                <div style={{ display: 'flex', gap: 4, marginTop: 3 }}>
                                  <button
                                    type="button"
                                    className="btn btn-secondary"
                                    style={{ padding: '1px 6px', fontSize: '0.66rem' }}
                                    onClick={() => onCompleteStep(pp.id)}
                                  >
                                    <Check size={10} /> Mark Done
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-secondary"
                                    style={{ padding: '1px 6px', fontSize: '0.66rem' }}
                                    onClick={() => onMoveToMealDay(pp.id)}
                                  >
                                    <ArrowRightLeft size={10} /> Add to Meal Day
                                  </button>
                                </div>
                              </div>
                            ))}
                            {incompletePrereqs.length > 0 && (
                              <div className="dish-push-callout waiting">
                                Waiting on:{' '}
                                {incompletePrereqs.length === 1
                                  ? incompletePrereqs[0].title
                                  : `${incompletePrereqs[0].title} (+${incompletePrereqs.length - 1})`}
                              </div>
                            )}
                            {s.transitionBefore && (
                              <div className="dish-push-callout transition">
                                {s.transitionBefore.type === 'preheat' ? 'Preheat' : 'Cool down'} +
                                {s.transitionBefore.durationMin}m ({s.transitionBefore.fromTemp}°F →{' '}
                                {s.transitionBefore.toTemp}°F)
                              </div>
                            )}
                          </div>
                        )}

                      {/* Compact Start Action for Pending */}
                      {s.status === 'pending' && (
                        <div className="dish-step-footer" onClick={(e) => e.stopPropagation()}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                            {isPrepAheadCandidate(s) ? (
                              <button
                                type="button"
                                className="btn btn-secondary"
                                style={{ padding: '2px 7px', fontSize: '0.69rem' }}
                                title="Move this step off the Meal-Day timeline into the Prep-Ahead tab"
                                onClick={() => onMoveToPrepAhead(s.id, s.prepAheadDaysBefore ?? 1)}
                              >
                                <Refrigerator size={10} /> Prep Ahead
                              </button>
                            ) : (
                              <span style={{ fontSize: '0.7rem', color: 'var(--ink-muted)' }}>
                                {isUntimed
                                  ? 'Prep · No timer'
                                  : prereqsDone
                                  ? 'Ready to start'
                                  : 'Dependent step'}
                              </span>
                            )}
                          </div>
                          {isUntimed ? (
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ padding: '2px 8px', fontSize: '0.71rem' }}
                              onClick={() => onStartStep(s.id)}
                            >
                              Begin
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-primary"
                              style={{ padding: '2px 8px', fontSize: '0.71rem' }}
                              onClick={() => onStartStep(s.id)}
                            >
                              <Play size={10} /> Start
                            </button>
                          )}
                        </div>
                      )}
                        </div>
                      </React.Fragment>
                    );
                  });
                })()
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
};
