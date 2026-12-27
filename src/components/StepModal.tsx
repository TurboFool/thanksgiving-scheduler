import React, { useState } from 'react';
import { X, Trash2, Copy, Plus, Clock, AlertTriangle, RefreshCw } from 'lucide-react';
import type { Appliance, MealStep, RelativeAnchor, RelativeDependency } from '../types';
import {
  computeRemainingSecFromStart,
  formatDuration,
  formatTimeMin,
  getLiveRemainingSec,
} from '../scheduler';

interface StepModalProps {
  step: MealStep | null;
  defaultDish?: string;
  allSteps: MealStep[];
  appliances: Appliance[];
  nowMin?: number;
  useSimulatedClock?: boolean;
  onSave: (step: MealStep) => void;
  onDelete?: (id: string) => void;
  onDuplicate?: (step: MealStep) => void;
  onClose: () => void;
}

export const StepModal: React.FC<StepModalProps> = ({
  step,
  defaultDish,
  allSteps,
  appliances,
  nowMin,
  useSimulatedClock,
  onSave,
  onDelete,
  onDuplicate,
  onClose,
}) => {
  const isNew = !step;
  const isActiveStep = step?.status === 'running' || step?.status === 'paused';
  const [title, setTitle] = useState(step?.title ?? '');
  const [dish, setDish] = useState(step?.dish ?? defaultDish ?? '');
  const [durationMin, setDurationMin] = useState(step?.durationMin ?? 30);
  const [applianceId, setApplianceId] = useState(step?.applianceId ?? '');
  const [applianceMode, setApplianceMode] = useState(step?.applianceMode ?? '');
  const [modePreference, setModePreference] = useState<'required' | 'preferred'>(
    step?.modePreference ?? 'preferred'
  );
  const [slotsRequired, setSlotsRequired] = useState(step?.slotsRequired ?? 1);
  const [temperature, setTemperature] = useState<string>(
    step?.temperature !== undefined ? String(step.temperature) : ''
  );
  const [dependencies, setDependencies] = useState<string[]>(step?.dependencies ?? []);
  const [readyBeforeIds, setReadyBeforeIds] = useState<string[]>(step?.readyBeforeIds ?? []);
  const [relativeDeps, setRelativeDeps] = useState<RelativeDependency[]>(step?.relativeDeps ?? []);
  const [mustFinishByDinner, setMustFinishByDinner] = useState(step?.mustFinishByDinner ?? true);
  const [requiresTimer, setRequiresTimer] = useState(step?.requiresTimer !== false);
  const [pinnedStartMin, setPinnedStartMin] = useState<number | undefined>(step?.pinnedStartMin);
  const [initialLiveRemSec] = useState<number>(() =>
    step ? getLiveRemainingSec(step, Date.now()) : 30 * 60
  );
  const [actualStartMin, setActualStartMin] = useState<number | undefined>(
    step?.actualStartMin ?? (isActiveStep ? nowMin : undefined)
  );
  const [remainingMinInput, setRemainingMinInput] = useState<number>(
    Math.max(0, Math.round(initialLiveRemSec / 60))
  );
  const [timerManuallyEdited, setTimerManuallyEdited] = useState<boolean>(false);
  const [remainingManuallyEdited, setRemainingManuallyEdited] = useState<boolean>(false);
  const [canPrepEarly, setCanPrepEarly] = useState(step?.canPrepEarly ?? false);
  const [earlyPrepMinBefore, setEarlyPrepMinBefore] = useState<number>(
    step?.earlyPrepMinBefore ?? 30
  );
  const [earlyPrepMaxBefore, setEarlyPrepMaxBefore] = useState<number>(
    step?.earlyPrepMaxBefore ?? 240
  );
  const [preservationNotes, setPreservationNotes] = useState(step?.preservationNotes ?? '');
  const [prepAheadDaysBefore, setPrepAheadDaysBefore] = useState<number>(
    step?.prepAheadDaysBefore ?? 1
  );
  const [movedToPrepAhead, setMovedToPrepAhead] = useState<boolean>(
    Boolean(step?.movedToPrepAhead)
  );
  const [notes, setNotes] = useState(step?.notes ?? '');

  const selectedApp = appliances.find((a) => a.id === applianceId);
  const categories = Array.from(
    new Set(appliances.map((a) => (a.category || '').trim()).filter(Boolean))
  );
  const isCategoryTarget = applianceId.startsWith('category:');
  const categoryName = isCategoryTarget ? applianceId.slice('category:'.length) : '';
  const categoryHasTemp =
    isCategoryTarget &&
    appliances.some(
      (a) => (a.category || '').trim().toLowerCase() === categoryName.toLowerCase() && a.hasTemperature
    );
  const otherSteps = allSteps.filter((s) => s.id !== step?.id);

  const toggleId = (list: string[], setList: (v: string[]) => void, id: string) => {
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const minToTimeInput = (min: number): string => {
    const norm = ((Math.round(min) % 1440) + 1440) % 1440;
    const h = Math.floor(norm / 60);
    const m = norm % 60;
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
  };

  const timeInputToMin = (val: string): number | undefined => {
    if (!val) return undefined;
    const [h, m] = val.split(':').map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return undefined;
    return h * 60 + m;
  };

  const getEffectiveNowExactMin = (): number | undefined => {
    if (useSimulatedClock || nowMin === undefined) return nowMin;
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
  };

  const handleDurationChange = (nextDur: number) => {
    const prevDur = durationMin;
    setDurationMin(nextDur);
    if (isActiveStep && requiresTimer && !remainingManuallyEdited && nextDur > 0) {
      const totalMin = Math.max(1, nextDur) + (step?.addedMin || 0);
      if (actualStartMin !== undefined && nowMin !== undefined) {
        const syncedSec = computeRemainingSecFromStart(actualStartMin, totalMin, nowMin);
        setRemainingMinInput(Math.round(syncedSec / 60));
      } else {
        setRemainingMinInput((prev) => Math.max(0, prev + (nextDur - prevDur)));
      }
      setTimerManuallyEdited(true);
    }
  };

  const handleActualStartChange = (nextStart: number | undefined) => {
    setActualStartMin(nextStart);
    setTimerManuallyEdited(true);
    if (nextStart !== undefined && nowMin !== undefined && requiresTimer && !remainingManuallyEdited) {
      const totalMin = Math.max(1, Number(durationMin) || 1) + (step?.addedMin || 0);
      const syncedSec = computeRemainingSecFromStart(nextStart, totalMin, nowMin);
      setRemainingMinInput(Math.round(syncedSec / 60));
    }
  };

  const totalPlannedMin = Math.max(1, Number(durationMin) || 1) + (step?.addedMin || 0);
  const expectedFromStartMin =
    isActiveStep && requiresTimer && actualStartMin !== undefined && nowMin !== undefined
      ? Math.round(computeRemainingSecFromStart(actualStartMin, totalPlannedMin, nowMin) / 60)
      : undefined;
  const hasTimerDrift =
    expectedFromStartMin !== undefined && Math.abs(remainingMinInput - expectedFromStartMin) >= 2;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const dur = Math.max(1, Number(durationMin) || 15);
    const parsedTemp =
      (selectedApp?.hasTemperature || categoryHasTemp || applianceId === '') &&
      temperature.trim() !== ''
        ? Number(temperature)
        : undefined;

    let nextRemainingSec: number;
    let nextTimerEndAt: number | undefined;
    let nextTimerSyncedAt: number | undefined;
    let nextActualStartMin = step?.actualStartMin;
    let nextPinnedStartMin = pinnedStartMin;

    if (!isActiveStep) {
      nextRemainingSec = step?.status === 'done' ? step.remainingSec : dur * 60;
      nextTimerEndAt = undefined;
      nextTimerSyncedAt = undefined;
      nextActualStartMin = step?.actualStartMin;
      nextPinnedStartMin = pinnedStartMin;
    } else if (
      !timerManuallyEdited &&
      step &&
      step.durationMin === dur &&
      actualStartMin === (step.actualStartMin ?? nowMin) &&
      (step.requiresTimer !== false) === requiresTimer
    ) {
      nextRemainingSec = step.remainingSec;
      nextTimerEndAt = step.timerEndAt;
      nextTimerSyncedAt = step.timerSyncedAt;
      nextActualStartMin = step.actualStartMin;
      nextPinnedStartMin = step.pinnedStartMin;
    } else {
      const effNow = getEffectiveNowExactMin();
      if (!requiresTimer) {
        nextRemainingSec = step?.remainingSec ?? dur * 60;
      } else if (!remainingManuallyEdited && actualStartMin !== undefined && effNow !== undefined) {
        nextRemainingSec = computeRemainingSecFromStart(
          actualStartMin,
          dur + (step?.addedMin || 0),
          effNow
        );
      } else {
        nextRemainingSec = Math.max(0, Math.round((Number(remainingMinInput) || 0) * 60));
      }
      nextTimerEndAt =
        step?.status === 'running' && requiresTimer ? Date.now() + nextRemainingSec * 1000 : undefined;
      nextTimerSyncedAt = undefined;
      nextActualStartMin = actualStartMin;
      nextPinnedStartMin = undefined;
    }

    const saved: MealStep = {
      id: step?.id ?? `step-${Date.now()}`,
      title: title.trim(),
      dish: dish.trim() || 'General',
      durationMin: dur,
      applianceId,
      applianceMode: applianceMode.trim() || undefined,
      modePreference: applianceMode.trim() ? modePreference : undefined,
      slotsRequired: Math.max(1, Number(slotsRequired) || 1),
      temperature: Number.isFinite(parsedTemp) ? parsedTemp : undefined,
      dependencies,
      readyBeforeIds,
      relativeDeps: relativeDeps.length > 0 ? relativeDeps : undefined,
      mustFinishByDinner,
      requiresTimer,
      finishConstraint: step?.finishConstraint,
      pinnedStartMin: nextPinnedStartMin,
      canPrepEarly,
      earlyPrepMinBefore: canPrepEarly ? Math.max(0, Number(earlyPrepMinBefore) || 0) : undefined,
      earlyPrepMaxBefore: canPrepEarly ? Math.max(0, Number(earlyPrepMaxBefore) || 0) : undefined,
      preservationNotes: canPrepEarly ? preservationNotes.trim() || undefined : undefined,
      prepAheadDaysBefore: canPrepEarly ? prepAheadDaysBefore : undefined,
      movedToPrepAhead: canPrepEarly && movedToPrepAhead ? true : undefined,
      notes: notes.trim() || undefined,
      status: step?.status ?? 'pending',
      remainingSec: nextRemainingSec,
      addedMin: step?.addedMin ?? 0,
      actualStartMin: nextActualStartMin,
      actualEndMin: step?.actualEndMin,
      timerEndAt: nextTimerEndAt,
      timerSyncedAt: nextTimerSyncedAt,
    };
    onSave(saved);
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-card">
        <div className="modal-header">
          <h2 className="modal-title">{isNew ? 'Add Cooking Step' : 'Edit Cooking Step'}</h2>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-grid">
              <div className="form-field full">
                <label htmlFor="step-title">Step Title</label>
                <input
                  id="step-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Roast 14lb Turkey"
                  required
                  autoFocus
                />
              </div>

              <div className="form-field">
                <label htmlFor="step-dish">Dish Group</label>
                <input
                  id="step-dish"
                  type="text"
                  value={dish}
                  onChange={(e) => setDish(e.target.value)}
                  placeholder="e.g., Turkey, Sides"
                />
              </div>

              <div className="form-field">
                <label htmlFor="step-duration">Expected Duration (min)</label>
                <input
                  id="step-duration"
                  type="number"
                  min={1}
                  max={1440}
                  value={durationMin}
                  onChange={(e) => handleDurationChange(Number(e.target.value))}
                  required
                />
              </div>

              <div className="form-field">
                <label htmlFor="step-appliance">Appliance / Category</label>
                <select
                  id="step-appliance"
                  value={applianceId}
                  onChange={(e) => setApplianceId(e.target.value)}
                >
                  <option value="">(Unassigned — choose per event)</option>
                  {categories.length > 0 && (
                    <optgroup label="By Category (Auto-Balance Across Units)">
                      {categories.map((cat) => (
                        <option key={`cat-${cat}`} value={`category:${cat}`}>
                          Any {cat} (auto-balance)
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label="Specific Appliances">
                    {appliances.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.capacity} {a.slotLabel}
                        {a.capacity > 1 ? 's' : ''})
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="step-slots">
                  Space Needed ({selectedApp?.slotLabel ?? 'slot'}s)
                </label>
                <input
                  id="step-slots"
                  type="number"
                  min={1}
                  max={selectedApp?.capacity ?? 12}
                  value={slotsRequired}
                  onChange={(e) => setSlotsRequired(Number(e.target.value))}
                />
              </div>

              <div className="form-field">
                <label htmlFor="step-mode">Appliance Mode (optional)</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    id="step-mode"
                    type="text"
                    list="step-appliance-modes"
                    value={applianceMode}
                    onChange={(e) => setApplianceMode(e.target.value)}
                    placeholder="e.g., Convection, Air Fryer"
                    style={{ flex: 1, minWidth: 0 }}
                  />
                  {applianceMode.trim() && (
                    <select
                      aria-label="Mode enforcement"
                      value={modePreference}
                      onChange={(e) =>
                        setModePreference(e.target.value as 'required' | 'preferred')
                      }
                      style={{ width: 'auto', minWidth: 105 }}
                    >
                      <option value="preferred">Preferred</option>
                      <option value="required">Required</option>
                    </select>
                  )}
                </div>
                <datalist id="step-appliance-modes">
                  {Array.from(
                    new Set(appliances.flatMap((a) => a.supportedModes ?? []))
                  ).map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              </div>

              {(selectedApp?.hasTemperature || categoryHasTemp || applianceId === '') && (
                <div className="form-field">
                  <label htmlFor="step-temp">
                    {selectedApp
                      ? `Temperature (°F, ±${selectedApp.tempTolerance}°F shareable)`
                      : 'Temperature (°F, optional)'}
                  </label>
                  <input
                    id="step-temp"
                    type="number"
                    min={100}
                    max={550}
                    step={5}
                    value={temperature}
                    onChange={(e) => setTemperature(e.target.value)}
                    placeholder="e.g., 350"
                  />
                </div>
              )}

              <div className="form-field" style={{ justifyContent: 'center' }}>
                <label className="dep-check-item" style={{ marginTop: 18 }}>
                  <input
                    type="checkbox"
                    checked={mustFinishByDinner}
                    onChange={(e) => setMustFinishByDinner(e.target.checked)}
                  />
                  Must be ready by Serve Time
                </label>
              </div>

              <div className="form-field full">
                <label className="dep-check-item">
                  <input
                    type="checkbox"
                    checked={requiresTimer}
                    onChange={(e) => {
                      setRequiresTimer(e.target.checked);
                      if (isActiveStep) setTimerManuallyEdited(true);
                    }}
                  />
                  <span>
                    <strong>Needs Countdown Timer</strong>{' '}
                    <span style={{ color: 'var(--ink-muted)', fontWeight: 400 }}>
                      (Uncheck for untimed prep like peeling apples — alerts you when to start without a timer alarm)
                    </span>
                  </span>
                </label>
              </div>

              {/* Active Step Live Timer Controls */}
              {isActiveStep && (() => {
                const effStart = actualStartMin ?? nowMin ?? 0;
                const projEnd =
                  requiresTimer && nowMin !== undefined
                    ? Math.max(effStart + 1, nowMin + Math.max(1, remainingMinInput))
                    : Math.max(effStart + totalPlannedMin, (nowMin ?? effStart) + 1);
                return (
                  <div className="form-field full live-timer-edit-card">
                    <div className="live-timer-edit-header">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: '0.82rem' }}>
                        <Clock size={14} color="var(--accent-sage)" />
                        Live Timer &amp; Start Time
                      </span>
                      <span className={`pill ${step?.status === 'running' ? 'active' : 'mode'}`}>
                        {step?.status === 'running' ? 'LIVE' : 'PAUSED'}
                      </span>
                    </div>

                    <div className="live-timer-edit-grid">
                      <div className="form-field">
                        <label htmlFor="step-actual-start">Actual Start Time</label>
                        <input
                          id="step-actual-start"
                          type="time"
                          value={actualStartMin !== undefined ? minToTimeInput(actualStartMin) : ''}
                          onChange={(e) => handleActualStartChange(timeInputToMin(e.target.value))}
                        />
                      </div>

                      {requiresTimer && (
                        <div className="form-field">
                          <label htmlFor="step-remaining-min">Time Remaining (min)</label>
                          <input
                            id="step-remaining-min"
                            type="number"
                            min={0}
                            max={1440}
                            value={remainingMinInput}
                            onChange={(e) => {
                              setRemainingMinInput(Math.max(0, Number(e.target.value) || 0));
                              setTimerManuallyEdited(true);
                              setRemainingManuallyEdited(true);
                            }}
                          />
                        </div>
                      )}
                    </div>

                    <div className="live-timer-edit-summary mono">
                      Projected: {formatTimeMin(effStart)}–{formatTimeMin(projEnd)} · Span{' '}
                      {formatDuration(projEnd - effStart)}
                    </div>

                    {hasTimerDrift && expectedFromStartMin !== undefined && (
                      <div className="live-timer-drift-alert">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.76rem' }}>
                          <AlertTriangle size={13} style={{ flexShrink: 0 }} />
                          <span>
                            Countdown doesn&apos;t match {formatTimeMin(effStart)} +{' '}
                            {formatDuration(totalPlannedMin)} ({formatDuration(expectedFromStartMin)} left).
                          </span>
                        </div>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: '4px 8px', fontSize: '0.73rem', flexShrink: 0 }}
                          onClick={() => {
                            setRemainingMinInput(expectedFromStartMin);
                            setTimerManuallyEdited(true);
                            setRemainingManuallyEdited(false);
                          }}
                        >
                          <RefreshCw size={12} />
                          Sync to Start + {formatDuration(totalPlannedMin)} (
                          {formatDuration(expectedFromStartMin)} left)
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Manual Schedule Override (Pending/Done steps only) */}
              {!isActiveStep && (
                <div className="form-field">
                  <label htmlFor="step-pinned-start">
                    Manual Start Time (optional, or drag on timeline)
                  </label>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <input
                      id="step-pinned-start"
                      type="time"
                      value={pinnedStartMin !== undefined ? minToTimeInput(pinnedStartMin) : ''}
                      onChange={(e) => setPinnedStartMin(timeInputToMin(e.target.value))}
                      style={{ flex: 1 }}
                    />
                    {pinnedStartMin !== undefined && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ padding: '5px 8px', fontSize: '0.74rem' }}
                        onClick={() => setPinnedStartMin(undefined)}
                      >
                        Auto
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Early Prep & Preservation */}
              <div
                className="form-field full"
                style={{
                  padding: 10,
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-light)',
                  background: 'var(--bg-canvas)',
                  gap: 8,
                }}
              >
                <label className="dep-check-item">
                  <input
                    type="checkbox"
                    checked={canPrepEarly}
                    onChange={(e) => setCanPrepEarly(e.target.checked)}
                  />
                  <span>
                    <strong>Can be completed early &amp; held/preserved</strong> until ready
                  </span>
                </label>
                {canPrepEarly && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: '0.8rem' }}>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <span>Recommended lead time:</span>
                        <select
                          aria-label="Recommended lead time"
                          value={prepAheadDaysBefore}
                          onChange={(e) => setPrepAheadDaysBefore(Number(e.target.value))}
                          style={{ padding: '3px 6px', fontSize: '0.78rem' }}
                        >
                          <option value={0}>Earlier same day / Flexible</option>
                          <option value={1}>1 Day Before</option>
                          <option value={2}>2 Days Before</option>
                          <option value={3}>3+ Days Before</option>
                        </select>
                      </label>
                      <label className="dep-check-item" style={{ fontSize: '0.78rem' }}>
                        <input
                          type="checkbox"
                          checked={movedToPrepAhead}
                          onChange={(e) => setMovedToPrepAhead(e.target.checked)}
                        />
                        <span>Move to Prep-Ahead tab (off Meal-Day timeline)</span>
                      </label>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: '0.8rem' }}>
                      <span>Early prep window:</span>
                      <input
                        type="number"
                        aria-label="Max minutes early"
                        min={15}
                        max={2880}
                        value={earlyPrepMaxBefore}
                        onChange={(e) => setEarlyPrepMaxBefore(Number(e.target.value))}
                        style={{ width: 72 }}
                      />
                      <span>to</span>
                      <input
                        type="number"
                        aria-label="Min minutes early"
                        min={0}
                        max={1440}
                        value={earlyPrepMinBefore}
                        onChange={(e) => setEarlyPrepMinBefore(Number(e.target.value))}
                        style={{ width: 72 }}
                      />
                      <span>min before needed</span>
                    </div>
                    <div className="form-field">
                      <label htmlFor="step-preservation">Preservation / Holding Steps</label>
                      <input
                        id="step-preservation"
                        type="text"
                        value={preservationNotes}
                        onChange={(e) => setPreservationNotes(e.target.value)}
                        placeholder="e.g., Cover tightly and refrigerate; bring to room temp 30m before baking"
                      />
                    </div>
                  </div>
                )}
              </div>

              {otherSteps.length > 0 && (
                <>
                  <div
                    className="form-field full"
                    style={{
                      padding: 10,
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-light)',
                      background: 'var(--bg-canvas)',
                      gap: 8,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                      }}
                    >
                      <label style={{ margin: 0 }}>
                        Time-Relative / Concurrent Timing (optional — e.g., 60m before Cider finishes)
                      </label>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ padding: '4px 8px', fontSize: '0.74rem' }}
                        onClick={() =>
                          setRelativeDeps((prev) => [
                            ...prev,
                            { stepId: otherSteps[0].id, anchor: 'before_end', offsetMin: 30 },
                          ])
                        }
                      >
                        <Plus size={12} /> Add Link
                      </button>
                    </div>
                    {relativeDeps.length === 0 ? (
                      <span style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
                        No concurrent relative links. Use this when a step should start mid-way through
                        another running timer.
                      </span>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {relativeDeps.map((rel, idx) => (
                          <div
                            key={`${rel.stepId}-${idx}`}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 6,
                              flexWrap: 'wrap',
                              fontSize: '0.78rem',
                            }}
                          >
                            <span>Start</span>
                            <input
                              type="number"
                              min={0}
                              max={1440}
                              value={rel.offsetMin}
                              onChange={(e) =>
                                setRelativeDeps((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? { ...r, offsetMin: Math.max(0, Number(e.target.value) || 0) }
                                      : r
                                  )
                                )
                              }
                              style={{ width: 64 }}
                            />
                            <span>min</span>
                            <select
                              value={rel.anchor}
                              onChange={(e) =>
                                setRelativeDeps((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? { ...r, anchor: e.target.value as RelativeAnchor }
                                      : r
                                  )
                                )
                              }
                              style={{ width: 'auto', minWidth: 120 }}
                            >
                              <option value="before_end">before end of</option>
                              <option value="after_start">after start of</option>
                              <option value="after_end">after end of</option>
                            </select>
                            <select
                              value={rel.stepId}
                              onChange={(e) =>
                                setRelativeDeps((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, stepId: e.target.value } : r
                                  )
                                )
                              }
                              style={{ flex: 1, minWidth: 140 }}
                            >
                              {otherSteps.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.title}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className="btn-icon"
                              title="Remove relative link"
                              onClick={() =>
                                setRelativeDeps((prev) => prev.filter((_, i) => i !== idx))
                              }
                            >
                              <X size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="form-field full">
                    <label>Depends On (must finish BEFORE this starts)</label>
                    <div className="dep-checklist">
                      {otherSteps.map((s) => (
                        <label key={s.id} className="dep-check-item">
                          <input
                            type="checkbox"
                            checked={dependencies.includes(s.id)}
                            onChange={() => toggleId(dependencies, setDependencies, s.id)}
                          />
                          <span>{s.title}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="form-field full">
                    <label>Must Be Ready Before (later items that rely on this)</label>
                    <div className="dep-checklist">
                      {otherSteps.map((s) => (
                        <label key={s.id} className="dep-check-item">
                          <input
                            type="checkbox"
                            checked={readyBeforeIds.includes(s.id)}
                            onChange={() => toggleId(readyBeforeIds, setReadyBeforeIds, s.id)}
                          />
                          <span>{s.title}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                </>
              )}

              <div className="form-field full">
                <label htmlFor="step-notes">Notes / Prep Reminders</label>
                <textarea
                  id="step-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional instructions..."
                />
              </div>
            </div>
          </div>

          <div className="modal-footer">
            <div style={{ display: 'flex', gap: 8 }}>
              {step && onDelete && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ color: 'var(--status-crimson)' }}
                  onClick={() => onDelete(step.id)}
                >
                  <Trash2 size={14} /> Delete
                </button>
              )}
              {step && onDuplicate && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => onDuplicate(step)}
                >
                  <Copy size={14} /> Duplicate
                </button>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                {isNew ? 'Add Step' : 'Save Changes'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
