import { useEffect, useRef, useCallback } from 'react';

/**
 * Shift-length reminder: beeps hourly from ALERT_FROM_HOUR (default 8h) for
 * ALERT_MAX_BEEPS (default 10) times, then silence. Tracks fired stages in
 * localStorage per entry id so reloads don't double-beep.
 *
 * Honest limitation: cannot fire when the tab is closed or phone is locked.
 */
export function useShiftReminder({
  startAt,
  entryId,
  active,
  onBeep,
}: {
  startAt: number | null;
  entryId: number | null;
  active: boolean;
  onBeep: (hours: number) => void;
}) {
  const fromHourRef = useRef(8);
  const everyRef = useRef(1);
  const maxRef = useRef(10);

  const fireBeep = useCallback((hours: number) => {
    const key = `alert:${entryId}:${hours}`;
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, '1');

    // Audio: 3 short tones, unlocked by a prior user gesture.
    try {
      const AudioCtor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) throw new Error('AudioContext unavailable');
      const ctx = new AudioCtor();
      const now = ctx.currentTime;
      for (let i = 0; i < 3; i++) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.15, now + i * 0.3);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.3 + 0.15);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.3);
        osc.stop(now + i * 0.3 + 0.15);
      }
      ctx.close();
    } catch {
      // Audio blocked — fall back to vibration + toast handled by caller.
    }

    if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 200]);
    onBeep(hours);
  }, [entryId, onBeep]);

  useEffect(() => {
    if (!active || !startAt || !entryId) return;

    const interval = setInterval(() => {
      const elapsedMs = Date.now() - startAt;
      const elapsedHours = elapsedMs / (1000 * 60 * 60);

      // Fire any stages we've reached but not yet fired.
      // On load, if we've already passed multiple unfired stages, fire only
      // the most recent one (single beep series, not a burst).
      let latestReached: number | null = null;
      for (let n = 0; n < maxRef.current; n++) {
        const threshold = fromHourRef.current + n * everyRef.current;
        if (elapsedHours >= threshold) {
          const key = `alert:${entryId}:${threshold}`;
          if (!localStorage.getItem(key)) latestReached = threshold;
        } else {
          break;
        }
      }
      if (latestReached !== null) {
        fireBeep(latestReached);
      }
    }, 30000);

    // Also check immediately on mount (e.g. phone was asleep).
    const elapsedMs = Date.now() - startAt;
    const elapsedHours = elapsedMs / (1000 * 60 * 60);
    let latestReached: number | null = null;
    for (let n = 0; n < maxRef.current; n++) {
      const threshold = fromHourRef.current + n * everyRef.current;
      if (elapsedHours >= threshold) {
        const key = `alert:${entryId}:${threshold}`;
        if (!localStorage.getItem(key)) latestReached = threshold;
      } else {
        break;
      }
    }
    if (latestReached !== null) fireBeep(latestReached);

    return () => clearInterval(interval);
  }, [active, startAt, entryId, fireBeep]);
}
