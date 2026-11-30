/**
 * The prediction game: pick the podium (or the top three in qualifying) and
 * a few yes/no calls before revealing a session, then score them against the
 * result. No accounts: your picks live on this device, and a "challenge
 * link" carries them inside the URL. Opening a friend's link stores their
 * picks too, which is how the league table is built.
 */
import { useEffect, useState } from 'react';
import type { SessionStory } from './story';

export interface Picks {
  /** P1, P2, P3 (podium, or the top three in qualifying). */
  top: (number | null)[];
  calls: Record<string, boolean | null>;
  at: string;
}

export interface Call {
  id: string;
  question: string;
}

const PICKS_KEY = 'f1:picks';
const FRIENDS_KEY = 'f1:friends';
const NAME_KEY = 'f1:player';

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
    // storage blocked
  }
}

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const myPicks = (): Record<string, Picks> => read(PICKS_KEY, {});
export const friendsPicks = (): Record<string, Record<string, Picks>> => read(FRIENDS_KEY, {});
export const playerName = (): string => read(NAME_KEY, '');

export function savePicks(session: string, picks: Picks) {
  write(PICKS_KEY, { ...myPicks(), [session]: picks });
  emit();
}

export function setPlayerName(name: string) {
  write(NAME_KEY, name.trim().slice(0, 24));
  emit();
}

export function saveFriendPicks(name: string, session: string, picks: Picks) {
  const all = friendsPicks();
  all[name] = { ...(all[name] ?? {}), [session]: picks };
  write(FRIENDS_KEY, all);
  emit();
}

export function useGame() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const l = () => setTick((t) => t + 1);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  return { mine: myPicks(), friends: friendsPicks(), name: playerName() };
}

// -- questions -------------------------------------------------------------------------

/** Spoiler-free yes/no calls for a session (they only use what's known beforehand). */
export function callsFor(story: SessionStory): Call[] {
  if (story.meta.kind === 'race') {
    const starters = story.classification.filter((r) => r.status !== 'DNS').length || story.drivers.length;
    return [
      { id: 'sc', question: 'Safety car or VSC at some point?' },
      { id: 'poleWins', question: 'Does the pole sitter win?' },
      { id: 'finishers', question: `Do more than ${finishersLine(starters)} cars finish?` },
    ];
  }
  return [
    { id: 'close', question: 'Is pole decided by less than 0.1s?' },
    { id: 'red', question: 'Any red flag?' },
  ];
}

const finishersLine = (starters: number) => Math.max(1, starters - 3);

// -- scoring ---------------------------------------------------------------------------

export interface ScoreItem {
  label: string;
  points: number;
  max: number;
}

export interface Score {
  total: number;
  max: number;
  items: ScoreItem[];
}

export const POINTS = { exact: 10, inTop3: 5, call: 3 };

/** Answers to the calls, from the result. */
function answers(story: SessionStory): Record<string, boolean | null> {
  if (story.meta.kind === 'race') {
    const starters = story.classification.filter((r) => r.status !== 'DNS');
    const winner = story.classification.find((r) => r.position === 1);
    const finished = story.classification.filter((r) => r.status === 'Finished').length;
    return {
      sc: story.periods.some((p) => p.type === 'SC' || p.type === 'VSC'),
      poleWins: winner ? winner.grid === 1 : null,
      finishers: finished > finishersLine(starters.length || story.drivers.length),
    };
  }
  const q3 = story.classification
    .filter((r) => r.position && r.qTimes?.[2] != null)
    .sort((a, b) => a.position! - b.position!);
  const margin = q3.length >= 2 ? q3[1].qTimes![2]! - q3[0].qTimes![2]! : null;
  return { close: margin === null ? null : margin < 0.1, red: story.periods.some((p) => p.type === 'RED') };
}

export function topThree(story: SessionStory): number[] {
  return story.classification
    .filter((r) => r.position && r.position <= 3 && (story.meta.kind !== 'race' || r.status === 'Finished'))
    .sort((a, b) => a.position! - b.position!)
    .map((r) => r.driver);
}

export function score(story: SessionStory, picks: Picks): Score {
  const actual = topThree(story);
  const drivers = new Map(story.drivers.map((d) => [d.number, d]));
  const items: ScoreItem[] = picks.top.map((d, i) => {
    const label = `P${i + 1}: ${d == null ? '–' : drivers.get(d)?.code ?? d}`;
    if (d == null) return { label, points: 0, max: POINTS.exact };
    const points = actual[i] === d ? POINTS.exact : actual.includes(d) ? POINTS.inTop3 : 0;
    return { label, points, max: POINTS.exact };
  });
  const result = answers(story);
  for (const call of callsFor(story)) {
    const pick = picks.calls[call.id];
    const truth = result[call.id];
    items.push({ label: call.question, points: pick != null && truth != null && pick === truth ? POINTS.call : 0, max: POINTS.call });
  }
  return { total: items.reduce((a, i) => a + i.points, 0), max: items.reduce((a, i) => a + i.max, 0), items };
}

// -- challenge links ---------------------------------------------------------------------

interface Challenge {
  n: string;
  s: string;
  p: Picks;
}

const toBase64Url = (text: string) => btoa(unescape(encodeURIComponent(text))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64Url = (code: string) => decodeURIComponent(escape(atob(code.replace(/-/g, '+').replace(/_/g, '/'))));

export function challengeLink(session: string, name: string, picks: Picks): string {
  const code = toBase64Url(JSON.stringify({ n: name, s: session, p: picks } satisfies Challenge));
  return `${window.location.origin}${window.location.pathname}#/${session}?c=${code}`;
}

/** If the URL carries a friend's challenge, store their picks and clean the URL. Returns who it was from. */
export function importChallengeFromUrl(): { name: string; session: string } | null {
  const hash = window.location.hash;
  const at = hash.indexOf('?c=');
  if (at < 0) return null;
  const clean = hash.slice(0, at);
  try {
    const data = JSON.parse(fromBase64Url(hash.slice(at + 3))) as Challenge;
    window.history.replaceState(null, '', clean || '#/');
    if (!data?.n || !data.s || !Array.isArray(data.p?.top)) return null;
    const name = String(data.n).slice(0, 24);
    if (name === playerName()) return null; // your own link
    saveFriendPicks(name, String(data.s), { top: data.p.top.slice(0, 3).map((x) => (typeof x === 'number' ? x : null)), calls: data.p.calls ?? {}, at: String(data.p.at ?? '') });
    return { name, session: String(data.s) };
  } catch {
    window.history.replaceState(null, '', clean || '#/');
    return null;
  }
}
