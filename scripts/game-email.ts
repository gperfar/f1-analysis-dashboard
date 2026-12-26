/**
 * Emails to the friends playing the predictions championship, starting with
 * "Welcome to the 2027 season".
 *
 * Nothing reaches the friends (secret GAME_TO, comma separated) by itself:
 * when an email is due, only a preview goes to the owner (EMAIL_TO). Its
 * button opens a "SEND: welcome/2027" issue on GitHub, which only the
 * repository owner can use to approve it (see deploy.yml); that run sends it.
 * GAME_HOST is the name friends know the owner by, so they can tell who invited them.
 * Everyone gets their own copy, and addresses are never logged.
 *
 * See it without sending:
 *   npx tsx scripts/game-email.ts public/data welcome/2027 --preview .email-preview
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SeasonStory } from '../src/lib/story';
import { picksCloseAt } from '../src/lib/championship';
import { mailer, markSent, wasSent } from './email';

const SITE = process.env.SITE_URL ?? 'https://gperfar.github.io/f1-analysis-dashboard';
const REPO = process.env.GITHUB_REPOSITORY ?? 'gperfar/f1-analysis-dashboard';
const ACCENT = '#e10600';
const DAY = 24 * 3600_000;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const day = (t: number | string, weekday = true) => new Date(t).toLocaleDateString('en-GB', { ...(weekday ? { weekday: 'short' as const } : {}), day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '');

/** Who's inviting: a name friends recognise (kept out of the public code). */
const host = () => (process.env.GAME_HOST ?? '').replace(/[\r\n<>"]/g, '').trim().slice(0, 40);

interface Mail {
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

/** Every game email, by "name/year". */
export const GAME_EMAILS: Record<string, GameEmail> = {
  'welcome/2027': { previewAt: '2027-01-05T08:00:00Z', until: '2027-02-15T00:00:00Z', sendOn: '2027-01-07', build: welcomeEmail },
};

/** Dates the calendar data doesn't have. */
const LAUNCH = '2027-02-18';
const SEASON_PICKS_OPEN = '2027-02-19';
const TESTING = '2027-02-24';

export function welcomeEmail(season: SeasonStory, now: number): Mail {
  const y = season.year;
  const opener = season.events[0];
  const race = opener.sessions.find((s) => s.code === 'R')!;
  const closes = picksCloseAt(opener)!;
  const days = Math.floor(Date.parse(race.dateStart) / DAY) - Math.floor(now / DAY); // calendar days
  const sprints = season.events.filter((e) => e.sessions.some((s) => s.code === 'S')).length;
  const short = opener.name.replace(' Grand Prix', '');
  const subject = `🏁 ${y} is coming: you're on the grid`;

  const invited = host() ? `${host()} has invited you` : "You've been invited";
  const next = `There's nothing to sign up for. We'll email you on ${new Date(SEASON_PICKS_OPEN).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })} when the season picks open, and you'll choose your nickname with your first picks.`;
  const how: [string, string, string][] = [
    ['🎯', 'Pick before each weekend', 'The top three in qualifying and the race, plus a few questions, like who makes the fastest pit stop. It takes about two minutes.'],
    ['✉️', 'Send them by email', 'No app, no account. Change your mind as often as you like until the weekend’s first qualifying.'],
    ['🏆', 'Climb the table', `10 points for an exact place, 5 for the right driver in the wrong place, and 3 to 10 for each question. ${season.events.length} weekends, one champion.`],
    ['🔮', 'Call the whole season', 'New this year: pick the champions before the first race, and find out in December who saw it coming.'],
  ];
  const dates: [string, string][] = [
    [day(LAUNCH), 'F1 season launch in Milan'],
    [day(SEASON_PICKS_OPEN), '<b>Your season picks open</b>'],
    [day(TESTING), 'Testing starts in Bahrain'],
    [day(closes), `<b>Picks close</b> as ${esc(short)}'s first qualifying starts`],
    [day(race.dateStart), `Lights out: ${esc(opener.name)}`],
  ];
  const wrapped = `${SITE}/#/${y - 1}/wrapped`;
  const calendar = `${SITE}/#/${y}`;
  const rules = `${SITE}/#/${y}/how-it-works`;

  const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#0d0d10;">
<div style="display:none;max-height:0;overflow:hidden;">${days} days to lights out. A predictions championship between friends, and you're in it.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0d0d10;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#16161b;border-radius:14px;overflow:hidden;font-family:'Titillium Web',Segoe UI,Helvetica,Arial,sans-serif;color:#f2f2f5;">
  <tr><td style="background:${ACCENT};background-image:linear-gradient(170deg,${ACCENT} 0%,#8a0300 100%);padding:28px 28px 30px;color:#ffffff;">
    <div style="font-size:13px;font-weight:800;letter-spacing:2px;">PREDICTIONS CHAMPIONSHIP</div>
    <div style="font-size:32px;line-height:1;font-weight:700;font-style:italic;margin-top:26px;">welcome to</div>
    <div style="font-size:84px;line-height:.95;font-weight:900;letter-spacing:-2px;">${y}</div>
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:26px;"><tr>
      ${([[days, 'days to go'], [season.events.length, 'weekends'], [sprints, 'sprints']] as [number, string][]).map(([v, l]) => `<td style="padding-right:26px;color:#ffffff;"><div style="font-size:28px;font-weight:900;line-height:1;">${v}</div><div style="font-size:13px;">${l}</div></td>`).join('')}
    </tr></table>
  </td></tr>
  <tr><td style="padding:24px 28px 4px;">
    <p style="font-size:18px;line-height:1.6;margin:0 0 18px;">${esc(invited)} to a season-long F1 predictions championship between friends. You don't need to be an expert. You just need to be more right than the others.</p>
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
      <div style="font-size:17px;font-weight:800;">✅ You're already in</div>
      <div style="font-size:15px;line-height:1.55;color:#c9c9d1;margin-top:4px;">${esc(next)}</div>
      <div style="font-size:15px;margin-top:10px;"><a href="${esc(rules)}" style="color:#ff6b60;font-weight:800;text-decoration:none;">📖 How it works: rules, points and questions →</a></div>
    </div>
    <p style="font-size:15px;line-height:1.6;margin:0 0 14px;">Need to warm up first?</p>
    <a href="${esc(wrapped)}" style="display:inline-block;margin:0 8px 10px 0;padding:14px 22px;border-radius:8px;font-weight:800;font-size:16px;text-decoration:none;background:${ACCENT};color:#ffffff;">🎁 Relive ${y - 1} in two minutes</a>
    <a href="${esc(calendar)}" style="display:inline-block;margin:0 8px 10px 0;padding:13px 18px;border-radius:8px;font-weight:700;font-size:15px;text-decoration:none;background:#24242b;color:#f2f2f5;border:1px solid #3a3a44;">📅 See the ${y} calendar</a>
    <p style="font-size:13px;line-height:1.6;color:#9a9aa6;margin:6px 0 0;">The first button is full of ${y - 1} results. This email has none.</p>
  </td></tr>
  <tr><td style="padding:18px 28px 24px;border-top:1px solid #24242b;font-size:12px;line-height:1.6;color:#7c7c88;">
    You're getting this because ${esc(host() || 'a friend')} added you to the championship. Not for you? Reply "stop" and you won't get any more.
  </td></tr>
</table>
</td></tr></table>
</body></html>`;

  const plain = (s: string) => s.replace(/<[^>]+>/g, '');
  const text = [
    `Welcome to ${y}! ${days} days to lights out.`,
    '',
    `${invited} to a season-long F1 predictions championship between friends.`,
    '',
    ...how.map(([, title, body]) => `- ${title}: ${body}`),
    '',
    'Save the dates:',
    ...dates.map(([d, what]) => `- ${d}: ${plain(what)}`),
    '',
    `You're already in. ${next}`,
    `How it works: ${rules}`,
    '',
    `Relive ${y - 1} (full of results): ${wrapped}`,
    `See the ${y} calendar: ${calendar}`,
    '',
    `You're getting this because ${host() || 'a friend'} added you to the championship. Reply "stop" and you won't get any more.`,
  ].join('\n');
  return { subject, html, text };
}

// -- sending -----------------------------------------------------------------------------

/** The friends' addresses, without blanks or repeats. */
export function gamePlayers(list = process.env.GAME_TO ?? ''): string[] {
  const seen = new Map<string, string>();
  for (const a of list.split(/[,;\n]/).map((x) => x.trim())) if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a)) seen.set(a.toLowerCase(), a);
  return [...seen.values()];
}

/** The owner's copy: the same email under a bar saying who it would go to, with the approve button. */
export function ownerPreview(id: string, mail: Mail, friends: number): Mail {
  const approve = `https://github.com/${REPO}/issues/new?title=${encodeURIComponent(`SEND: ${id}`)}&body=${encodeURIComponent('Press "Create" to send this email to everyone in the championship. It can only be sent once.')}`;
  const on = day(GAME_EMAILS[id].sendOn);
  const status = friends
    ? `It goes to ${friends} friend${friends === 1 ? '' : 's'} as soon as you approve it. Planned for ${on}.`
    : "Your friends list is empty: set the GAME_TO secret on GitHub, then ask for a new preview.";
  const bar = `<tr><td style="background:#ffd12e;color:#15151e;padding:16px 28px;font-size:15px;line-height:1.5;"><b>Preview, only for you.</b> ${status}${friends ? `<br><a href="${esc(approve)}" style="display:inline-block;margin-top:10px;padding:10px 16px;border-radius:8px;background:#15151e;color:#ffffff;font-weight:800;text-decoration:none;">✅ Send it to my friends</a>` : ''}</td></tr>`;
  const marker = 'color:#f2f2f5;">\n';
  if (!mail.html.includes(marker)) throw new Error('preview bar has nowhere to go');
  return {
    subject: `[Preview] ${mail.subject}`,
    html: mail.html.replace(marker, () => `${marker}  ${bar}\n`),
    text: `PREVIEW, only for you. ${status}${friends ? `\nSend it to my friends: ${approve}` : ''}\n\n${mail.text}`,
  };
}

export interface GameEmailRun {
  out: string;
  /** "send welcome/2027" or "preview welcome/2027"; empty on ordinary runs. */
  request?: string;
  now?: number;
  /** For tests. */
  post?: ReturnType<typeof mailer>;
  friends?: string[];
}

/** Send what was asked for, or the owner's preview of whatever is due. Returns a line to report (never an address). */
export async function runGameEmails({ out, request = '', now = Date.now(), post, friends = gamePlayers() }: GameEmailRun): Promise<string[]> {
  const asked = request.trim().match(/^(send|preview) ([a-z-]+\/\d{4})$/);
  if (request.trim() && !asked) return ['Nothing was sent: the request was not understood.'];
  const report: string[] = [];
  const deliver = async (mail: Mail, to: string[], box: ReturnType<typeof mailer>) => {
    let ok = 0;
    for (const recipient of to) {
      try {
        await box.transport.sendMail({ from: { name: host() ? `${host()} · F1 Predictions` : 'F1 Predictions', address: box.user }, to: recipient, subject: mail.subject, html: mail.html, text: mail.text, headers: { 'List-Unsubscribe': `<mailto:${box.user}?subject=stop>` } });
        ok++;
      } catch {
        // counted below; the error itself can name the address, and logs are public
      }
    }
    return ok;
  };
  for (const [id, def] of Object.entries(GAME_EMAILS)) {
    const mode = asked ? (asked[2] === id ? asked[1] : null) : now >= Date.parse(def.previewAt) && now < Date.parse(def.until) && !(await wasSent(out, `game/${id}`)) && !(await wasSent(out, `game-preview/${id}`)) ? 'preview' : null;
    if (!mode) continue;
    if (mode === 'send' && (await wasSent(out, `game/${id}`))) {
      report.push(`Nothing was sent: ${id} already went out.`);
      continue;
    }
    if (mode === 'send' && !friends.length) {
      report.push(`Nothing was sent: the friends list (GAME_TO) is empty.`);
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
  const [out = 'public/data', id = 'welcome/2027'] = process.argv.slice(2);
  const at = process.argv.indexOf('--preview');
  const dir = at > 0 ? process.argv[at + 1] ?? '.email-preview' : '.email-preview';
  const season = JSON.parse(await readFile(join(out, id.split('/')[1], 'season.json'), 'utf8')) as SeasonStory;
  const mail = GAME_EMAILS[id].build(season, Date.parse(`${GAME_EMAILS[id].sendOn}T12:00:00Z`));
  const name = id.replace('/', '-');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${name}.html`), mail.html);
  await writeFile(join(dir, `${name}-owner.html`), ownerPreview(id, mail, 4).html);
  await writeFile(join(dir, `${name}.txt`), `Subject: ${mail.subject}\n\n${mail.text}`);
  console.log(`Subject: ${mail.subject}\nWrote ${dir}/${name}.html`);
}
