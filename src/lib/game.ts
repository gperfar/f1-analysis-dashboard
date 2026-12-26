/**
 * The prediction game: pick the podium (or the top three in qualifying) and
 * a few yes/no calls before revealing a session, then score them against the
 * result. No accounts: your picks live on this device, and a "challenge
 * link" carries them inside the URL. Opening a friend's link stores their
 * picks too, which is how the league table is built.
 */
import { useEffect, useState } from 'react';
import type { ClassificationRow, SessionStory } from './story';
import { onTrackOvertakes } from './narrative';

export interface Picks {
  /** P1, P2, P3 (podium, or the top three in qualifying). */
  top: (number | null)[];
  calls: Record<string, boolean | null>;
  /** "Pick one" questions, by id: a driver's number, a team's name, or how many (3 means 3 or more). */
  choices?: Record<string, number | string | null>;
  at: string;
}

export interface Call {
  id: string;
  question: string;
}

const PICKS_KEY = 'f1:picks';
const FRIENDS_KEY = 'f1:friends';
const NAME_KEY = 'f1:player';
const LEAGUE_KEY = 'f1:league-me';

export function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}
export function write(key: string, value: unknown) {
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

/** Who this device's owner is in a season's championship, if they said so ("This is me"). */
export const leaguePlayer = (year: number): string | null => read<Record<string, string>>(LEAGUE_KEY, {})[year] ?? null;

export function setLeaguePlayer(year: number, player: string | null) {
  const all = read<Record<string, string>>(LEAGUE_KEY, {});
  if (player) all[year] = player;
  else delete all[year];
  write(LEAGUE_KEY, all);
  emit();
}

/** Whether a name in the championship table is this device's owner: the one they claimed, else the one with their nickname. */
export function isLeagueMe(year: number, player: string, players: string[]): boolean {
  const claimed = leaguePlayer(year);
  if (claimed && players.includes(claimed)) return player === claimed;
  const name = playerName().trim().toLowerCase();
  return !!name && player.toLowerCase() === name;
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

/**
 * Spoiler-free yes/no calls for a session (they only use what's known beforehand).
 *
 * Until the end of 2026 every weekend asked the same five. From 2027 each
 * session draws a few from a bigger pool: the draw is fixed per session, so
 * everyone gets the same questions and they never change after you've picked.
 */
const SESSION_WORDS: Record<string, string> = { R: 'the race', S: 'the sprint', Q: 'qualifying', SQ: 'sprint qualifying' };
/** The first season with rotating questions. */
export const ROTATION_FROM = 2027;
/** How many questions each session asks. */
export const QUESTIONS = { race: 2, qualifying: 1 };

interface CallDef {
  id: string;
  kind: 'race' | 'qualifying';
  /** Only for these session codes (e.g. pit stops: Grands Prix only). */
  only?: string[];
  question: (session: string, entries: number) => string;
  answer: (story: SessionStory) => boolean | null;
}

/** The "do more than N cars finish" line: the entry list minus three. */
const finishersLine = (entries: number) => Math.max(1, entries - 3);
const finished = (r: ClassificationRow) => r.status === 'Finished';
const leaderByLap = (story: SessionStory): number[] => {
  const laps = Math.max(0, ...story.laps.map((s) => (s.lap.length ? s.lap[s.lap.length - 1] : 0)));
  const out: number[] = [];
  for (let lap = 1; lap <= laps; lap++) {
    const p1 = story.laps.find((s) => s.position[s.lap.indexOf(lap)] === 1)?.driver;
    if (p1 != null) out.push(p1);
  }
  return out;
};
const q3Order = (story: SessionStory) => story.classification.filter((r) => r.position && r.qTimes?.[2] != null).sort((a, b) => a.position! - b.position!);
const teamOf = (story: SessionStory, driver: number | undefined) => story.drivers.find((d) => d.number === driver)?.team;

const POOL: CallDef[] = [
  // -- races (and sprints) --
  { id: 'sc', kind: 'race', question: (s) => `Safety car or VSC in ${s}?`, answer: (st) => st.periods.some((p) => p.type === 'SC' || p.type === 'VSC') },
  { id: 'poleWins', kind: 'race', question: (s) => `Does the pole sitter win ${s}?`, answer: (st) => { const w = st.classification.find((r) => r.position === 1); return w ? w.grid === 1 : null; } },
  { id: 'finishers', kind: 'race', question: (s, n) => `Do more than ${finishersLine(n)} cars finish ${s}?`, answer: (st) => st.classification.filter(finished).length > finishersLine(st.drivers.length) },
  { id: 'raceRed', kind: 'race', question: (s) => `Red flag in ${s}?`, answer: (st) => st.periods.some((p) => p.type === 'RED') },
  { id: 'close5', kind: 'race', question: (s) => `Is ${s} won by less than 5 seconds?`, answer: (st) => { const g = st.classification.find((r) => r.position === 2)?.gap; return typeof g === 'number' ? g < 5 : g == null ? null : false; } },
  { id: 'leadChange', kind: 'race', question: (s) => `Does the lead change hands on track in ${s}?`, answer: (st) => { const l = leaderByLap(st); return l.length ? l.some((d, i) => i > 0 && d !== l[i - 1]) : null; } },
  { id: 'ledAll', kind: 'race', question: (s) => `Does the winner of ${s} lead every lap?`, answer: (st) => { const w = st.classification.find((r) => r.position === 1)?.driver; const l = leaderByLap(st); return w == null || !l.length ? null : l.every((d) => d === w); } },
  { id: 'gain10', kind: 'race', question: (s) => `Does anyone gain 10 or more places in ${s}?`, answer: (st) => st.classification.some((r) => finished(r) && r.grid && r.position && r.grid - r.position >= 10) },
  { id: 'backScores', kind: 'race', only: ['R'], question: () => 'Does someone starting 16th or lower score points?', answer: (st) => st.classification.some((r) => (r.grid ?? 0) >= 16 && (r.points ?? 0) > 0) },
  { id: 'frontRowPodium', kind: 'race', question: (s) => `Do both front-row starters finish on the podium in ${s}?`, answer: (st) => { const fr = st.classification.filter((r) => r.grid === 1 || r.grid === 2); return fr.length === 2 ? fr.every((r) => finished(r) && r.position != null && r.position <= 3) : null; } },
  { id: 'pit2s', kind: 'race', only: ['R'], question: () => 'A pit stop under 2 seconds?', answer: (st) => (st.pits.length ? st.pits.some((p) => p.stop != null && p.stop > 1 && p.stop < 2) : null) },
  { id: 'overtakes40', kind: 'race', only: ['R'], question: () => 'More than 40 overtakes on track?', answer: (st) => onTrackOvertakes(st).length > 40 },
  { id: 'raceRain', kind: 'race', question: (s) => `Does it rain during ${s}?`, answer: (st) => !!st.meta.weather?.rain },
  // -- qualifying (and sprint qualifying) --
  { id: 'close', kind: 'qualifying', question: (s) => `Is pole in ${s} decided by less than 0.1s?`, answer: (st) => { const q = q3Order(st); return q.length >= 2 ? q[1].qTimes![2]! - q[0].qTimes![2]! < 0.1 : null; } },
  { id: 'red', kind: 'qualifying', question: (s) => `Any red flag in ${s}?`, answer: (st) => st.periods.some((p) => p.type === 'RED') },
  { id: 'lockout', kind: 'qualifying', question: (s) => `Does one team lock out the front row in ${s}?`, answer: (st) => { const q = st.classification.filter((r) => r.position === 1 || r.position === 2); return q.length === 2 ? teamOf(st, q[0].driver) === teamOf(st, q[1].driver) : null; } },
  { id: 'top10in1s', kind: 'qualifying', question: (s) => `Is the top ten in ${s} covered by less than a second?`, answer: (st) => { const q = q3Order(st); return q.length >= 10 ? q[9].qTimes![2]! - q[0].qTimes![2]! < 1 : null; } },
  { id: 'limits10', kind: 'qualifying', question: (s) => `10 or more laps deleted for track limits in ${s}?`, answer: (st) => st.messages.filter((m) => m.kind === 'track-limits').length >= 10 },
  { id: 'qualiRain', kind: 'qualifying', question: (s) => `Does it rain during ${s}?`, answer: (st) => !!st.meta.weather?.rain },
];

const LEGACY: Record<'race' | 'qualifying', string[]> = { race: ['sc', 'poleWins', 'finishers'], qualifying: ['close', 'red'] };

/** A small seeded shuffle, so a session's draw is the same on every device. */
function seeded(seed: string) {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

function drawFor(year: number, round: number, code: string): CallDef[] {
  const kind = code === 'R' || code === 'S' ? 'race' : 'qualifying';
  if (year < ROTATION_FROM) return LEGACY[kind].map((id) => POOL.find((c) => c.id === id)!);
  // a yes/no question that a "pick one" of the same session already covers would be asking twice
  const covered = choiceDefs(year, round, code).flatMap((c) => c.covers ?? []);
  const pool = POOL.filter((c) => c.kind === kind && (!c.only || c.only.includes(code)) && !covered.includes(c.id));
  const rnd = seeded(`${year}/${round}/${code}`);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  // keep the pool's order on screen
  return pool.slice(0, QUESTIONS[kind]).sort((a, b) => POOL.indexOf(a) - POOL.indexOf(b));
}

/** The calls for a session, before anything has happened. */
export function callsForSession(year: number, round: number, code: string, entries: number): Call[] {
  return drawFor(year, round, code).map((c) => ({ id: c.id, question: c.question(SESSION_WORDS[code] ?? 'the session', entries) }));
}

export function callsFor(story: SessionStory): Call[] {
  return callsForSession(story.meta.year, story.meta.round, story.meta.code, story.drivers.length);
}

/** Answers to a session's calls, from the result. */
export function answers(story: SessionStory): Record<string, boolean | null> {
  const m = story.meta;
  return Object.fromEntries(drawFor(m.year, m.round, m.code).map((c) => [c.id, c.answer(story)]));
}

// -- "pick one" questions ----------------------------------------------------------------

export type ChoiceKind = 'driver' | 'team' | 'number';

export interface Choice {
  id: string;
  kind: ChoiceKind;
  question: string;
  points: number;
  /** Which teams (or their drivers) can be picked: the big four, everyone else, or all when missing. */
  from?: 'top' | 'rest';
}

interface ChoiceDef extends Choice {
  code: 'Q' | 'R';
  /** What it is about: a weekend never asks two questions on the same topic. */
  topic?: string;
  /** Yes/no questions about the same thing, left out of that session's draw. */
  covers?: string[];
  /** Everything that counts as right (several when level); null when the data can't say. */
  answer: (story: SessionStory) => (number | string)[] | null;
}

/** Highest "how many" answer: it means this many or more. */
export const MANY = 3;

/** The big four, for the "best of the rest" questions. Check it before each season (they led every one since 2023). */
export const TOP_TEAMS = ['Ferrari', 'McLaren', 'Mercedes', 'Red Bull Racing'];
const TOP_NAMES = 'Ferrari, McLaren, Mercedes and Red Bull';

/** Can this team, or a driver of it, be picked for this question? */
export const canPick = (c: Choice, team: string) => !c.from || TOP_TEAMS.includes(team) === (c.from === 'top');

/** Whoever has the highest value, all of them when level. */
function best<K>(values: Iterable<[K, number]>): K[] | null {
  const all = [...values];
  if (!all.length) return null;
  const top = Math.max(...all.map(([, v]) => v));
  return all.filter(([, v]) => v === top).map(([k]) => k);
}
/** Places gained from the grid by everyone who finished. */
const gained = (st: SessionStory): [number, number][] => st.classification.filter((r) => finished(r) && r.grid && r.position).map((r) => [r.driver, r.grid! - r.position!]);
/** Each driver's best through the official speed trap. */
const trapSpeeds = (st: SessionStory): [number, number][] =>
  st.laps.flatMap((s): [number, number][] => {
    const v = s.trap.filter((x): x is number => x != null && x > 0);
    return v.length ? [[s.driver, Math.max(...v)]] : [];
  });
/** The team with the best value: a level team is only listed once. */
function bestTeam(st: SessionStory, values: [number, number][]): string[] | null {
  const top = best(values);
  return top && [...new Set(top.map((d) => teamOf(st, d)).filter((t): t is string => !!t))];
}

/** One number per team, added up over its cars. */
function perTeam(st: SessionStory, values: [number, number][]): [string, number][] {
  const sum = new Map<string, number>();
  for (const [d, v] of values) {
    const t = teamOf(st, d);
    if (t) sum.set(t, (sum.get(t) ?? 0) + v);
  }
  return [...sum];
}
const RACE_POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
/** Race points per team, zeros included. Worked out from the places: the feed sometimes leaves points blank. */
const teamPoints = (st: SessionStory): [string, number][] =>
  st.classification.some((r) => finished(r) && r.position) ? perTeam(st, st.classification.map((r) => [r.driver, finished(r) && r.position ? RACE_POINTS[r.position - 1] ?? 0 : 0])) : [];
/** How many places apart each team's two cars ended up. */
function teamGaps(st: SessionStory, rows: ClassificationRow[]): [string, number][] {
  const by = new Map<string, number[]>();
  for (const r of rows) {
    const t = teamOf(st, r.driver);
    if (t && typeof r.position === 'number') by.set(t, [...(by.get(t) ?? []), r.position]);
  }
  return [...by].flatMap(([t, p]): [string, number][] => (p.length === 2 ? [[t, Math.abs(p[0] - p[1])]] : []));
}
const isTop = (t: string | undefined) => !!t && TOP_TEAMS.includes(t);

const DRIVER_CHOICES: ChoiceDef[] = [
  { id: 'gain', topic: 'gain', code: 'R', covers: ['gain10'], question: 'Who gains the most places in the race?', answer: (st) => { const g = gained(st); return g.some(([, n]) => n > 0) ? best(g) : null; } },
  { id: 'lose', code: 'R', question: 'Who loses the most places in the race? (Only cars that finish count.)', answer: (st) => { const l = gained(st).map(([d, n]): [number, number] => [d, -n]); return l.some(([, n]) => n > 0) ? best(l) : null; } },
  { id: 'fastestLap', code: 'R', question: 'Who sets the fastest lap of the race?', answer: (st) => best(st.fastest.map((f): [number, number] => [f.driver, -f.time])) },
  { id: 'topSpeed', topic: 'speed', code: 'R', question: 'Who has the highest top speed in the race?', answer: (st) => best(trapSpeeds(st)) },
  { id: 'overtaker', code: 'R', question: 'Who makes the most overtakes in the race?', answer: (st) => { const n = new Map<number, number>(); for (const o of onTrackOvertakes(st)) n.set(o.by, (n.get(o.by) ?? 0) + 1); return best(n); } },
  { id: 'p11', code: 'Q', question: 'Who finishes 11th in qualifying, just missing the final part?', answer: (st) => { const r = st.classification.filter((x) => x.position === 11); return r.length ? r.map((x) => x.driver) : null; } },
  { id: 'restDriver', topic: 'rest', from: 'rest', code: 'R', question: `Best of the rest: who finishes highest in the race, leaving out ${TOP_NAMES}?`, answer: (st) => best(st.classification.filter((r) => finished(r) && r.position && !isTop(teamOf(st, r.driver))).map((r): [number, number] => [r.driver, -r.position!])) },
].map((c) => ({ ...c, kind: 'driver', points: 10 }) as ChoiceDef);

const TEAM_CHOICES: ChoiceDef[] = [
  { id: 'pitTeam', code: 'R', question: 'Which team makes the fastest pit stop?', answer: (st) => bestTeam(st, st.pits.filter((p) => p.stop && p.stop > 1.5).map((p): [number, number] => [p.driver, -p.stop!])) },
  { id: 'speedTeam', topic: 'speed', code: 'R', question: 'Which team has the highest top speed in the race?', answer: (st) => bestTeam(st, trapSpeeds(st)) },
  { id: 'teamGain', topic: 'gain', code: 'R', covers: ['gain10'], question: 'Which team gains the most places in the race? (Adding up its cars that finish.)', answer: (st) => { const g = perTeam(st, gained(st)); return g.some(([, n]) => n > 0) ? best(g) : null; } },
  { id: 'teamPoints', code: 'R', question: 'Which team scores the most points in the race?', answer: (st) => best(teamPoints(st)) },
  { id: 'restTeam', topic: 'rest', from: 'rest', code: 'R', question: `Best of the rest: which team scores the most points in the race, leaving out ${TOP_NAMES}?`, answer: (st) => { const p = teamPoints(st).filter(([t]) => !isTop(t)); return p.some(([, n]) => n > 0) ? best(p) : null; } },
  { id: 'topWorst', from: 'top', code: 'R', question: `Which of the big four (${TOP_NAMES}) scores the fewest points in the race?`, answer: (st) => best(teamPoints(st).filter(([t]) => isTop(t)).map(([t, n]): [string, number] => [t, -n])) },
  { id: 'qualiApart', code: 'Q', question: "Which team's two drivers end qualifying furthest apart?", answer: (st) => best(teamGaps(st, st.classification)) },
  { id: 'raceTogether', code: 'R', question: "Which team's two drivers finish the race closest together? (Both have to finish.)", answer: (st) => best(teamGaps(st, st.classification.filter(finished)).map(([t, n]): [string, number] => [t, -n])) },
].map((c) => ({ ...c, kind: 'team', points: 5 }) as ChoiceDef);

/** Asked every weekend. */
const INTERRUPTIONS: ChoiceDef = { id: 'interruptions', kind: 'number', points: 5, code: 'R', covers: ['sc', 'raceRed'], question: 'How many interruptions in the race? (Safety cars, virtual safety cars and red flags.)', answer: (st) => [Math.min(MANY, st.periods.length)] };

/** How many "pick a driver" questions a weekend has; there's also one team and the interruptions. */
const DRIVER_QUESTIONS = 2;
/** All of a weekend's questions, for the texts. */
export const WEEKEND_QUESTIONS = QUESTIONS.qualifying + QUESTIONS.race + DRIVER_QUESTIONS + 2;

const draws = new Map<string, ChoiceDef[]>();
/**
 * A weekend's "pick one" questions, qualifying and race together. Goes through
 * the season in order, taking the least used ones: never one from the weekend
 * before, never two on the same topic.
 */
function weekendChoices(year: number, round: number): ChoiceDef[] {
  const known = draws.get(`${year}/${round}`);
  if (known) return known;
  const used = new Map<string, number>();
  let before: ChoiceDef[] = [];
  for (let r = 1; r <= Math.max(1, round); r++) {
    const rnd = seeded(`${year}/${r}/choices`);
    const now: ChoiceDef[] = [];
    const take = (pool: ChoiceDef[]) => {
      const free = pool.filter((c) => !before.includes(c) && !now.includes(c) && !(c.topic && now.some((x) => x.topic === c.topic)));
      const least = Math.min(...free.map((c) => used.get(c.id) ?? 0));
      const next = free.filter((c) => (used.get(c.id) ?? 0) === least);
      const c = next[Math.floor(rnd() * next.length)];
      used.set(c.id, least + 1);
      now.push(c);
    };
    for (let i = 0; i < DRIVER_QUESTIONS; i++) take(DRIVER_CHOICES);
    take(TEAM_CHOICES);
    draws.set(`${year}/${r}`, [...now, INTERRUPTIONS]);
    before = now;
  }
  return draws.get(`${year}/${Math.max(1, round)}`)!;
}

function choiceDefs(year: number, round: number, code: string): ChoiceDef[] {
  return year < ROTATION_FROM ? [] : weekendChoices(year, round).filter((c) => c.code === code);
}

export function choicesForSession(year: number, round: number, code: string): Choice[] {
  return choiceDefs(year, round, code).map(({ id, kind, question, points, from }) => ({ id, kind, question, points, ...(from ? { from } : {}) }));
}

/** What counts as right for each of a session's "pick one" questions. */
export function choiceAnswers(story: SessionStory): Record<string, (number | string)[] | null> {
  const m = story.meta;
  return Object.fromEntries(choiceDefs(m.year, m.round, m.code).map((c) => [c.id, c.answer(story)]));
}

/** A "pick one" answer in words. */
export function choiceText(c: Choice, value: number | string | null | undefined, driver: (n: number) => string): string {
  if (value == null) return '–';
  if (c.kind === 'driver') return driver(Number(value));
  if (c.kind === 'number') return Number(value) >= MANY ? `${MANY} or more` : String(value);
  return String(value);
}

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
/** The most a weekend can pay: two top threes, the yes/no questions and the "pick ones". */
export const WEEKEND_MAX = 2 * 3 * POINTS.exact + (QUESTIONS.qualifying + QUESTIONS.race) * POINTS.call + DRIVER_QUESTIONS * DRIVER_CHOICES[0].points + TEAM_CHOICES[0].points + INTERRUPTIONS.points;
export const CHOICE_POINTS = { driver: DRIVER_CHOICES[0].points, other: TEAM_CHOICES[0].points };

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
  const right = choiceAnswers(story);
  for (const c of choicesForSession(story.meta.year, story.meta.round, story.meta.code)) {
    const pick = picks.choices?.[c.id];
    items.push({ label: `${c.question} ${choiceText(c, pick, (n) => drivers.get(n)?.code ?? `#${n}`)}`, points: pick != null && right[c.id]?.includes(pick) ? c.points : 0, max: c.points });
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
    saveFriendPicks(name, String(data.s), { top: data.p.top.slice(0, 3).map((x) => (typeof x === 'number' ? x : null)), calls: data.p.calls ?? {}, choices: data.p.choices ?? {}, at: String(data.p.at ?? '') });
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

/** Picks as a line of text that survives an email. */
export const entryCode = (prefix: string, entry: unknown) => prefix + toBase64Url(JSON.stringify(entry));
export function readEntryCode<T>(text: string, prefix: string): T | null {
  const m = text.match(new RegExp(`${prefix}([A-Za-z0-9_-]+)`));
  if (!m) return null;
  try {
    return JSON.parse(fromBase64Url(m[1])) as T;
  } catch {
    return null;
  }
}

export const encodeEntry = (entry: WeekendEntry) => entryCode(ENTRY_PREFIX, entry);

/** Read an entry back from an email body (used by the data build). */
export function decodeEntry(text: string): WeekendEntry | null {
  const e = readEntryCode<WeekendEntry>(text, ENTRY_PREFIX);
  return e?.v === 1 && typeof e.n === 'string' && /^\d{4}\/\d{1,2}$/.test(e.w) && e.p && typeof e.p === 'object' ? e : null;
}

/** The invite link: the join page, with the picks inbox in it. Any player can pass it on; the owner approves who gets in. */
export const inviteUrl = (site: string, inbox: string) => withInbox(`${site}/#/join`, inbox);
/** Add the picks inbox to a link to the site, so the page it opens knows where to send things. */
export const withInbox = (url: string, inbox: string) => `${url}?inbox=${toBase64Url(inbox)}`;

export const JOIN_PREFIX = 'F1JOIN1:';
/** The email that asks to join. */
export function joinEmail(inbox: string, name: string) {
  const body = [`Hi! I'd like to join the predictions championship as ${name}.`, '', 'Just press Send. (Keep the code below: it holds your nickname.)', '', entryCode(JOIN_PREFIX, { v: 1, n: name })].join('\n');
  return mailLinks(inbox, `F1 join · ${name}`, body);
}
/** Read a join email's nickname (used by the data build). */
export function decodeJoin(text: string): { v: 1; n: string } | null {
  const e = readEntryCode<{ v: 1; n: string }>(text, JOIN_PREFIX);
  return e?.v === 1 && typeof e.n === 'string' ? e : null;
}

/** When this device last asked to join, if it did. */
const JOINED_KEY = 'f1:join-sent';
export const joinSent = (): string => read(JOINED_KEY, '');
export function markJoinSent() {
  write(JOINED_KEY, new Date().toISOString());
  emit();
}

/** A ready-to-send email, as links that open it. */
export function mailLinks(inbox: string, subject: string, body: string) {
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

/** The email that locks in a weekend's picks, readable by people and by the build. */
export function picksEmail(inbox: string, entry: WeekendEntry, event: string, summary: string[]) {
  const subject = `F1 picks · ${entry.w} ${event} · ${entry.n}`;
  const body = [`${entry.n}'s picks for the ${event}:`, '', ...summary, '', 'Just press Send. (Keep the code below: it is what gets scored.)', '', encodeEntry(entry)].join('\n');
  return mailLinks(inbox, subject, body);
}
