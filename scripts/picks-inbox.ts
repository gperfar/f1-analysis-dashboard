/**
 * Reads the game's Gmail inbox: the "F1 picks · 2027/1 ..." emails people send
 * from the picks pages (scored into {year}/championship.json), the "F1 join"
 * ones from the join page, and the player list, which lives there too.
 *
 * Uses the same Gmail account and app password as the emails we send. Only
 * those messages, and players' replies (to spot a "stop"), are opened. Sender addresses are
 * used to tell players apart and never written or logged: the repository, the
 * data and the build logs are all public.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { ImapFlow, type SearchObject } from 'imapflow';
import { simpleParser } from 'mailparser';
import nodemailer from 'nodemailer';
import { buildChampionship, ChampionshipData, CHAMPIONSHIP_VERSION, cleanName, ReceivedEntry, ReceivedSeasonEntry } from '../src/lib/championship';
import { decodeEntry, decodeJoin, ENTRY_PREFIX, entryCode, JOIN_PREFIX, readEntryCode } from '../src/lib/game';
import { decodeSeasonEntry, GAME_YEAR, GRIDS, SEASON_PREFIX, WINNERS_BEFORE_2023 } from '../src/lib/seasonPicks';
import type { SeasonStory, SessionStory } from '../src/lib/story';
import { emailConfigured } from './email';

/** Our own subject, not a reply or a forward (which would quote someone else's picks). */
const SUBJECT = /^\s*F1 picks\b/i;

/** Find the code, even if a mail app broke it over several lines. */
function findCode<T>(text: string, prefix: string, decode: (text: string) => T | null): T | null {
  const at = text.indexOf(prefix);
  if (at < 0) return null;
  let joined = '';
  for (const line of text.slice(at).split(/\s+/).slice(0, 40)) {
    joined += line;
    const entry = decode(joined);
    if (entry) return entry;
  }
  return null;
}

export const findEntry = (text: string) => findCode(text, ENTRY_PREFIX, decodeEntry);
export const findSeasonEntry = (text: string) => findCode(text, SEASON_PREFIX, decodeSeasonEntry);

export type Received = ReceivedEntry | ReceivedSeasonEntry;

/** Any of our emails, read: who really sent it, and what it says. Null when the sender can't be trusted. */
async function openMail(raw: Buffer, receivedAt: number) {
  const mail = await simpleParser(raw, { skipImageLinks: true });
  const from = mail.from?.value[0]?.address?.toLowerCase();
  // Gmail's own verdict is the first one: a forged sender can't play for someone else
  const verdict = mail.headerLines.find((h) => h.key === 'authentication-results')?.line ?? '';
  if (!from || /\bdmarc=fail\b/i.test(verdict)) return null;
  const html = typeof mail.html === 'string' ? mail.html.replace(/<[^>]+>/g, '') : '';
  // a name for this email that says nothing about it: it ends up in public issue titles
  const id = createHash('sha256').update(mail.messageId ?? raw).digest('hex').slice(0, 12);
  return { from, receivedAt, id, subject: mail.subject ?? '', text: mail.text ?? '', html };
}
type Opened = NonNullable<Awaited<ReturnType<typeof openMail>>>;

function toPicks({ from, receivedAt, subject, text, html }: Opened): Received | null {
  if (!SUBJECT.test(subject)) return null;
  const entry = findEntry(text) ?? findEntry(html);
  if (entry) return { from, receivedAt, entry };
  const seasonEntry = findSeasonEntry(text) ?? findSeasonEntry(html);
  return seasonEntry ? { from, receivedAt, seasonEntry } : null;
}

/** One raw email to an entry, or null if it isn't a picks email we can trust. */
export async function parsePicksMail(raw: Buffer, receivedAt: number): Promise<Received | null> {
  const mail = await openMail(raw, receivedAt);
  return mail && toPicks(mail);
}

export interface Player {
  /** The email they were added from: names them in public places. */
  id: string;
  address: string;
  name: string;
  since: number;
  /** They wrote "stop": no more emails for them. */
  stopped: boolean;
}

/** Someone who isn't in the championship but asked to be, or sent picks anyway. */
export interface JoinRequest {
  id: string;
  address: string;
  name: string;
  at: number;
  how: 'join' | 'picks';
}

export interface GameInbox {
  received: Received[];
  unreadable: number;
  players: Player[];
  /** The latest per person, for those who aren't in. */
  requests: JoinRequest[];
  /** Every email that could be used to add someone. */
  asks: JoinRequest[];
}

/**
 * The player list is a Gmail label: one note per player added or removed, the
 * latest one counting. That keeps addresses in the game's own account, out of
 * the public repository, and readable by the owner.
 */
const PLAYERS_BOX = 'F1 players';
const NOTE_PREFIX = 'F1PLAYER1:';
interface Note {
  id: string;
  a: string;
  n: string;
  t: number;
  /** Removed from the championship. */
  out?: boolean;
}
const decodeNote = (text: string) => {
  const n = readEntryCode<Note>(text, NOTE_PREFIX);
  return n && typeof n.a === 'string' && typeof n.n === 'string' && typeof n.t === 'number' ? n : null;
};

export type Imap = Pick<ImapFlow, 'connect' | 'list' | 'getMailboxLock' | 'search' | 'fetch' | 'append' | 'mailboxCreate' | 'logout' | 'close' | 'on'>;
const gmail = (): Imap => new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user: process.env.GMAIL_USER!, pass: process.env.GMAIL_APP_PASSWORD! }, logger: false });

async function withImap<T>(open: () => Imap, work: (client: Imap) => Promise<T>): Promise<T> {
  const client = open();
  // without a listener a dropped connection would crash the whole build
  client.on('error', () => {});
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.logout().catch(() => client.close());
  }
}

/** The open mailbox's emails matching a search, as raw bytes. */
async function* matching(client: Imap, query: SearchObject, last = Infinity) {
  const uids = (await client.search(query, { uid: true })) || [];
  if (!uids.length) return;
  for await (const m of client.fetch(uids.slice(-last), { source: { maxLength: 200_000 }, internalDate: true }, { uid: true })) {
    if (m.source && m.internalDate) yield { raw: m.source, at: new Date(m.internalDate).getTime() };
  }
}

/** "stop" as the whole subject (the unsubscribe button) or the first line of a reply. */
const saysStop = (m: Opened) => [m.subject, (m.text || m.html).split('\n').find((l) => l.trim()) ?? ''].some((l) => /^\W*stop\W*$/i.test(l));

/** The picks, the player list and who's asking to join: since last January, from All Mail (so archived ones count) and spam. */
export async function readGameInbox(now = Date.now(), open: () => Imap = gmail): Promise<GameInbox> {
  return withImap(open, async (client) => {
    const received: Received[] = [];
    const asks: JoinRequest[] = [];
    let unreadable = 0;
    const since = new Date(Date.UTC(new Date(now).getUTCFullYear() - 1, 0, 1));
    const boxes = await client.list();

    // the player list first: everything else depends on it
    const notes = new Map<string, Note>();
    if (boxes.some((b) => b.path === PLAYERS_BOX)) {
      const lock = await client.getMailboxLock(PLAYERS_BOX, { readOnly: true });
      try {
        for await (const { raw } of matching(client, { all: true })) {
          const mail = await simpleParser(raw);
          const note = findCode(mail.text ?? '', NOTE_PREFIX, decodeNote);
          if (note && note.t >= (notes.get(note.a)?.t ?? 0)) notes.set(note.a, note);
        }
      } finally {
        lock.release();
      }
    }
    const players: Player[] = [...notes.values()].filter((n) => !n.out).sort((a, b) => a.t - b.t).map((n) => ({ id: n.id, address: n.a, name: n.n, since: n.t, stopped: false }));

    const paths = boxes.filter((b) => b.specialUse === '\\All' || b.specialUse === '\\Junk').map((b) => b.path);
    for (const path of paths.length ? paths : ['INBOX']) {
      const lock = await client.getMailboxLock(path, { readOnly: true });
      try {
        for (const subject of ['F1 picks', 'F1 join']) {
          for await (const { raw, at } of matching(client, { subject, since, draft: false })) {
            const mail = await openMail(raw, at).catch(() => null);
            const picks = mail && toPicks(mail);
            const join = mail && /^\s*F1 join\b/i.test(mail.subject) ? findCode(mail.text, JOIN_PREFIX, decodeJoin) ?? findCode(mail.html, JOIN_PREFIX, decodeJoin) : null;
            if (picks) received.push(picks);
            // picks for another season say nothing about who wants to play this one
            const current = picks && ('entry' in picks ? picks.entry.w.startsWith(`${GAME_YEAR}/`) : picks.seasonEntry.y === GAME_YEAR);
            if (mail && (current || join)) asks.push({ id: mail.id, address: mail.from, at, how: join ? 'join' : 'picks', name: cleanName(join ? join.n : 'entry' in picks! ? picks.entry.n : (picks as ReceivedSeasonEntry).seasonEntry.n) });
            if (!picks && !join) unreadable++;
          }
        }
        for (const p of players) {
          for await (const { raw, at } of matching(client, { from: p.address, since: new Date(p.since), draft: false }, 30)) {
            const mail = at > p.since ? await openMail(raw, at).catch(() => null) : null;
            if (mail?.from === p.address && saysStop(mail)) p.stopped = true;
          }
        }
      } finally {
        lock.release();
      }
    }

    const latest = new Map<string, JoinRequest>();
    for (const a of [...asks].sort((x, y) => x.at - y.at)) {
      const note = notes.get(a.address);
      // in already, or removed since they wrote
      if (note && (!note.out || a.at <= note.t)) continue;
      latest.set(a.address, a);
    }
    return { received, unreadable, players, requests: [...latest.values()], asks };
  });
}

/** Write down that someone was added or removed. */
export async function notePlayer(player: { id: string; address: string; name: string }, out: boolean, now = Date.now(), open: () => Imap = gmail) {
  const note: Note = { id: player.id, a: player.address, n: player.name, t: now, ...(out ? { out } : {}) };
  const what = out ? 'Removed from' : 'Added to';
  const { message } = await nodemailer.createTransport({ streamTransport: true, buffer: true }).sendMail({
    from: { name: 'F1 Predictions', address: process.env.GMAIL_USER ?? 'game@localhost' },
    to: process.env.GMAIL_USER ?? 'game@localhost',
    date: new Date(now),
    subject: `F1 player · ${out ? 'removed' : 'added'} · ${player.name}`,
    text: [`${what} the championship: ${player.name} (${player.address})`, '', 'This note is part of the player list. Keep it in this label.', '', entryCode(NOTE_PREFIX, note)].join('\n'),
  });
  await withImap(open, async (client) => {
    if (!(await client.list()).some((b) => b.path === PLAYERS_BOX)) await client.mailboxCreate(PLAYERS_BOX);
    if (!(await client.append(PLAYERS_BOX, message as Buffer, ['\\Seen'], new Date(now)))) throw new Error('not saved');
  });
}

async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T;
  } catch {
    return null;
  }
}

/** Everyone who had won a Grand Prix before `year`, by code: "does anyone win their first?" needs it. */
async function pastWinners(out: string, year: number): Promise<string[]> {
  const codes = new Set(WINNERS_BEFORE_2023);
  for (let y = 2023; y < year; y++) {
    const s = await readJson<SeasonStory>(join(out, String(y), 'season.json'));
    for (const e of s?.events ?? []) {
      const code = s!.drivers.find((d) => d.number === e.podium[0])?.code;
      if (code) codes.add(code);
    }
  }
  return [...codes].sort();
}

/** Drivers or teams on our hand-written grid that the feed doesn't know (checked once it has the season's drivers). */
export function gridMismatch(season: SeasonStory): string[] {
  const list = GRIDS[season.year];
  if (!list || !season.drivers.length) return [];
  return list.filter((g) => !season.drivers.some((d) => d.code === g.code && d.team === g.team && d.number === g.number)).map((g) => `${g.code} #${g.number} (${g.team})`);
}

/** Score `received` into {year}/championship.json. Null when nobody has played that season. */
export async function writeChampionship(out: string, year: number, received: Received[], now = Date.now(), players?: Map<string, string>, listed?: Player[]) {
  const season = await readJson<SeasonStory>(join(out, String(year), 'season.json'));
  if (!season) return null;
  const path = join(out, String(year), 'championship.json');
  const saved = await readJson<ChampionshipData>(path);
  const previous = saved?.version === CHAMPIONSHIP_VERSION ? saved : null;
  const result = await buildChampionship({
    season,
    received: received.filter((r): r is ReceivedEntry => 'entry' in r),
    receivedSeason: received.filter((r): r is ReceivedSeasonEntry => 'seasonEntry' in r),
    players,
    listed: year === GAME_YEAR ? listed : undefined,
    pastWinners: GRIDS[year] ? await pastWinners(out, year) : [],
    previous, now, story: (round, code) => readJson<SessionStory>(join(out, String(year), String(round), `${code}.json`)) });
  const unchanged = JSON.stringify([previous?.weekends ?? [], previous?.season, previous?.grid]) === JSON.stringify([result.data.weekends, result.data.season, result.data.grid]);
  const odd = gridMismatch(season);
  if (odd.length) console.warn(`! ${year} season picks: the feed doesn't have ${odd.join(', ')}; check GRIDS in src/lib/seasonPicks.ts`);
  if (!unchanged) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify(result.data));
  }
  return result.data.weekends.length || result.data.season || result.waiting || result.late ? { ...result, unchanged } : null;
}

/** The game's inbox, or null when there's no email set up or it can't be read. */
export async function loadGameInbox(): Promise<GameInbox | null> {
  if (!emailConfigured()) return null;
  try {
    const inbox = await readGameInbox();
    console.log(`✓ game inbox: ${inbox.received.length} picks emails, ${inbox.players.length} players, ${inbox.requests.length} not in yet${inbox.unreadable ? `, ${inbox.unreadable} unreadable` : ''}`);
    return inbox;
  } catch (e) {
    // the error can quote the account, so only its kind goes to the public log
    const known = (e as { code?: string }).code || (e as { authenticationFailed?: boolean }).authenticationFailed;
    console.warn(`✗ game inbox: ${known ? 'sign-in or connection failed' : 'could not be read'}; keeping the picks already saved`);
    return null;
  }
}

/** The build's step: score this season and the last. */
export async function updateChampionship(out: string, years: number[], inbox: GameInbox | null) {
  const players = new Map(inbox?.players.map((p) => [p.address, p.name]));
  for (const year of years) {
    const r = await writeChampionship(out, year, inbox?.received ?? [], Date.now(), players, inbox?.players);
    if (r) console.log(`✓ ${year} championship: ${r.data.weekends.length} weekends scored or closed, ${r.waiting} entries waiting for an open weekend, ${r.late} too late`);
  }
}
