import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Check,
  Cloud,
  CloudDownload,
  CloudOff,
  CloudUpload,
  Eye,
  History,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type { SyncHistoryEntry, SyncStatus, ThymeLineWorkspace } from '../types';
import {
  deleteSyncHistoryEntry,
  fetchSyncHistory,
  fetchSyncVersionSnapshot,
  pinSyncHistoryEntry,
  restoreSyncVersion,
} from '../sync';
import { summarizeWorkspaceDiff, type MergeConflictItem } from '../syncMerge';

interface SyncModalProps {
  workspace: ThymeLineWorkspace;
  passcode: string;
  deviceId: string;
  deviceLabel: string;
  autoSyncEnabled: boolean;
  syncStatus: SyncStatus;
  syncError?: string | null;
  lastSyncedAt: number;
  hasUnsyncedChanges?: boolean;
  activeConflict?: {
    remote: ThymeLineWorkspace;
    conflicts: MergeConflictItem[];
  } | null;
  onToggleAutoSync: (enabled: boolean) => void;
  onOpenSettings: () => void;
  onManualPull: () => Promise<{ message?: string; error?: string }>;
  onManualPush: (opts?: {
    force?: boolean;
    label?: string;
    isCheckpoint?: boolean;
  }) => Promise<{ message?: string; error?: string }>;
  onResolveUseCloud: (remote: ThymeLineWorkspace) => void;
  onApplyRestoredWorkspace: (
    restored: ThymeLineWorkspace,
    restoredFromVer: number
  ) => void;
  onClose: () => void;
}

function formatSyncTime(ts: number): string {
  if (!ts) return 'Never';
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 10) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const d = new Date(ts);
  const today = new Date();
  const isToday = d.toDateString() === today.toDateString();
  const timeStr = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (isToday) return `Today, ${timeStr}`;
  const dateStr = d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return `${dateStr}, ${timeStr}`;
}

export const SyncModal: React.FC<SyncModalProps> = ({
  workspace,
  passcode,
  deviceId,
  deviceLabel,
  autoSyncEnabled,
  syncStatus,
  syncError,
  lastSyncedAt,
  hasUnsyncedChanges = false,
  activeConflict,
  onToggleAutoSync,
  onOpenSettings,
  onManualPull,
  onManualPush,
  onResolveUseCloud,
  onApplyRestoredWorkspace,
  onClose,
}) => {
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [checkpointLabel, setCheckpointLabel] = useState('');
  const [history, setHistory] = useState<SyncHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(() => Boolean(passcode.trim()));
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewWorkspace, setPreviewWorkspace] = useState<ThymeLineWorkspace | null>(null);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    if (!passcode.trim()) return;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const list = await fetchSyncHistory(passcode);
      setHistory(list);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Could not load version history.');
    } finally {
      setHistoryLoading(false);
    }
  }, [passcode]);

  useEffect(() => {
    if (!passcode.trim()) return;
    let cancelled = false;
    fetchSyncHistory(passcode)
      .then((list) => {
        if (!cancelled) {
          setHistory(list);
          setHistoryError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setHistoryError(err instanceof Error ? err.message : 'Could not load version history.');
        }
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [passcode]);

  const handlePull = async () => {
    setError(null);
    setStatusMsg(null);
    if (!passcode.trim()) {
      setError('Configure your family sync passcode in Settings first.');
      return;
    }
    setLoading(true);
    try {
      const res = await onManualPull();
      if (res.error) setError(res.error);
      if (res.message) setStatusMsg(res.message);
      await loadHistory();
    } finally {
      setLoading(false);
    }
  };

  const handlePush = async (force = false, isCheckpoint = false) => {
    setError(null);
    setStatusMsg(null);
    if (!passcode.trim()) {
      setError('Configure your family sync passcode in Settings first.');
      return;
    }
    const label = isCheckpoint ? checkpointLabel.trim() || 'Manual Checkpoint' : undefined;
    setLoading(true);
    try {
      const res = await onManualPush({ force, isCheckpoint, label });
      if (res.error) setError(res.error);
      if (res.message) setStatusMsg(res.message);
      if (isCheckpoint && !res.error) setCheckpointLabel('');
      await loadHistory();
    } finally {
      setLoading(false);
    }
  };

  const handleTogglePreview = async (id: string) => {
    if (previewId === id) {
      setPreviewId(null);
      setPreviewWorkspace(null);
      return;
    }
    setPreviewId(id);
    setPreviewWorkspace(null);
    setPreviewLoading(true);
    try {
      const snap = await fetchSyncVersionSnapshot(passcode, id);
      setPreviewWorkspace(snap.workspace);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Failed to load snapshot preview.');
      setPreviewId(null);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleRestore = async (entry: SyncHistoryEntry) => {
    setError(null);
    setStatusMsg(null);
    setLoading(true);
    try {
      const res = await restoreSyncVersion(passcode, entry.id, {
        deviceId,
        deviceLabel,
      });
      setHistory(res.history);
      setConfirmRestoreId(null);
      setPreviewId(null);
      setPreviewWorkspace(null);
      onApplyRestoredWorkspace(res.workspace, entry.syncVersion);
      setStatusMsg(
        `Restored v${entry.syncVersion} as new latest version v${res.syncVersion}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      setLoading(false);
    }
  };

  const handlePin = async (entry: SyncHistoryEntry) => {
    setHistoryError(null);
    try {
      const next = await pinSyncHistoryEntry(
        passcode,
        entry.id,
        entry.label || `Checkpoint v${entry.syncVersion}`
      );
      setHistory(next);
      setStatusMsg(`Pinned v${entry.syncVersion} as a checkpoint.`);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Failed to pin version.');
    }
  };

  const handleDeleteSnapshot = async (entry: SyncHistoryEntry) => {
    setHistoryError(null);
    try {
      const next = await deleteSyncHistoryEntry(passcode, entry.id);
      setHistory(next);
      if (previewId === entry.id) {
        setPreviewId(null);
        setPreviewWorkspace(null);
      }
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Failed to delete snapshot.');
    }
  };

  const statusBadge = (() => {
    switch (syncStatus) {
      case 'syncing':
        return (
          <span className="pill" style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}>
            <RefreshCw size={10} className="spin-icon" /> Syncing...
          </span>
        );
      case 'pending':
        return <span className="pill delayed">Sync pending</span>;
      case 'conflict':
        return <span className="pill delayed">Conflict — paused</span>;
      case 'offline':
        return (
          <span className="pill" style={{ background: 'var(--bg-subtle)', color: 'var(--ink-secondary)' }}>
            <CloudOff size={10} /> Offline
          </span>
        );
      case 'error':
        return (
          <span className="pill" style={{ background: 'var(--status-crimson-soft)', color: 'var(--status-crimson)' }}>
            Sync error
          </span>
        );
      case 'synced':
        return (
          <span className="pill" style={{ background: 'var(--status-sage-soft)', color: 'var(--accent-sage)' }}>
            In sync
          </span>
        );
      default:
        return hasUnsyncedChanges ? (
          <span className="pill delayed">Unsynced local changes</span>
        ) : workspace.syncVersion > 0 ? (
          <span className="pill" style={{ background: 'var(--status-sage-soft)', color: 'var(--accent-sage)' }}>
            In sync
          </span>
        ) : null;
    }
  })();

  const displayedError = error ?? (syncStatus === 'error' ? syncError : null);

  return (
    <div className="modal-backdrop">
      <div className="modal-card" style={{ maxWidth: 600 }}>
        <div className="modal-header">
          <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Cloud size={18} color="var(--accent-sage)" />
            Cloud Sync &amp; Version History
          </h2>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Status Summary & Auto-Sync Toggle */}
          <div className="sync-status-row">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.8rem' }}>
                Local: <strong className="mono">v{workspace.syncVersion}</strong>
              </span>
              {statusBadge}
              <span style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
                Device: <strong>{deviceLabel}</strong> · Last synced: {formatSyncTime(lastSyncedAt)}
              </span>
            </div>

            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: '0.78rem',
                fontWeight: 600,
                cursor: 'pointer',
                color: 'var(--ink-primary)',
              }}
            >
              <input
                type="checkbox"
                checked={autoSyncEnabled}
                onChange={(e) => onToggleAutoSync(e.target.checked)}
              />
              Auto-Sync
            </label>
          </div>

          {!passcode.trim() && (
            <div
              style={{
                padding: '9px 12px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--status-amber-soft)',
                border: '1px solid var(--status-amber)',
                fontSize: '0.8rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                flexWrap: 'wrap',
              }}
            >
              <span>Add your family sync passcode in Settings to turn on Auto-Sync.</span>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                onClick={() => {
                  onClose();
                  onOpenSettings();
                }}
              >
                Open Settings
              </button>
            </div>
          )}

          {displayedError && (
            <div
              style={{
                padding: '9px 12px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--status-crimson-soft)',
                color: 'var(--status-crimson)',
                fontSize: '0.8rem',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <AlertTriangle size={15} style={{ flexShrink: 0 }} /> {displayedError}
            </div>
          )}

          {statusMsg && (
            <div
              style={{
                padding: '9px 12px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--status-sage-soft)',
                color: 'var(--status-sage)',
                fontSize: '0.8rem',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <Check size={15} style={{ flexShrink: 0 }} /> {statusMsg}
            </div>
          )}

          {/* Active Conflict Resolution Card */}
          {activeConflict && (
            <div className="sync-conflict-box">
              <div style={{ fontWeight: 700, fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: 6 }}>
                <AlertTriangle size={14} color="var(--accent-brass)" />
                Auto-Sync paused: conflicting edits (Cloud v{activeConflict.remote.syncVersion} vs your v{workspace.syncVersion})
              </div>
              {activeConflict.conflicts.length > 0 && (
                <ul className="sync-conflict-list">
                  {activeConflict.conflicts.slice(0, 6).map((c, idx) => (
                    <li key={idx}>
                      <strong>{c.label}</strong> — {c.detail}
                    </li>
                  ))}
                </ul>
              )}
              <div style={{ fontSize: '0.73rem', color: 'var(--ink-secondary)' }}>
                Cloud Version History keeps snapshots so you can roll back either choice later.
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={loading}
                  onClick={() => {
                    onResolveUseCloud(activeConflict.remote);
                    setStatusMsg(`Loaded Cloud v${activeConflict.remote.syncVersion}.`);
                    setError(null);
                  }}
                >
                  Use Cloud (v{activeConflict.remote.syncVersion})
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={loading}
                  onClick={() => handlePush(true, false)}
                >
                  Keep Mine &amp; Push
                </button>
              </div>
            </div>
          )}

          {/* Manual Pull / Push Actions */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handlePull}
              disabled={loading}
            >
              <CloudDownload size={14} /> Check In Now
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => handlePush(false, false)}
              disabled={loading}
            >
              <CloudUpload size={14} /> Push Now
            </button>
          </div>

          {/* Save Named Checkpoint */}
          {passcode.trim() && (
            <form
              className="sync-checkpoint-bar"
              onSubmit={(e) => {
                e.preventDefault();
                void handlePush(false, true);
              }}
            >
              <input
                type="text"
                value={checkpointLabel}
                onChange={(e) => setCheckpointLabel(e.target.value)}
                placeholder='Checkpoint name (e.g. "Before Thanksgiving Day")...'
                aria-label="Checkpoint name"
              />
              <button
                type="submit"
                className="btn btn-secondary"
                disabled={loading}
                style={{ flexShrink: 0, fontSize: '0.76rem', padding: '6px 10px' }}
              >
                <Bookmark size={13} /> Save Checkpoint
              </button>
            </form>
          )}

          {/* Cloud Version History & Rollback */}
          {passcode.trim() && (
            <section style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className="section-label">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <History size={12} /> Cloud Version History ({history.length})
                </span>
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ fontSize: '0.7rem', padding: '2px 6px', textTransform: 'none', letterSpacing: 'normal' }}
                  onClick={() => void loadHistory()}
                  disabled={historyLoading}
                >
                  <RefreshCw size={11} className={historyLoading ? 'spin-icon' : ''} /> Refresh
                </button>
              </div>

              <div style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
                Keeps last 25 auto-revisions (coalesced every 5 min per device) + up to 15 pinned
                checkpoints. Restoring creates a new latest version so rollbacks are reversible.
              </div>

              {historyError && (
                <div style={{ fontSize: '0.76rem', color: 'var(--status-crimson)' }}>
                  {historyError}
                </div>
              )}

              {history.length === 0 ? (
                <div
                  style={{
                    padding: '14px 12px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px dashed var(--border-strong)',
                    fontSize: '0.78rem',
                    color: 'var(--ink-muted)',
                    textAlign: 'center',
                  }}
                >
                  {historyLoading
                    ? 'Loading cloud history...'
                    : 'No snapshots recorded yet. Push or save a checkpoint to create your first revision.'}
                </div>
              ) : (
                <div className="sync-history-list">
                  {history.map((entry) => {
                    const isPreviewOpen = previewId === entry.id;
                    const isConfirming = confirmRestoreId === entry.id;
                    const diff =
                      isPreviewOpen && previewWorkspace
                        ? summarizeWorkspaceDiff(workspace, previewWorkspace)
                        : null;

                    return (
                      <div
                        key={entry.id}
                        className={`sync-history-item ${entry.isCheckpoint ? 'is-pinned' : ''}`}
                      >
                        <div className="sync-history-top">
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <strong className="mono" style={{ fontSize: '0.78rem' }}>
                                v{entry.syncVersion}
                              </strong>
                              {entry.isCheckpoint && (
                                <span
                                  className="pill"
                                  style={{
                                    background: 'var(--accent-sage-soft)',
                                    color: 'var(--accent-sage)',
                                    border: '1px solid rgba(47, 107, 79, 0.28)',
                                  }}
                                >
                                  <Bookmark size={9} /> Pinned
                                </span>
                              )}
                              {entry.restoredFrom !== undefined && (
                                <span
                                  className="pill"
                                  style={{
                                    background: 'var(--accent-brass-soft)',
                                    color: 'var(--accent-brass)',
                                  }}
                                >
                                  Restored from v{entry.restoredFrom}
                                </span>
                              )}
                              {entry.label && (
                                <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--ink-primary)' }}>
                                  {entry.label}
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: '0.71rem', color: 'var(--ink-muted)' }}>
                              {formatSyncTime(entry.savedAt)}
                              {entry.deviceLabel ? ` · ${entry.deviceLabel}` : ''}
                              {` · ${entry.eventCount} event(s), ${entry.dishCount} dish(es), ${entry.stepCount} step(s)`}
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="btn btn-ghost"
                              style={{ padding: '3px 6px', fontSize: '0.7rem' }}
                              onClick={() => void handleTogglePreview(entry.id)}
                              title="Preview differences from your current workspace"
                            >
                              <Eye size={12} /> {isPreviewOpen ? 'Hide' : 'Preview'}
                            </button>
                            {!entry.isCheckpoint && (
                              <button
                                type="button"
                                className="btn btn-ghost"
                                style={{ padding: '3px 6px', fontSize: '0.7rem' }}
                                onClick={() => void handlePin(entry)}
                                title="Pin this snapshot as a protected checkpoint"
                              >
                                <Bookmark size={12} /> Pin
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ padding: '3px 7px', fontSize: '0.7rem' }}
                              disabled={loading}
                              onClick={() => setConfirmRestoreId(isConfirming ? null : entry.id)}
                            >
                              <RotateCcw size={11} /> Restore
                            </button>
                            {entry.isCheckpoint && (
                              <button
                                type="button"
                                className="btn btn-ghost"
                                style={{ padding: '3px 5px', color: 'var(--ink-muted)' }}
                                aria-label={`Delete checkpoint v${entry.syncVersion}`}
                                onClick={() => void handleDeleteSnapshot(entry)}
                              >
                                <Trash2 size={12} />
                              </button>
                            )}
                          </div>
                        </div>

                        {isConfirming && (
                          <div className="sync-history-preview" style={{ background: 'var(--accent-brass-soft)', borderColor: 'rgba(184, 134, 45, 0.4)' }}>
                            <div style={{ fontSize: '0.74rem', fontWeight: 600 }}>
                              Restore <strong>v{entry.syncVersion}</strong> as new latest version (v{workspace.syncVersion + 1})? Your current state will stay in history.
                            </div>
                            <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                              <button
                                type="button"
                                className="btn btn-primary"
                                style={{ padding: '3px 9px', fontSize: '0.72rem' }}
                                disabled={loading}
                                onClick={() => void handleRestore(entry)}
                              >
                                Confirm Restore
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary"
                                style={{ padding: '3px 9px', fontSize: '0.72rem' }}
                                onClick={() => setConfirmRestoreId(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}

                        {isPreviewOpen && (
                          <div className="sync-history-preview">
                            {previewLoading || !diff ? (
                              <div style={{ fontSize: '0.74rem', color: 'var(--ink-muted)' }}>
                                Loading snapshot diff...
                              </div>
                            ) : (
                              <>
                                <div style={{ fontSize: '0.72rem', color: 'var(--ink-secondary)' }}>
                                  <strong>Snapshot:</strong> {diff.targetSummary} ·{' '}
                                  <strong>Current:</strong> {diff.currentSummary}
                                </div>
                                <ul style={{ margin: '4px 0 0 16px', padding: 0, fontSize: '0.73rem' }}>
                                  {diff.changes.map((ch, idx) => (
                                    <li key={idx}>{ch}</li>
                                  ))}
                                </ul>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          <details style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
              Cloudflare Pages Free Setup Guide
            </summary>
            <ol style={{ margin: '6px 0 0 16px', padding: 0, lineHeight: 1.5 }}>
              <li>
                In Cloudflare Pages → <strong>Settings → Environment Variables</strong>, add{' '}
                <code>SYNC_PASSCODE</code>.
              </li>
              <li>
                In <strong>Settings → Functions → Bindings</strong>, bind either an R2 Bucket named{' '}
                <code>THYMELINE_BUCKET</code> or a KV Namespace named <code>THYMELINE_KV</code>.
              </li>
            </ol>
          </details>
        </div>

        <div className="modal-footer">
          <span style={{ fontSize: '0.74rem', color: 'var(--ink-muted)' }}>
            Auto-Sync merges non-overlapping edits cleanly across devices.
          </span>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
