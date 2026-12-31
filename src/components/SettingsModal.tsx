import React, { useState } from 'react';
import { X, Settings, Volume2, Bell, KeyRound, Clock, Smartphone } from 'lucide-react';
import type { AppSettings, EventClockMode } from '../types';
import { soundManager } from '../audio';
import {
  getNotificationPermission,
  requestNotificationPermission,
  sendBrowserNotification,
} from '../notifications';

interface SettingsModalProps {
  settings: AppSettings;
  clockMode?: EventClockMode;
  activeEventName?: string;
  simulatedNowMin: number;
  simTimeOverridden?: boolean;
  companionOverride?: 'auto' | 'companion' | 'full';
  onChangeCompanionOverride?: (mode: 'auto' | 'companion' | 'full') => void;
  onSave: (
    nextSettings: AppSettings,
    nextSimulatedNowMin?: number,
    nextSimTimeOverridden?: boolean,
    nextClockMode?: EventClockMode
  ) => void;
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

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  clockMode,
  activeEventName,
  simulatedNowMin,
  simTimeOverridden = false,
  companionOverride = 'auto',
  onChangeCompanionOverride,
  onSave,
  onClose,
}) => {
  const initialUseSim = clockMode ? clockMode === 'planning' : settings.useSimulatedClock;
  const [geminiApiKey, setGeminiApiKey] = useState(settings.geminiApiKey);
  const [syncPasscode, setSyncPasscode] = useState(settings.syncPasscode);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(settings.autoSyncEnabled !== false);
  const [soundEnabled, setSoundEnabled] = useState(settings.soundEnabled);
  const [voiceEnabled, setVoiceEnabled] = useState(settings.voiceEnabled);
  const [warningAt5Min, setWarningAt5Min] = useState(settings.warningAt5Min);
  const [browserNotificationsEnabled, setBrowserNotificationsEnabled] = useState(
    settings.browserNotificationsEnabled !== false
  );
  const [pullUpEarlyDependents, setPullUpEarlyDependents] = useState(
    settings.pullUpEarlyDependents !== false
  );
  const [notifPermission, setNotifPermission] = useState(getNotificationPermission());
  const [useSimulatedClock, setUseSimulatedClock] = useState(initialUseSim);
  const [simMin, setSimMin] = useState(simulatedNowMin);
  const [simOverridden, setSimOverridden] = useState(simTimeOverridden);
  const [voiceTestStatus, setVoiceTestStatus] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nextClockMode: EventClockMode = useSimulatedClock ? 'planning' : 'execution';
    onSave(
      {
        ...settings,
        geminiApiKey: geminiApiKey.trim(),
        syncPasscode: syncPasscode.trim(),
        autoSyncEnabled,
        soundEnabled,
        voiceEnabled,
        warningAt5Min,
        browserNotificationsEnabled,
        pullUpEarlyDependents,
        useSimulatedClock,
        simulatedNowMin: simMin,
      },
      simMin,
      simOverridden,
      nextClockMode
    );
    onClose();
  };

  const handleTestVoice = () => {
    soundManager.unlock();
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setVoiceTestStatus('Speech synthesis is not supported in this browser.');
      return;
    }
    soundManager.speak('ThymeLine voice notifications are ready for the kitchen.');
    setVoiceTestStatus('Spoke test announcement.');
    setTimeout(() => setVoiceTestStatus(null), 2500);
  };

  const handleTestNotification = async () => {
    let perm = getNotificationPermission();
    if (perm === 'default') {
      perm = await requestNotificationPermission();
      setNotifPermission(perm);
    }
    if (perm === 'unsupported') {
      setVoiceTestStatus('Browser notifications are not supported here.');
      return;
    }
    if (perm === 'denied') {
      setVoiceTestStatus('Notifications are blocked in browser site settings.');
      return;
    }
    sendBrowserNotification('ThymeLine Kitchen Alert', {
      body: 'Browser notifications are enabled for timers, due steps, and Gemini replies.',
      tag: 'thymeline-test',
      force: true,
    });
    setVoiceTestStatus('Sent test browser notification.');
    setTimeout(() => setVoiceTestStatus(null), 2500);
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-card" style={{ maxWidth: 560 }}>
        <div className="modal-header">
          <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Settings size={18} color="var(--accent-sage)" />
            ThymeLine Settings
          </h2>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            {/* API & Cloud Sync Credentials */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="section-label">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <KeyRound size={12} /> API &amp; Cloud Sync Credentials
                </span>
              </div>

              <div className="form-field">
                <label htmlFor="settings-gemini-key">
                  Gemini API Key (stored locally in your browser)
                </label>
                <input
                  id="settings-gemini-key"
                  type="password"
                  value={geminiApiKey}
                  onChange={(e) => setGeminiApiKey(e.target.value)}
                  placeholder="AIza..."
                />
              </div>

              <div className="form-field">
                <label htmlFor="settings-sync-passcode">
                  Family Cloud Sync Passcode (matches Cloudflare Pages SYNC_PASSCODE)
                </label>
                <input
                  id="settings-sync-passcode"
                  type="password"
                  value={syncPasscode}
                  onChange={(e) => setSyncPasscode(e.target.value)}
                  placeholder="Shared family passcode"
                />
              </div>

              <label className="dep-check-item">
                <input
                  type="checkbox"
                  checked={autoSyncEnabled}
                  onChange={(e) => setAutoSyncEnabled(e.target.checked)}
                />
                <span>
                  Auto-Sync across devices (3s debounced push, focus/30s pull &amp; smart merge)
                </span>
              </label>
            </div>

            {/* Audio & Voice Notifications */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="section-label">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Volume2 size={12} /> Audio &amp; Voice Notifications
                </span>
              </div>

              <label className="dep-check-item">
                <input
                  type="checkbox"
                  checked={soundEnabled}
                  onChange={(e) => setSoundEnabled(e.target.checked)}
                />
                <span>Audible alarm bell when timers finish</span>
              </label>

              <label className="dep-check-item">
                <input
                  type="checkbox"
                  checked={warningAt5Min}
                  onChange={(e) => setWarningAt5Min(e.target.checked)}
                />
                <span>Gentle 5-minute warning chime before timer finishes</span>
              </label>

              <label className="dep-check-item">
                <input
                  type="checkbox"
                  checked={voiceEnabled}
                  onChange={(e) => setVoiceEnabled(e.target.checked)}
                />
                <span>Spoken voice announcements (Web Speech API)</span>
              </label>

              <label className="dep-check-item">
                <input
                  type="checkbox"
                  checked={browserNotificationsEnabled}
                  onChange={async (e) => {
                    const checked = e.target.checked;
                    setBrowserNotificationsEnabled(checked);
                    if (checked && getNotificationPermission() === 'default') {
                      const perm = await requestNotificationPermission();
                      setNotifPermission(perm);
                    }
                  }}
                />
                <span>
                  Browser notifications (timers, due steps, cloud updates &amp; Gemini responses)
                  {notifPermission === 'granted' && ' · Granted'}
                  {notifPermission === 'denied' && ' · Blocked in browser settings'}
                  {notifPermission === 'default' && ' · Click Test to grant'}
                </span>
              </label>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    soundManager.unlock();
                    soundManager.playAlarmBell();
                  }}
                >
                  <Bell size={14} /> Test Bell
                </button>
                <button type="button" className="btn btn-secondary" onClick={handleTestVoice}>
                  <Volume2 size={14} /> Test Voice
                </button>
                <button type="button" className="btn btn-secondary" onClick={handleTestNotification}>
                  <Bell size={14} /> Test Notification
                </button>
                {voiceTestStatus && (
                  <span style={{ fontSize: '0.76rem', color: 'var(--accent-sage)' }}>
                    {voiceTestStatus}
                  </span>
                )}
              </div>
            </div>

            {/* Planning vs Execution Mode */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="section-label">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Clock size={12} /> Clock Mode{activeEventName ? ` — ${activeEventName}` : ''} (Synced across devices)
                </span>
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className={`btn ${useSimulatedClock ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={() => setUseSimulatedClock(true)}
                >
                  Planning Mode (Ahead of Time)
                </button>
                <button
                  type="button"
                  className={`btn ${!useSimulatedClock ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={() => setUseSimulatedClock(false)}
                >
                  Execution Mode (Day-Of Live)
                </button>
              </div>
              <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                {useSimulatedClock
                  ? 'Planning Mode is independent of your real-world clock and defaults to the suggested start time for your chosen dishes.'
                  : 'Execution Mode uses your live real-world clock for day-of timers, alarms, and real-time cascading.'}
              </p>

              {useSimulatedClock && (
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
                  <div className="form-field" style={{ maxWidth: 200 }}>
                    <label htmlFor="settings-sim-time">
                      Simulated Start Time {simOverridden ? '(Custom)' : '(Auto — Suggested Start)'}
                    </label>
                    <input
                      id="settings-sim-time"
                      type="time"
                      value={minToTimeInput(simMin)}
                      onChange={(e) => {
                        setSimMin(timeInputToMin(e.target.value, simMin));
                        setSimOverridden(true);
                      }}
                    />
                  </div>
                  {simOverridden && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ fontSize: '0.76rem', padding: '6px 10px' }}
                      onClick={() => setSimOverridden(false)}
                    >
                      Reset to Suggested Start
                    </button>
                  )}
                </div>
              )}

              <label className="dep-check-item" style={{ marginTop: 6 }}>
                <input
                  type="checkbox"
                  checked={pullUpEarlyDependents}
                  onChange={(e) => setPullUpEarlyDependents(e.target.checked)}
                />
                <span>
                  Auto pull-up dependent steps when cooking/preheat finishes early
                </span>
              </label>
              <p style={{ margin: 0, fontSize: '0.74rem', color: 'var(--ink-muted)' }}>
                Counter/prep-only steps finished early won&apos;t pull hot cooking steps forward. Manual pinned times are always respected.
              </p>
            </div>

            {onChangeCompanionOverride && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="section-label">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <Smartphone size={12} /> Mobile / Display Mode
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {(
                    [
                      { key: 'auto', label: 'Auto (≤ 768px)' },
                      { key: 'companion', label: 'Companion Mode' },
                      { key: 'full', label: 'Full View' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      className={`btn ${
                        companionOverride === opt.key ? 'btn-primary' : 'btn-secondary'
                      }`}
                      style={{ flex: '1 1 110px', justifyContent: 'center', fontSize: '0.76rem' }}
                      onClick={() => onChangeCompanionOverride(opt.key)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <p style={{ margin: 0, fontSize: '0.74rem', color: 'var(--ink-muted)' }}>
                  Companion Mode focuses on second-screen access to Grocery, Recipes, Timeline, and
                  Prep-Ahead with a bottom tab bar. Applies immediately.
                </p>
              </div>
            )}
          </div>

          <div className="modal-footer">
            <span style={{ fontSize: '0.74rem', color: 'var(--ink-muted)' }}>
              <strong className="mono">ThymeLine v{__APP_VERSION__}</strong> · Credentials stay in
              your browser localStorage.
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                Save Settings
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
