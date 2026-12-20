import React, { useState } from 'react';
import {
  Calendar,
  Check,
  Copy,
  Edit3,
  Plus,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import type { MealEvent } from '../types';
import { formatTimeMin } from '../scheduler';

export interface EventFormData {
  name: string;
  date?: string;
  targetDinnerMin: number;
  notes?: string;
}

export interface DuplicateEventOptions extends EventFormData {
  copyDishes: boolean;
  copyNotes: boolean;
  copyAppliances: boolean;
}

interface EventManagerModalProps {
  events: MealEvent[];
  activeEventId: string;
  initialView?: 'list' | 'edit-active';
  onSelectEvent: (id: string) => void;
  onCreateEvent: (data: EventFormData) => void;
  onUpdateEvent: (id: string, patch: EventFormData) => void;
  onDuplicateEvent: (sourceId: string, options: DuplicateEventOptions) => void;
  onDeleteEvent: (id: string) => void;
  onClose: () => void;
}

function minToTimeInput(min: number): string {
  const norm = ((Math.round(min) % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
}

function timeInputToMin(val: string, fallback: number): number {
  const [h, m] = val.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return fallback;
  return h * 60 + m;
}

type ModalView =
  | { kind: 'list' }
  | { kind: 'create' }
  | { kind: 'edit'; eventId: string }
  | { kind: 'duplicate'; sourceId: string };

export const EventManagerModal: React.FC<EventManagerModalProps> = ({
  events,
  activeEventId,
  initialView = 'list',
  onSelectEvent,
  onCreateEvent,
  onUpdateEvent,
  onDuplicateEvent,
  onDeleteEvent,
  onClose,
}) => {
  const activeEvent = events.find((e) => e.id === activeEventId) ?? events[0];
  const [view, setView] = useState<ModalView>(() =>
    initialView === 'edit-active' && activeEvent
      ? { kind: 'edit', eventId: activeEvent.id }
      : { kind: 'list' }
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Shared form fields for Create / Edit / Duplicate
  const [formName, setFormName] = useState(
    initialView === 'edit-active' && activeEvent ? activeEvent.name : ''
  );
  const [formDate, setFormDate] = useState(
    initialView === 'edit-active' && activeEvent ? activeEvent.date ?? '' : ''
  );
  const [formTargetMin, setFormTargetMin] = useState(
    initialView === 'edit-active' && activeEvent ? activeEvent.targetDinnerMin : 17 * 60
  );
  const [formNotes, setFormNotes] = useState(
    initialView === 'edit-active' && activeEvent ? activeEvent.notes ?? '' : ''
  );
  const [copyDishes, setCopyDishes] = useState(true);
  const [copyNotes, setCopyNotes] = useState(true);
  const [copyAppliances, setCopyAppliances] = useState(true);

  const openCreate = () => {
    setFormName('');
    setFormDate('');
    setFormTargetMin(17 * 60);
    setFormNotes('');
    setConfirmDeleteId(null);
    setView({ kind: 'create' });
  };

  const openEdit = (ev: MealEvent) => {
    setFormName(ev.name);
    setFormDate(ev.date ?? '');
    setFormTargetMin(ev.targetDinnerMin);
    setFormNotes(ev.notes ?? '');
    setConfirmDeleteId(null);
    setView({ kind: 'edit', eventId: ev.id });
  };

  const openDuplicate = (ev: MealEvent) => {
    setFormName(`${ev.name} (Copy)`);
    setFormDate(ev.date ?? '');
    setFormTargetMin(ev.targetDinnerMin);
    setFormNotes(ev.notes ?? '');
    setCopyDishes(true);
    setCopyNotes(Boolean(ev.notes?.trim()) || true);
    setCopyAppliances(Boolean(ev.appliancesOverride));
    setConfirmDeleteId(null);
    setView({ kind: 'duplicate', sourceId: ev.id });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = formName.trim();
    if (!trimmedName) return;

    if (view.kind === 'create') {
      onCreateEvent({
        name: trimmedName,
        date: formDate.trim() || undefined,
        targetDinnerMin: formTargetMin,
        notes: formNotes.trim() || undefined,
      });
      setView({ kind: 'list' });
    } else if (view.kind === 'edit') {
      onUpdateEvent(view.eventId, {
        name: trimmedName,
        date: formDate.trim() || undefined,
        targetDinnerMin: formTargetMin,
        notes: formNotes.trim() || undefined,
      });
      if (initialView === 'edit-active') {
        onClose();
      } else {
        setView({ kind: 'list' });
      }
    } else if (view.kind === 'duplicate') {
      onDuplicateEvent(view.sourceId, {
        name: trimmedName,
        date: formDate.trim() || undefined,
        targetDinnerMin: formTargetMin,
        notes: copyNotes ? formNotes.trim() || undefined : undefined,
        copyDishes,
        copyNotes,
        copyAppliances,
      });
      onClose();
    }
  };

  const dupSource =
    view.kind === 'duplicate' ? events.find((e) => e.id === view.sourceId) : undefined;

  const modalTitle =
    view.kind === 'create'
      ? 'New Meal Event'
      : view.kind === 'edit'
      ? 'Edit Event Details & Notes'
      : view.kind === 'duplicate'
      ? 'Duplicate Event'
      : 'Manage Meal Events';

  return (
    <div className="modal-backdrop">
      <div className="modal-card" style={{ maxWidth: 620 }}>
        <div className="modal-header">
          <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Calendar size={18} color="var(--accent-sage)" />
            {modalTitle}
          </h2>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {view.kind === 'list' ? (
          <>
            <div className="modal-body">
              <div className="event-manager-list">
                {events.map((ev) => {
                  const isActive = ev.id === activeEventId;
                  const stepCount = ev.mealItems.reduce((sum, it) => sum + it.steps.length, 0);
                  const isConfirmingDelete = confirmDeleteId === ev.id;
                  return (
                    <div
                      key={ev.id}
                      className={`event-manager-card ${isActive ? 'is-active' : ''}`}
                    >
                      <div className="event-manager-card-top">
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="event-manager-title">
                            <span>{ev.name}</span>
                            {isActive && (
                              <span className="dish-status-tag ready">Active</span>
                            )}
                          </div>
                          <div className="event-manager-meta">
                            {ev.date && <span>{ev.date}</span>}
                            <span className="mono">
                              Serve {formatTimeMin(ev.targetDinnerMin)}
                            </span>
                            <span>
                              {ev.mealItems.length} dish{ev.mealItems.length === 1 ? '' : 'es'} ·{' '}
                              {stepCount} step{stepCount === 1 ? '' : 's'}
                            </span>
                            {ev.notes?.trim() && (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 3,
                                  color: 'var(--accent-brass)',
                                  fontWeight: 600,
                                }}
                              >
                                <StickyNote size={11} /> Notes
                              </span>
                            )}
                          </div>
                        </div>
                        {!isActive && (
                          <button
                            type="button"
                            className="btn btn-primary"
                            style={{ padding: '4px 10px', fontSize: '0.76rem', flexShrink: 0 }}
                            onClick={() => {
                              onSelectEvent(ev.id);
                              onClose();
                            }}
                          >
                            Switch
                          </button>
                        )}
                      </div>

                      {ev.notes?.trim() && (
                        <div className="event-manager-notes-preview">{ev.notes.trim()}</div>
                      )}

                      {isConfirmingDelete ? (
                        <div className="event-delete-confirm">
                          <span>Delete "{ev.name}" permanently?</span>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ padding: '3px 8px', fontSize: '0.74rem' }}
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary"
                              style={{
                                padding: '3px 9px',
                                fontSize: '0.74rem',
                                background: 'var(--status-crimson)',
                              }}
                              onClick={() => {
                                onDeleteEvent(ev.id);
                                setConfirmDeleteId(null);
                              }}
                            >
                              Confirm Delete
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="event-manager-actions">
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ padding: '4px 9px', fontSize: '0.75rem' }}
                            onClick={() => openEdit(ev)}
                          >
                            <Edit3 size={12} /> Edit / Notes
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ padding: '4px 9px', fontSize: '0.75rem' }}
                            onClick={() => openDuplicate(ev)}
                          >
                            <Copy size={12} /> Duplicate
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost"
                            style={{
                              padding: '4px 8px',
                              fontSize: '0.75rem',
                              marginLeft: 'auto',
                              color:
                                events.length <= 1 ? 'var(--ink-muted)' : 'var(--status-crimson)',
                            }}
                            disabled={events.length <= 1}
                            title={
                              events.length <= 1
                                ? 'Cannot delete the only remaining event'
                                : 'Delete this event'
                            }
                            onClick={() => setConfirmDeleteId(ev.id)}
                          >
                            <Trash2 size={13} /> Delete
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="modal-footer">
              <button type="button" className="btn btn-primary" onClick={openCreate}>
                <Plus size={14} /> New Event
              </button>
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Done
              </button>
            </div>
          </>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="modal-body">
              <div className="form-grid">
                <div className="form-field full">
                  <label htmlFor="event-form-name">Event Name</label>
                  <input
                    id="event-form-name"
                    type="text"
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="e.g., Thanksgiving Dinner, Christmas Eve Feast"
                    required
                    autoFocus
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="event-form-date">Event Date (optional)</label>
                  <input
                    id="event-form-date"
                    type="date"
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="event-form-serve">Target Serve Time</label>
                  <input
                    id="event-form-serve"
                    type="time"
                    value={minToTimeInput(formTargetMin)}
                    onChange={(e) => setFormTargetMin(timeInputToMin(e.target.value, formTargetMin))}
                    className="mono"
                  />
                </div>

                {view.kind === 'duplicate' && (
                  <div
                    className="form-field full"
                    style={{
                      background: 'var(--bg-canvas)',
                      border: '1px solid var(--border-light)',
                      borderRadius: 'var(--radius-sm)',
                      padding: '10px 12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 7,
                    }}
                  >
                    <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--ink-secondary)' }}>
                      What to copy from "{dupSource?.name}"
                    </div>
                    <label className="dep-check-item">
                      <input
                        type="checkbox"
                        checked={copyDishes}
                        onChange={(e) => setCopyDishes(e.target.checked)}
                      />
                      Dishes &amp; Steps ({dupSource?.mealItems.length ?? 0} dishes — timers reset to fresh pending)
                    </label>
                    <label className="dep-check-item">
                      <input
                        type="checkbox"
                        checked={copyNotes}
                        onChange={(e) => setCopyNotes(e.target.checked)}
                      />
                      Event Notes
                    </label>
                    {dupSource?.appliancesOverride && (
                      <label className="dep-check-item">
                        <input
                          type="checkbox"
                          checked={copyAppliances}
                          onChange={(e) => setCopyAppliances(e.target.checked)}
                        />
                        Custom Event Appliance Overrides
                      </label>
                    )}
                  </div>
                )}

                {(view.kind !== 'duplicate' || copyNotes) && (
                  <div className="form-field full">
                    <label htmlFor="event-form-notes" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <StickyNote size={13} color="var(--accent-brass)" />
                      Event Notes (included in Gemini schedule evaluations)
                    </label>
                    <textarea
                      id="event-form-notes"
                      rows={5}
                      value={formNotes}
                      onChange={(e) => setFormNotes(e.target.value)}
                      placeholder="Guest count, dietary restrictions (e.g., 2 gluten-free, 1 nut allergy), kitchen constraints, serving notes, or reminders..."
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setView({ kind: 'list' });
                }}
              >
                ← All Events
              </button>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn btn-ghost" onClick={onClose}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  <Check size={14} />
                  {view.kind === 'create'
                    ? 'Create Event'
                    : view.kind === 'duplicate'
                    ? 'Create Duplicate'
                    : 'Save Event'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
