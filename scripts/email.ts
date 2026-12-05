/**
 * "Ready to reveal" emails: once a qualifying, sprint or race has been built,
 * send a spoiler-free email with the track, the "worth watching?" score, the
 * teaser and buttons that open the reveal, Watch it unfold or the picks.
 *
 * Sent through Gmail with an app password (secrets GMAIL_USER and
 * GMAIL_APP_PASSWORD). Recipients come from the EMAIL_TO secret (comma
 * separated; defaults to GMAIL_USER), so addresses never end up in the public
 * repository. Each recipient gets their own copy. emails-sent.json next to the
 * data remembers what went out, so nothing is sent twice.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import nodemailer from 'nodemailer';
import { Resvg } from '@resvg/resvg-js';
import type { SessionStory } from '../src/lib/story';
import { teaserText, watchability } from '../src/lib/reveal';

export const EMAIL_CODES = new Set(['Q', 'SQ', 'S', 'R']);
/** Only sessions that ended this recently get an email (no mail for back-filled history). */
export const EMAIL_WINDOW_MS = 36 * 3600_000;

const SITE = process.env.SITE_URL ?? 'https://gperfar.github.io/f1-analysis-dashboard';
const ACCENT = '#e10600';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The circuit as a PNG banner: no text, so nothing to give away. */
export function trackImage(story: SessionStory): Buffer | null {
  const c = story.circuit;
  if (!c || c.x.length < 3) return null;
  const W = 1200;
  const H = 520;
  const pad = 70;
  const minX = Math.min(...c.x);
  const maxX = Math.max(...c.x);
  const minY = Math.min(...c.y);
  const maxY = Math.max(...c.y);
  const k = Math.min((W - pad * 2) / (maxX - minX), (H - pad * 2) / (maxY - minY));
  const ox = (W - (maxX - minX) * k) / 2;
  const oy = (H - (maxY - minY) * k) / 2;
  const pts = c.x.map((x, i) => `${(ox + (x - minX) * k).toFixed(1)},${(oy + (maxY - c.y[i]) * k).toFixed(1)}`).join(' ');
  const [sx, sy] = pts.split(' ')[0].split(',').map(Number);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#17171d"/><stop offset="1" stop-color="#0d0d10"/></linearGradient>
    <filter id="glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="9"/></filter>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  <polygon points="${pts}" fill="none" stroke="${ACCENT}" stroke-opacity="0.55" stroke-width="22" stroke-linejoin="round" filter="url(#glow)"/>
  <polygon points="${pts}" fill="none" stroke="#3a3a44" stroke-width="20" stroke-linejoin="round"/>
  <polygon points="${pts}" fill="none" stroke="#f2f2f5" stroke-width="5" stroke-linejoin="round"/>
  <circle cx="${sx}" cy="${sy}" r="11" fill="${ACCENT}" stroke="#ffffff" stroke-width="4"/>
  <rect x="0" y="${H - 6}" width="${W}" height="6" fill="${ACCENT}"/>
</svg>`;
  return Buffer.from(new Resvg(svg, { fitTo: { mode: 'width', value: W } }).render().asPng());
}

export interface EmailContent {
  subject: string;
  html: string;
  text: string;
  image: Buffer | null;
}

export function sessionEmail(story: SessionStory): EmailContent {
  const { year, round, code, event, name, location, dateStart, kind } = story.meta;
  const w = watchability(story);
  const teaser = teaserText(story, w);
  const base = `${SITE}/#/${year}/${round}/${code}`;
  const short = event.replace(' Grand Prix', ' GP');
  const date = dateStart ? new Date(dateStart).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) : '';
  const icon = kind === 'race' ? '🏁' : '⏱️';
  const subject = `${icon} ${short} ${name.toLowerCase()} is ready · ${w.score}/10, ${w.verdict.toLowerCase()}`;
  const buttons = [
    { label: kind === 'race' ? 'Reveal the result' : 'Reveal the grid', href: `${base}/reveal`, primary: true },
    ...(kind === 'race' && story.circuit ? [{ label: '▶ Watch it unfold', href: `${base}/unfold`, primary: false }] : []),
    { label: '🎯 Make your picks', href: `${base}/picks`, primary: false },
  ];
  const button = (b: (typeof buttons)[number]) =>
    `<a href="${esc(b.href)}" style="display:inline-block;margin:0 8px 10px 0;padding:12px 18px;border-radius:8px;font-weight:700;font-size:15px;text-decoration:none;${b.primary ? `background:${ACCENT};color:#ffffff;` : 'background:#24242b;color:#f2f2f5;border:1px solid #3a3a44;'}">${esc(b.label)}</a>`;
  const chips = w.reasons.map((r) => `<span style="display:inline-block;margin:0 6px 6px 0;padding:4px 10px;border:1px solid #3a3a44;border-radius:999px;font-size:13px;color:#c9c9d1;">${esc(r)}</span>`).join('');

  const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#0d0d10;">
<div style="display:none;max-height:0;overflow:hidden;">${esc(teaser)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0d0d10;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#16161b;border-radius:14px;overflow:hidden;font-family:'Titillium Web',Segoe UI,Helvetica,Arial,sans-serif;color:#f2f2f5;">
  <tr><td style="padding:22px 28px 8px;">
    <div style="font-size:13px;font-weight:800;letter-spacing:2px;color:${ACCENT};">F1 ANALYSIS · NO SPOILERS</div>
    <div style="margin-top:14px;font-size:13px;letter-spacing:1px;color:#9a9aa6;text-transform:uppercase;">Round ${round} · ${esc(name)} · ${esc(date)}</div>
    <div style="font-size:34px;line-height:1.1;font-weight:800;margin:4px 0 2px;">${esc(event)}</div>
    <div style="font-size:15px;color:#9a9aa6;">${esc(location)}</div>
  </td></tr>
  ${story.circuit ? `<tr><td style="padding:12px 0 0;"><img src="cid:track" width="600" alt="${esc(location)} circuit" style="display:block;width:100%;height:auto;border:0;"></td></tr>` : ''}
  <tr><td style="padding:22px 28px 6px;">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr>
      <td style="width:92px;height:92px;border-radius:46px;border:6px solid ${ACCENT};text-align:center;vertical-align:middle;font-size:34px;font-weight:800;">${w.score}<span style="font-size:15px;color:#9a9aa6;">/10</span></td>
      <td style="padding-left:18px;">
        <div style="font-size:13px;color:#9a9aa6;text-transform:uppercase;letter-spacing:1px;">Worth watching?</div>
        <div style="font-size:24px;font-weight:800;">${esc(w.verdict)}</div>
      </td>
    </tr></table>
    <div style="margin-top:14px;">${chips}</div>
    <p style="font-size:17px;line-height:1.6;margin:12px 0 18px;">${esc(teaser)}</p>
    <div>${buttons.map(button).join('')}</div>
  </td></tr>
  <tr><td style="padding:18px 28px 24px;border-top:1px solid #24242b;font-size:12px;line-height:1.6;color:#7c7c88;">
    No results in this email: they stay hidden on the site until you reveal them.<br>
    You're getting this because you're on the F1 Analysis list. Reply "stop" to come off it.
  </td></tr>
</table>
</td></tr></table>
</body></html>`;

  const text = [
    `${event} · ${name} (${date})`,
    '',
    `Worth watching? ${w.score}/10, ${w.verdict}. ${w.reasons.join(' · ')}`,
    '',
    teaser,
    '',
    ...buttons.map((b) => `${b.label.replace(/^[^A-Za-z]+/, '')}: ${b.href}`),
    '',
    'No results in this email: they stay hidden on the site until you reveal them.',
  ].join('\n');

  return { subject, html, text, image: trackImage(story) };
}

// -- sending -----------------------------------------------------------------------------

async function readSent(path: string): Promise<string[]> {
  try {
    return JSON.parse(await readFile(path, 'utf8')).sessions ?? [];
  } catch {
    return [];
  }
}

/** Whether an email with this id (e.g. "wrapped/2026") went out before. */
export async function wasSent(out: string, id: string): Promise<boolean> {
  return (await readSent(join(out, 'emails-sent.json'))).includes(id);
}

export async function markSent(out: string, id: string) {
  const path = join(out, 'emails-sent.json');
  const sent = await readSent(path);
  if (!sent.includes(id)) sent.push(id);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify({ sessions: sent.slice(-300) }));
}

export function emailConfigured(): boolean {
  return !!process.env.GMAIL_USER && !!process.env.GMAIL_APP_PASSWORD;
}

/** The Gmail sender and the recipients (EMAIL_TO, defaulting to the sender). */
export function mailer() {
  const user = process.env.GMAIL_USER!;
  const to = (process.env.EMAIL_TO || user).split(',').map((a) => a.trim()).filter(Boolean);
  const transport = nodemailer.createTransport({ service: 'gmail', auth: { user, pass: process.env.GMAIL_APP_PASSWORD } });
  return { user, to, transport };
}

/** Send the email for each session not sent before. Returns how many sessions were emailed. */
export async function sendSessionEmails(out: string, stories: SessionStory[], force = false): Promise<number> {
  if (!emailConfigured() || !stories.length) return 0;
  const sentPath = join(out, 'emails-sent.json');
  const sent = await readSent(sentPath);
  const todo = force ? stories : stories.filter((s) => !sent.includes(`${s.meta.year}/${s.meta.round}/${s.meta.code}`));
  if (!todo.length) return 0;
  const { user, to, transport } = mailer();
  let count = 0;
  for (const story of todo) {
    const mail = sessionEmail(story);
    for (const recipient of to) {
      await transport.sendMail({
        from: { name: 'F1 Analysis', address: user },
        to: recipient,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        attachments: mail.image ? [{ filename: 'track.png', content: mail.image, cid: 'track' }] : [],
        headers: { 'List-Unsubscribe': `<mailto:${user}?subject=stop>` },
      });
    }
    const sid = `${story.meta.year}/${story.meta.round}/${story.meta.code}`;
    if (!sent.includes(sid)) sent.push(sid);
    count++;
  }
  await mkdir(dirname(sentPath), { recursive: true });
  await writeFile(sentPath, JSON.stringify({ sessions: sent.slice(-300) }));
  return count;
}
