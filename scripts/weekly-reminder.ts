/**
 * The weekly reminder: two days before a weekend's picks close, to the players
 * who haven't sent theirs. (The first weekend has its own emails, see game-email.ts.)
 *
 * The owner approves it once a season. Until then each weekend only sends the
 * owner a preview; its button opens a "SEND: weekly-reminder/2027" issue, and
 * that turns the reminders on for every weekend that's left.
 *
 * Each player gets one per weekend at most. The record is a public file, so
 * players are kept as hashes. It never says anything about results or the table.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { picksCloseAt } from '../src/lib/championship';
import { callsForSession, choicesForSession, POINTS, WEEKEND_CODES, WEEKEND_MAX, withInbox } from '../src/lib/game';
import { GAME_YEAR, GRIDS } from '../src/lib/seasonPicks';
import type { SeasonEvent, SeasonStory } from '../src/lib/story';
import { arrivals } from './confirm-picks';
import { mailer } from './email';
import { barButton, button, deliver, esc, footerText, Friend, host, issueUrl, Mail, page, SITE, withBar } from './game-email';
import type { Received } from './picks-inbox';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const BEFORE = 2 * DAY;
/** Any later and there's no time left to use it. */
const TOO_LATE = HOUR / 2;

export const REMINDER_ID = `weekly-reminder/${GAME_YEAR}`;

const shortName = (e: SeasonEvent) => e.name.replace(' Grand Prix', '');
const weekday = (t: number) => new Date(t).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
const fullDate = (t: number) => new Date(t).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).replace(',', '');

/** One per weekend, in turn. None may hint at a result. */
const NUDGES = [
  'Two minutes now, or two weeks of explaining why you forgot.',
  'The others would love it if you forgot. Don’t give them that.',
  'Nobody ever won a championship with a blank page.',
  'You can be wrong for free. You can only be right if you send them.',
  'Even a wild guess beats an empty page.',
  'Your future self wants something to brag about on Monday.',
];

export interface ReminderTo {
  name: string;
  inbox: string;
  /** How many players have sent this weekend's picks, out of how many. */
  field: { sent: number; of: number };
}

export function weeklyReminderEmail(season: SeasonStory, event: SeasonEvent, now: number, { name, inbox, field }: ReminderTo): Mail {
  const { year } = season;
  const short = shortName(event);
  const closes = picksCloseAt(event)!;
  const time = `${new Date(closes).toISOString().slice(11, 16)} UTC`;
  const left = Math.floor(closes / DAY) - Math.floor(now / DAY); // calendar days
  const when = left <= 0 ? 'today' : left === 1 ? 'tomorrow' : `on ${weekday(closes)}`;
  const sprint = event.sessions.some((s) => s.code === 'SQ');
  const link = (path: string) => withInbox(`${SITE}/#/${year}${path}`, inbox);
  const main = { label: `🎯 Make your ${short} picks`, href: link(`/${event.round}/picks`) };
  const rules = link('/how-it-works');

  const subject = `⏱️ ${short} picks close ${when}`;
  const intro = `${name}, your ${short} picks aren't in yet. ${NUDGES[event.round % NUDGES.length]}`;
  const others = field.of < 2 || !field.sent ? '' : field.sent === field.of - 1 ? "Everyone else has sent theirs. You're the last one." : `${field.sent} of ${field.of} players have already sent theirs.`;
  // early in the day in UTC is still the evening before further west: the easiest way to miss it
  const early = new Date(closes).getUTCHours() < 8 ? ` In parts of the Americas that's still ${weekday(closes - DAY)}.` : '';
  const deadline = `Picks close on ${fullDate(closes)} at ${time}.${early} The picks page shows it in your own time.`;
  const sprintNote = sprint ? `It's a sprint weekend, so picks close on ${weekday(closes)}, before sprint qualifying. The sprint itself doesn't count: you're picking the main qualifying and the race.` : '';
  const entries = GRIDS[year]?.length || 20;
  const asks: [string, string][] = [
    ['The top three in qualifying', `${3 * POINTS.exact} pts`],
    ['The race podium', `${3 * POINTS.exact} pts`],
    ...WEEKEND_CODES.flatMap((code): [string, string][] => [
      ...callsForSession(year, event.round, code, entries).map((q): [string, string] => [q.question, `${POINTS.call} pts`]),
      ...choicesForSession(year, event.round, code).map((q): [string, string] => [q.question, `${q.points} pts`]),
    ]),
  ];

  const rows = `  <tr><td style="padding:24px 28px 4px;">
    <p style="font-size:18px;line-height:1.6;margin:0 0 ${others ? 8 : 18}px;">${esc(intro)}</p>
    ${others ? `<p style="font-size:16px;line-height:1.6;font-weight:800;color:#ffd12e;margin:0 0 18px;">${esc(others)}</p>` : ''}
    ${button(main, true)}
    <p style="font-size:14px;line-height:1.6;color:#9a9aa6;margin:0 0 20px;">${esc(deadline)}</p>
    ${sprintNote ? `<div style="background:#1d1d24;border-radius:10px;padding:14px 18px;font-size:15px;line-height:1.55;color:#c9c9d1;margin:0 0 20px;">⚡ ${esc(sprintNote)}</div>` : ''}
  </td></tr>
  <tr><td style="padding:0 28px 22px;">
    <div style="font-size:13px;color:#9a9aa6;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px;">This weekend's questions</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;line-height:1.45;">
      ${asks.map(([what, points]) => `<tr><td style="padding:9px 0;border-top:1px solid #2a2a33;">${esc(what)}</td><td align="right" style="padding:9px 0 9px 14px;border-top:1px solid #2a2a33;white-space:nowrap;vertical-align:top;font-weight:800;">${points}</td></tr>`).join('')}
    </table>
    <div style="font-size:15px;margin-top:14px;"><a href="${esc(rules)}" style="color:#ff6b60;font-weight:800;text-decoration:none;">📖 How it works: rules and points →</a></div>
  </td></tr>`;
  const html = page({
    subject,
    preheader: `${others} ${deadline}`.trim(),
    small: 'picks close',
    big: left <= 0 ? 'today.' : left === 1 ? 'soon.' : `${new Date(closes).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })}.`,
    stats: [[left <= 0 ? 'Today' : left, left <= 0 ? 'is the last day' : left === 1 ? 'day left' : 'days left'], [WEEKEND_MAX, 'points to win'], ...(field.of > 1 && field.sent ? [[`${field.sent}/${field.of}`, 'picks in'] as [string, string]] : [])],
    rows,
  });
  const text = [
    intro,
    ...(others ? [others] : []),
    '',
    `${main.label}: ${main.href}`,
    deadline,
    ...(sprintNote ? [sprintNote] : []),
    '',
    "This weekend's questions:",
    ...asks.map(([what, points]) => `- ${what} (${points})`),
    '',
    `How it works: ${rules}`,
    '',
    footerText(),
  ].join('\n');
  return { subject, html, text };
}

interface Log {
  /** Approved by the owner. */
  on?: boolean;
  /** Weekends the owner has seen a preview of. */
  previewed: number[];
  /** Per weekend, who still has to get theirs, as hashes. Fixed when it first goes out, so someone who joins later isn't reminded right after their welcome. */
  waiting: Record<string, string[]>;
}

export interface ReminderRun {
  out: string;
  /** "send weekly-reminder/2027" turns them on; "preview weekly-reminder/2027" shows the owner the next one. Empty on ordinary runs. */
  request?: string;
  now?: number;
  /** For tests. */
  post?: ReturnType<typeof mailer>;
  /** The players who get emails. */
  friends: Friend[];
  received?: Received[];
}

export async function runWeeklyReminders({ out, request = '', now = Date.now(), post, friends, received = [] }: ReminderRun): Promise<string[]> {
  const read = <T>(path: string) => readFile(path, 'utf8').then((t) => JSON.parse(t) as T, () => null);
  const season = await read<SeasonStory>(join(out, String(GAME_YEAR), 'season.json'));
  const approve = request === `send ${REMINDER_ID}`;
  const show = request === `preview ${REMINDER_ID}`;
  if (!season) return approve || show ? [`Nothing was done: there's no ${GAME_YEAR} calendar yet.`] : [];
  const path = join(out, 'reminders.json');
  const log: Log = { previewed: [], waiting: {}, ...(await read<Partial<Log>>(path)) };
  const save = async () => {
    await mkdir(out, { recursive: true });
    await writeFile(path, JSON.stringify(log));
  };
  const report: string[] = [];
  if (approve) {
    if (log.on) return ['Weekly reminders were already on.'];
    log.on = true;
    await save();
  }

  // the next weekend that closes, leaving out the season's first
  const event = season.events.slice(1).find((e) => (picksCloseAt(e) ?? 0) > now + TOO_LATE);
  if (!event) return approve || show ? ['There are no weekends left to remind anyone about.'] : [];
  const due = picksCloseAt(event)! - BEFORE;
  if (approve) report.push(now < due ? `Weekly reminders are on. The first goes out on ${fullDate(due)}, to whoever hasn't sent their picks.` : 'Weekly reminders are on.');
  if (now < due && !show) return report;

  const sent = new Set(friends.filter((f) => arrivals(received, f.address, season, String).some((a) => a.what === event.round && (!a.late || a.earlier))).map((f) => f.address));
  const field = { sent: sent.size, of: friends.length };
  const missing = friends.filter((f) => !sent.has(f.address));

  if (!log.on || show) {
    if (!show && (!missing.length || log.previewed.includes(event.round))) return report;
    const box = post ?? mailer();
    const url = issueUrl(`SEND: ${REMINDER_ID}`, 'Press "Create" to turn on the weekly reminder. It then goes out by itself before every weekend, only to players who haven\'t sent their picks.');
    const who = missing.length ? `Still missing: ${missing.map((f) => f.name).join(', ')}.` : 'Nobody needs it right now.';
    const status = log.on
      ? `Weekly reminders are already on. ${who}`
      : `Approve it once and it goes out by itself two days before every weekend's picks close, only to players who haven't sent theirs. ${who}`;
    const mail = weeklyReminderEmail(season, event, Math.max(now, due), { name: host() || 'Martín', inbox: box.user, field });
    const ok = await deliver(
      {
        subject: `[Preview] ${mail.subject}`,
        html: withBar(mail, `<b>Preview, only for you.</b> ${esc(status)}${log.on ? '' : `<br>${barButton('✅ Turn on weekly reminders', url)}`}`),
        text: `PREVIEW, only for you. ${status}${log.on ? '' : `\nTurn on weekly reminders: ${url}`}\n\n${mail.text}`,
      },
      box.to,
      box
    );
    if (ok && !show) {
      log.previewed.push(event.round);
      await save();
    }
    return [...report, ok ? 'Preview of the weekly reminder sent to the owner.' : "The preview of the weekly reminder couldn't be sent."];
  }

  const key = (f: Friend) => createHash('sha256').update(`${f.address}|reminder|${season.year}/${event.round}`).digest('hex').slice(0, 16);
  const first = !log.waiting[event.round];
  const waiting = (log.waiting[event.round] ??= missing.map(key));
  if (first) await save();
  const todo = missing.filter((f) => waiting.includes(key(f)));
  let ok = 0;
  for (const f of todo) {
    const box = post ?? mailer();
    if (!(await deliver(weeklyReminderEmail(season, event, now, { name: f.name, inbox: box.user, field }), [f.address], box))) continue; // the next run tries again
    waiting.splice(waiting.indexOf(key(f)), 1);
    await save();
    ok++;
  }
  if (todo.length) report.push(`${shortName(event)} reminder sent to ${ok} of ${todo.length} ${todo.length === 1 ? 'player' : 'players'}.`);
  else if (approve) report.push(`Everyone has already sent their ${shortName(event)} picks.`);
  return report;
}

/** See it without sending: npx tsx scripts/weekly-reminder.ts public/data 2 .email-preview */
if (process.argv[1]?.endsWith('weekly-reminder.ts')) {
  const [out = 'public/data', round = '2', dir = '.email-preview'] = process.argv.slice(2);
  const season = JSON.parse(await readFile(join(out, String(GAME_YEAR), 'season.json'), 'utf8')) as SeasonStory;
  const event = season.events.find((e) => e.round === Number(round))!;
  const mail = weeklyReminderEmail(season, event, picksCloseAt(event)! - BEFORE, { name: 'Martín', inbox: 'game@example.test', field: { sent: 2, of: 5 } });
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `weekly-reminder-${round}.html`), mail.html);
  console.log(`Subject: ${mail.subject}\n\n${mail.text}`);
}
