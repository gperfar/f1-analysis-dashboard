/**
 * The Monday recap: how the weekend went for the players, the table, and some
 * teasing. Goes to every player from 08:00 UTC on the Monday after a race, once
 * every pick is scored.
 *
 * Someone may open it before watching the race, so it talks about points and
 * places in the championship only: never a driver, a team, a race result, or
 * which picks were right. The details are on the site, which has No Spoilers.
 *
 * The owner approves it once a season, like the weekly reminder: until then
 * only a preview goes out, and its button turns the recaps on.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { arePicksOpen, ChampionshipData, picksCloseAt, picksOpenAt, seasonPayout, standingsHistory, WeekendStanding } from '../src/lib/championship';
import { withInbox } from '../src/lib/game';
import { GAME_YEAR, seasonOutcome } from '../src/lib/seasonPicks';
import type { SeasonEvent, SeasonStory } from '../src/lib/story';
import { arrivals } from './confirm-picks';
import { mailer } from './email';
import { barButton, button, deliver, esc, footerText, Friend, host, issueUrl, Mail, page, SITE, withBar } from './game-email';
import type { Received } from './picks-inbox';
import { sendTime } from './wrapped-email';

const DAY = 24 * 3600_000;
/** Results that take longer than this to arrive get no recap: it would be old news. */
const WINDOW = 4 * DAY;

export const RECAP_ID = `monday-recap/${GAME_YEAR}`;

const shortName = (e: { name: string }) => e.name.replace(' Grand Prix', '');
const fullDate = (t: number) => new Date(t).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).replace(',', '');
const clock = (t: number) => `${new Date(t).toISOString().slice(11, 16)} UTC`;
const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
const pts = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`;
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

/** Each player's place this weekend, best first; level on points share it. */
const weekendOrder = (w: WeekendStanding) => {
  const rows = [...w.points].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return rows.map(([player, points]) => ({ player, points, place: rows.findIndex((r) => r[1] === points) + 1 }));
};

/**
 * What there is to say about the weekend, most interesting first. Points and places only.
 * `active`: who gets the emails and could have played, so nobody else is teased for forgetting.
 */
export function gossip(history: WeekendStanding[], final: boolean, active?: string[]): string[] {
  const w = history[history.length - 1];
  const before = history[history.length - 2];
  const order = weekendOrder(w);
  const turn = (options: string[]) => options[w.round % options.length];
  const out: string[] = [];
  if (order.length < 2) return out;

  const [first, second] = order;
  const last = order[order.length - 1];
  const tied = order.filter((r) => r.place === 1).map((r) => r.player);
  const gap = first.points - second.points;
  if (first.points === 0) out.push('Nobody scored a single point. A historic weekend, in its way.');
  else if (tied.length > 1) out.push(`${list(tied)} shared the win with ${pts(first.points)} each. Neither will call it a draw.`.replace('Neither', tied.length > 2 ? 'None of them' : 'Neither'));
  else if (gap <= 3) out.push(`${first.player} won the weekend by ${pts(gap)}. ${second.player} will be thinking about that one all week.`);
  else if (gap >= 20) out.push(`${first.player} won the weekend by ${pts(gap)}. ${turn(['That’s not a win, that’s a lecture.', 'Somebody check that inbox for a time machine.', 'The rest of you were also there.'])}`);
  else out.push(`${first.player} won the weekend with ${pts(first.points)}, ${gap} clear of ${second.player}.`);

  if (!final) {
    const top = w.table.filter((r) => r.position === 1).map((r) => r.player);
    const was = before?.table.filter((r) => r.position === 1).map((r) => r.player);
    if (was && top.length === 1 && was.length === 1 && was[0] !== top[0]) out.push(`We have a new leader: ${top[0]} takes over from ${was[0]}, who would rather not talk about it.`);
    // the longest run of weekend wins
    let run = 0;
    for (let i = history.length - 1; i >= 0 && tied.length === 1 && history[i].winners.length === 1 && history[i].winners[0] === first.player; i--) run++;
    if (run >= 2) out.push(`That’s ${run} weekends in a row for ${first.player}. This is getting annoying.`);
    const climb = [...w.table].sort((a, b) => (b.moved ?? 0) - (a.moved ?? 0))[0];
    if ((climb.moved ?? 0) >= 2) out.push(`${climb.player} climbed ${climb.moved} places. Overtake of the weekend.`);
  }
  if (last.points < first.points && order.filter((r) => r.points === last.points).length === 1 && (order.length > 2 || last.points === 0))
    out.push(
      last.points === 0
        ? `${last.player} sent picks and scored nothing at all. That takes a kind of talent.`
        : turn([`${last.player} came last with ${pts(last.points)}. Somebody has to, and this time it was ${last.player}.`, `${last.player} brought up the rear with ${pts(last.points)}. We’ll call it a strategy weekend.`, `${last.player} finished last with ${pts(last.points)}, but the confidence was there.`])
    );
  // only people who were in the table before: someone new hasn't forgotten anything
  const played = new Set(before?.table.map((r) => r.player));
  const absent = w.table.filter((r) => played.has(r.player) && !w.points.has(r.player) && (!active || active.includes(r.player))).map((r) => r.player);
  if (absent.length) out.push(`${list(absent)} sent no picks. ${absent.length === 1 ? 'The reminder did its best.' : 'The reminders did their best.'}`);
  if (!final && w.table.length > 1 && w.table[0].total > 0) {
    const lead = w.table[0].total - w.table[1].total;
    if (lead === 0) out.push(`${w.table[0].player} and ${w.table[1].player} are level on points at the top.`);
    else if (lead <= 5 && before) out.push(`Only ${pts(lead)} ${lead === 1 ? 'separates' : 'separate'} ${w.table[0].player} and ${w.table[1].player} at the top.`);
  }
  return out.slice(0, 4);
}

export interface RecapTo {
  name: string;
  inbox: string;
  /** They have already sent picks for the next weekend. */
  nextSent?: boolean;
  /** When they joined: before this weekend's picks closed, they could have played it. */
  since?: number;
  /** The names of everyone who gets the emails and could have played this weekend. */
  active?: string[];
}

export function mondayRecapEmail(season: SeasonStory, data: ChampionshipData, event: SeasonEvent, now: number, { name, inbox, nextSent, since, active }: RecapTo): Mail {
  const { year } = season;
  const short = shortName(event);
  const final = event === season.events[season.events.length - 1];
  const payout = final ? seasonPayout(data, seasonOutcome(season, data.season?.pastWinners ?? [])) : null;
  const history = standingsHistory({ ...data, weekends: data.weekends.filter((w) => w.round <= event.round) }, undefined, payout);
  const w = history[history.length - 1];
  const order = weekendOrder(w);
  const mine = order.find((r) => r.player === name);
  const row = w.table.find((r) => r.player === name);
  const left = season.events.length - season.events.indexOf(event) - 1;
  const link = (path: string) => withInbox(`${SITE}/#/${year}${path}`, inbox);
  const champions = w.table.filter((r) => r.position === 1).map((r) => r.player);

  const you = !mine
    ? row?.weekends || data.season?.entries.some((e) => e.player === name) || (since != null && since < (picksCloseAt(event) ?? 0))
      ? 'you sat this one out, so no points this weekend.'
      : "you weren't on the grid for this one yet. Here's what you're up against."
    : order.length < 2
      ? `you scored ${pts(mine.points)}. You were also the only one to send picks.`
      : mine.points === 0
        ? 'you scored no points at all. It can only get better.'
        : mine.place === 1
          ? order.filter((r) => r.place === 1).length > 1
            ? `you shared the weekend win with ${pts(mine.points)}. A share of the bragging rights is yours.`
            : `you won the weekend with ${pts(mine.points)}. Mention it as often as you like.`
          : `you scored ${pts(mine.points)}, ${ordinal(mine.place)} of ${order.length} this weekend.`;
  const crown = final ? `And that's the season: ${list(champions)} ${champions.length > 1 ? 'share the title' : `${champions[0] === name ? '(yes, you) ' : ''}is the ${year} predictions champion`}.` : '';
  const intro = `${name}, ${you}${crown ? ` ${crown}` : ''}`;
  const lines = gossip(history, final, active);
  const promise = 'No drivers or race results in this email, so it’s safe to read before you watch.';
  const mark = (m: number | null) => (!m ? '' : m > 0 ? `▲${m}` : `▼${-m}`);
  const paid = payout ? 'Season picks are now included in the totals.' : '';
  const first = event === season.events[0] && data.season ? "Season picks have closed too, so everyone's are now on the championship page. Go and see who backed whom." : '';

  const next = season.events.find((e) => (picksCloseAt(e) ?? 0) > now);
  const open = !!next && arePicksOpen(next, now);
  const nextLine = !next
    ? ''
    : nextSent
      ? `Next up: ${shortName(next)}. Your picks are already in, and you can change them until ${fullDate(picksCloseAt(next)!)} at ${clock(picksCloseAt(next)!)}.`
      : open
        ? `Next up: ${shortName(next)}. Picks are open until ${fullDate(picksCloseAt(next)!)} at ${clock(picksCloseAt(next)!)}.`
        : `Next up: ${shortName(next)}. Picks open on ${fullDate(picksOpenAt(next)!)}.`;
  const details = { label: mine ? '🔍 See what you got right' : '🏆 See the championship', href: link(row ? `/league/${encodeURIComponent(name)}` : '/league') };
  const pick = next && open ? { label: `🎯 ${nextSent ? 'Change' : 'Make'} your ${shortName(next)} picks`, href: link(`/${next.round}/picks`) } : null;

  const cell = 'padding:10px 0;border-top:1px solid #2a2a33;';
  const tableRow = (r: (typeof w.table)[number]) => {
    const me = r.player === name;
    const m = mark(r.moved);
    return `<tr${me ? ' style="background:#2a1a1c;"' : ''}><td width="34" align="center" style="${cell}font-weight:800;color:${me ? '#ff6b60' : '#9a9aa6'};">${r.position}</td><td style="${cell}${me ? 'font-weight:800;' : ''}word-break:break-word;">${esc(r.player)}${me ? ' (you)' : ''}${m ? ` <span style="font-size:12px;font-weight:800;white-space:nowrap;color:${r.moved! > 0 ? '#5fd38a' : '#ff8a80'};">${m}</span>` : ''}</td><td align="right" style="${cell}color:#9a9aa6;white-space:nowrap;">${w.points.has(r.player) ? `+${w.points.get(r.player)}` : '–'}</td><td align="right" width="64" style="${cell}padding-right:10px;font-weight:800;">${r.total}</td></tr>`;
  };
  const head = 'font-size:12px;font-weight:400;color:#9a9aa6;padding:0 0 6px;';
  const rows = `  <tr><td style="padding:24px 28px 4px;">
    <p style="font-size:18px;line-height:1.6;margin:0 0 8px;">${esc(intro)}</p>
    <p style="font-size:13px;line-height:1.6;color:#9a9aa6;margin:0 0 20px;">🙈 ${esc(promise)}</p>
    ${lines.length ? `<div style="background:#1d1d24;border-radius:10px;padding:16px 18px 6px;margin:0 0 22px;">
      <div style="font-size:17px;font-weight:800;margin-bottom:8px;">🗞️ Paddock gossip</div>
      ${lines.map((l) => `<p style="font-size:15px;line-height:1.55;color:#c9c9d1;margin:0 0 10px;">${esc(l)}</p>`).join('')}
    </div>` : ''}
    <div style="font-size:13px;color:#9a9aa6;text-transform:uppercase;letter-spacing:1px;margin-bottom:10px;">${final ? 'The final table' : 'The table'}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:16px;line-height:1.4;border-collapse:collapse;">
      <tr><td colspan="2" style="${head}"></td><td align="right" style="${head}">${esc(short)}</td><td align="right" style="${head}padding-right:10px;">Total</td></tr>
      ${w.table.map(tableRow).join('')}
    </table>
    ${paid ? `<p style="font-size:14px;line-height:1.6;color:#9a9aa6;margin:10px 0 0;">${esc(paid)}</p>` : ''}
    <div style="margin-top:20px;">${button(details, true)}</div>
    <p style="font-size:14px;line-height:1.6;color:#9a9aa6;margin:0 0 18px;">That page does show results, unless you have No Spoilers on.</p>
    ${first ? `<p style="font-size:15px;line-height:1.6;color:#c9c9d1;margin:0 0 18px;">🔮 ${esc(first)}</p>` : ''}
  </td></tr>
  ${nextLine ? `<tr><td style="padding:16px 28px 14px;border-top:1px solid #24242b;">
    <p style="font-size:16px;line-height:1.6;margin:0 0 12px;">${esc(nextLine)}</p>
    ${pick ? button(pick, false) : ''}
  </td></tr>` : ''}`;
  // the subject and the line under it show in the inbox: they say nothing about who did well
  const subject = final ? `🏆 The final table: how the ${year} championship ended` : `🗞️ ${short} recap: the scores are in`;
  const html = page({
    subject,
    preheader: final ? 'The last points are in. No race results in this email.' : 'Points, places and a little gossip. No race results in this email.',
    small: final ? "that's a" : 'the monday',
    big: final ? 'wrap.' : 'recap.',
    stats: [...(mine ? [[mine.points, mine.points === 1 ? 'point this weekend' : 'points this weekend'] as [number, string]] : []), ...(row && row.total > 0 ? [[ordinal(row.position), 'overall'] as [string, string]] : []), ...(left ? [[left, left === 1 ? 'weekend left' : 'weekends left'] as [number, string]] : [])],
    rows,
  });
  const text = [
    intro,
    promise,
    '',
    ...(lines.length ? ['Paddock gossip:', ...lines.map((l) => `- ${l}`), ''] : []),
    `${final ? 'The final table' : 'The table'} (${short} points, then the total):`,
    ...w.table.map((r) => `${r.position}. ${r.player}${r.player === name ? ' (you)' : ''}: ${w.points.has(r.player) ? `+${w.points.get(r.player)}` : '–'}, ${r.total}${mark(r.moved) ? ` ${mark(r.moved)}` : ''}`),
    ...(paid ? [paid] : []),
    '',
    `${details.label} (shows results, unless you have No Spoilers on): ${details.href}`,
    ...(first ? [first] : []),
    ...(nextLine ? ['', nextLine, ...(pick ? [`${pick.label}: ${pick.href}`] : [])] : []),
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
  /** Per weekend, who still has to get theirs, as hashes: the file is public. */
  waiting: Record<string, string[]>;
}

export interface RecapRun {
  out: string;
  /** "send monday-recap/2027" turns them on; "preview monday-recap/2027" shows the owner the latest one. Empty on ordinary runs. */
  request?: string;
  now?: number;
  /** For tests. */
  post?: ReturnType<typeof mailer>;
  /** The players who get emails. */
  friends: Friend[];
  received?: Received[];
}

export async function runMondayRecaps({ out, request = '', now = Date.now(), post, friends, received = [] }: RecapRun): Promise<string[]> {
  const read = <T>(path: string) => readFile(path, 'utf8').then((t) => JSON.parse(t) as T, () => null);
  const approve = request === `send ${RECAP_ID}`;
  const show = request === `preview ${RECAP_ID}`;
  const season = await read<SeasonStory>(join(out, String(GAME_YEAR), 'season.json'));
  if (!season) return approve || show ? [`Nothing was done: there's no ${GAME_YEAR} calendar yet.`] : [];
  const data = await read<ChampionshipData>(join(out, String(GAME_YEAR), 'championship.json'));
  const path = join(out, 'recaps.json');
  const log: Log = { previewed: [], waiting: {}, ...(await read<Partial<Log>>(path)) };
  const save = async () => {
    await mkdir(out, { recursive: true });
    await writeFile(path, JSON.stringify(log));
  };
  const report: string[] = [];
  if (approve) {
    if (log.on) return ['Monday recaps were already on.'];
    log.on = true;
    await save();
    report.push('Monday recaps are on.');
  }

  // the latest weekend whose race is in and whose picks are all scored; the last one also waits for the final standings
  const scored = (e: SeasonEvent) => {
    const w = data?.weekends.find((x) => x.round === e.round);
    if (!w || !e.podium.length || !w.sessions.length || w.sessions.some((s) => s.entries.some((x) => x.total == null))) return false;
    return e !== season.events[season.events.length - 1] || seasonOutcome(season, []).complete;
  };
  const event = [...season.events].reverse().find(scored);
  const nothing = approve || show ? [...report, approve ? 'The next one goes out the Monday after a race.' : "Nothing to show: no weekend has been scored yet."] : report;
  if (!event || !data) return nothing;
  const from = sendTime(event.sessions.find((s) => s.code === 'R')!.dateEnd);
  if (!show && (now < from || now >= from + WINDOW)) return nothing;

  const next = season.events.find((e) => (picksCloseAt(e) ?? 0) > now);
  // someone who joined after picks closed hasn't forgotten anything
  const active = friends.filter((f) => f.since == null || f.since < (picksCloseAt(event) ?? 0)).map((f) => f.name);
  const nextSent = (f: Friend) => !!next && arrivals(received, f.address, season, String).some((a) => a.what === next.round && !a.late);

  if (!log.on || show) {
    if (!show && (!friends.length || log.previewed.includes(event.round))) return report;
    const box = post ?? mailer();
    const url = issueUrl(`SEND: ${RECAP_ID}`, 'Press "Create" to turn on the Monday recap. It then goes to every player by itself on the Monday after each race.');
    const status = log.on ? 'Monday recaps are already on.' : `Approve it once and it goes to all ${friends.length} ${friends.length === 1 ? 'player' : 'players'} now, and by itself on the Monday after every race. Each one is written for whoever gets it.`;
    // the owner sees their own copy when they play too
    const me = friends.find((f) => box.to.includes(f.address)) ?? friends.find((f) => f.name === host());
    const mail = mondayRecapEmail(season, data, event, now, { name: me?.name ?? (host() || 'Martín'), inbox: box.user, nextSent: me && nextSent(me), since: me?.since, active });
    const ok = await deliver(
      {
        subject: `[Preview] ${mail.subject}`,
        html: withBar(mail, `<b>Preview, only for you.</b> ${esc(status)}${log.on ? '' : `<br>${barButton('✅ Turn on Monday recaps', url)}`}`),
        text: `PREVIEW, only for you. ${status}${log.on ? '' : `\nTurn on Monday recaps: ${url}`}\n\n${mail.text}`,
      },
      box.to,
      box
    );
    if (ok && !show) {
      log.previewed.push(event.round);
      await save();
    }
    return [...report, ok ? 'Preview of the Monday recap sent to the owner.' : "The preview of the Monday recap couldn't be sent."];
  }

  const key = (f: Friend) => createHash('sha256').update(`${f.address}|recap|${season.year}/${event.round}`).digest('hex').slice(0, 16);
  if (!log.waiting[event.round]) {
    log.waiting[event.round] = friends.map(key);
    await save();
  }
  const waiting = log.waiting[event.round];
  const todo = friends.filter((f) => waiting.includes(key(f)));
  let ok = 0;
  for (const f of todo) {
    const box = post ?? mailer();
    if (!(await deliver(mondayRecapEmail(season, data, event, now, { name: f.name, inbox: box.user, nextSent: nextSent(f), since: f.since, active }), [f.address], box))) continue; // the next run tries again
    waiting.splice(waiting.indexOf(key(f)), 1);
    await save();
    ok++;
  }
  if (todo.length) report.push(`${shortName(event)} recap sent to ${ok} of ${todo.length} ${todo.length === 1 ? 'player' : 'players'}.`);
  return report;
}
