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
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SeasonStory } from '../src/lib/story';
import { arePicksOpen, picksCloseAt, picksOpenAt, seasonPicksCloseAt } from '../src/lib/championship';
import { withInbox } from '../src/lib/game';
import { SEASON_PICKS_OPEN } from '../src/lib/seasonPicks';
import { mailer, markSent, wasSent } from './email';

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
interface GameEmail {
  /** When the owner's preview goes out by itself (and until when it's still worth sending). */
  previewAt: string;
  until: string;
  /** The day it's meant for, shown in the preview. */
  sendOn: string;
  build: (season: SeasonStory, now: number) => Mail;
}

/** Every email that goes to all the players, by "name/year". */
export const GAME_EMAILS: Record<string, GameEmail> = {};

/** Dates the calendar data doesn't have. */
const LAUNCH = '2027-02-18';
const TESTING = '2027-02-24';

/** The first weekend someone who joins now can still pick, or null once there's none left. */
export const nextToPick = (season: SeasonStory, now: number) => season.events.find((e) => (picksCloseAt(e) ?? 0) > now) ?? null;

export interface Welcome {
  /** Their nickname. */
  name: string;
  /** The picks inbox, carried by the links so the site knows where to send picks. */
  inbox: string;
}

/** The email someone gets when they're added: what the championship is, and what to do next at this point of the season. */
export function welcomeEmail(season: SeasonStory, now: number, { name, inbox }: Welcome): Mail {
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
  const button = (b: { label: string; href: string }, main: boolean) => `<a href="${esc(b.href)}" style="display:inline-block;margin:0 8px 10px 0;padding:14px 20px;border-radius:8px;font-weight:800;font-size:16px;text-decoration:none;${main ? `background:${ACCENT};color:#ffffff;` : 'background:#24242b;color:#f2f2f5;border:1px solid #3a3a44;'}">${esc(b.label)}</a>`;

  const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#0d0d10;">
<div style="display:none;max-height:0;overflow:hidden;">${esc(next)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0d0d10;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#16161b;border-radius:14px;overflow:hidden;font-family:'Titillium Web',Segoe UI,Helvetica,Arial,sans-serif;color:#f2f2f5;">
  <tr><td style="background:${ACCENT};background-image:linear-gradient(170deg,${ACCENT} 0%,#8a0300 100%);padding:28px 28px 30px;color:#ffffff;">
    <div style="font-size:13px;font-weight:800;letter-spacing:2px;">PREDICTIONS CHAMPIONSHIP</div>
    <div style="font-size:32px;line-height:1;font-weight:700;font-style:italic;margin-top:26px;">welcome to</div>
    <div style="font-size:84px;line-height:.95;font-weight:900;letter-spacing:-2px;">${y}</div>
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:26px;"><tr>
      ${([[days, days === 1 ? 'day to go' : 'days to go'], [left.length, `${left.length === 1 ? 'weekend' : 'weekends'}${started ? ' left' : ''}`], ...(sprints ? [[sprints, sprints === 1 ? 'sprint' : 'sprints']] : [])] as [number, string][]).map(([v, l]) => `<td style="padding-right:26px;color:#ffffff;"><div style="font-size:28px;font-weight:900;line-height:1;">${v}</div><div style="font-size:13px;">${l}</div></td>`).join('')}
    </tr></table>
  </td></tr>
  <tr><td style="padding:24px 28px 4px;">
    <p style="font-size:18px;line-height:1.6;margin:0 0 18px;">${esc(intro)}</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${how.map(([icon, title, body]) => `<tr><td width="40" style="vertical-align:top;font-size:22px;padding:0 0 16px;">${icon}</td><td style="padding:0 0 16px;"><div style="font-size:16px;font-weight:800;">${title}</div><div style="font-size:15px;line-height:1.55;color:#c9c9d1;">${body}</div></td></tr>`).join('')}
    </table>
  </td></tr>
  <tr><td style="padding:4px 28px 20px;">
    <div style="font-size:13px;color:#9a9aa6;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px;">Save the dates</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;">
      ${dates.map(([d, what]) => `<tr><td width="96" style="padding:9px 0;border-top:1px solid #2a2a33;color:#9a9aa6;white-space:nowrap;vertical-align:top;">${d}</td><td style="padding:9px 0;border-top:1px solid #2a2a33;">${what}</td></tr>`).join('')}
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
  </td></tr>
  <tr><td style="padding:18px 28px 24px;border-top:1px solid #24242b;font-size:12px;line-height:1.6;color:#7c7c88;">
    You're getting this because ${esc(host() || 'a friend')} added you to the championship. Not for you? Reply "stop" and you won't get any more.
  </td></tr>
</table>
</td></tr></table>
</body></html>`;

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
    `You're getting this because ${host() || 'a friend'} added you to the championship. Reply "stop" and you won't get any more.`,
  ].join('\n');
  return { subject, html, text };
}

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
export function ownerPreview(id: string, mail: Mail, friends: number): Mail {
  const approve = issueUrl(`SEND: ${id}`, 'Press "Create" to send this email to everyone in the championship. It can only be sent once.');
  const on = day(GAME_EMAILS[id].sendOn);
  const status = friends
    ? `It goes to ${friends} friend${friends === 1 ? '' : 's'} as soon as you approve it. Planned for ${on}.`
    : "Nobody has joined yet, so there's no one to send it to.";
  const bar = `<b>Preview, only for you.</b> ${status}${friends ? `<br>${barButton('✅ Send it to my friends', approve)}` : ''}`;
  return {
    subject: `[Preview] ${mail.subject}`,
    html: withBar(mail, bar),
    text: `PREVIEW, only for you. ${status}${friends ? `\nSend it to my friends: ${approve}` : ''}\n\n${mail.text}`,
  };
}

export interface GameEmailRun {
  out: string;
  /** "send name/2027" or "preview name/2027"; empty on ordinary runs. */
  request?: string;
  now?: number;
  /** For tests. */
  post?: ReturnType<typeof mailer>;
  /** Players' addresses. */
  friends: string[];
}

/** Send what was asked for, or the owner's preview of whatever is due. Returns a line to report (never an address). */
export async function runGameEmails({ out, request = '', now = Date.now(), post, friends }: GameEmailRun): Promise<string[]> {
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
    let season: SeasonStory;
    try {
      season = JSON.parse(await readFile(join(out, id.split('/')[1], 'season.json'), 'utf8'));
    } catch {
      if (asked) report.push(`Nothing was sent: there's no ${id.split('/')[1]} calendar yet.`);
      continue;
    }
    const box = post ?? mailer();
    const mail = def.build(season, now);
    if (mode === 'preview') {
      const ok = await deliver(ownerPreview(id, mail, friends.length), box.to, box);
      if (ok && !asked) await markSent(out, `game-preview/${id}`); // one asked for by hand doesn't replace the scheduled one
      report.push(ok ? `Preview of ${id} sent to the owner.` : `The preview of ${id} couldn't be sent.`);
    } else {
      const ok = await deliver(mail, friends, box);
      if (ok) await markSent(out, `game/${id}`);
      report.push(`${id} sent to ${ok} of ${friends.length} friends.`);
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
  const mail = welcomeEmail(season, Date.parse(`${date}T12:00:00Z`), { name: 'Martín', inbox: 'game@example.test' });
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `welcome-${date}.html`), mail.html);
  await writeFile(join(dir, `welcome-${date}.txt`), `Subject: ${mail.subject}\n\n${mail.text}`);
  console.log(`Subject: ${mail.subject}\nWrote ${dir}/welcome-${date}.html`);
}
