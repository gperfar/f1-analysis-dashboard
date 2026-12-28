/**
 * Emails to the friends playing the predictions championship.
 *
 * Nothing reaches them by itself:
 * - The welcome goes to each player when the owner adds them (see players.ts),
 *   and says what matters at that point of the season.
 * - When an email to everyone is due, only a preview goes to the owner
 *   (EMAIL_TO). Its button opens a "SEND: name/2027" issue on GitHub, which
 *   only the repository owner can use to approve it (see deploy.yml).
 * GAME_HOST is the name friends know the owner by, so they can tell who invited them.
 * Everyone gets their own copy, and addresses are never logged.
 *
 * See the welcome without sending, as of a date:
 *   npx tsx scripts/game-email.ts public/data 2027-04-20 --preview .email-preview
 * Or one of the emails to everyone:
 *   npx tsx scripts/game-email.ts public/data 2027-02-19 --email season-picks/2027
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SeasonStory } from '../src/lib/story';
import { arePicksOpen, picksCloseAt, picksOpenAt, seasonPicksCloseAt } from '../src/lib/championship';
import { withInbox } from '../src/lib/game';
import { cleanSeasonPicks, FIELDS, SEASON_CALL_POINTS, SEASON_CALLS, SEASON_MAX, SEASON_NEARLY, SEASON_PICKS_OPEN } from '../src/lib/seasonPicks';
import { mailer, markSent, wasSent } from './email';
import type { Received } from './picks-inbox';

export const SITE = process.env.SITE_URL ?? 'https://gperfar.github.io/f1-analysis-dashboard';
export const REPO = process.env.GITHUB_REPOSITORY ?? 'gperfar/f1-analysis-dashboard';
export const ACCENT = '#e10600';
const DAY = 24 * 3600_000;
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const day = (t: number | string, weekday = true) => new Date(t).toLocaleDateString('en-GB', { ...(weekday ? { weekday: 'short' as const } : {}), day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '');

/** Who's inviting: a name friends recognise (kept out of the public code). */
export const host = () => (process.env.GAME_HOST ?? '').replace(/[\r\n<>"]/g, '').trim().slice(0, 40);

export interface Mail {
  subject: string;
  html: string;
  text: string;
}
/** Who a copy is for. */
export interface Friend {
  name: string;
  address: string;
  /** When they joined, if known. */
  since?: number;
}
interface GameEmail {
  /** When the owner's preview goes out by itself. */
  previewAt: string;
  /** Players can only get it between these: before, it would be wrong; after, too late to be of use. */
  from: string;
  until: string;
  build: (season: SeasonStory, now: number, to: Recipient) => Mail;
  /** Whether a player needs it at all. Everyone does by default. */
  needs?: (sent: Sent) => boolean;
  /** Something only the owner should know, for the preview. */
  note?: (players: { name: string; sent: Sent }[]) => string;
}

/** Dates the calendar data doesn't have. */
const LAUNCH = '2027-02-18';
const TESTING = '2027-02-24';

/** The first weekend someone who joins now can still pick, or null once there's none left. */
export const nextToPick = (season: SeasonStory, now: number) => season.events.find((e) => (picksCloseAt(e) ?? 0) > now) ?? null;

/** When someone's latest picks arrived, for the season and for its first weekend. */
export interface Sent {
  season?: number;
  weekend?: number;
}
export interface Recipient {
  /** Their nickname. */
  name: string;
  /** The picks inbox, carried by the links so the site knows where to send picks. */
  inbox: string;
  /** What they've sent so far. */
  sent?: Sent;
  /** How many players have sent season picks, out of how many. */
  field?: { sent: number; of: number };
}

export const button = (b: { label: string; href: string }, main: boolean) => `<a href="${esc(b.href)}" style="display:inline-block;margin:0 8px 10px 0;padding:14px 20px;border-radius:8px;font-weight:800;font-size:16px;text-decoration:none;${main ? `background:${ACCENT};color:#ffffff;` : 'background:#24242b;color:#f2f2f5;border:1px solid #3a3a44;'}">${esc(b.label)}</a>`;
const dateRows = (dates: [string, string][]) => dates.map(([d, what]) => `<tr><td width="96" style="padding:9px 0;border-top:1px solid #2a2a33;color:#9a9aa6;white-space:nowrap;vertical-align:top;">${d}</td><td style="padding:9px 0;border-top:1px solid #2a2a33;">${what}</td></tr>`).join('');

/** The frame every game email shares: the red header with a big word and a few numbers, the rows, and why they get it. */
export function page({ subject, preheader, small, big, stats, rows }: { subject: string; preheader: string; small: string; big: string; stats: [number | string, string][]; rows: string }): string {
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#0d0d10;">
<div style="display:none;max-height:0;overflow:hidden;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0d0d10;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#16161b;border-radius:14px;overflow:hidden;font-family:'Titillium Web',Segoe UI,Helvetica,Arial,sans-serif;color:#f2f2f5;">
  <tr><td style="background:${ACCENT};background-image:linear-gradient(170deg,${ACCENT} 0%,#8a0300 100%);padding:28px 28px 30px;color:#ffffff;">
    <div style="font-size:13px;font-weight:800;letter-spacing:2px;">PREDICTIONS CHAMPIONSHIP</div>
    <div style="font-size:32px;line-height:1;font-weight:700;font-style:italic;margin-top:26px;">${esc(small)}</div>
    <div style="font-size:84px;line-height:.95;font-weight:900;letter-spacing:-2px;">${esc(big)}</div>
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:26px;"><tr>
      ${stats.map(([v, l]) => `<td style="padding-right:26px;color:#ffffff;"><div style="font-size:28px;font-weight:900;line-height:1;">${v}</div><div style="font-size:13px;">${l}</div></td>`).join('')}
    </tr></table>
  </td></tr>
${rows}
  <tr><td style="padding:18px 28px 24px;border-top:1px solid #24242b;font-size:12px;line-height:1.6;color:#7c7c88;">
    You're getting this because ${esc(host() || 'a friend')} added you to the championship. Not for you? Reply "stop" and you won't get any more.
  </td></tr>
</table>
</td></tr></table>
</body></html>`;
}
export const footerText = () => `You're getting this because ${host() || 'a friend'} added you to the championship. Reply "stop" and you won't get any more.`;

/** The email someone gets when they're added: what the championship is, and what to do next at this point of the season. */
export function welcomeEmail(season: SeasonStory, now: number, { name, inbox }: Recipient): Mail {
  const y = season.year;
  const event = nextToPick(season, now) ?? season.events[season.events.length - 1];
  const started = event !== season.events[0];
  const race = event.sessions.find((s) => s.code === 'R')!;
  const closes = picksCloseAt(event)!;
  const seasonOpens = Date.parse(SEASON_PICKS_OPEN[y]);
  const seasonOpen = now >= seasonOpens && now < seasonPicksCloseAt(season)!;
  const weekendOpen = arePicksOpen(event, now);
  const days = Math.floor(Date.parse(race.dateStart) / DAY) - Math.floor(now / DAY); // calendar days
  const left = season.events.slice(season.events.indexOf(event));
  const sprints = left.filter((e) => e.sessions.some((s) => s.code === 'S')).length;
  const short = event.name.replace(' Grand Prix', '');
  const long = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  const subject = started ? `🏁 You're on the grid: the ${short} GP is next` : `🏁 ${y} is coming: you're on the grid`;
  const link = (path: string) => withInbox(`${SITE}/#/${y}${path}`, inbox);

  const invited = host() ? `${host()} has added you` : "You've been added";
  const intro = `${invited} to a season-long F1 predictions championship between friends. You don't need to be an expert. You just need to be more right than the others.`;
  const seasonButton = { label: '🔮 Make your season picks', href: link('/season-picks') };
  const weekendButton = { label: `🎯 Make your ${short} picks`, href: link(`/${event.round}/picks`) };
  // what to do now, and the buttons for it
  const next = seasonOpen
    ? `Your season picks are open now, until ${long(closes)}. ${weekendOpen ? `So are your ${short} picks, and both close at the same time.` : `Your ${short} picks open on ${long(picksOpenAt(event)!)}.`}`
    : !started
      ? `There's nothing to do yet. We'll email you on ${long(seasonOpens)}, when the season picks open.`
      : `${weekendOpen ? `Your ${short} picks are open now, until ${long(closes)}.` : `The next picks are for the ${short} GP. They open on ${long(picksOpenAt(event)!)}.`} You start from zero, with ${left.length === 1 ? 'one weekend' : `${left.length} weekends`} left to catch up.`;
  const todo = [...(seasonOpen ? [seasonButton] : []), ...(weekendOpen ? [weekendButton] : [])];
  const how: [string, string, string][] = [
    ['🎯', 'Pick before each weekend', 'The top three in qualifying and the race, plus a few questions, like who makes the fastest pit stop. It takes about two minutes.'],
    ['✉️', 'Send them by email', 'No app, no account. Change your mind as often as you like until the weekend’s first qualifying.'],
    ['🏆', 'Climb the table', `10 points for an exact place, 5 for the right driver in the wrong place, and 3 to 10 for each question.${started ? '' : ` ${season.events.length} weekends, one champion.`}`],
    ...(started ? [] : [['🔮', 'Call the whole season', 'Pick the champions before the first race, and find out in December who saw it coming.'] as [string, string, string]]),
  ];
  const dates = (
    [
      ...(started
        ? []
        : [
            [Date.parse(LAUNCH), 'F1 season launch in Milan'],
            [seasonOpens, '<b>Your season picks open</b>'],
            [Date.parse(TESTING), 'Testing starts in Bahrain'],
          ]),
      ...(started && !weekendOpen ? [[picksOpenAt(event)!, `<b>${esc(short)} picks open</b>`]] : []),
      [closes, `<b>${started ? `${esc(short)} picks close` : 'Picks close'}</b> as ${started ? '' : `${esc(short)}'s `}first qualifying starts`],
      [Date.parse(race.dateStart), `Lights out: ${esc(event.name)}`],
    ] as [number, string][]
  )
    .filter(([t]) => t > now)
    .map(([t, what]): [string, string] => [day(t), what]);
  const rules = link('/how-it-works');
  // something to look at: last season before the first race, the table after it
  const extras = started
    ? [{ label: '🏆 See the standings', href: link('/league') }]
    : [
        { label: `🎁 Relive ${y - 1} in two minutes`, href: `${SITE}/#/${y - 1}/wrapped` },
        { label: `📅 See the ${y} calendar`, href: link('') },
      ];
  const extrasNote = started ? "Race results stay hidden on the site until you reveal them." : `The first button is full of ${y - 1} results. This email has none.`;

  const stats: [number, string][] = [[days, days === 1 ? 'day to go' : 'days to go'], [left.length, `${left.length === 1 ? 'weekend' : 'weekends'}${started ? ' left' : ''}`], ...(sprints ? [[sprints, sprints === 1 ? 'sprint' : 'sprints'] as [number, string]] : [])];
  const rows = `  <tr><td style="padding:24px 28px 4px;">
    <p style="font-size:18px;line-height:1.6;margin:0 0 18px;">${esc(intro)}</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${how.map(([icon, title, body]) => `<tr><td width="40" style="vertical-align:top;font-size:22px;padding:0 0 16px;">${icon}</td><td style="padding:0 0 16px;"><div style="font-size:16px;font-weight:800;">${title}</div><div style="font-size:15px;line-height:1.55;color:#c9c9d1;">${body}</div></td></tr>`).join('')}
    </table>
  </td></tr>
  <tr><td style="padding:4px 28px 20px;">
    <div style="font-size:13px;color:#9a9aa6;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px;">Save the dates</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;">
      ${dateRows(dates)}
    </table>
  </td></tr>
  <tr><td style="padding:0 28px 12px;">
    <div style="background:#1d1d24;border-radius:10px;padding:16px 18px;margin-bottom:18px;">
      <div style="font-size:17px;font-weight:800;">✅ You're in, ${esc(name)}</div>
      <div style="font-size:15px;line-height:1.55;color:#c9c9d1;margin-top:4px;">${esc(next)}</div>
      ${todo.length ? `<div style="margin-top:14px;">${todo.map((b, i) => button(b, !i)).join('')}</div>` : ''}
      <div style="font-size:15px;margin-top:10px;"><a href="${esc(rules)}" style="color:#ff6b60;font-weight:800;text-decoration:none;">📖 How it works: rules, points and questions →</a></div>
    </div>
    <p style="font-size:15px;line-height:1.6;margin:0 0 14px;">${started ? 'Who are you up against?' : 'Need to warm up first?'}</p>
    ${extras.map((b, i) => button(b, !i && !todo.length)).join('')}
    <p style="font-size:13px;line-height:1.6;color:#9a9aa6;margin:6px 0 0;">${extrasNote}</p>
  </td></tr>`;
  const html = page({ subject, preheader: next, small: 'welcome to', big: String(y), stats, rows });

  const plain = (s: string) => s.replace(/<[^>]+>/g, '');
  const text = [
    `${started ? 'Welcome' : `Welcome to ${y}`}, ${name}! ${days} ${days === 1 ? 'day' : 'days'} to lights out at the ${short} GP.`,
    '',
    intro,
    '',
    ...how.map(([, title, body]) => `- ${title}: ${body}`),
    '',
    'Save the dates:',
    ...dates.map(([d, what]) => `- ${d}: ${plain(what)}`),
    '',
    `You're in, ${name}. ${next}`,
    ...todo.map((b) => `${b.label}: ${b.href}`),
    `How it works: ${rules}`,
    '',
    ...extras.map((b) => `${b.label}: ${b.href}`),
    extrasNote,
    '',
    footerText(),
  ].join('\n');
  return { subject, html, text };
}

/** The day season picks open: what there is to call, when it closes, and the button. Safe for anyone avoiding last season's results. */
export function seasonPicksOpenEmail(season: SeasonStory, now: number, { name, inbox }: Recipient): Mail {
  const y = season.year;
  const first = season.events[0];
  const short = first.name.replace(' Grand Prix', '');
  const closes = seasonPicksCloseAt(season)!;
  const lightsOut = Date.parse(first.sessions.find((s) => s.code === 'R')!.dateStart);
  const lastRace = Date.parse(season.events[season.events.length - 1].sessions.find((s) => s.code === 'R')!.dateStart);
  const days = Math.floor(closes / DAY) - Math.floor(now / DAY); // calendar days
  const closeDay = new Date(closes).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).replace(',', '');
  const closeTime = `${new Date(closes).toISOString().slice(11, 16)} UTC`;
  const month = new Date(lastRace).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' });
  const link = (path: string) => withInbox(`${SITE}/#/${y}${path}`, inbox);
  const main = { label: '🔮 Make your season picks', href: link('/season-picks') };
  const rules = link('/how-it-works');

  const subject = `🔮 Season picks are open: who wins it all in ${y}?`;
  const preheader = `Call the champions before anyone has raced. You have until ${closeDay}.`;
  const intro = `${name}, it's time to call the whole season before anyone has raced. Get it right and you can boast about it well into ${y + 1}. Get it wrong and the others will remind you.`;
  const calls: [string, string][] = [
    ...FIELDS.map((f): [string, string] => [f.label, `${f.points} pts`]),
    [`${SEASON_CALLS.length} yes-or-no questions, like "${SEASON_CALLS[0].question}"`, `${SEASON_CALL_POINTS} pts each`],
  ];
  const notes: [string, string, string][] = [
    ['🔄', 'Change your mind for free', `Send picks today and send them again after testing if you like. The last email before they close is the one that counts.`],
    ['🤫', "Nobody sees yours early", "Everyone's picks appear on the championship page once they close, so there's nobody to copy."],
    ['💰', `Paid out in ${month}`, 'The points land after the last race, so the table can still turn upside down at the very end.'],
  ];
  const dates = (
    [
      [Date.parse(TESTING), 'Testing starts in Bahrain'],
      [picksOpenAt(first)!, `${esc(short)} weekend picks open`],
      [closes, `<b>Season picks close</b> at ${closeTime}, with the ${esc(short)} ones`],
      [lightsOut, `Lights out: ${esc(first.name)}`],
    ] as [number, string][]
  )
    .filter(([t]) => t > now)
    .map(([t, what]): [string, string] => [day(t), what]);

  const rows = `  <tr><td style="padding:24px 28px 4px;">
    <p style="font-size:18px;line-height:1.6;margin:0 0 18px;">${esc(intro)}</p>
    ${button(main, true)}
    <p style="font-size:14px;line-height:1.6;color:#9a9aa6;margin:0 0 20px;">It takes about three minutes. Picks close on <b style="color:#f2f2f5;">${closeDay}</b>.</p>
  </td></tr>
  <tr><td style="padding:0 28px 20px;">
    <div style="font-size:13px;color:#9a9aa6;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px;">What you're calling</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;line-height:1.45;">
      ${calls.map(([what, points]) => `<tr><td style="padding:9px 0;border-top:1px solid #2a2a33;">${esc(what)}</td><td align="right" style="padding:9px 0 9px 14px;border-top:1px solid #2a2a33;white-space:nowrap;vertical-align:top;font-weight:800;">${points}</td></tr>`).join('')}
    </table>
    <p style="font-size:14px;line-height:1.6;color:#9a9aa6;margin:8px 0 0;">For 2nd and 3rd, a driver who makes the top three in another place still earns you ${SEASON_NEARLY}.</p>
  </td></tr>
  <tr><td style="padding:0 28px 4px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${notes.map(([icon, title, body]) => `<tr><td width="40" style="vertical-align:top;font-size:22px;padding:0 0 16px;">${icon}</td><td style="padding:0 0 16px;"><div style="font-size:16px;font-weight:800;">${title}</div><div style="font-size:15px;line-height:1.55;color:#c9c9d1;">${body}</div></td></tr>`).join('')}
    </table>
  </td></tr>
  <tr><td style="padding:4px 28px 20px;">
    <div style="font-size:13px;color:#9a9aa6;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px;">Coming up</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;">
      ${dateRows(dates)}
    </table>
  </td></tr>
  <tr><td style="padding:0 28px 22px;">
    ${button(main, true)}
    <div style="font-size:15px;margin-top:4px;"><a href="${esc(rules)}" style="color:#ff6b60;font-weight:800;text-decoration:none;">📖 How it works: rules, points and questions →</a></div>
  </td></tr>`;
  const html = page({ subject, preheader, small: 'who wins', big: `${y}?`, stats: [[days, days === 1 ? 'day to pick' : 'days to pick'], [FIELDS.length + SEASON_CALLS.length, 'questions'], [SEASON_MAX, 'points to win']], rows });
  const text = [
    intro,
    '',
    `${main.label}: ${main.href}`,
    `It takes about three minutes. Picks close on ${closeDay} at ${closeTime}.`,
    '',
    "What you're calling:",
    ...calls.map(([what, points]) => `- ${what}: ${points}`),
    `For 2nd and 3rd, a driver who makes the top three in another place still earns you ${SEASON_NEARLY}.`,
    '',
    ...notes.map(([, title, body]) => `- ${title}: ${body}`),
    '',
    'Coming up:',
    ...dates.map(([d, what]) => `- ${d}: ${what.replace(/<[^>]+>/g, '')}`),
    '',
    `How it works: ${rules}`,
    '',
    footerText(),
  ].join('\n');
  return { subject, html, text };
}

interface PickTask {
  title: string;
  about: string;
  /** When it was sent, if it was. */
  at?: number;
  make: string;
  href: string;
}
/** The two things to send before the first weekend. */
export function pickTasks(season: SeasonStory, inbox: string, sent: Sent): PickTask[] {
  const first = season.events[0];
  const short = first.name.replace(' Grand Prix', '');
  const link = (path: string) => withInbox(`${SITE}/#/${season.year}${path}`, inbox);
  return [
    { title: '🔮 Season picks', about: `Who wins it all. Up to ${SEASON_MAX} points, and your only chance to make them.`, at: sent.season, make: 'Make your season picks', href: link('/season-picks') },
    { title: `🎯 ${short} picks`, about: 'The first race weekend: qualifying, the race and a few questions.', at: sent.weekend, make: `Make your ${short} picks`, href: link(`/${first.round}/picks`) },
  ];
}
const sentOn = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
export const taskBox = (t: PickTask) => `<div style="background:#1d1d24;border-radius:10px;padding:16px 18px 8px;margin-bottom:12px;">
      <div style="font-size:17px;font-weight:800;">${esc(t.title)}</div>
      <div style="font-size:14px;font-weight:800;margin-top:4px;color:${t.at == null ? '#ffd12e' : '#5fd38a'};">${t.at == null ? 'Not sent yet' : `✓ Sent on ${sentOn(t.at)}`}</div>
      <div style="font-size:15px;line-height:1.55;color:#c9c9d1;margin:4px 0 12px;">${esc(t.about)}</div>
      ${button({ label: t.at == null ? t.make : 'Change them', href: t.href }, t.at == null)}
    </div>`;

/** After testing: what each player has sent and what's missing, and how to read what testing showed. No lap times or results. */
export function afterTestingEmail(season: SeasonStory, now: number, { name, inbox, sent = {}, field }: Recipient): Mail {
  const y = season.year;
  const first = season.events[0];
  const short = first.name.replace(' Grand Prix', '');
  const closes = seasonPicksCloseAt(season)!;
  const lightsOut = Date.parse(first.sessions.find((s) => s.code === 'R')!.dateStart);
  const until = (t: number) => Math.floor(t / DAY) - Math.floor(now / DAY); // calendar days
  const left = until(closes);
  const inDays = `${left} ${left === 1 ? 'day' : 'days'}`;
  const closeDay = new Date(closes).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).replace(',', '');
  const closeTime = `${new Date(closes).toISOString().slice(11, 16)} UTC`;
  const link = (path: string) => withInbox(`${SITE}/#/${y}${path}`, inbox);
  const rules = link('/how-it-works');
  const tasks = pickTasks(season, inbox, sent);
  const missing = tasks.filter((t) => t.at == null);

  const [subject, status] = !missing.length
    ? ['✅ Your picks are in. Still sure after testing?', `Your season and ${short} picks are both in, so there's nothing you have to do. But if testing changed your mind, you have ${inDays} to change them.`]
    : missing.length === tasks.length
      ? [`⏱️ ${inDays} left to make your season picks`, `The cars have run, the excuses are ready, and your picks are still missing. You have ${inDays} to send them.`]
      : sent.season != null
        ? [`🎯 Season picks in. Now for ${short}`, `Your season picks are in. Your ${short} picks are still missing, and you have ${inDays} to send them.`]
        : [`⏱️ ${inDays} left to make your season picks`, `Your ${short} picks are in, but your season picks are still missing. You have ${inDays} to send them, and there's no second chance.`];
  const intro = `${name}, testing is done. ${status}`;
  const tips: [string, string, string][] = [
    ['⚡', "Don't trust the fastest lap", 'A light car on fresh tyres flatters anyone. Teams rarely say how much fuel they were carrying.'],
    ['📏', 'Look for long runs', 'Lap after lap at a steady pace says far more about a race than one quick one.'],
    ['🔧', 'Count the laps', "A car that kept running is a good sign. One that lived in the garage has problems to fix, and not much time."],
  ];
  const resend = 'New picks replace the old ones completely, so fill in every answer again if the page comes up empty.';
  const showField = field && field.of > 1 && field.sent > 0;

  const rows = `  <tr><td style="padding:24px 28px 4px;">
    <p style="font-size:18px;line-height:1.6;margin:0 0 18px;">${esc(intro)}</p>
    ${tasks.map(taskBox).join('\n    ')}
    <p style="font-size:14px;line-height:1.6;color:#9a9aa6;margin:4px 0 20px;">Both close on <b style="color:#f2f2f5;">${closeDay}</b> at ${closeTime}.${missing.length < tasks.length ? ` ${resend}` : ''}</p>
  </td></tr>
  <tr><td style="padding:0 28px 6px;">
    <div style="font-size:13px;color:#9a9aa6;text-transform:uppercase;letter-spacing:1px;margin-bottom:12px;">How to read testing</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${tips.map(([icon, title, body]) => `<tr><td width="40" style="vertical-align:top;font-size:22px;padding:0 0 16px;">${icon}</td><td style="padding:0 0 16px;"><div style="font-size:16px;font-weight:800;">${title}</div><div style="font-size:15px;line-height:1.55;color:#c9c9d1;">${body}</div></td></tr>`).join('')}
    </table>
    <div style="font-size:15px;margin:2px 0 18px;"><a href="${esc(rules)}" style="color:#ff6b60;font-weight:800;text-decoration:none;">📖 How it works: rules, points and questions →</a></div>
  </td></tr>`;
  const html = page({
    subject,
    preheader: status,
    small: 'testing is',
    big: 'done.',
    stats: [[left, left === 1 ? 'day to pick' : 'days to pick'], [until(lightsOut), 'days to race'], ...(showField ? [[`${field.sent}/${field.of}`, 'season picks in'] as [string, string]] : [])],
    rows,
  });
  const text = [
    intro,
    '',
    ...tasks.flatMap((t) => [`${t.title}: ${t.at == null ? 'not sent yet' : `sent on ${sentOn(t.at)}`}. ${t.about}`, `${t.at == null ? t.make : 'Change them'}: ${t.href}`, '']),
    `Both close on ${closeDay} at ${closeTime}.${missing.length < tasks.length ? ` ${resend}` : ''}`,
    ...(showField ? [`${field.sent} of ${field.of} players have sent their season picks.`] : []),
    '',
    'How to read testing:',
    ...tips.map(([, title, body]) => `- ${title}: ${body}`),
    '',
    `How it works: ${rules}`,
    '',
    footerText(),
  ].join('\n');
  return { subject, html, text };
}

/** Two days before picks close, only for players with something still to send. */
export function lastCallEmail(season: SeasonStory, now: number, { name, inbox, sent = {}, field }: Recipient): Mail {
  const y = season.year;
  const short = season.events[0].name.replace(' Grand Prix', '');
  const closes = seasonPicksCloseAt(season)!;
  const closeTime = `${new Date(closes).toISOString().slice(11, 16)} UTC`;
  const weekday = new Date(closes).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
  const left = Math.floor(closes / DAY) - Math.floor(now / DAY); // calendar days
  const when = left <= 0 ? 'today' : left === 1 ? 'tomorrow' : `on ${weekday}`;
  const tasks = pickTasks(season, inbox, sent);
  const missing = tasks.filter((t) => t.at == null);
  const done = tasks.filter((t) => t.at != null);
  const noSeason = sent.season == null;

  const subject = `🚨 Last call: ${noSeason ? 'season' : short} picks close ${when}`;
  const status = !noSeason
    ? `Your season picks are safely in, but your ${short} picks aren't. Skip them and you start the year watching the others score.`
    : sent.weekend != null
      ? `Your ${short} picks are safely in, but your season picks aren't. That's ${SEASON_MAX} points you can't win back later.`
      : `Picks close ${when} at ${closeTime} and yours aren't in. Season picks can't be made later, and that's ${SEASON_MAX} points gone.`;
  const intro = `${name}, this is it. ${status}`;
  const tip = "No idea? Guess. A wrong answer costs nothing, and a blank never scores.";
  const deadline = `Picks close ${when} at ${closeTime}. The picks page shows it in your own time.`;
  const safe = done.map((t) => `✓ ${t.title.replace(/^\S+ /, '')} sent on ${sentOn(t.at!)}`);
  const showField = field && field.of > 1 && field.sent > 0;

  const rows = `  <tr><td style="padding:24px 28px 14px;">
    <p style="font-size:18px;line-height:1.6;margin:0 0 18px;">${esc(intro)}</p>
    ${missing.map(taskBox).join('\n    ')}
    ${safe.map((l) => `<p style="font-size:15px;font-weight:800;color:#5fd38a;margin:4px 0 12px;">${esc(l)}</p>`).join('')}
    <p style="font-size:15px;line-height:1.6;color:#c9c9d1;margin:4px 0 12px;">🎲 ${esc(tip)}</p>
    <p style="font-size:14px;line-height:1.6;color:#9a9aa6;margin:0;">${esc(deadline)}</p>
  </td></tr>`;
  const html = page({
    subject,
    preheader: status,
    small: 'last',
    big: 'call.',
    stats: [[left <= 0 ? 'Today' : left, left <= 0 ? 'is the last day' : left === 1 ? 'day left' : 'days left'], ...(noSeason ? [[SEASON_MAX, 'points at stake'] as [number, string]] : []), ...(showField ? [[`${field.sent}/${field.of}`, 'season picks in'] as [string, string]] : [])],
    rows,
  });
  const text = [
    intro,
    '',
    ...missing.flatMap((t) => [`${t.title}: not sent yet. ${t.about}`, `${t.make}: ${t.href}`, '']),
    ...safe,
    tip,
    deadline,
    ...(showField ? [`${field.sent} of ${field.of} players have sent their season picks.`] : []),
    '',
    `How it works: ${withInbox(`${SITE}/#/${y}/how-it-works`, inbox)}`,
    '',
    footerText(),
  ].join('\n');
  return { subject, html, text };
}

/** Who has sent picks for this season and its first weekend while they were open, by address. */
export function sentSoFar(received: Received[], season: SeasonStory): Map<string, Sent> {
  const closes = seasonPicksCloseAt(season) ?? 0;
  const first = `${season.year}/${season.events[0]?.round}`;
  const out = new Map<string, Sent>();
  for (const r of received) {
    if (r.receivedAt >= closes) continue;
    const kind = 'entry' in r ? (r.entry.w === first ? 'weekend' : null) : r.seasonEntry.y === season.year && cleanSeasonPicks(r.seasonEntry.p, season.year) ? 'season' : null;
    if (!kind) continue;
    const s = out.get(r.from) ?? {};
    out.set(r.from, { ...s, [kind]: Math.max(s[kind] ?? 0, r.receivedAt) });
  }
  return out;
}

/** Every email that goes to all the players, by "name/year". */
export const GAME_EMAILS: Record<string, GameEmail> = {
  // stops being sent once the last call is due
  'season-picks/2027': { previewAt: SEASON_PICKS_OPEN[2027], from: SEASON_PICKS_OPEN[2027], until: '2027-03-10T00:00:00Z', build: seasonPicksOpenEmail },
  // the Monday after testing (24 to 27 February)
  'after-testing/2027': {
    previewAt: '2027-03-01T08:00:00Z',
    from: '2027-03-01T08:00:00Z',
    until: '2027-03-10T00:00:00Z',
    build: afterTestingEmail,
    note: (players) => {
      const missing = players.filter((p) => p.sent.season == null).map((p) => p.name);
      const done = players.length - missing.length;
      return `${!missing.length ? 'Everyone has sent their season picks.' : `${done} of ${players.length} ${players.length === 1 ? 'player has' : 'players have'} sent season picks. Still missing: ${missing.join(', ')}.`} Each email shows what that player has sent. This one is for someone who hasn't sent anything.`;
    },
  },
  // from midnight, because the scheduled runs can be hours apart
  'last-call/2027': {
    previewAt: '2027-03-10T00:00:00Z',
    from: '2027-03-10T00:00:00Z',
    until: '2027-03-12T15:00:00Z',
    build: lastCallEmail,
    needs: (sent) => sent.season == null || sent.weekend == null,
    note: (players) => {
      const names = (what: keyof Sent) => players.filter((p) => p.sent[what] == null).map((p) => p.name).join(', ');
      const [season, weekend] = [names('season'), names('weekend')];
      return [season && `Season picks missing: ${season}.`, weekend && `First weekend missing: ${weekend}.`, "Anyone who has sent both won't get this. Each email asks only for what's missing. This one is for someone who hasn't sent anything."].filter(Boolean).join(' ');
    },
  },
};

// -- sending -----------------------------------------------------------------------------

/** A bar above an email's first row, for the owner's copies. */
export function withBar(mail: Mail, bar: string): string {
  const marker = 'color:#f2f2f5;">\n';
  if (!mail.html.includes(marker)) throw new Error('the bar has nowhere to go');
  return mail.html.replace(marker, () => `${marker}  <tr><td style="background:#ffd12e;color:#15151e;padding:16px 28px;font-size:15px;line-height:1.5;">${bar}</td></tr>\n`);
}
/** A button for that bar. */
export const barButton = (label: string, href: string) => `<a href="${esc(href)}" style="display:inline-block;margin-top:10px;padding:10px 16px;border-radius:8px;background:#15151e;color:#ffffff;font-weight:800;text-decoration:none;">${esc(label)}</a>`;
/** A ready-to-create GitHub issue: how the owner approves things (see deploy.yml). */
export const issueUrl = (title: string, body: string) => `https://github.com/${REPO}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;

/** Each recipient's own copy. Returns how many went out. */
export async function deliver(mail: Mail, to: string[], box: ReturnType<typeof mailer>): Promise<number> {
  let ok = 0;
  for (const recipient of to) {
    try {
      await box.transport.sendMail({ from: { name: host() ? `${host()} · F1 Predictions` : 'F1 Predictions', address: box.user }, to: recipient, subject: mail.subject, html: mail.html, text: mail.text, headers: { 'List-Unsubscribe': `<mailto:${box.user}?subject=stop>` } });
      ok++;
    } catch {
      // the caller reports the count; the error itself can name the address, and logs are public
    }
  }
  return ok;
}

/** The owner's copy: the same email under a bar saying who it would go to, with the approve button. */
export function ownerPreview(id: string, mail: Mail, friends: number, now: number, note = ''): Mail {
  const approve = issueUrl(`SEND: ${id}`, 'Press "Create" to send this email to everyone in the championship. It can only be sent once.');
  const early = now < Date.parse(GAME_EMAILS[id].from);
  const ready = friends > 0 && !early;
  const status = early
    ? `This is how it will look on ${day(GAME_EMAILS[id].from)}. You'll get it again that day, with a button to send it.`
    : friends
      ? `It goes to ${friends === 1 ? '1 player' : `${friends} players`} as soon as you approve it, each with their own nickname.`
      : "Nobody has joined yet, so there's no one to send it to.";
  const bar = `<b>Preview, only for you.</b> ${status}${note ? `<br>${esc(note)}` : ''}${ready ? `<br>${barButton('✅ Send it to everyone', approve)}` : ''}`;
  return {
    subject: `[Preview] ${mail.subject}`,
    html: withBar(mail, bar),
    text: `PREVIEW, only for you. ${status}${note ? `\n${note}` : ''}${ready ? `\nSend it to everyone: ${approve}` : ''}\n\n${mail.text}`,
  };
}

export interface GameEmailRun {
  out: string;
  /** "send name/2027" or "preview name/2027"; empty on ordinary runs. */
  request?: string;
  now?: number;
  /** For tests. */
  post?: ReturnType<typeof mailer>;
  /** The players who get emails. */
  friends: Friend[];
  /** Picks received so far. */
  received?: Received[];
}

/** Send what was asked for, or the owner's preview of whatever is due. Returns a line to report (never an address). */
export async function runGameEmails({ out, request = '', now = Date.now(), post, friends, received = [] }: GameEmailRun): Promise<string[]> {
  const asked = request.trim().match(/^(send|preview) ([a-z-]+\/\d{4})$/);
  if (request.trim() && !asked) return ['Nothing was sent: the request was not understood.'];
  const report: string[] = [];
  for (const [id, def] of Object.entries(GAME_EMAILS)) {
    const mode = asked ? (asked[2] === id ? asked[1] : null) : now >= Date.parse(def.previewAt) && now < Date.parse(def.until) && !(await wasSent(out, `game/${id}`)) && !(await wasSent(out, `game-preview/${id}`)) ? 'preview' : null;
    if (!mode) continue;
    if (mode === 'send' && (await wasSent(out, `game/${id}`))) {
      report.push(`Nothing was sent: ${id} already went out.`);
      continue;
    }
    if (mode === 'send' && !friends.length) {
      report.push(`Nothing was sent: nobody has joined yet.`);
      continue;
    }
    if (mode === 'send' && (now < Date.parse(def.from) || now >= Date.parse(def.until))) {
      report.push(now < Date.parse(def.from) ? `Nothing was sent: ${id} can go out from ${day(def.from)}. Approve it again then.` : `Nothing was sent: it's too late for ${id}.`);
      continue;
    }
    let season: SeasonStory;
    try {
      season = JSON.parse(await readFile(join(out, id.split('/')[1], 'season.json'), 'utf8'));
    } catch {
      if (asked) report.push(`Nothing was sent: there's no ${id.split('/')[1]} calendar yet.`);
      continue;
    }
    const box = post ?? mailer();
    const sent = sentSoFar(received, season);
    const field = { sent: friends.filter((f) => sent.get(f.address)?.season != null).length, of: friends.length };
    const needed = friends.filter((f) => def.needs?.(sent.get(f.address) ?? {}) ?? true);
    if (friends.length && !needed.length) {
      if (asked) report.push(`Nothing was sent: everyone has already done what ${id} asks for.`);
      continue;
    }
    if (mode === 'preview') {
      // seen before its day, it shows what that day's will say
      const mail = def.build(season, Math.max(now, Date.parse(def.from)), { name: host() || 'Martín', inbox: box.user, field });
      const ok = await deliver(ownerPreview(id, mail, needed.length, now, def.note?.(friends.map((f) => ({ name: f.name, sent: sent.get(f.address) ?? {} })))), box.to, box);
      if (ok && !asked) await markSent(out, `game-preview/${id}`); // one asked for by hand doesn't replace the scheduled one
      report.push(ok ? `Preview of ${id} sent to the owner.` : `The preview of ${id} couldn't be sent.`);
    } else {
      let ok = 0;
      for (const f of needed) ok += await deliver(def.build(season, now, { name: f.name, inbox: box.user, sent: sent.get(f.address), field }), [f.address], box);
      if (ok) await markSent(out, `game/${id}`);
      report.push(`${id} sent to ${ok} of ${needed.length} players${needed.length < friends.length ? ' (the rest had nothing left to do)' : ''}.`);
    }
  }
  if (asked && !report.length) report.push(`Nothing was sent: there's no email called ${asked[2]}.`);
  return report;
}

if (process.argv[1]?.endsWith('game-email.ts')) {
  const [out = 'public/data', date = '2027-01-07'] = process.argv.slice(2);
  const at = process.argv.indexOf('--preview');
  const dir = at > 0 ? process.argv[at + 1] ?? '.email-preview' : '.email-preview';
  const season = JSON.parse(await readFile(join(out, '2027', 'season.json'), 'utf8')) as SeasonStory;
  const id = process.argv.includes('--email') ? process.argv[process.argv.indexOf('--email') + 1] : '';
  const mail = (id ? GAME_EMAILS[id].build : welcomeEmail)(season, Date.parse(`${date}T12:00:00Z`), { name: 'Martín', inbox: 'game@example.test' });
  const file = `${id ? id.split('/')[0] : 'welcome'}-${date}`;
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${file}.html`), mail.html);
  await writeFile(join(dir, `${file}.txt`), `Subject: ${mail.subject}\n\n${mail.text}`);
  console.log(`Subject: ${mail.subject}\nWrote ${dir}/${file}.html`);
}
