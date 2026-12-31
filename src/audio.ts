class SoundManager {
  private ctx: AudioContext | null = null;
  private activeAlarmNodes: Array<{ osc: OscillatorNode; gain: GainNode }> = [];

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlock() {
    this.ensureContext();
  }

  private playTone(
    freq: number,
    startTime: number,
    duration: number,
    type: OscillatorType = 'sine',
    gainVal = 0.25,
    trackAsAlarm = false
  ) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.exponentialRampToValueAtTime(gainVal, startTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    if (trackAsAlarm) {
      const entry = { osc, gain };
      this.activeAlarmNodes.push(entry);
      osc.onended = () => {
        const idx = this.activeAlarmNodes.indexOf(entry);
        if (idx !== -1) this.activeAlarmNodes.splice(idx, 1);
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {
          // ignore disconnect errors
        }
      };
    }

    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  /** Immediately stops any in-flight alarm tones and cancels queued speech */
  public stopAlarm() {
    const nodes = this.activeAlarmNodes.splice(0, this.activeAlarmNodes.length);
    for (const { osc, gain } of nodes) {
      try {
        osc.onended = null;
        osc.stop();
      } catch {
        // oscillator may already be stopped
      }
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {
        // ignore disconnect errors
      }
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore speech synthesis errors
      }
    }
  }

  /** Gentle two-tone chime for 5-minute warning or test */
  public playWarningChime() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playTone(587.33, now, 0.22, 'triangle', 0.2); // D5
    this.playTone(880.0, now + 0.18, 0.35, 'triangle', 0.2); // A5
  }

  /** Distinct ascending 3-note chime when a scheduled step is due to start */
  public playStartChime() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playTone(523.25, now, 0.18, 'sine', 0.22); // C5
    this.playTone(659.25, now + 0.14, 0.18, 'sine', 0.22); // E5
    this.playTone(783.99, now + 0.28, 0.35, 'sine', 0.24); // G5
  }

  /** Crisp 3-pulse kitchen timer alarm */
  public playAlarmBell() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [880, 1108.73, 1318.51]; // A5, C#6, E6
    notes.forEach((freq, idx) => {
      this.playTone(freq, now + idx * 0.12, 0.35, 'sine', 0.28, true);
    });
    // Repeat triad slightly softer
    notes.forEach((freq, idx) => {
      this.playTone(freq, now + 0.55 + idx * 0.12, 0.4, 'sine', 0.22, true);
    });
  }

  public speak(text: string) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.0;
      utter.pitch = 1.0;
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore speech synthesis errors in restricted environments
    }
  }
}

export const soundManager = new SoundManager();
