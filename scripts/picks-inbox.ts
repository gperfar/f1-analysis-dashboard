/**
 * Reads the "F1 picks · 2027/1 ..." emails people send from the weekend picks
 * page and writes {year}/championship.json.
 *
 * Uses the same Gmail account and app password as the emails we send. Only
 * messages whose subject says "F1 picks" are ever opened. Sender addresses are
 * used to tell players apart and never written or logged: the repository, the
 * data and the build logs are all public.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { buildChampionship, ChampionshipData, CHAMPIONSHIP_VERSION, ReceivedEntry, ReceivedSeasonEntry } from '../src/lib/championship';
import { decodeEntry, ENTRY_PREFIX } from '../src/lib/game';
import { decodeSeasonEntry, GRIDS, SEASON_PREFIX, WINNERS_BEFORE_2023 } from '../src/lib/seasonPicks';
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

/** One raw email to an entry, or null if it isn't a picks email we can trust. */
export async function parsePicksMail(raw: Buffer, receivedAt: number): Promise<Received | null> {
  const mail = await simpleParser(raw, { skipImageLinks: true });
  const from = mail.from?.value[0]?.address?.toLowerCase();
  if (!from || !SUBJECT.test(mail.subject ?? '')) return null;
  // Gmail's own verdict is the first one: a forged sender can't play for someone else
  const verdict = mail.headerLines.find((h) => h.key === 'authentication-results')?.line ?? '';
  if (/\bdmarc=fail\b/i.test(verdict)) return null;
  const html = typeof mail.html === 'string' ? mail.html.replace(/<[^>]+>/g, '') : '';
  const entry = findEntry(mail.text ?? '') ?? findEntry(html);
  if (entry) return { from, receivedAt, entry };
  const seasonEntry = findSeasonEntry(mail.text ?? '') ?? findSeasonEntry(html);
  return seasonEntry ? { from, receivedAt, seasonEntry } : null;
}

/** Every picks email since last January, from All Mail (so archived ones count) and spam. */
export async function readPicksInbox(now = Date.now()): Promise<{ received: Received[]; unreadable: number }> {
  const client = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user: process.env.GMAIL_USER!, pass: process.env.GMAIL_APP_PASSWORD! }, logger: false });
  const received: Received[] = [];
  let unreadable = 0;
  // without a listener a dropped connection would crash the whole build
  client.on('error', () => {});
  await client.connect();
  try {
    const boxes = (await client.list()).filter((b) => b.specialUse === '\\All' || b.specialUse === '\\Junk').map((b) => b.path);
    for (const path of boxes.length ? boxes : ['INBOX']) {
      const lock = await client.getMailboxLock(path, { readOnly: true });
      try {
        const uids = await client.search({ subject: 'F1 picks', since: new Date(Date.UTC(new Date(now).getUTCFullYear() - 1, 0, 1)), draft: false }, { uid: true });
        if (!uids || !uids.length) continue;
        for await (const m of client.fetch(uids, { source: { maxLength: 200_000 }, internalDate: true }, { uid: true })) {
          if (!m.source || !m.internalDate) continue;
          const entry = await parsePicksMail(m.source, new Date(m.internalDate).getTime()).catch(() => null);
          if (entry) received.push(entry);
          else unreadable++;
        }
      } finally {
        lock.release();
      }
    }
  } finally {
    await client.logout().catch(() => client.close());
  }
  return { received, unreadable };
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
  return list.filter((g) => !season.drivers.some((d) => d.code === g.code && d.team === g.team)).map((g) => `${g.code} (${g.team})`);
}

/** Score `received` into {year}/championship.json. Null when nobody has played that season. */
export async function writeChampionship(out: string, year: number, received: Received[], now = Date.now()) {
  const season = await readJson<SeasonStory>(join(out, String(year), 'season.json'));
  if (!season) return null;
  const path = join(out, String(year), 'championship.json');
  const saved = await readJson<ChampionshipData>(path);
  const previous = saved?.version === CHAMPIONSHIP_VERSION ? saved : null;
  const result = await buildChampionship({
    season,
    received: received.filter((r): r is ReceivedEntry => 'entry' in r),
    receivedSeason: received.filter((r): r is ReceivedSeasonEntry => 'seasonEntry' in r),
    pastWinners: GRIDS[year] ? await pastWinners(out, year) : [],
    previous, now, story: (round, code) => readJson<SessionStory>(join(out, String(year), String(round), `${code}.json`)) });
  const unchanged = JSON.stringify([previous?.weekends ?? [], previous?.season]) === JSON.stringify([result.data.weekends, result.data.season]);
  const odd = gridMismatch(season);
  if (odd.length) console.warn(`! ${year} season picks: the feed doesn't have ${odd.join(', ')}; check GRIDS in src/lib/seasonPicks.ts`);
  if (!unchanged) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify(result.data));
  }
  return result.data.weekends.length || result.data.season || result.waiting || result.late ? { ...result, unchanged } : null;
}

/** The build's step: read the inbox, then score this season and the last. */
export async function updateChampionship(out: string, years: number[]) {
  let received: Received[] = [];
  if (emailConfigured()) {
    try {
      const inbox = await readPicksInbox();
      received = inbox.received;
      console.log(`✓ picks inbox: ${received.length} picks emails${inbox.unreadable ? `, ${inbox.unreadable} unreadable` : ''}`);
    } catch (e) {
      // the error can quote the account, so only its code goes to the public log
      console.warn(`✗ picks inbox: ${(e as { code?: string }).code ?? (e as { authenticationFailed?: boolean }).authenticationFailed ? 'sign-in or connection failed' : 'could not be read'}; keeping the picks already saved`);
    }
  }
  for (const year of years) {
    const r = await writeChampionship(out, year, received);
    if (r) console.log(`✓ ${year} championship: ${r.data.weekends.length} weekends scored or closed, ${r.waiting} entries waiting for an open weekend, ${r.late} too late`);
  }
}
