/**
 * "Your 2026 Wrapped is ready 🎁": one email the Monday after the season's
 * final race, sent by the data build (build-data.ts) on its first run from
 * Monday 08:00 UTC. Spoiler-free: only counts that give nothing away (races,
 * laps, overtakes), and the Wrapped page itself asks before showing anything if
 * the finale is still hidden.
 *
 * Preview without sending:
 *   npx tsx scripts/wrapped-email.ts public/data 2025 --preview .email-preview
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SeasonEvent, SeasonStory } from '../src/lib/story';
import type { WrappedData } from '../src/lib/wrapped';
import { emailConfigured, mailer, markSent, wasSent } from './email';

const SITE = process.env.SITE_URL ?? 'https://gperfar.github.io/f1-analysis-dashboard';
const ACCENT = '#e10600';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmt = (n: number) => n.toLocaleString('en-GB');

/** Send from this long after midnight UTC on the Monday after the finale. */
const SEND_HOUR_UTC = 8;
/** Don't send for a season whose Monday is longer ago than this (back-filled history). */
const SEND_WINDOW_MS = 4 * 24 * 3600_000;

/** The season's final race weekend (the last event with a race). */
export function finale(season: SeasonStory): { event: SeasonEvent; raceEnd: string } | null {
  for (let i = season.events.length - 1; i >= 0; i--) {
    const race = season.events[i].sessions.find((s) => s.code === 'R');
    if (race) return { event: season.events[i], raceEnd: race.dateEnd };
  }
  return null;
}

/** 08:00 UTC on the Monday after the race (or a week later if the race was on a Monday). */
export function sendTime(raceEnd: string): number {
  const d = new Date(raceEnd);
  const day = d.getUTCDay(); // 0 Sunday … 6 Saturday
  const ahead = ((8 - day) % 7) || 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + ahead, SEND_HOUR_UTC);
}

export function wrappedEmail(data: WrappedData, finaleEvent: SeasonEvent) {
  const y = data.year;
  const open = `${SITE}/#/${y}/wrapped`;
  const reveal = `${SITE}/#/${y}/${finaleEvent.round}/R/reveal`;
  const short = finaleEvent.name.replace(' Grand Prix', ' GP');
  const n = data.numbers;
  const subject = `🎁 Your ${y} F1 Wrapped is ready`;
  const stats: [string, string][] = [
    [fmt(n.races), 'races'],
    [fmt(n.laps), 'laps'],
    [fmt(n.overtakes), 'overtakes'],
  ];
  const cards = ['The champion and how the title was won', 'The title fight, lead change by lead change', 'Drive of the year and the best races to rewatch', 'Every team-mate battle, the pit lane and the naughty list', 'Your driver’s season on a card of its own'];

  const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#0d0d10;">
<div style="display:none;max-height:0;overflow:hidden;">${n.races} races, ${fmt(n.laps)} laps, one title. Swipe through the ${y} season. No spoilers in this email.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0d0d10;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#16161b;border-radius:14px;overflow:hidden;font-family:'Titillium Web',Segoe UI,Helvetica,Arial,sans-serif;color:#f2f2f5;">
  <tr><td style="background:${ACCENT};background-image:linear-gradient(170deg,${ACCENT} 0%,#8a0300 100%);padding:28px 28px 30px;">
    <div style="font-size:13px;font-weight:800;letter-spacing:2px;color:#ffffff;opacity:.85;">F1 ANALYSIS</div>
    <div style="font-size:84px;line-height:.95;font-weight:900;letter-spacing:-2px;margin-top:26px;color:#ffffff;">${y}</div>
    <div style="font-size:44px;line-height:1;font-weight:700;font-style:italic;color:#ffffff;">wrapped</div>
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:26px;"><tr>
      ${stats.map(([v, l]) => `<td style="padding-right:26px;color:#ffffff;"><div style="font-size:28px;font-weight:900;line-height:1;">${v}</div><div style="font-size:13px;opacity:.8;">${l}</div></td>`).join('')}
    </tr></table>
  </td></tr>
  <tr><td style="padding:24px 28px 8px;">
    <p style="font-size:18px;line-height:1.6;margin:0 0 12px;">The season's done. Here it is in a dozen cards to swipe through:</p>
    <ul style="margin:0 0 20px;padding-left:20px;font-size:15px;line-height:1.75;color:#c9c9d1;">${cards.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
    <a href="${esc(open)}" style="display:inline-block;margin:0 8px 10px 0;padding:14px 22px;border-radius:8px;font-weight:800;font-size:17px;text-decoration:none;background:${ACCENT};color:#ffffff;">🎁 Open my ${y} Wrapped</a>
    <a href="${esc(reveal)}" style="display:inline-block;margin:0 8px 10px 0;padding:13px 18px;border-radius:8px;font-weight:700;font-size:15px;text-decoration:none;background:#24242b;color:#f2f2f5;border:1px solid #3a3a44;">🙈 Reveal the ${esc(short)} first</a>
    <p style="font-size:13px;line-height:1.6;color:#9a9aa6;margin:6px 0 0;">Haven't watched the ${esc(short)} yet? Wrapped is full of results, so it checks first and lets you reveal the finale before anything shows.</p>
  </td></tr>
  <tr><td style="padding:18px 28px 24px;border-top:1px solid #24242b;margin-top:12px;font-size:12px;line-height:1.6;color:#7c7c88;">
    No results in this email.<br>
    You're getting this because you're on the F1 Analysis list. Reply "stop" to come off it.
  </td></tr>
</table>
</td></tr></table>
</body></html>`;

  const text = [
    `Your ${y} F1 Wrapped is ready: ${n.races} races, ${fmt(n.laps)} laps, ${fmt(n.overtakes)} overtakes.`,
    '',
    'Swipe through the season:',
    ...cards.map((c) => `- ${c}`),
    '',
    `Open my ${y} Wrapped: ${open}`,
    `Haven't seen the ${short} yet? Reveal it first: ${reveal}`,
    '',
    'No results in this email.',
  ].join('\n');
  return { subject, html, text };
}

async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T;
  } catch {
    return null;
  }
}

/**
 * Send the Wrapped email if it's due: the season is complete, it's past
 * 08:00 UTC on the Monday after the finale (and not long past), and it hasn't
 * gone out before. `force` sends now regardless (a manual re-send).
 */
export async function sendWrappedEmail(out: string, year: number, force = false, now = Date.now()): Promise<'sent' | 'not-due' | 'already-sent' | 'not-ready'> {
  const id = `wrapped/${year}`;
  const data = await readJson<WrappedData>(join(out, String(year), 'wrapped.json'));
  const season = await readJson<SeasonStory>(join(out, String(year), 'season.json'));
  const last = season ? finale(season) : null;
  if (!data?.complete || !last) return 'not-ready';
  if (!force) {
    const at = sendTime(last.raceEnd);
    if (now < at || now - at > SEND_WINDOW_MS) return 'not-due';
    if (await wasSent(out, id)) return 'already-sent';
  }
  if (!emailConfigured()) return 'not-ready';
  const mail = wrappedEmail(data, last.event);
  const { user, to, transport } = mailer();
  for (const recipient of to)
    await transport.sendMail({ from: { name: 'F1 Analysis', address: user }, to: recipient, subject: mail.subject, html: mail.html, text: mail.text, headers: { 'List-Unsubscribe': `<mailto:${user}?subject=stop>` } });
  await markSent(out, id);
  return 'sent';
}

if (process.argv[1]?.endsWith('wrapped-email.ts')) {
  const [out = 'public/data', year = String(new Date().getUTCFullYear())] = process.argv.slice(2);
  const preview = process.argv.indexOf('--preview');
  const data = await readJson<WrappedData>(join(out, year, 'wrapped.json'));
  const season = await readJson<SeasonStory>(join(out, year, 'season.json'));
  const last = season ? finale(season) : null;
  if (!data || !last) throw new Error(`No wrapped.json / season.json for ${year} in ${out}`);
  console.log(`Due at ${new Date(sendTime(last.raceEnd)).toISOString()} (finale: ${last.event.name}, race ends ${last.raceEnd})`);
  if (preview > 0) {
    const dir = process.argv[preview + 1] ?? '.email-preview';
    const mail = wrappedEmail(data, last.event);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, `wrapped-${year}.html`), mail.html);
    console.log(`Subject: ${mail.subject}\nWrote ${dir}/wrapped-${year}.html`);
  }
}
