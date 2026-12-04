/**
 * The "AI this weekend?" reminder, sent through the same Gmail sender as the
 * session emails (GitHub's own notification emails proved unreliable).
 *
 * The button opens a pre-filled GitHub issue titled "AI: 2026/23"; pressing
 * Submit turns AI on for the weekend (see deploy.yml). Ignoring the email
 * keeps the weekend free.
 *
 *   YEAR=2026 ROUND=23 NAME="Abu Dhabi Grand Prix" START=2026-12-04T09:30:00Z \
 *   SPRINT=false REPO=owner/repo npx tsx scripts/reminder-email.ts [--preview dir]
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { emailConfigured, mailer } from './email';

const SITE = process.env.SITE_URL ?? 'https://gperfar.github.io/f1-analysis-dashboard';
const ACCENT = '#e10600';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface Weekend {
  year: number;
  round: number;
  name: string;
  start: string;
  sprint: boolean;
  repo: string;
}

export function reminderEmail(w: Weekend) {
  const spec = `${w.year}/${w.round}`;
  const sessions = w.sprint ? 'sprint qualifying, sprint, qualifying and race' : 'qualifying and race';
  const title = `AI: ${spec} · ${w.name} weekend`;
  const body = `Turn AI text on for the ${w.name} weekend: recaps, No Spoilers teasers and driver lines, Watch it unfold commentary and press digests for the ${sessions}.\n\nJust press **Submit**. This issue closes itself once it's set up.`;
  const yes = `https://github.com/${w.repo}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  const day = new Date(w.start).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const short = w.name.replace(' Grand Prix', ' GP');
  const subject = `🤖 AI for the ${short} weekend?`;
  const items = [`An AI recap of the ${sessions}`, 'A spoiler-free teaser and a line per driver for the reveal', 'Live-style commentary for Watch it unfold', 'A digest of the press coverage'];

  const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#0d0d10;">
<div style="display:none;max-height:0;overflow:hidden;">One tap turns on AI recaps, teasers and commentary for the ${esc(w.name)}.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0d0d10;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#16161b;border-radius:14px;overflow:hidden;font-family:'Titillium Web',Segoe UI,Helvetica,Arial,sans-serif;color:#f2f2f5;">
  <tr><td style="height:6px;background:${ACCENT};font-size:0;line-height:0;">&nbsp;</td></tr>
  <tr><td style="padding:22px 28px 6px;">
    <div style="font-size:13px;font-weight:800;letter-spacing:2px;color:${ACCENT};">F1 ANALYSIS · THIS WEEKEND</div>
    <div style="margin-top:14px;font-size:13px;letter-spacing:1px;color:#9a9aa6;text-transform:uppercase;">Round ${w.round} · starts ${esc(day)}</div>
    <div style="font-size:32px;line-height:1.1;font-weight:800;margin:4px 0 10px;">${esc(w.name)}</div>
    <p style="font-size:17px;line-height:1.6;margin:0 0 10px;">Want AI text for this weekend? As each session finishes, the site would get:</p>
    <ul style="margin:0 0 18px;padding-left:20px;font-size:15px;line-height:1.7;color:#c9c9d1;">${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>
    <a href="${esc(yes)}" style="display:inline-block;margin:0 8px 10px 0;padding:13px 20px;border-radius:8px;font-weight:700;font-size:16px;text-decoration:none;background:${ACCENT};color:#ffffff;">Yes, AI this weekend</a>
    <p style="font-size:13px;line-height:1.6;color:#9a9aa6;margin:4px 0 0;">Opens a ready-made GitHub issue: just press <b>Submit</b>. About one short Claude call per session, a few cents for the weekend.</p>
  </td></tr>
  <tr><td style="padding:18px 28px 24px;border-top:1px solid #24242b;margin-top:12px;font-size:12px;line-height:1.6;color:#7c7c88;">
    Not this time? Just ignore this email: charts, telemetry and reveals all work as usual, and any single session can still get AI later with the ✨ button on its page.<br>
    <a href="${esc(`${SITE}/#/${w.year}`)}" style="color:#9a9aa6;">Open the ${w.year} season</a>
  </td></tr>
</table>
</td></tr></table>
</body></html>`;

  const text = [
    `${w.name} · round ${w.round}, starts ${day}`,
    '',
    `Want AI text for this weekend? As each session finishes, the site would get:`,
    ...items.map((i) => `- ${i}`),
    '',
    `Yes, AI this weekend (opens a GitHub issue, press Submit): ${yes}`,
    '',
    'Not this time? Ignore this email.',
  ].join('\n');
  return { subject, html, text };
}

const isMain = process.argv[1]?.endsWith('reminder-email.ts');
if (isMain) {
  const env = process.env;
  const weekend: Weekend = {
    year: Number(env.YEAR),
    round: Number(env.ROUND),
    name: env.NAME ?? '',
    start: env.START ?? new Date().toISOString(),
    sprint: env.SPRINT === 'true',
    repo: env.REPO ?? 'gperfar/f1-analysis-dashboard',
  };
  if (!weekend.year || !weekend.round || !weekend.name) throw new Error('YEAR, ROUND and NAME are required');
  const mail = reminderEmail(weekend);
  const preview = process.argv.indexOf('--preview');
  if (preview > 0) {
    const dir = process.argv[preview + 1] ?? '.email-preview';
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'reminder.html'), mail.html);
    console.log(`Subject: ${mail.subject}\nWrote ${dir}/reminder.html`);
  } else if (!emailConfigured()) {
    console.log('Gmail is not configured; no reminder sent');
  } else {
    // Only the owner can turn AI on, so only the first recipient (the owner) gets this.
    const { user, to, transport } = mailer();
    await transport.sendMail({ from: { name: 'F1 Analysis', address: user }, to: to[0], subject: mail.subject, html: mail.html, text: mail.text });
    console.log('Reminder sent');
  }
}
