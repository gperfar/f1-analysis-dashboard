/**
 * No Spoilers mode: results of recent qualifying, sprint and race sessions
 * stay hidden until you reveal them. Stored per device (localStorage); the
 * mode is on unless switched off.
 */
import { useEffect, useState } from 'react';

/** Sessions whose results count as spoilers. */
export const SPOILER_CODES = new Set(['Q', 'SQ', 'S', 'R']);
/** Only sessions this recent are hidden; anything older you've likely seen. */
export const SPOILER_WINDOW_DAYS = 7;

const MODE_KEY = 'f1:no-spoilers';
const REVEALED_KEY = 'f1:revealed';
const PROGRESS_KEY = 'f1:reveal-progress';

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // private mode or storage blocked: the choice just won't be remembered
  }
}

let enabled = read<boolean>(MODE_KEY, true);
let revealed = new Set(read<string[]>(REVEALED_KEY, []));
// replays now have their own URLs (/reveal, /unfold); drop the old flags
try {
  localStorage.removeItem('f1:replaying');
  localStorage.removeItem('f1:replay-mode');
} catch {
  // storage blocked
}
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const sessionId = (year: number, round: number, code: string) => `${year}/${round}/${code}`;

export function setSpoilersEnabled(value: boolean) {
  enabled = value;
  write(MODE_KEY, value);
  emit();
}

export function revealSession(id: string) {
  revealed.add(id);
  write(REVEALED_KEY, [...revealed].slice(-200));
  clearProgress(id);
  emit();
}

export const isRevealed = (id: string) => revealed.has(id);

/** Whether a session's results should be hidden right now. */
export function isHidden(year: number, round: number, code: string, dateEnd: string | null | undefined): boolean {
  if (!enabled || !SPOILER_CODES.has(code)) return false;
  const end = dateEnd ? Date.parse(dateEnd) : NaN;
  // not finished yet (nothing to spoil) or too old to hide
  if (Number.isNaN(end) || end > Date.now() || Date.now() - end > SPOILER_WINDOW_DAYS * 24 * 3600_000) return false;
  return !revealed.has(sessionId(year, round, code));
}

/** How far a step-by-step reveal got, so leaving the page doesn't restart it. */
export function readProgress(id: string): number {
  return read<Record<string, number>>(PROGRESS_KEY, {})[id] ?? 0;
}

export function saveProgress(id: string, step: number) {
  write(PROGRESS_KEY, { ...read<Record<string, number>>(PROGRESS_KEY, {}), [id]: step });
}

function clearProgress(id: string) {
  const all = read<Record<string, number>>(PROGRESS_KEY, {});
  delete all[id];
  write(PROGRESS_KEY, all);
}

/** Re-renders when the mode or the revealed set changes. */
export function useSpoilers() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const l = () => setTick((t) => t + 1);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  return { enabled, isHidden, setEnabled: setSpoilersEnabled, reveal: revealSession };
}
