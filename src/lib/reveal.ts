/**
 * Spoiler-free teasers and step-by-step reveals of a session's result:
 * a "worth watching?" score from the data, and the order in which drivers
 * are revealed (qualifying: Q1 knock-outs up to pole; race: retirements,
 * then the classification from the back to the winner), each with a line
 * about their session.
 */
import type { ClassificationRow, SessionStory } from './story';
import { formatTime, onTrackOvertakes } from './narrative';

// -- worth watching? ----------------------------------------------------------------------

export interface Watchability {
  score: number;
  verdict: string;
  /** Spoiler-free reasons, e.g. "Safety car", "Rain". */
  reasons: string[];
}

export function watchability(story: SessionStory): Watchability {
  const reasons: string[] = [];
  let score = 4;
  const rain = !!story.meta.weather?.rain;
  const reds = story.periods.filter((p) => p.type === 'RED').length;
  if (story.meta.kind === 'race') {
    // leader changes on track (not counting a lap where the leader is just in the pits)
    let changes = 0;
    let leader: number | null = null;
    const laps = Math.max(0, ...story.laps.map((s) => s.lap.length ? s.lap[s.lap.length - 1] : 0));
    for (let lap = 1; lap <= laps; lap++) {
      const p1 = story.laps.find((s) => s.position[s.lap.indexOf(lap)] === 1)?.driver ?? null;
      if (p1 !== null && leader !== null && p1 !== leader) changes++;
      if (p1 !== null) leader = p1;
    }
    const passes = onTrackOvertakes(story).length;
    const sc = story.periods.filter((p) => p.type !== 'RED').length;
    const second = story.classification.find((r) => r.position === 2);
    const margin = typeof second?.gap === 'number' ? second.gap : null;
    score += Math.min(2, changes * 0.5) + Math.min(2, passes / 30) + Math.min(1.5, (sc + reds) * 0.6) + (margin !== null ? (margin < 2 ? 1.5 : margin < 5 ? 0.8 : 0) : 0) + (rain ? 1 : 0);
    if (changes >= 2) reasons.push('The lead changes hands');
    else if (changes === 1) reasons.push('A change of leader');
    if (passes >= 40) reasons.push('Lots of overtaking');
    else if (passes < 12) reasons.push('Little overtaking');
    if (reds) reasons.push('Red flag');
    if (story.periods.some((p) => p.type === 'SC')) reasons.push('Safety car');
    else if (story.periods.some((p) => p.type === 'VSC')) reasons.push('Virtual safety car');
    if (margin !== null && margin < 2) reasons.push('Close finish');
    else if (margin !== null && margin > 10) reasons.push('Comfortable win');
  } else {
    // the top ten are compared on their Q3 laps (earlier segments can run in different conditions)
    const best = (r: ClassificationRow) => r.qTimes?.[2] ?? Math.min(...(r.qTimes ?? []).filter((t): t is number => t !== null));
    const [p1, p2, , , , , , , , p10] = story.classification.filter((r) => r.position).sort((a, b) => a.position! - b.position!);
    const margin = p1 && p2 ? best(p2) - best(p1) : null;
    const spread = p1 && p10 ? best(p10) - best(p1) : null;
    const deleted = story.messages.filter((m) => m.kind === 'track-limits').length;
    score += (margin !== null ? (margin < 0.05 ? 2.5 : margin < 0.15 ? 1.8 : margin < 0.3 ? 0.8 : 0) : 0) + (spread !== null && spread < 0.8 ? 1.5 : 0) + Math.min(1.5, reds * 0.8) + (rain ? 1.5 : 0) + Math.min(0.5, deleted / 20);
    if (margin !== null && margin < 0.1) reasons.push('Pole decided by hundredths');
    else if (margin !== null && margin > 0.3) reasons.push('A clear pole');
    if (spread !== null && spread < 0.8) reasons.push('A tight top ten');
    if (reds) reasons.push('Red flag');
    if (deleted >= 8) reasons.push('Track limits drama');
  }
  if (rain) reasons.push('Rain');
  const final = Math.max(1, Math.min(10, Math.round(score)));
  const verdict = final >= 8 ? 'Must watch' : final >= 6 ? 'Worth a watch' : final >= 4 ? 'The highlights will do' : 'Skip the replay';
  return { score: final, verdict, reasons };
}

/** The spoiler-free teaser: the AI one if written, otherwise one built from the reasons. */
export function teaserText(story: SessionStory, w: Watchability = watchability(story)): string {
  if (story.reveal?.teaser) return story.reveal.teaser;
  const why = w.reasons.length ? `: ${w.reasons.slice(0, 3).join(', ').toLowerCase()}` : '';
  return story.meta.kind === 'race'
    ? `${story.meta.totalLaps ? `${story.meta.totalLaps} laps` : 'The race'} at ${story.meta.location}${why}.`
    : `${story.meta.name} at ${story.meta.location}${why}.`;
}

// -- reveal steps -------------------------------------------------------------------------

export interface RevealStep {
  /** Section heading shown when the step starts a new group. */
  group: string;
  row: ClassificationRow;
  /** Short line about this driver's session. */
  line: string;
  /** Extra detail: lap time and gap, or grid-to-finish. */
  detail: string;
  /** The last, biggest reveal (pole or winner). */
  finale: boolean;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function revealSteps(story: SessionStory): RevealStep[] {
  return story.meta.kind === 'race' ? raceSteps(story) : qualifyingSteps(story);
}

function aiLine(story: SessionStory, driver: number): string | null {
  return story.reveal?.lines?.[String(driver)] ?? null;
}

function qualifyingSteps(story: SessionStory): RevealStep[] {
  const rows = story.classification.filter((r) => r.position).sort((a, b) => b.position! - a.position!);
  const segment = (r: ClassificationRow) => {
    const q = r.qTimes ?? [];
    return q[2] != null ? 3 : q[1] != null ? 2 : 1;
  };
  // the cut in each segment: the slowest time that still went through
  const cut = (seg: number) => {
    const through = rows.filter((r) => segment(r) > seg).map((r) => r.qTimes?.[seg - 1]).filter((t): t is number => t != null);
    return through.length ? Math.max(...through) : null;
  };
  const cuts = [cut(1), cut(2)];
  const pole = rows[rows.length - 1];
  const poleTime = pole?.qTimes?.[2] ?? null;
  const names = ['Knocked out in Q1', 'Knocked out in Q2', 'The top ten', 'Pole position'];
  return rows.map((r) => {
    const seg = segment(r);
    const time = r.qTimes?.[seg - 1] ?? null;
    const finale = r === pole;
    let detail = time != null ? formatTime(time) : 'No time';
    let line: string;
    if (seg < 3) {
      const c = cuts[seg - 1];
      const off = time != null && c != null ? time - c : null;
      detail += off != null ? ` · ${off.toFixed(3)}s from going through` : '';
      line = off != null && off < 0.1 ? `Missed out on Q${seg + 1} by a whisker.` : time == null ? `No lap time in Q${seg}.` : `Out in Q${seg}.`;
    } else if (finale) {
      line = 'On pole.';
    } else {
      const gap = time != null && poleTime != null ? time - poleTime : null;
      detail += gap != null ? ` · +${gap.toFixed(3)}s to pole` : '';
      line = r.position! <= 3 ? `P${r.position} on the grid.` : `Through to Q3, P${r.position}.`;
    }
    return { group: names[finale ? 3 : seg - 1], row: r, line: aiLine(story, r.driver) ?? line, detail, finale };
  });
}

function raceSteps(story: SessionStory): RevealStep[] {
  const stops = new Map<number, number>();
  story.pits.forEach((p) => stops.set(p.driver, (stops.get(p.driver) ?? 0) + 1));
  const penalties = new Map<number, number>();
  story.messages.filter((m) => m.kind === 'penalty' && !/SERVED/i.test(m.text)).forEach((m) => m.drivers.forEach((d) => penalties.set(d, (penalties.get(d) ?? 0) + 1)));
  const fastest = story.fastest[0]?.driver;
  const out = story.classification.filter((r) => !r.position || r.status !== 'Finished').sort((a, b) => (a.laps ?? 0) - (b.laps ?? 0));
  const finishers = story.classification.filter((r) => r.position && r.status === 'Finished').sort((a, b) => b.position! - a.position!);

  const describe = (r: ClassificationRow): string => {
    const parts: string[] = [];
    if (r.status !== 'Finished') {
      parts.push(r.status === 'DNS' ? 'Did not start.' : r.status === 'DSQ' ? 'Disqualified.' : `Retired after ${plural(r.laps, 'lap')}${r.grid ? `, having started P${r.grid}` : ''}.`);
    } else if (r.grid) {
      const delta = r.grid - r.position!;
      parts.push(`Started P${r.grid}${delta > 0 ? `, gained ${plural(delta, 'place')}` : delta < 0 ? `, lost ${plural(-delta, 'place')}` : ', no net change'}.`);
    }
    const s = stops.get(r.driver) ?? 0;
    if (r.status === 'Finished' && s) parts.push(`${plural(s, 'stop')}.`);
    const pen = penalties.get(r.driver);
    if (pen) parts.push(pen > 1 ? `${pen} penalties.` : 'Penalised.');
    if (r.driver === fastest) parts.push('Fastest lap.');
    return parts.join(' ');
  };
  const detailOf = (r: ClassificationRow) =>
    r.status !== 'Finished' ? r.status : r.position === 1 ? (r.time ? formatTime(r.time) : 'Winner') : typeof r.gap === 'number' ? `+${r.gap.toFixed(3)}s` : String(r.gap ?? '');
  const group = (r: ClassificationRow) => (r.status !== 'Finished' ? "They didn't see the flag" : r.position! > 10 ? 'Outside the points' : r.position! > 3 ? 'In the points' : 'The podium');
  return [...out, ...finishers].map((r) => ({
    group: group(r),
    row: r,
    line: aiLine(story, r.driver) ?? describe(r),
    detail: detailOf(r),
    finale: r.position === 1 && r.status === 'Finished',
  }));
}
