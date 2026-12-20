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
import { buildChampionship, ChampionshipData, CHAMPIONSHIP_VERSION, ReceivedEntry } from '../src/lib/championship';
import { decodeEntry, ENTRY_PREFIX } from '../src/lib/game';
import type { WeekendEntry } from '../src/lib/game';
import type { SeasonStory, SessionStory } from '../src/lib/story';
import { emailConfigured } from './email';

/** Our own subject, not a reply or a forward (which would quote someone else's picks). */
const SUBJECT = /^\s*F1 picks\b/i;

/** Find the code, even if a mail app broke it over several lines. */
export function findEntry(text: string): WeekendEntry | null {
  const at = text.indexOf(ENTRY_PREFIX);
  if (at < 0) return null;
  let joined = '';
  for (const line of text.slice(at).split(/\s+/).slice(0, 40)) {
    joined += line;
    const entry = decodeEntry(joined);
    if (entry) return entry;
  }
  return null;
}

/** One raw email to an entry, or null if it isn't a picks email we can trust. */
export async function parsePicksMail(raw: Buffer, receivedAt: number): Promise<ReceivedEntry | null> {
  const mail = await simpleParser(raw, { skipImageLinks: true });
  const from = mail.from?.value[0]?.address?.toLowerCase();
  if (!from || !SUBJECT.test(mail.subject ?? '')) return null;
  // Gmail's own verdict is the first one: a forged sender can't play for someone else
  const verdict = mail.headerLines.find((h) => h.key === 'authentication-results')?.line ?? '';
  if (/\bdmarc=fail\b/i.test(verdict)) return null;
  const html = typeof mail.html === 'string' ? mail.html.replace(/<[^>]+>/g, '') : '';
  const entry = findEntry(mail.text ?? '') ?? findEntry(html);
  return entry ? { from, receivedAt, entry } : null;
}

/** Every picks email since last January, from All Mail (so archived ones count) and spam. */
export async function readPicksInbox(now = Date.now()): Promise<{ received: ReceivedEntry[]; unreadable: number }> {
  const client = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user: process.env.GMAIL_USER!, pass: process.env.GMAIL_APP_PASSWORD! }, logger: false });
  const received: ReceivedEntry[] = [];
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

/** Score `received` into {year}/championship.json. Null when nobody has played that season. */
export async function writeChampionship(out: string, year: number, received: ReceivedEntry[], now = Date.now()) {
  const season = await readJson<SeasonStory>(join(out, String(year), 'season.json'));
  if (!season) return null;
  const path = join(out, String(year), 'championship.json');
  const saved = await readJson<ChampionshipData>(path);
  const previous = saved?.version === CHAMPIONSHIP_VERSION ? saved : null;
  const result = await buildChampionship({ season, received, previous, now, story: (round, code) => readJson<SessionStory>(join(out, String(year), String(round), `${code}.json`)) });
  const unchanged = JSON.stringify(previous?.weekends ?? []) === JSON.stringify(result.data.weekends);
  if (!unchanged) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify(result.data));
  }
  return result.data.weekends.length || result.waiting || result.late ? { ...result, unchanged } : null;
}

/** The build's step: read the inbox, then score this season and the last. */
export async function updateChampionship(out: string, years: number[]) {
  let received: ReceivedEntry[] = [];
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
