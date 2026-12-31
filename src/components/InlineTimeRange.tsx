import React, { useRef, useState } from 'react';
import { Pin, X } from 'lucide-react';
import type { ScheduledStep } from '../types';
import { formatTimeMin } from '../scheduler';

function minToTimeInput(totalMin: number): string {
  const normalized = ((Math.round(totalMin) % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
}

interface InlineTimeRangeProps {
  step: ScheduledStep;
  onCommitTimeEdit: (step: ScheduledStep, field: 'start' | 'end', value: string) => void;
  onUnpinStep?: (stepId: string) => void;
  compact?: boolean;
}

export const InlineTimeRange: React.FC<InlineTimeRangeProps> = ({
  step,
  onCommitTimeEdit,
  onUnpinStep,
  compact = false,
}) => {
  const [editing, setEditing] = useState<{ field: 'start' | 'end'; value: string } | null>(null);
  const committedRef = useRef(false);

  const startEditing = (field: 'start' | 'end', e: React.MouseEvent) => {
    e.stopPropagation();
    committedRef.current = false;
    setEditing({
      field,
      value: minToTimeInput(field === 'start' ? step.startMin : step.endMin),
    });
  };

  const commit = (field: 'start' | 'end', value: string) => {
    if (committedRef.current) return;
    committedRef.current = true;
    setEditing(null);
    onCommitTimeEdit(step, field, value);
  };

  const cancel = () => {
    committedRef.current = true;
    setEditing(null);
  };

  const isPinnedPending = step.status === 'pending' && step.pinnedStartMin !== undefined;

  return (
    <span
      className={`inline-time-range mono${compact ? ' is-compact' : ''}`}
      onClick={(e) => e.stopPropagation()}
    >
      {editing?.field === 'start' ? (
        <input
          type="time"
          className="inline-time-input"
          aria-label={`Start time for ${step.title}`}
          autoFocus
          value={editing.value}
          onChange={(e) => {
            const nextVal = e.target.value;
            setEditing((cur) => (cur ? { ...cur, value: nextVal } : null));
          }}
          onBlur={() => commit('start', editing.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit('start', editing.value);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              cancel();
            }
          }}
        />
      ) : (
        <button
          type="button"
          className="inline-time-btn"
          title="Click to edit start time"
          onClick={(e) => startEditing('start', e)}
        >
          {formatTimeMin(step.startMin)}
        </button>
      )}
      <span aria-hidden="true">–</span>
      {editing?.field === 'end' ? (
        <input
          type="time"
          className="inline-time-input"
          aria-label={`End time for ${step.title}`}
          autoFocus
          value={editing.value}
          onChange={(e) => {
            const nextVal = e.target.value;
            setEditing((cur) => (cur ? { ...cur, value: nextVal } : null));
          }}
          onBlur={() => commit('end', editing.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit('end', editing.value);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              cancel();
            }
          }}
        />
      ) : (
        <button
          type="button"
          className="inline-time-btn"
          title={
            step.status === 'running' || step.status === 'paused'
              ? 'Click to edit projected end time'
              : 'Click to edit end time (shifts start time)'
          }
          onClick={(e) => startEditing('end', e)}
        >
          {formatTimeMin(step.endMin)}
        </button>
      )}
      {isPinnedPending && onUnpinStep && (
        <button
          type="button"
          className="inline-unpin-btn"
          title="Manually pinned — click to unpin and return to auto-schedule"
          aria-label={`Unpin ${step.title}`}
          onClick={(e) => {
            e.stopPropagation();
            onUnpinStep(step.id);
          }}
        >
          <Pin size={10} />
          {!compact && <span>Pinned</span>}
          <X size={10} />
        </button>
      )}
    </span>
  );
};
