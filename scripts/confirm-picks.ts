/**
 * "Got your picks": tells each player what arrived, as it will be scored.
 *
 * Sent by itself, without the owner's approval, because it only answers an
 * email the player has just sent, and goes to nobody else. One email covers
 * everything they sent since the last run; sending again gets a new one. Picks
 * that arrive after closing get a "too late" instead, so nobody finds out from
 * the table.
 *
 * What was confirmed is kept as hashes in a public file: no names or addresses.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { arePicksOpen, areSeasonPicksOpen, cleanPicks, picksCloseAt, picksOpenAt, seasonPicksCloseAt } from '../src/lib/championship';
import { callsForSession, choicesForSession, choiceText, withInbox, WEEKEND_CODES } from '../src/lib/game';
import { cleanSeasonPicks, FIELDS, GAME_YEAR, GRIDS, SEASON_CALLS } from '../src/lib/seasonPicks';
import type { SeasonStory } from '../src/lib/story';
import { mailer } from './email';
import { button, deliver, esc, footerText, Friend, Mail, page, pickTasks, SITE, taskBox } from './game-email';
import type { Received } from './picks-inbox';

const DAY = 24 * 3600_000;
/** Older emails are never confirmed: a lost record can't bring back a season's worth. */
const WINDOW = 3 * DAY;

/** One set of picks that arrived: the season's, or a weekend's. */
export interface Arrived {
  /** "season" or the weekend's round. */
  what: 'season' | number;
  receivedAt: number;
  closesAt: number;
  /** Each question with its answer, null when left blank. Empty when it came too late. */
  answers: [string, string | null][];
  late: boolean;
  /** For late ones: when the picks that still count were sent, if there are any. */
  earlier?: number;
}

const shortName = (name: string) => name.replace(' Grand Prix', '');
const clock = (t: number) => `${new Date(t).toISOString().slice(11, 16)} UTC`;
const date = (t: number) => new Date(t).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).replace(',', '');

/** Everything a player sent, latest per season or weekend, read the way it will be scored. */
export function arrivals(received: Received[], address: string, season: SeasonStory, driver: (n: number) => string): Arrived[] {
  const { year } = season;
  const grid = GRIDS[year] ?? [];
  const teams = new Set([...grid, ...season.drivers].map((d) => d.team));
  const mails = received.filter((r) => r.from === address).sort((a, b) => a.receivedAt - b.receivedAt);
  const out: Arrived[] = [];
  const add = (what: Arrived['what'], closesAt: number | null, list: { receivedAt: number; answers: [string, string | null][] | null }[]) => {
    const good = list.filter((x) => x.answers);
    const last = good[good.length - 1];
    if (!last || closesAt == null) return;
    const late = last.receivedAt >= closesAt;
    const earlier = late ? good.filter((x) => x.receivedAt < closesAt).pop()?.receivedAt : undefined;
    out.push({ what, receivedAt: last.receivedAt, closesAt, late, answers: late ? [] : last.answers!, ...(earlier ? { earlier } : {}) });
  };

  add(
    'season',
    seasonPicksCloseAt(season),
    mails.flatMap((m) => {
      if (!('seasonEntry' in m) || m.seasonEntry.y !== year) return [];
      const p = cleanSeasonPicks(m.seasonEntry.p, year);
      const show = (v: string | null) => (v == null ? null : grid.find((d) => d.code === v)?.name ?? v);
      const answers = p && [...FIELDS.map((f): [string, string | null] => [f.label, show(p[f.id])]), ...SEASON_CALLS.map((c): [string, string | null] => [c.question, p.calls[c.id] == null ? null : p.calls[c.id] ? 'Yes' : 'No'])];
      return [{ receivedAt: m.receivedAt, answers }];
    })
  );
  for (const event of season.events) {
    const { round } = event;
    add(
      round,
      picksCloseAt(event),
      mails.flatMap((m) => {
        if (!('entry' in m) || m.entry.w !== `${year}/${round}`) return [];
        const answers: [string, string | null][] = [];
        let any = false;
        for (const code of WEEKEND_CODES) {
          if (!event.sessions.some((s) => s.code === code)) continue;
          const p = cleanPicks(m.entry.p[code], year, round, code, '', teams);
          any ||= !!p;
          const top = p?.top ?? [null, null, null];
          answers.push([code === 'Q' ? 'Top three in qualifying' : 'Race podium', top.some((d) => d != null) ? top.map((d, i) => `${i + 1}. ${d == null ? '(blank)' : driver(d)}`).join('\n') : null]);
          for (const q of callsForSession(year, round, code, grid.length || 20)) answers.push([q.question, p?.calls[q.id] == null ? null : p.calls[q.id] ? 'Yes' : 'No']);
          for (const q of choicesForSession(year, round, code)) answers.push([q.question, p?.choices?.[q.id] == null ? null : choiceText(q, p.choices[q.id], driver)]);
        }
        return [{ receivedAt: m.receivedAt, answers: any ? answers : null }];
      })
    );
  }
  return out;
}

export interface Confirmation {
  name: string;
  inbox: string;
  /** What to confirm in this email. */
  items: Arrived[];
  /** What they've sent in time so far, "season" and rounds, to spot what's missing. */
  has: Set<Arrived['what']>;
}

export function confirmationEmail(season: SeasonStory, now: number, { name, inbox, items, has }: Confirmation): Mail {
  const y = season.year;
  const link = (path: string) => withInbox(`${SITE}/#/${y}${path}`, inbox);
  const label = (i: Arrived) => (i.what === 'season' ? 'season' : shortName(season.events.find((e) => e.round === i.what)!.name));
  const href = (i: Arrived) => link(i.what === 'season' ? '/season-picks' : `/${i.what}/picks`);
  const good = items.filter((i) => !i.late);
  const late = items.filter((i) => i.late);
  const names = (list: Arrived[]) => list.map(label).join(' and ');
  const asked = good.flatMap((i) => i.answers);
  const blanks = asked.filter(([, a]) => a == null || a.includes('(blank)')).length;

  const subject = good.length ? `✅ Got your ${names(good)} picks` : `⏰ Your ${names(late)} picks came too late`;
  const intro = good.length ? `${name}, your ${names(good)} picks are in. Here's what we have for you.` : `${name}, sorry: your ${names(late)} picks arrived after closing time.`;
  const lateLine = (i: Arrived) =>
    `Your ${label(i)} picks arrived on ${date(i.receivedAt)} at ${clock(i.receivedAt)}, after they closed${date(i.receivedAt) === date(i.closesAt) ? '' : ` on ${date(i.closesAt)}`} at ${clock(i.closesAt)}, so they don't count.${i.earlier ? ` The ones you sent on ${date(i.earlier)} at ${clock(i.earlier)} still do.` : ''}`;
  // a late one ends that weekend: say when the next chance is
  const next = late.length ? season.events.find((e) => (picksCloseAt(e) ?? 0) > now && !has.has(e.round)) : undefined;
  const nextLine = next ? `Next up: ${shortName(next.name)}. ${arePicksOpen(next, now) ? `Those picks are open until ${date(picksCloseAt(next)!)} at ${clock(picksCloseAt(next)!)}.` : `Those picks open on ${date(picksOpenAt(next)!)}.`}` : '';
  const open = good.filter((i) => i.closesAt > now);
  const when = (i: Arrived) => `Received on ${date(i.receivedAt)} at ${clock(i.receivedAt)}.${i.closesAt > now ? ` You can change them until ${date(i.closesAt)} at ${clock(i.closesAt)}.` : ' They are closed now, so these are final.'}`;
  const blankLine = blanks && open.length ? `${blanks === 1 ? 'One answer is' : `${blanks} answers are`} blank. A wrong answer costs nothing and a blank never scores, so you may as well guess.` : '';
  const resend = open.length ? 'To change something, send the whole set again: your last email before closing replaces the earlier ones.' : '';
  // before the season starts there are two sets to send: remind them of the other one
  const first = season.events[0];
  const tasks = good.some((i) => i.what === 'season' || i.what === first.round)
    ? pickTasks(season, inbox, {}).filter((_, k) => (k === 0 ? !has.has('season') && areSeasonPicksOpen(season, now) : !has.has(first.round) && arePicksOpen(first, now)))
    : [];

  const answer = ([q, a]: [string, string | null]) => `<tr><td style="padding:9px 0;border-top:1px solid #2a2a33;"><div style="font-size:14px;line-height:1.45;color:#9a9aa6;">${esc(q)}</div><div style="font-size:16px;line-height:1.45;font-weight:800;${a == null ? 'color:#ffd12e;' : ''}">${a == null ? 'Left blank' : esc(a).replace(/\n/g, '<br>')}</div></td></tr>`;
  const rows = `  <tr><td style="padding:24px 28px 14px;">
    <p style="font-size:18px;line-height:1.6;margin:0 0 18px;">${esc(intro)}</p>
    ${good
      .map(
        (i) => `<div style="background:#1d1d24;border-radius:10px;padding:16px 18px 8px;margin-bottom:16px;">
      <div style="font-size:17px;font-weight:800;">${i.what === 'season' ? '🔮 Season picks' : `🎯 ${esc(label(i))} picks`}</div>
      <div style="font-size:14px;line-height:1.55;color:#c9c9d1;margin:4px 0 12px;">${esc(when(i))}</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${i.answers.map(answer).join('')}</table>
      ${i.closesAt > now ? `<div style="margin-top:12px;">${button({ label: 'Change them', href: href(i) }, false)}</div>` : ''}
    </div>`
      )
      .join('\n    ')}
    ${late.map((i) => `<p style="font-size:16px;line-height:1.6;color:${good.length ? '#ffd12e' : '#f2f2f5'};margin:0 0 14px;">${good.length ? '⏰ ' : ''}${esc(lateLine(i))}</p>`).join('')}
    ${nextLine ? `<p style="font-size:16px;line-height:1.6;margin:0 0 14px;">${esc(nextLine)}</p>${arePicksOpen(next!, now) ? button({ label: `🎯 Make your ${shortName(next!.name)} picks`, href: link(`/${next!.round}/picks`) }, true) : ''}` : ''}
    ${blankLine ? `<p style="font-size:15px;line-height:1.6;color:#c9c9d1;margin:0 0 12px;">🎲 ${esc(blankLine)}</p>` : ''}
    ${resend ? `<p style="font-size:14px;line-height:1.6;color:#9a9aa6;margin:0 0 16px;">${esc(resend)}</p>` : ''}
    ${tasks.length ? `<div style="font-size:13px;color:#9a9aa6;text-transform:uppercase;letter-spacing:1px;margin:8px 0 10px;">Still to send</div>\n    ${tasks.map(taskBox).join('\n    ')}` : ''}
  </td></tr>`;
  const soonest = open.length ? Math.min(...open.map((i) => i.closesAt)) : null;
  const left = soonest == null ? null : Math.floor(soonest / DAY) - Math.floor(now / DAY); // calendar days
  const html = page({
    subject,
    preheader: good.length ? `${when(good[0])} ${blankLine}`.trim() : lateLine(late[0]),
    small: good.length ? 'got your' : 'sorry, too',
    big: good.length ? 'picks.' : 'late.',
    stats: good.length ? [[`${asked.length - blanks}/${asked.length}`, 'answered'], ...(left == null ? [] : [[left <= 0 ? 'Today' : left, left <= 0 ? 'is the last day to change' : left === 1 ? 'day to change them' : 'days to change them'] as [number | string, string]])] : [],
    rows,
  });
  const text = [
    intro,
    '',
    ...good.flatMap((i) => [`${i.what === 'season' ? 'Season' : label(i)} picks. ${when(i)}`, ...i.answers.map(([q, a]) => `- ${q}: ${a?.replace(/\n/g, ', ') ?? 'left blank'}`), ...(i.closesAt > now ? [`Change them: ${href(i)}`] : []), '']),
    ...late.map(lateLine),
    ...(nextLine ? [nextLine, ...(arePicksOpen(next!, now) ? [link(`/${next!.round}/picks`)] : [])] : []),
    ...[blankLine, resend].filter(Boolean),
    ...tasks.flatMap((t) => ['', `Still to send: ${t.title}. ${t.about}`, `${t.make}: ${t.href}`]),
    '',
    footerText(),
  ].join('\n');
  return { subject, html, text };
}

export interface ConfirmRun {
  out: string;
  received: Received[];
  /** The players who get emails. */
  players: Friend[];
  now?: number;
  /** For tests. */
  post?: ReturnType<typeof mailer>;
}

/** Confirm whatever arrived since the last run. Returns how many players were written to. */
export async function confirmPicks({ out, received, players, now = Date.now(), post }: ConfirmRun): Promise<number> {
  const read = <T>(path: string) => readFile(path, 'utf8').then((t) => JSON.parse(t) as T, () => null);
  const season = await read<SeasonStory>(join(out, String(GAME_YEAR), 'season.json'));
  if (!season) return 0;
  const path = join(out, 'picks-confirmed.json');
  const done = (await read<string[]>(path)) ?? [];
  const key = (address: string, a: Arrived) => createHash('sha256').update(`${address}|${a.what}|${a.receivedAt}`).digest('hex').slice(0, 16);
  const last = season.drivers.length ? null : await read<SeasonStory>(join(out, String(GAME_YEAR - 1), 'season.json'));
  const names = new Map([...(last?.drivers ?? []), ...(GRIDS[GAME_YEAR] ?? []), ...season.drivers].map((d) => [d.number, d.name]));
  const driver = (n: number) => names.get(n) ?? `#${n}`;

  let count = 0;
  for (const p of players) {
    const all = arrivals(received, p.address, season, driver);
    const items = all.filter((a) => now - a.receivedAt < WINDOW && !done.includes(key(p.address, a)));
    if (!items.length) continue;
    const box = post ?? mailer();
    const has = new Set(all.filter((a) => !a.late || a.earlier).map((a) => a.what));
    if (!(await deliver(confirmationEmail(season, now, { name: p.name, inbox: box.user, items, has }), [p.address], box))) continue; // the next run tries again
    done.push(...items.map((a) => key(p.address, a)));
    count++;
    await mkdir(out, { recursive: true });
    await writeFile(path, JSON.stringify(done.slice(-500)));
  }
  return count;
}
