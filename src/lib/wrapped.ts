/**
 * Season Wrapped: everything the swipe-through cards need, boiled down from
 * the season's session stories into one small JSON file ({year}/wrapped.json).
 * Built by the data build (scripts/build-data.ts) once a season has races; the
 * same function can run anywhere it has the stories.
 */
import type { DriverRef, SeasonStory, SessionStory } from './story';
import { onTrackOvertakes } from './narrative';
import { watchability } from './reveal';

export const WRAPPED_VERSION = 1;

export type WrappedDriver = Omit<DriverRef, 'dashed'>;

export interface DriverSeason extends WrappedDriver {
  position: number | null;
  points: number;
  wins: number;
  podiums: number;
  poles: number;
  sprintWins: number;
  starts: number;
  dnfs: number;
  bestFinish: number | null;
  lapsLed: number;
  overtakes: number;
  /** Biggest climb in one race. */
  bestDrive: { round: number; event: string; grid: number; finish: number } | null;
  teammate: { driver: number; quali: [number, number]; race: [number, number] } | null;
  rookie: boolean;
}

export interface WrappedData {
  version: number;
  builtAt: string;
  year: number;
  /** The season's last race has been built. */
  complete: boolean;
  lastRound: number;
  racesRun: number;
  numbers: {
    races: number;
    sprints: number;
    laps: number;
    overtakes: number;
    pitStops: number;
    safetyCars: number;
    vscs: number;
    redFlags: number;
    dnfs: number;
    winners: number;
    poleSitters: number;
    wetRaces: number;
  };
  champion: { driver: number; points: number; margin: number; clinched: { round: number; event: string; code: string; racesLeft: number } | null } | null;
  constructors: { team: string; color: string; points: number }[];
  titleFight: {
    drivers: number[];
    labels: { round: number; code: string; event: string }[];
    points: Record<number, (number | null)[]>;
    leadChanges: number;
    leaders: { round: number; code: string; driver: number }[];
  };
  drives: { driver: number; round: number; event: string; grid: number; finish: number; gained: number }[];
  watchability: { round: number; event: string; score: number; verdict: string }[];
  pitLane: {
    fastest: { driver: number; team: string; round: number; event: string; stop: number }[];
    teamMedian: { team: string; color: string; median: number; stops: number }[];
    mostStops: { driver: number; round: number; event: string; stops: number } | null;
    winnerStops: Record<string, number>;
  };
  naughty: { driver: number; penalties: number; trackLimits: number; investigations: number }[];
  teammates: { team: string; color: string; a: number; b: number; quali: [number, number]; race: [number, number] }[];
  drivers: DriverSeason[];
}

export interface WrappedInput {
  season: SeasonStory;
  /** Session stories keyed by "round/code" for R, S, Q and SQ. */
  stories: Map<string, SessionStory>;
  /** Grand Prix starts before this season, by driver code (to spot rookies); null if unknown. */
  previousStarts: Map<string, number> | null;
}

/** Fewer Grand Prix starts than this before the season makes you a rookie. */
const ROOKIE_MAX_STARTS = 6;

const POINTS_FOR_WIN: Record<string, number> = { R: 25, S: 8 };

export function buildWrapped({ season, stories, previousStarts }: WrappedInput): WrappedData {
  const year = season.year;
  const events = season.events;
  const got = (round: number, code: string) => stories.get(`${round}/${code}`);
  const races = events.map((e) => ({ e, s: got(e.round, 'R') })).filter((x): x is { e: (typeof events)[number]; s: SessionStory } => !!x.s);
  const sprints = events.map((e) => ({ e, s: got(e.round, 'S') })).filter((x): x is { e: (typeof events)[number]; s: SessionStory } => !!x.s);
  const qualis = events.map((e) => ({ e, s: got(e.round, 'Q') })).filter((x): x is { e: (typeof events)[number]; s: SessionStory } => !!x.s);
  const lastEvent = [...events].reverse().find((e) => e.sessions.some((s) => s.code === 'R'));
  const lastRound = races.length ? races[races.length - 1].e.round : 0;
  const complete = !!lastEvent && !!got(lastEvent.round, 'R');

  // Latest look of each driver (team changes mid-season land on the newest).
  const look = new Map<number, WrappedDriver>();
  for (const d of season.drivers) look.set(d.number, { ...d });
  for (const { s } of [...qualis, ...races]) for (const d of s.drivers) look.set(d.number, { number: d.number, code: d.code, name: d.name, team: d.team, color: d.color, headshot: d.headshot ?? look.get(d.number)?.headshot ?? null });

  // -- standings and the title fight --------------------------------------------------
  const labels = season.standings.labels;
  const lastPts = (arr: (number | null)[]) => {
    for (let i = arr.length - 1; i >= 0; i--) if (arr[i] != null) return arr[i]!;
    return 0;
  };
  const table = season.standings.drivers.map((r) => ({ driver: r.driver, pts: r.points, total: lastPts(r.points) })).sort((a, b) => b.total - a.total);
  const position = new Map(table.map((r, i) => [r.driver, i + 1]));

  const leaders: WrappedData['titleFight']['leaders'] = [];
  labels.forEach((l, i) => {
    let best: number | null = null;
    let bestPts = -1;
    for (const r of table) {
      const p = r.pts[i];
      if (p != null && p > bestPts) {
        bestPts = p;
        best = r.driver;
      }
    }
    if (best != null && (!leaders.length || leaders[leaders.length - 1].driver !== best)) leaders.push({ round: l.round, code: l.code, driver: best });
  });

  // Points still on offer after each scoring session (wins only: no fastest-lap point since 2025).
  const scheduled = events.flatMap((e) => e.sessions.filter((s) => s.code in POINTS_FOR_WIN).map((s) => ({ round: e.round, code: s.code })));
  const champ = table[0];
  let champion: WrappedData['champion'] = null;
  if (champ) {
    let clinched: NonNullable<WrappedData['champion']>['clinched'] = null;
    for (let i = 0; i < labels.length && complete; i++) {
      const l = labels[i];
      const at = scheduled.findIndex((s) => s.round === l.round && s.code === l.code);
      if (at < 0) continue;
      const left = scheduled.slice(at + 1).reduce((a, s) => a + POINTS_FOR_WIN[s.code], 0);
      const mine = champ.pts[i] ?? 0;
      const threat = Math.max(0, ...table.filter((r) => r.driver !== champ.driver).map((r) => r.pts[i] ?? 0));
      if (mine - threat > left) {
        clinched = { round: l.round, event: l.event, code: l.code, racesLeft: scheduled.slice(at + 1).filter((s) => s.code === 'R').length };
        break;
      }
    }
    if (!clinched && complete) {
      const l = labels[labels.length - 1];
      clinched = l ? { round: l.round, event: l.event, code: l.code, racesLeft: 0 } : null;
    }
    champion = { driver: champ.driver, points: champ.total, margin: champ.total - (table[1]?.total ?? 0), clinched };
  }
  const fightDrivers = table.slice(0, 3).map((r) => r.driver);

  // -- per-driver tallies --------------------------------------------------------------
  const tally = new Map<number, DriverSeason>();
  const me = (n: number): DriverSeason => {
    let t = tally.get(n);
    if (!t) {
      const d = look.get(n) ?? { number: n, code: String(n), name: `#${n}`, team: '', color: '#888888', headshot: null };
      t = { ...d, position: position.get(n) ?? null, points: table.find((r) => r.driver === n)?.total ?? 0, wins: 0, podiums: 0, poles: 0, sprintWins: 0, starts: 0, dnfs: 0, bestFinish: null, lapsLed: 0, overtakes: 0, bestDrive: null, teammate: null, rookie: !!previousStarts && (previousStarts.get(d.code) ?? 0) < ROOKIE_MAX_STARTS };
      tally.set(n, t);
    }
    return t;
  };
  for (const r of table) me(r.driver);

  const drives: WrappedData['drives'] = [];
  const watch: WrappedData['watchability'] = [];
  let overtakes = 0;
  let pitStops = 0;
  let safetyCars = 0;
  let vscs = 0;
  let redFlags = 0;
  let dnfs = 0;
  let laps = 0;
  let wet = 0;
  const allStops: WrappedData['pitLane']['fastest'] = [];
  const teamStops = new Map<string, number[]>();
  let mostStops: WrappedData['pitLane']['mostStops'] = null;
  const winnerStops: Record<string, number> = {};
  const naughty = new Map<number, { penalties: number; trackLimits: number; investigations: number }>();

  for (const { e, s } of [...races, ...sprints]) {
    const isRace = s.meta.code === 'R';
    laps += s.meta.totalLaps || 0;
    if (s.meta.weather?.rain) wet++;
    for (const p of s.periods) {
      if (p.type === 'SC') safetyCars++;
      else if (p.type === 'VSC') vscs++;
      else redFlags++;
    }
    const passes = onTrackOvertakes(s);
    overtakes += passes.length;
    for (const o of passes) me(o.by).overtakes++;
    for (const m of s.messages) {
      for (const d of m.drivers) {
        const n = naughty.get(d) ?? { penalties: 0, trackLimits: 0, investigations: 0 };
        if (m.kind === 'penalty') n.penalties++;
        else if (m.kind === 'track-limits') n.trackLimits++;
        else if (m.kind === 'investigation') n.investigations++;
        else continue;
        naughty.set(d, n);
      }
    }
    for (const l of s.laps) me(l.driver).lapsLed += l.position.filter((p) => p === 1).length;
    for (const r of s.classification) {
      if (r.status === 'DNS') continue;
      const t = me(r.driver);
      if (r.status === 'DNF') {
        dnfs++;
        if (isRace) t.dnfs++;
      }
      if (!isRace) {
        if (r.position === 1) t.sprintWins++;
        continue;
      }
      t.starts++;
      if (r.position != null && r.status === 'Finished' && (t.bestFinish == null || r.position < t.bestFinish)) t.bestFinish = r.position;
      if (r.position === 1) t.wins++;
      if (r.position != null && r.position <= 3) t.podiums++;
      const grid = r.grid ?? null;
      if (r.position != null && r.status === 'Finished' && grid != null && grid > 0) {
        const gained = grid - r.position;
        if (gained > 0) drives.push({ driver: r.driver, round: e.round, event: e.name, grid, finish: r.position, gained });
        if (!t.bestDrive || gained > t.bestDrive.grid - t.bestDrive.finish) t.bestDrive = { round: e.round, event: e.name, grid, finish: r.position };
      }
    }
    if (!isRace) continue;
    pitStops += s.pits.length;
    const perDriver = new Map<number, number>();
    for (const p of s.pits) {
      perDriver.set(p.driver, (perDriver.get(p.driver) ?? 0) + 1);
      if (p.stop != null && p.stop > 1 && p.stop < 60) {
        const team = s.drivers.find((d) => d.number === p.driver)?.team ?? '';
        allStops.push({ driver: p.driver, team, round: e.round, event: e.name, stop: p.stop });
        if (team) teamStops.set(team, [...(teamStops.get(team) ?? []), p.stop]);
      }
    }
    for (const [driver, stops] of perDriver) if (!mostStops || stops > mostStops.stops) mostStops = { driver, round: e.round, event: e.name, stops };
    const winner = s.classification.find((r) => r.position === 1)?.driver;
    if (winner != null) {
      const k = String(perDriver.get(winner) ?? 0);
      winnerStops[k] = (winnerStops[k] ?? 0) + 1;
    }
    const w = watchability(s);
    watch.push({ round: e.round, event: e.name, score: w.score, verdict: w.verdict });
  }
  for (const { s } of qualis) {
    const pole = s.classification.find((r) => r.position === 1);
    if (pole) me(pole.driver).poles++;
  }

  // -- team-mates -----------------------------------------------------------------------
  // Each team's pair: the two drivers who raced for it most often.
  const raceCount = new Map<string, Map<number, number>>();
  for (const { s } of races)
    for (const d of s.drivers) {
      const m = raceCount.get(d.team) ?? new Map<number, number>();
      m.set(d.number, (m.get(d.number) ?? 0) + 1);
      raceCount.set(d.team, m);
    }
  const teammates: WrappedData['teammates'] = [];
  for (const [team, counts] of raceCount) {
    const pair = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([n]) => n);
    if (pair.length < 2) continue;
    const [a, b] = pair;
    const h2h = (sessions: { s: SessionStory }[], finishedOnly: boolean): [number, number] => {
      let x = 0;
      let y = 0;
      for (const { s } of sessions) {
        // only sessions where both drove for this team
        if (s.drivers.filter((d) => (d.number === a || d.number === b) && d.team === team).length < 2) continue;
        const ra = s.classification.find((r) => r.driver === a);
        const rb = s.classification.find((r) => r.driver === b);
        if (!ra?.position || !rb?.position) continue;
        if (finishedOnly && (ra.status !== 'Finished' || rb.status !== 'Finished')) continue;
        if (ra.position < rb.position) x++;
        else y++;
      }
      return [x, y];
    };
    const quali = h2h(qualis, false);
    const race = h2h(races, true);
    const color = look.get(a)?.color ?? '#888888';
    teammates.push({ team, color, a, b, quali, race });
    me(a).teammate = { driver: b, quali, race };
    me(b).teammate = { driver: a, quali: [quali[1], quali[0]], race: [race[1], race[0]] };
  }
  teammates.sort((p, q) => Math.abs(q.quali[0] - q.quali[1]) - Math.abs(p.quali[0] - p.quali[1]));

  const median = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0;
  };
  const teamColor = new Map(season.standings.teams.map((t) => [t.team, t.color]));

  return {
    version: WRAPPED_VERSION,
    builtAt: new Date().toISOString(),
    year,
    complete,
    lastRound,
    racesRun: races.length,
    numbers: {
      races: races.length,
      sprints: sprints.length,
      laps,
      overtakes,
      pitStops,
      safetyCars,
      vscs,
      redFlags,
      dnfs,
      winners: new Set(races.map(({ s }) => s.classification.find((r) => r.position === 1)?.driver).filter((x) => x != null)).size,
      poleSitters: new Set(qualis.map(({ s }) => s.classification.find((r) => r.position === 1)?.driver).filter((x) => x != null)).size,
      wetRaces: wet,
    },
    champion,
    constructors: season.standings.teams.map((t) => ({ team: t.team, color: t.color, points: lastPts(t.points) })).sort((a, b) => b.points - a.points),
    titleFight: {
      drivers: fightDrivers,
      labels,
      points: Object.fromEntries(fightDrivers.map((d) => [d, table.find((r) => r.driver === d)!.pts])),
      leadChanges: Math.max(0, leaders.length - 1),
      leaders,
    },
    drives: drives.sort((a, b) => b.gained - a.gained || a.finish - b.finish).slice(0, 5),
    watchability: watch.sort((a, b) => b.score - a.score),
    pitLane: {
      fastest: allStops.sort((a, b) => a.stop - b.stop).slice(0, 5),
      teamMedian: [...teamStops.entries()].map(([team, xs]) => ({ team, color: teamColor.get(team) ?? '#888888', median: Math.round(median(xs) * 100) / 100, stops: xs.length })).filter((t) => t.stops >= 10).sort((a, b) => a.median - b.median),
      mostStops,
      winnerStops,
    },
    naughty: [...naughty.entries()].map(([driver, n]) => ({ driver, ...n })).sort((a, b) => b.penalties - a.penalties || b.trackLimits - a.trackLimits).slice(0, 5),
    teammates,
    drivers: [...tally.values()].filter((d) => d.starts > 0).sort((a, b) => (a.position ?? 99) - (b.position ?? 99)),
  };
}

/** The season's final race weekend, once its race has finished (when Wrapped can open); else null. */
export function wrappedFinale<E extends { round: number; sessions: { code: string; dateEnd: string }[] }>(events: E[], now = Date.now()): E | null {
  const last = [...events].reverse().find((e) => e.sessions.some((s) => s.code === 'R'));
  const race = last?.sessions.find((s) => s.code === 'R');
  return last && race && Date.parse(race.dateEnd) < now ? last : null;
}
