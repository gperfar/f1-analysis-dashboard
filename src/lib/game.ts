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
const SESSION_WORDS: Record<string, string> = { R: 'the race', S: 'the sprint', Q: 'qualifying', SQ: 'sprint qualifying' };

export function callsFor(story: SessionStory): Call[] {
  return callsForKind(story.meta.kind === 'race' ? 'race' : 'qualifying', story.drivers.length, SESSION_WORDS[story.meta.code]);
}

/** The calls for a qualifying or race with `entries` cars, before anything has happened. */
export function callsForKind(kind: 'race' | 'qualifying', entries: number, session = kind === 'race' ? 'the race' : 'qualifying'): Call[] {
  if (kind === 'race')
    return [
      { id: 'sc', question: `Safety car or VSC in ${session}?` },
      { id: 'poleWins', question: `Does the pole sitter win ${session}?` },
      { id: 'finishers', question: `Do more than ${finishersLine(entries)} cars finish ${session}?` },
    ];
  return [
    { id: 'close', question: `Is pole in ${session} decided by less than 0.1s?` },
    { id: 'red', question: `Any red flag in ${session}?` },
  ];
}

/** The "do more than N cars finish" line: the entry list minus three. */
const finishersLine = (entries: number) => Math.max(1, entries - 3);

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
    const winner = story.classification.find((r) => r.position === 1);
    const finished = story.classification.filter((r) => r.status === 'Finished').length;
    return {
      sc: story.periods.some((p) => p.type === 'SC' || p.type === 'VSC'),
      poleWins: winner ? winner.grid === 1 : null,
      finishers: finished > finishersLine(story.drivers.length),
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

// -- weekend picks (made before the weekend, locked in by email) --------------------------

/** Picks for a weekend cover its qualifying and race; both close when qualifying starts. */
export const WEEKEND_CODES = ['Q', 'R'] as const;

const INBOX_KEY = 'f1:picks-inbox';
const SENT_KEY = 'f1:picks-sent';

/** Where locked-in picks are emailed: the address the F1 Analysis emails come from. */
export const picksInbox = (): string => read(INBOX_KEY, '');
export function setPicksInbox(address: string) {
  write(INBOX_KEY, address.trim());
  emit();
}

/** Weekends whose picks were sent by email, and when (as of the last send). */
export const sentWeekends = (): Record<string, string> => read(SENT_KEY, {});
export function markSent(weekend: string) {
  write(SENT_KEY, { ...sentWeekends(), [weekend]: new Date().toISOString() });
  emit();
}

/**
 * The pre-weekend email's link carries the picks inbox (?inbox=..., base64url),
 * so the address never has to appear on the public site. Store it and clean the URL.
 */
export function importInboxFromUrl() {
  const hash = window.location.hash;
  const at = hash.indexOf('?inbox=');
  if (at < 0) return;
  try {
    const address = fromBase64Url(hash.slice(at + 7).split('&')[0]);
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) setPicksInbox(address);
  } catch {
    // malformed link
  }
  window.history.replaceState(null, '', hash.slice(0, at) || '#/');
}

export interface WeekendEntry {
  v: 1;
  /** Player name. */
  n: string;
  /** Weekend, e.g. "2026/23". */
  w: string;
  /** Picks per session code. */
  p: Record<string, Picks>;
}

export const ENTRY_PREFIX = 'F1PICKS1:';

export const encodeEntry = (entry: WeekendEntry) => ENTRY_PREFIX + toBase64Url(JSON.stringify(entry));

/** Read an entry back from an email body (used by the data build). */
export function decodeEntry(text: string): WeekendEntry | null {
  const m = text.match(/F1PICKS1:([A-Za-z0-9_-]+)/);
  if (!m) return null;
  try {
    const e = JSON.parse(fromBase64Url(m[1])) as WeekendEntry;
    return e?.v === 1 && typeof e.n === 'string' && /^\d{4}\/\d{1,2}$/.test(e.w) && e.p && typeof e.p === 'object' ? e : null;
  } catch {
    return null;
  }
}

/** The email that locks in a weekend's picks, readable by people and by the build. */
export function picksEmail(inbox: string, entry: WeekendEntry, event: string, summary: string[]) {
  const subject = `F1 picks · ${entry.w} ${event} · ${entry.n}`;
  const body = [`${entry.n}'s picks for the ${event}:`, '', ...summary, '', 'Just press Send. (Keep the code below: it is what gets scored.)', '', encodeEntry(entry)].join('\n');
  const q = (k: string, v: string) => `${k}=${encodeURIComponent(v)}`;
  return {
    subject,
    body,
    /** Opens the default mail app (works on phones; on a computer only if a mail app is set up). */
    mailto: `mailto:${inbox}?${q('subject', subject)}&${q('body', body)}`,
    /** Opens Gmail's compose window in the browser. */
    gmail: `https://mail.google.com/mail/?view=cm&fs=1&${q('to', inbox)}&${q('su', subject)}&${q('body', body)}`,
  };
}
