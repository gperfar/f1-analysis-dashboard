/**
 * The predictions championship: everyone's weekend picks, received by email,
 * scored into one shared table ({year}/championship.json on the data branch).
 *
 * The data build reads the inbox (scripts/picks-inbox.ts) and calls
 * buildChampionship; the site adds the totals up itself, so sessions still
 * hidden by No Spoilers can be left out. The file is public: it holds
 * nicknames and picks, never addresses, and a weekend's picks only once it
 * has closed. Until then it only says who has sent theirs.
 */
import { callsForSession, choiceAnswers, choicesForSession, MANY, Picks, score, topThree, WEEKEND_CODES, WeekendEntry } from './game';
import { cleanSeasonPicks, GRIDS, SEASON_PICKS_OPEN, SeasonEntry, SeasonOutcome, SeasonPicks, scoreSeason } from './seasonPicks';
import type { SeasonEvent, SeasonStory, SessionStory } from './story';

export const CHAMPIONSHIP_VERSION = 1;

/** A picks email: who sent it (kept private) and when the mail server received it. */
export interface ReceivedEntry {
  from: string;
  receivedAt: number;
  entry: WeekendEntry;
}

export interface ReceivedSeasonEntry {
  from: string;
  receivedAt: number;
  seasonEntry: SeasonEntry;
}

export interface ChampionshipSession {
  code: string;
  /** The actual top three, and how many cars were entered (some questions mention it); null until scored. */
  top: number[] | null;
  cars: number | null;
  /** What was right for each "pick one" question, once scored. */
  right?: Record<string, (number | string)[] | null>;
  /** `points`: what each pick earned: P1, P2, P3, the yes/no questions, then the "pick ones". */
  entries: { player: string; picks: Picks; total: number | null; max: number | null; points: number[] | null }[];
}

export interface ChampionshipData {
  version: number;
  builtAt: string;
  year: number;
  weekends: { round: number; event: string; sessions: ChampionshipSession[] }[];
  /**
   * Who's playing, in the order they joined, and what they've sent that hasn't
   * closed yet: "season" or a weekend's round. Never the picks themselves.
   */
  grid?: { player: string; sent: ('season' | number)[] }[];
  /** Season picks, once they've closed. */
  season?: {
    entries: { player: string; picks: SeasonPicks }[];
    /** Codes of drivers who had won a Grand Prix before this season. */
    pastWinners: string[];
  };
}

/** When picks close: the start of the weekend's first qualifying session. */
export function picksCloseAt(e: SeasonEvent): number | null {
  const first = e.sessions.find((s) => s.code === 'SQ') ?? e.sessions.find((s) => s.code === 'Q');
  return first ? Date.parse(first.dateStart) : null;
}

/** Picks open two weeks before they close: any earlier and the entry list would be last season's. */
const PICKS_OPEN_MS = 14 * 24 * 3600_000;
export function picksOpenAt(e: SeasonEvent): number | null {
  const close = picksCloseAt(e);
  return close == null ? null : close - PICKS_OPEN_MS;
}

/** Whether a weekend's picks can be made right now. */
export function arePicksOpen(e: SeasonEvent, now = Date.now()): boolean {
  const close = picksCloseAt(e);
  return close != null && now < close && now >= close - PICKS_OPEN_MS;
}

/** Season picks close with the first weekend's: at the season's first qualifying. */
export const seasonPicksCloseAt = (season: SeasonStory): number | null => (season.events[0] ? picksCloseAt(season.events[0]) : null);
export function areSeasonPicksOpen(season: SeasonStory, now = Date.now()): boolean {
  const open = SEASON_PICKS_OPEN[season.year];
  const close = seasonPicksCloseAt(season);
  return !!open && close != null && now >= Date.parse(open) && now < close;
}

/** A nickname that's safe to publish: short, one line, and never an email address. */
export function cleanName(raw: string): string {
  // eslint-disable-next-line no-control-regex
  const name = raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e<>]/g, ' ').replace(/\s+/g, ' ').trim();
  return !name || name.includes('@') ? 'Player' : [...name].slice(0, 24).join('').trim();
}

/** Only what the picks page could have produced: three different drivers, and yes/no to this session's questions. */
export function cleanPicks(raw: unknown, year: number, round: number, code: string, at: string, teams: Set<string>): Picks | null {
  if (!raw || typeof raw !== 'object') return null;
  const { top, calls, choices } = raw as Partial<Picks>;
  const seen = new Set<number>();
  const drivers = [0, 1, 2].map((i) => {
    const d = Array.isArray(top) ? top[i] : null;
    if (typeof d !== 'number' || !Number.isInteger(d) || d < 1 || d > 99 || seen.has(d)) return null;
    seen.add(d);
    return d;
  });
  const answers: Record<string, boolean> = {};
  for (const { id } of callsForSession(year, round, code, 20)) if (typeof calls?.[id] === 'boolean') answers[id] = calls[id] as boolean;
  const chosen: Record<string, number | string> = {};
  for (const { id, kind } of choicesForSession(year, round, code)) {
    const v = choices && typeof choices === 'object' ? choices[id] : null;
    if (kind === 'team' ? typeof v === 'string' && teams.has(v) : typeof v === 'number' && Number.isInteger(v) && (kind === 'driver' ? v >= 1 && v <= 99 : v >= 0 && v <= MANY)) chosen[id] = v!;
  }
  if (!seen.size && !Object.keys(answers).length && !Object.keys(chosen).length) return null;
  return { top: drivers, calls: answers, ...(Object.keys(chosen).length ? { choices: chosen } : {}), at };
}

interface BuildInput {
  season: SeasonStory;
  /** Every picks email found, any season, any order. */
  received: ReceivedEntry[];
  receivedSeason?: ReceivedSeasonEntry[];
  /** Who's in the championship: address to nickname. Picks from anyone else are left out. */
  players?: Map<string, string>;
  /** Those of them to list as playing, by address. Without it, the last published list stays. */
  listed?: { address: string; stopped: boolean }[];
  /** Codes of drivers who won a Grand Prix before this season. */
  pastWinners?: string[];
  /** The last published file: its picks stay if their email is gone or the inbox can't be read. */
  previous: ChampionshipData | null;
  story: (round: number, code: string) => Promise<SessionStory | null>;
  now?: number;
}

export async function buildChampionship({ season, received, receivedSeason = [], players, listed, pastWinners = [], previous, story, now = Date.now() }: BuildInput): Promise<{ data: ChampionshipData; late: number; waiting: number }> {
  const { year } = season;
  const isIn = (r: { from: string }) => !players || players.has(r.from);
  const mails = received.filter((r) => isIn(r) && r.entry.w.startsWith(`${year}/`)).sort((a, b) => a.receivedAt - b.receivedAt);

  const seasonMails = receivedSeason.filter((r) => isIn(r) && r.seasonEntry.y === year).sort((a, b) => a.receivedAt - b.receivedAt);

  // One player per address, under the nickname they joined with (or, without a list, the first one they used).
  const nameOf = new Map<string, string>(players ?? []);
  const taken = new Set<string>([...nameOf.values()].map((n) => n.toLowerCase()));
  const named = [...mails.map((m) => ({ ...m, n: m.entry.n })), ...seasonMails.map((m) => ({ ...m, n: m.seasonEntry.n }))].sort((a, b) => a.receivedAt - b.receivedAt);
  for (const m of named) {
    if (nameOf.has(m.from)) continue;
    const base = cleanName(m.n);
    let name = base;
    for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base} ${i}`;
    taken.add(name.toLowerCase());
    nameOf.set(m.from, name);
  }

  const teams = new Set([...(GRIDS[year] ?? []), ...season.drivers].map((d) => d.team));
  let late = 0;
  let waiting = 0;
  const weekends: ChampionshipData['weekends'] = [];
  const sent = new Map<string, ('season' | number)[]>();
  const markSent = (player: string, what: 'season' | number) => sent.set(player, [...(sent.get(player) ?? []), what]);
  for (const event of season.events) {
    const closeAt = picksCloseAt(event);
    if (closeAt == null) continue;
    // the last email received before picks closed is the one that counts
    const latest = new Map<string, ReceivedEntry>();
    for (const m of mails) {
      if (Number(m.entry.w.split('/')[1]) !== event.round) continue;
      if (m.receivedAt >= closeAt) late++;
      else latest.set(nameOf.get(m.from)!, m);
    }
    if (now < closeAt) {
      waiting += latest.size;
      for (const [player, m] of latest) if (WEEKEND_CODES.some((c) => cleanPicks(m.entry.p[c], year, event.round, c, '', teams))) markSent(player, event.round);
      continue; // still open: nobody sees anyone's picks
    }
    const before = previous?.weekends.find((w) => w.round === event.round);
    const sessions: ChampionshipSession[] = [];
    for (const code of WEEKEND_CODES) {
      if (!event.sessions.some((s) => s.code === code)) continue;
      const picks = new Map<string, Picks>();
      for (const e of before?.sessions.find((s) => s.code === code)?.entries ?? []) if (!latest.has(e.player)) picks.set(e.player, e.picks);
      for (const [player, m] of latest) {
        const p = cleanPicks(m.entry.p[code], year, event.round, code, new Date(m.receivedAt).toISOString(), teams);
        if (p) picks.set(player, p);
      }
      if (!picks.size) continue;
      const result = await story(event.round, code);
      sessions.push({
        code,
        top: result ? topThree(result) : null,
        cars: result?.drivers.length ?? null,
        ...(result && choicesForSession(year, event.round, code).length ? { right: choiceAnswers(result) } : {}),
        entries: [...picks].map(([player, p]) => {
          const s = result ? score(result, p) : null;
          return { player, picks: p, total: s?.total ?? null, max: s?.max ?? null, points: s?.items.map((i) => i.points) ?? null };
        }),
      });
    }
    if (sessions.length) weekends.push({ round: event.round, event: event.name, sessions });
  }
  // season picks: the same rules, closing with the first weekend's
  let seasonPicks = previous?.season;
  const closeAt = seasonPicksCloseAt(season);
  if (closeAt != null && seasonMails.length) {
    const latest = new Map<string, SeasonPicks>();
    for (const m of seasonMails) {
      const picks = cleanSeasonPicks(m.seasonEntry.p, year);
      if (m.receivedAt >= closeAt) late++;
      else if (picks) latest.set(nameOf.get(m.from)!, picks);
    }
    if (now < closeAt) {
      waiting += latest.size;
      for (const player of latest.keys()) markSent(player, 'season');
    } else {
      const kept = new Map((seasonPicks?.entries ?? []).map((e) => [e.player, e.picks]));
      latest.forEach((picks, player) => kept.set(player, picks));
      if (kept.size) seasonPicks = { entries: [...kept].map(([player, picks]) => ({ player, picks })), pastWinners };
    }
  }
  // someone who asked for no more emails may not be playing: they're only listed if they are
  const grid = listed
    ? listed.map((p) => ({ player: nameOf.get(p.address)!, stopped: p.stopped })).flatMap(({ player, stopped }) => (stopped && !sent.has(player) ? [] : [{ player, sent: sent.get(player) ?? [] }]))
    : previous?.grid;
  return { data: { version: CHAMPIONSHIP_VERSION, builtAt: new Date(now).toISOString(), year, weekends, ...(grid ? { grid } : {}), ...(seasonPicks ? { season: seasonPicks } : {}) }, late, waiting };
}

export interface Standing {
  player: string;
  /** Shared by players level on points, weekend wins and best weekend. */
  position: number;
  total: number;
  weekends: number;
  wins: number;
  best: number;
}

/** What the season picks pay each player: only once the season is over (and shown in full), else null. */
export function seasonPayout(data: ChampionshipData, outcome: SeasonOutcome): Map<string, number> | null {
  if (!outcome.complete || !data.season) return null;
  return new Map(data.season.entries.map((e) => [e.player, scoreSeason(outcome, e.picks).total]));
}

/** The table, counting only scored sessions that `visible` lets through, plus the season picks' `payout` once there is one. */
export function standings(data: ChampionshipData, visible: (round: number, code: string) => boolean = () => true, payout: Map<string, number> | null = null): Standing[] {
  const rows = new Map<string, Standing>();
  for (const e of [...(data.grid ?? []), ...(data.season?.entries ?? [])]) rows.set(e.player, { player: e.player, position: 0, total: payout?.get(e.player) ?? 0, weekends: 0, wins: 0, best: 0 });
  for (const w of data.weekends) {
    const points = new Map<string, number>();
    let whole = true;
    for (const s of w.sessions) {
      const show = visible(w.round, s.code);
      for (const e of s.entries) {
        if (!rows.has(e.player)) rows.set(e.player, { player: e.player, position: 0, total: 0, weekends: 0, wins: 0, best: 0 });
        if (show && e.total != null) points.set(e.player, (points.get(e.player) ?? 0) + e.total);
        else whole = false;
      }
    }
    // a weekend is won once its race is in; level on points, everyone at the top gets the win
    const raceIn = whole && w.sessions.some((s) => s.code === 'R');
    const top = Math.max(0, ...points.values());
    for (const [player, p] of points) {
      const r = rows.get(player)!;
      r.total += p;
      r.weekends++;
      r.best = Math.max(r.best, p);
      if (raceIn && p === top && p > 0 && points.size > 1) r.wins++;
    }
  }
  const order = (a: Standing, b: Standing) => b.total - a.total || b.wins - a.wins || b.best - a.best;
  const sorted = [...rows.values()].sort((a, b) => order(a, b) || a.player.localeCompare(b.player));
  sorted.forEach((r, i) => (r.position = i && order(sorted[i - 1], r) === 0 ? sorted[i - 1].position : i + 1));
  return sorted;
}

export interface WeekendStanding {
  round: number;
  event: string;
  /** Points scored this weekend by those who played it (visible sessions only). */
  points: Map<string, number>;
  /** Some of its sessions are still hidden by No Spoilers. */
  partial: boolean;
  /** Who won it (once its race counts); empty if nobody did. */
  winners: string[];
  /** The table after this weekend, with places gained (+) or lost (-) since the one before. */
  table: (Standing & { moved: number | null })[];
}

/** The table after every weekend, oldest first: places gained and lost, weekend winners, the title fight. */
export function standingsHistory(data: ChampionshipData, visible: (round: number, code: string) => boolean = () => true, payout: Map<string, number> | null = null): WeekendStanding[] {
  const out: WeekendStanding[] = [];
  let before: Map<string, number> | null = null;
  data.weekends.forEach((w, i) => {
    const points = new Map<string, number>();
    let partial = false;
    for (const s of w.sessions) {
      if (!visible(w.round, s.code)) partial = true;
      else for (const e of s.entries) if (e.total != null) points.set(e.player, (points.get(e.player) ?? 0) + e.total);
    }
    if (!points.size) return; // nothing to show yet: hidden or not scored
    // the season picks are paid with the last weekend
    const upTo = standings({ ...data, weekends: data.weekends.slice(0, i + 1) }, visible, i === data.weekends.length - 1 ? payout : null);
    const prev = standings({ ...data, weekends: data.weekends.slice(0, i) }, visible);
    const winsBefore = new Map(prev.map((r) => [r.player, r.wins]));
    const table = upTo.map((r) => ({ ...r, moved: before?.has(r.player) ? before.get(r.player)! - r.position : null }));
    out.push({ round: w.round, event: w.event, points, partial, winners: upTo.filter((r) => r.wins > (winsBefore.get(r.player) ?? 0)).map((r) => r.player), table });
    before = new Map(table.filter((r) => r.weekends > 0).map((r) => [r.player, r.position]));
  });
  return out;
}
