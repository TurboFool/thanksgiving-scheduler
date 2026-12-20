import React, { useState } from 'react';
import { X, Plus, Trash2, GripVertical, Flame } from 'lucide-react';
import type { Appliance } from '../types';
import {
  AMBIENT_TEMP_F,
  applianceNeedsPreheat,
  DEFAULT_PREHEAT_BASELINE_TEMP,
  estimatePreheatDurationMin,
  getAppliancePreheatBaseline,
} from '../scheduler';

interface ApplianceModalProps {
  appliances: Appliance[];
  isEventOverride?: boolean;
  onSave: (appliances: Appliance[], saveAsDefault: boolean) => void;
  onClose: () => void;
}

const COLORS = ['#C2592B', '#B45309', '#0F766E', '#6D28D9', '#2F7A53', '#1D4ED8', '#4B5563'];
const PREVIEW_TEMPS = [300, 350, 400, 450];

export const ApplianceModal: React.FC<ApplianceModalProps> = ({
  appliances,
  isEventOverride = false,
  onSave,
  onClose,
}) => {
  const [list, setList] = useState<Appliance[]>(appliances.map((a) => ({ ...a })));
  const [modesText, setModesText] = useState<Record<string, string>>(() =>
    Object.fromEntries(list.map((a) => [a.id, (a.supportedModes ?? []).join(', ')]))
  );
  const [saveAsDefault, setSaveAsDefault] = useState<boolean>(!isEventOverride);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);

  const updateItem = (idx: number, patch: Partial<Appliance>) => {
    setList((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const addAppliance = () => {
    const idx = list.length;
    const newId = `app-${Date.now()}`;
    setList((prev) => [
      ...prev,
      {
        id: newId,
        name: 'Slow Cooker',
        capacity: 1,
        slotLabel: 'pot',
        hasTemperature: false,
        tempTolerance: 0,
        color: COLORS[idx % COLORS.length],
      },
    ]);
    setModesText((prev) => ({ ...prev, [newId]: '' }));
  };

  const removeAppliance = (idx: number) => {
    if (list.length <= 1) return;
    setList((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleDrop = (targetIdx: number) => {
    if (dragIdx === null || dragIdx === targetIdx) {
      setDragIdx(null);
      setOverIdx(null);
      return;
    }
    setList((prev) => {
      const next = [...prev];
      const [moved] = next.splice(dragIdx, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
    setDragIdx(null);
    setOverIdx(null);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = list.map((a) => {
      const raw = modesText[a.id] ?? (a.supportedModes ?? []).join(', ');
      const modes = raw
        .split(',')
        .map((m) => m.trim())
        .filter(Boolean);
      const needsPreheat = applianceNeedsPreheat(a);
      const baselineTemp = needsPreheat
        ? Math.max(AMBIENT_TEMP_F + 25, a.preheatBaselineTemp ?? DEFAULT_PREHEAT_BASELINE_TEMP)
        : a.preheatBaselineTemp;
      const baselineMin = needsPreheat ? getAppliancePreheatBaseline(a).baselineMin : a.preheatBaselineMin;
      return {
        ...a,
        needsPreheat,
        preheatBaselineTemp: baselineTemp,
        preheatBaselineMin: baselineMin,
        supportedModes: modes.length > 0 ? modes : undefined,
      };
    });
    onSave(normalized, saveAsDefault);
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-card" style={{ maxWidth: 660 }}>
        <div className="modal-header">
          <h2 className="modal-title">Kitchen Appliances &amp; Capacity</h2>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <form onSubmit={handleSave}>
          <div className="modal-body">
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
              Drag the handle to reorder timeline lanes, and configure capacity (racks, burners,
              baskets) and temperature tolerance.
            </p>
            {list.map((app, idx) => (
              <div
                key={app.id}
                draggable
                onDragStart={() => setDragIdx(idx)}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (overIdx !== idx) setOverIdx(idx);
                }}
                onDrop={() => handleDrop(idx)}
                onDragEnd={() => {
                  setDragIdx(null);
                  setOverIdx(null);
                }}
                style={{
                  border:
                    overIdx === idx && dragIdx !== idx
                      ? '2px dashed var(--accent-terracotta)'
                      : '1px solid var(--border-light)',
                  borderRadius: 'var(--radius-md)',
                  padding: 12,
                  background: 'var(--bg-canvas)',
                  opacity: dragIdx === idx ? 0.55 : 1,
                  display: 'grid',
                  gridTemplateColumns: 'auto minmax(0, 1.4fr) minmax(0, 1.1fr) 72px 92px auto',
                  gap: 10,
                  alignItems: 'end',
                }}
              >
                <div
                  title="Drag to reorder"
                  style={{
                    cursor: 'grab',
                    color: 'var(--ink-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    alignSelf: 'center',
                    padding: '4px 2px',
                  }}
                >
                  <GripVertical size={16} />
                </div>
                <div className="form-field">
                  <label>Name</label>
                  <input
                    type="text"
                    value={app.name}
                    onChange={(e) => updateItem(idx, { name: e.target.value })}
                    required
                  />
                </div>
                <div className="form-field">
                  <label>Category</label>
                  <input
                    type="text"
                    list="appliance-categories"
                    value={app.category ?? ''}
                    onChange={(e) => updateItem(idx, { category: e.target.value })}
                    placeholder="e.g., Oven"
                  />
                </div>
                <div className="form-field">
                  <label>Capacity</label>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={app.capacity}
                    onChange={(e) => updateItem(idx, { capacity: Math.max(1, Number(e.target.value)) })}
                  />
                </div>
                <div className="form-field">
                  <label>Unit Label</label>
                  <input
                    type="text"
                    value={app.slotLabel}
                    onChange={(e) => updateItem(idx, { slotLabel: e.target.value })}
                  />
                </div>
                <button
                  type="button"
                  className="btn-icon"
                  onClick={() => removeAppliance(idx)}
                  title="Remove appliance"
                  disabled={list.length <= 1}
                >
                  <Trash2 size={15} />
                </button>

                <div style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                    <label className="dep-check-item">
                      <input
                        type="checkbox"
                        checked={app.hasTemperature}
                        onChange={(e) => updateItem(idx, { hasTemperature: e.target.checked })}
                      />
                      Shared Temperature Constraint
                    </label>
                    <label className="dep-check-item">
                      <input
                        type="checkbox"
                        checked={applianceNeedsPreheat(app)}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          updateItem(idx, {
                            needsPreheat: checked,
                            preheatBaselineTemp:
                              app.preheatBaselineTemp ?? DEFAULT_PREHEAT_BASELINE_TEMP,
                            preheatBaselineMin:
                              app.preheatBaselineMin ?? getAppliancePreheatBaseline(app).baselineMin,
                          });
                        }}
                      />
                      <Flame size={13} color="var(--accent-brass)" />
                      Needs Preheat
                    </label>
                    {app.hasTemperature && (
                      <>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem' }}>
                          <span>Tolerance (±°F):</span>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step={5}
                            value={app.tempTolerance}
                            onChange={(e) =>
                              updateItem(idx, { tempTolerance: Math.max(0, Number(e.target.value)) })
                            }
                            style={{
                              width: 58,
                              padding: '4px 6px',
                              borderRadius: 6,
                              border: '1px solid var(--border-strong)',
                            }}
                          />
                        </div>
                        <div
                          style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem' }}
                          title="Optional fixed cooldown minutes when temperature decreases beyond tolerance (blank = auto 5m per 25°F, 5–30m)"
                        >
                          <span style={{ color: 'var(--ink-secondary)' }}>Cooldown (m):</span>
                          <input
                            type="number"
                            min={0}
                            max={90}
                            step={5}
                            value={app.cooldownBufferMin ?? ''}
                            placeholder="Auto"
                            onChange={(e) => {
                              const raw = e.target.value;
                              updateItem(idx, {
                                cooldownBufferMin: raw === '' ? undefined : Math.max(0, Number(raw)),
                              });
                            }}
                            style={{
                              width: 58,
                              padding: '4px 6px',
                              borderRadius: 6,
                              border: '1px solid var(--border-strong)',
                            }}
                          />
                        </div>
                      </>
                    )}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1, minWidth: 200, fontSize: '0.8rem' }}>
                      <span style={{ whiteSpace: 'nowrap', color: 'var(--ink-secondary)' }}>Modes:</span>
                      <input
                        type="text"
                        value={modesText[app.id] ?? (app.supportedModes ?? []).join(', ')}
                        onChange={(e) => {
                          const val = e.target.value;
                          setModesText((prev) => ({ ...prev, [app.id]: val }));
                        }}
                        placeholder="e.g., Bake, Convection, Air Fryer"
                        style={{
                          flex: 1,
                          minWidth: 0,
                          padding: '4px 8px',
                          borderRadius: 6,
                          border: '1px solid var(--border-strong)',
                          fontSize: '0.78rem',
                        }}
                      />
                    </div>
                  </div>

                  {applianceNeedsPreheat(app) && (() => {
                    const baseline = getAppliancePreheatBaseline(app);
                    return (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 12,
                          flexWrap: 'wrap',
                          padding: '7px 10px',
                          borderRadius: 'var(--radius-sm)',
                          background: 'var(--accent-brass-soft)',
                          border: '1px solid rgba(184, 134, 45, 0.28)',
                          fontSize: '0.77rem',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>
                            Preheat baseline:
                          </span>
                          <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <input
                              type="number"
                              min={150}
                              max={600}
                              step={25}
                              value={baseline.baselineTemp}
                              onChange={(e) =>
                                updateItem(idx, {
                                  preheatBaselineTemp: Math.max(
                                    AMBIENT_TEMP_F + 25,
                                    Number(e.target.value) || DEFAULT_PREHEAT_BASELINE_TEMP
                                  ),
                                })
                              }
                              style={{
                                width: 62,
                                padding: '3px 5px',
                                borderRadius: 5,
                                border: '1px solid var(--border-strong)',
                                background: 'var(--bg-surface)',
                              }}
                              className="mono"
                            />
                            <span style={{ color: 'var(--ink-secondary)' }}>°F takes</span>
                          </label>
                          <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <input
                              type="number"
                              min={0}
                              max={60}
                              step={1}
                              value={baseline.baselineMin}
                              onChange={(e) =>
                                updateItem(idx, {
                                  preheatBaselineMin: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              style={{
                                width: 54,
                                padding: '3px 5px',
                                borderRadius: 5,
                                border: '1px solid var(--border-strong)',
                                background: 'var(--bg-surface)',
                              }}
                              className="mono"
                            />
                            <span style={{ color: 'var(--ink-secondary)' }}>min</span>
                          </label>
                        </div>
                        <div
                          className="mono"
                          style={{ fontSize: '0.73rem', color: 'var(--ink-secondary)' }}
                          title="Estimated linearly from 70°F ambient room temperature"
                        >
                          Est. from cold:{' '}
                          {PREVIEW_TEMPS.map((t, i) => (
                            <span key={t}>
                              {i > 0 ? ' · ' : ''}
                              <strong>{t}°F</strong> → {estimatePreheatDurationMin(AMBIENT_TEMP_F, t, app)}m
                            </span>
                          ))}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>
            ))}

            <button type="button" className="btn btn-secondary" onClick={addAppliance}>
              <Plus size={15} /> Add Appliance
            </button>
            <datalist id="appliance-categories">
              <option value="Oven" />
              <option value="Stovetop" />
              <option value="Counter" />
              <option value="Air Fryer" />
              <option value="Slow Cooker" />
              <option value="Microwave" />
              <option value="Grill" />
            </datalist>
          </div>

          <div className="modal-footer">
            <label
              className="dep-check-item"
              style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)' }}
              title="Persist these appliance settings and preheat baselines across all future events"
            >
              <input
                type="checkbox"
                checked={saveAsDefault}
                onChange={(e) => setSaveAsDefault(e.target.checked)}
              />
              Save as permanent kitchen defaults
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                Save Appliances
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
