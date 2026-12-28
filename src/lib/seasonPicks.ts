/**
 * Season picks: who wins it all, called before the first race and paid out
 * once the last one is run. Made on #/2027/season-picks, sent by email like
 * the weekend picks, and scored here from the season file alone, so the site
 * can also show how everyone's picks would do if the season ended today.
 */
import { entryCode, mailLinks, read, readEntryCode, write } from './game';
import type { DriverRef, SeasonStory } from './story';

export interface GridDriver {
  code: string;
  name: string;
  team: string;
  /** Car number: weekend picks are kept by it, and some drivers change theirs between seasons. */
  number: number;
}

/**
 * The line-up to pick from, by season. Written by hand because picks open
 * before the first test, when the data feed doesn't know the drivers yet.
 * Codes, numbers and team names must match the feed's (the build warns if they
 * don't). The numbers are the FIA entry list's.
 */
const grid = (teams: [string, [string, string, number], [string, string, number]][]): GridDriver[] => teams.flatMap(([team, ...ds]) => ds.map(([code, name, number]) => ({ code, name, team, number })));
export const GRIDS: Record<number, GridDriver[]> = {
  2027: grid([
    ['Alpine', ['COL', 'Franco Colapinto', 43], ['GAS', 'Pierre Gasly', 10]],
    ['Aston Martin', ['ALO', 'Fernando Alonso', 14], ['STR', 'Lance Stroll', 18]],
    ['Audi', ['BOR', 'Gabriel Bortoleto', 5], ['HUL', 'Nico Hülkenberg', 27]],
    ['Cadillac', ['BOT', 'Valtteri Bottas', 77], ['PER', 'Sergio Pérez', 11]],
    ['Ferrari', ['HAM', 'Lewis Hamilton', 44], ['LEC', 'Charles Leclerc', 16]],
    ['Haas F1 Team', ['BEA', 'Oliver Bearman', 87], ['CAM', 'Rafael Câmara', 50]],
    ['McLaren', ['NOR', 'Lando Norris', 4], ['PIA', 'Oscar Piastri', 81]],
    ['Mercedes', ['ANT', 'Kimi Antonelli', 12], ['RUS', 'George Russell', 63]],
    ['Racing Bulls', ['LAW', 'Liam Lawson', 30], ['LIN', 'Arvid Lindblad', 41]],
    ['Red Bull Racing', ['HAD', 'Isack Hadjar', 6], ['VER', 'Max Verstappen', 3]],
    ['Williams', ['ALB', 'Alexander Albon', 23], ['SAI', 'Carlos Sainz', 55]],
  ]),
};

/**
 * Our line-up as an entry list, for before the season's first race: the feed's
 * number once it has this season's drivers, ours until then. `known` is any
 * older entry list, only for the colours and photos: its numbers can be out of date.
 */
export function gridEntries(year: number, feed: SeasonStory['drivers'], known: SeasonStory['drivers']): DriverRef[] {
  const list = GRIDS[year] ?? [];
  return list.map((g, i) => {
    const now = feed.find((d) => d.code === g.code && d.team === g.team);
    const old = known.find((d) => d.code === g.code);
    const color = now?.color ?? [...feed, ...known].find((d) => d.team === g.team)?.color ?? old?.color ?? '#888888';
    return { number: now?.number ?? g.number, code: g.code, name: g.name, team: g.team, color, dashed: list.findIndex((x) => x.team === g.team) !== i, headshot: now?.headshot ?? old?.headshot ?? null };
  });
}

/** The season the predictions championship is on (or about to start). */
export const GAME_YEAR = Math.max(...Object.keys(GRIDS).map(Number));
/** When season picks open: the day after F1's season launch. */
export const SEASON_PICKS_OPEN: Record<number, string> = { 2027: '2027-02-19T08:00:00Z' };

/** Drivers who had won a race before the data begins (2023). Later winners come from the data. */
export const WINNERS_BEFORE_2023 = ['HAM', 'VER', 'ALO', 'BOT', 'PER', 'RIC', 'GAS', 'OCO', 'SAI', 'LEC', 'RUS'];

export const DRIVER_FIELDS = ['champion', 'second', 'third', 'poles'] as const;
export const TEAM_FIELDS = ['team', 'last'] as const;
export type PickField = (typeof DRIVER_FIELDS)[number] | (typeof TEAM_FIELDS)[number];

export interface SeasonPicks {
  /** Drivers by three-letter code. */
  champion: string | null;
  second: string | null;
  third: string | null;
  poles: string | null;
  /** Teams by the feed's name: constructors' champion, and last in the constructors' table. */
  team: string | null;
  last: string | null;
  calls: Record<string, boolean | null>;
}
export const emptySeasonPicks = (): SeasonPicks => ({ champion: null, second: null, third: null, poles: null, team: null, last: null, calls: {} });

export const FIELDS: { id: PickField; label: string; points: number }[] = [
  { id: 'champion', label: "Drivers' champion", points: 30 },
  { id: 'second', label: "2nd in the drivers' championship", points: 10 },
  { id: 'third', label: "3rd in the drivers' championship", points: 10 },
  { id: 'team', label: "Constructors' champion", points: 20 },
  { id: 'poles', label: 'Most pole positions', points: 10 },
  { id: 'last', label: 'Team that finishes last', points: 10 },
];
export const SEASON_NEARLY = 5; // 2nd or 3rd: in the top three, but in the wrong place
export const SEASON_CALL_POINTS = 5;

export const SEASON_CALLS: { id: string; question: string }[] = [
  { id: 'firstWin', question: 'Does anyone win their first ever Grand Prix?' },
  { id: 'lastWeekend', question: "Is the drivers' title still open going into the last weekend?" },
  { id: 'wins10', question: 'Does one driver win 10 or more Grands Prix?' },
  { id: 'teams4', question: 'Do four or more different teams win a Grand Prix?' },
  { id: 'teammates', question: "Do both of the champion's team's cars finish in the drivers' top three?" },
];
export const SEASON_MAX = FIELDS.reduce((a, f) => a + f.points, 0) + SEASON_CALLS.length * SEASON_CALL_POINTS;

const KEY = 'f1:season-picks';
/** This device's picks, if any were sent from here. */
export const mySeasonPicks = (year: number): SeasonPicks | null => read<Record<string, SeasonPicks>>(KEY, {})[year] ?? null;
export const saveSeasonPicks = (year: number, picks: SeasonPicks) => write(KEY, { ...read<Record<string, SeasonPicks>>(KEY, {}), [year]: picks });

// -- the season so far -------------------------------------------------------------------

export interface SeasonOutcome {
  /** The season is over: every race run, and nothing hidden. */
  complete: boolean;
  /** Races counted so far. */
  races: number;
  /** Driver codes in championship order. */
  order: string[];
  /** Whoever fits each pick as things stand (more than one when level). */
  fits: Record<PickField, string[]>;
  /** Null while it can't be said yet. */
  calls: Record<string, boolean | null>;
}

/** Points still to be won in these weekends. */
const available = (events: SeasonStory['events']) => events.reduce((a, e) => a + (e.sessions.some((s) => s.code === 'R') ? 25 : 0) + (e.sessions.some((s) => s.code === 'S') ? 8 : 0), 0);

/** How things stand, from the season as this viewer may see it (hidden sessions already taken out). */
export function seasonOutcome(season: SeasonStory, pastWinners: string[]): SeasonOutcome {
  const codeOf = new Map(season.drivers.map((d) => [d.number, d.code]));
  const teamOf = new Map(season.drivers.map((d) => [d.number, d.team]));
  const events = season.events.filter((e) => e.sessions.some((s) => s.code === 'R'));
  const labels = season.standings.labels;
  const run = events.filter((e) => e.podium.length);
  const finalRound = events[events.length - 1]?.round;
  const complete = run.length === events.length && labels.some((l) => l.round === finalRound && l.code === 'R');

  const wins = new Map<number, number>();
  const poles = new Map<number, number>();
  for (const e of season.events) {
    if (e.podium.length) wins.set(e.podium[0], (wins.get(e.podium[0]) ?? 0) + 1);
    if (e.pole != null) poles.set(e.pole, (poles.get(e.pole) ?? 0) + 1);
  }
  const at = labels.length - 1;
  const points = (p: (number | null)[], i = at) => (i < 0 ? 0 : p[i] ?? 0);
  // level on points, more wins goes ahead, as in the real thing
  const drivers = at < 0 ? [] : [...season.standings.drivers].sort((a, b) => points(b.points) - points(a.points) || (wins.get(b.driver) ?? 0) - (wins.get(a.driver) ?? 0));
  const teams = at < 0 ? [] : [...season.standings.teams].sort((a, b) => points(b.points) - points(a.points));
  const code = (n: number | undefined) => (n == null ? [] : [codeOf.get(n) ?? `#${n}`]);
  const mostPoles = Math.max(0, ...poles.values());
  const bottom = teams.length ? points(teams[teams.length - 1].points) : null;

  // still open if second could catch the leader in the last weekend
  let lastWeekend: boolean | null = null;
  const lead = (i: number) => {
    const p = season.standings.drivers.map((d) => points(d.points, i)).sort((a, b) => b - a);
    return p[0] - (p[1] ?? 0);
  };
  const before = labels.reduce((k, l, i) => (l.round < finalRound ? i : k), -1);
  const finale = events[events.length - 1];
  const allButLast = events.length > 1 && run.length >= events.length - 1 && events.slice(0, -1).every((e) => e.podium.length);
  if (allButLast && before >= 0) lastWeekend = lead(before) <= available([finale]);
  else if (at >= 0 && run.length && lead(at) > available(events.filter((e) => !e.podium.length))) lastWeekend = false;

  const known = new Set(pastWinners);
  const winningTeams = new Set([...wins.keys()].map((n) => teamOf.get(n)));
  const champion = drivers[0]?.driver;
  const top3 = drivers.slice(0, 3).map((d) => teamOf.get(d.driver));
  return {
    complete,
    races: run.length,
    order: drivers.map((d) => codeOf.get(d.driver) ?? `#${d.driver}`),
    fits: {
      champion: code(drivers[0]?.driver),
      second: code(drivers[1]?.driver),
      third: code(drivers[2]?.driver),
      poles: mostPoles ? [...poles].filter(([, n]) => n === mostPoles).flatMap(([d]) => code(d)) : [],
      team: teams.length ? [teams[0].team] : [],
      last: bottom == null ? [] : teams.filter((t) => points(t.points) === bottom).map((t) => t.team),
    },
    calls: run.length
      ? {
          firstWin: [...wins.keys()].some((n) => !known.has(codeOf.get(n) ?? '')),
          lastWeekend,
          wins10: Math.max(0, ...wins.values()) >= 10,
          teams4: winningTeams.size >= 4,
          teammates: champion == null ? null : top3.filter((t) => t === teamOf.get(champion)).length === 2,
        }
      : {},
  };
}

export interface SeasonScoreItem {
  id: string;
  label: string;
  pick: string | null;
  points: number;
  max: number;
  /** False while there's nothing to compare it with yet. */
  known: boolean;
}

export function scoreSeason(o: SeasonOutcome, picks: SeasonPicks): { total: number; max: number; items: SeasonScoreItem[] } {
  const top3 = o.order.slice(0, 3);
  const items: SeasonScoreItem[] = FIELDS.map((f) => {
    const pick = picks[f.id];
    const nearly = (f.id === 'second' || f.id === 'third') && pick != null && top3.includes(pick);
    const points = pick == null ? 0 : o.fits[f.id].includes(pick) ? f.points : nearly ? SEASON_NEARLY : 0;
    return { id: f.id, label: f.label, pick, points, max: f.points, known: o.fits[f.id].length > 0 };
  });
  for (const c of SEASON_CALLS) {
    const pick = picks.calls[c.id] ?? null;
    const truth = o.calls[c.id] ?? null;
    items.push({ id: c.id, label: c.question, pick: pick == null ? null : pick ? 'Yes' : 'No', points: pick != null && pick === truth ? SEASON_CALL_POINTS : 0, max: SEASON_CALL_POINTS, known: truth != null });
  }
  return { total: items.reduce((a, i) => a + i.points, 0), max: SEASON_MAX, items };
}

// -- the email ---------------------------------------------------------------------------

export interface SeasonEntry {
  v: 1;
  n: string;
  /** Season, e.g. 2027. */
  y: number;
  p: SeasonPicks;
}
export const SEASON_PREFIX = 'F1SEASON1:';

export function decodeSeasonEntry(text: string): SeasonEntry | null {
  const e = readEntryCode<SeasonEntry>(text, SEASON_PREFIX);
  return e?.v === 1 && typeof e.n === 'string' && Number.isInteger(e.y) && e.p && typeof e.p === 'object' ? e : null;
}

/** Only what the page could have produced: drivers and teams on the grid, a driver once in the top three, yes/no answers. */
export function cleanSeasonPicks(raw: unknown, year: number): SeasonPicks | null {
  const list = GRIDS[year];
  if (!list || !raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const codes = new Set(list.map((d) => d.code));
  const teams = new Set(list.map((d) => d.team));
  const out = emptySeasonPicks();
  for (const f of DRIVER_FIELDS) if (typeof r[f] === 'string' && codes.has(r[f] as string)) out[f] = r[f] as string;
  for (const f of TEAM_FIELDS) if (typeof r[f] === 'string' && teams.has(r[f] as string)) out[f] = r[f] as string;
  if (out.second === out.champion) out.second = null;
  if (out.third === out.champion || out.third === out.second) out.third = null;
  const calls = r.calls && typeof r.calls === 'object' ? (r.calls as Record<string, unknown>) : {};
  for (const c of SEASON_CALLS) if (typeof calls[c.id] === 'boolean') out.calls[c.id] = calls[c.id] as boolean;
  return FIELDS.some((f) => out[f.id]) || Object.keys(out.calls).length ? out : null;
}

export function seasonPicksEmail(inbox: string, entry: SeasonEntry) {
  const name = new Map((GRIDS[entry.y] ?? []).map((d) => [d.code, d.name]));
  const show = (v: string | null) => (v == null ? '–' : name.get(v) ?? v);
  const summary = [
    ...FIELDS.map((f) => `${f.label}: ${show(entry.p[f.id])}`),
    ...SEASON_CALLS.filter((c) => entry.p.calls[c.id] != null).map((c) => `${c.question} ${entry.p.calls[c.id] ? 'Yes' : 'No'}`),
  ];
  const subject = `F1 picks · ${entry.y} season · ${entry.n}`;
  const body = [`${entry.n}'s picks for the ${entry.y} season:`, '', ...summary, '', 'Just press Send. (Keep the code below: it is what gets scored.)', '', entryCode(SEASON_PREFIX, entry)].join('\n');
  return mailLinks(inbox, subject, body);
}
