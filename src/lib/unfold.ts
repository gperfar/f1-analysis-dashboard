/**
 * The data behind "Watch it unfold": where every car is at any point of the
 * race (from lap end times), and the feed of what happened, lap by lap.
 */
import type { DriverRef, SessionStory } from './story';
import { keyMoments, momentKey } from './moments';
import { onTrackOvertakes } from './narrative';

export interface FeedItem {
  /** Fractional lap on the leader's timeline when it shows up. */
  at: number;
  kind: 'moment' | 'pass' | 'pit' | 'flag' | 'penalty' | 'radio';
  text: string;
  /** Commentary (AI, if written) for key moments. */
  commentary?: string;
  drivers: number[];
  radio?: string;
  /** Hold the playback a moment so it can be read. */
  hold: boolean;
}

// -- model: where every car is at any moment ---------------------------------------------------

export interface CarAt {
  driver: number;
  /** Laps completed, fractional. */
  progress: number;
  gap: number | null;
  lapsDown: number;
  compound: string | null;
  pit: boolean;
  out: boolean;
}

export interface Model {
  at: (lap: number) => { order: CarAt[]; leaderTime: number };
}

export function buildModel(story: SessionStory, total: number): Model {
  // race time at which the first car completed each lap
  const leadTimes: number[] = [0];
  for (let k = 1; k <= total; k++) {
    const ends = story.laps.map((s) => s.end[s.lap.indexOf(k)]).filter((t): t is number => t != null);
    leadTimes.push(ends.length ? Math.min(...ends) : leadTimes[k - 1] + 90);
  }
  const timeAt = (lap: number) => {
    const k = Math.min(Math.floor(lap), total - 1);
    return leadTimes[k] + (leadTimes[k + 1] - leadTimes[k]) * (lap - k);
  };
  const grid = new Map(story.classification.map((r) => [r.driver, r.grid ?? 99]));
  const finishedSet = new Set(story.classification.filter((r) => r.status === 'Finished').map((r) => r.driver));
  const series = [...story.laps].sort((a, b) => (grid.get(a.driver) ?? 99) - (grid.get(b.driver) ?? 99)).map((s) => {
    const ends: number[] = [0];
    const laps: number[] = [0];
    s.lap.forEach((l, i) => {
      const e = s.end[i];
      if (e != null) {
        laps.push(l);
        ends.push(e);
      }
    });
    return { s, ends, laps, last: ends[ends.length - 1], lastLap: laps[laps.length - 1] };
  });
  return {
    at: (lap: number) => {
      const t = timeAt(lap);
      const cars: CarAt[] = series.map(({ s, ends, laps, last, lastLap }) => {
        let progress: number;
        if (t >= last) progress = lastLap;
        else {
          let i = 0;
          while (i < ends.length - 2 && ends[i + 1] <= t) i++;
          progress = laps[i] + ((t - ends[i]) / (ends[i + 1] - ends[i] || 1)) * (laps[i + 1] - laps[i]);
        }
        const out = !finishedSet.has(s.driver) && t > last + 20 && lastLap < total;
        const k = Math.max(0, Math.min(s.lap.length - 1, s.lap.indexOf(Math.floor(progress) + 1) >= 0 ? s.lap.indexOf(Math.floor(progress) + 1) : s.lap.length - 1));
        const frac = progress - Math.floor(progress);
        const pit = (!!s.pitIn[k] && frac > 0.85) || (!!s.pitOut[k] && frac < 0.12);
        return { driver: s.driver, progress, gap: null, lapsDown: 0, compound: s.compound[k] ?? null, pit, out };
      });
      // ties (everyone at the start) go by grid slot, never by the final order
      cars.sort((a, b) => Number(a.out) - Number(b.out) || b.progress - a.progress || (grid.get(a.driver) ?? 99) - (grid.get(b.driver) ?? 99));
      const leader = cars[0];
      // gap: how long ago the leader was where this car is now
      cars.forEach((c) => {
        if (c === leader || c.out) return;
        c.lapsDown = Math.floor(leader.progress - c.progress + 1e-6);
        c.gap = Math.max(0, t - timeAt(c.progress));
      });
      return { order: cars, leaderTime: t };
    },
  };
}

// -- feed ------------------------------------------------------------------------------

export function buildFeed(story: SessionStory, drivers: Map<number, DriverRef>, total: number): FeedItem[] {
  const code = (n: number) => drivers.get(n)?.code ?? String(n);
  const items: FeedItem[] = [];
  const commentary = story.reveal?.commentary ?? {};
  const moments = keyMoments(story);
  // the same pass can be a "lead" moment, a "pass" moment and an overtake; keep the most telling one
  const leadAt = new Set(moments.filter((m) => m.type === 'lead').map((m) => `${m.lap}:${m.drivers[0]}`));
  const momentPass = new Set(moments.filter((m) => m.type === 'lead' || m.type === 'pass').map((m) => `${m.lap}:${m.drivers[0]}`));
  for (const m of moments) {
    if (m.type === 'fastest') continue; // "fastest lap of the race" would give away that nobody beats it
    if (m.type === 'pass' && leadAt.has(`${m.lap}:${m.drivers[0]}`)) continue;
    const at = m.type === 'start' ? 0.15 : m.type === 'finish' ? total : Math.min(total, m.lap);
    items.push({ at, kind: 'moment', text: m.title + (m.detail ? ` (${m.detail})` : ''), commentary: commentary[momentKey(m)], drivers: m.drivers, hold: m.type !== 'finish' && m.type !== 'weather' });
  }
  for (const p of onTrackOvertakes(story)) {
    if (p.lap == null || p.position > 10 || momentPass.has(`${p.lap}:${p.by}`)) continue;
    items.push({ at: p.lap - 0.5, kind: 'pass', text: `${code(p.by)} passes ${code(p.on)} for P${p.position}`, drivers: [p.by, p.on], hold: false });
  }
  for (const p of story.pits) {
    const series = story.laps.find((s) => s.driver === p.driver);
    const next = series?.compound[series.lap.indexOf(p.lap + 1)];
    items.push({ at: p.lap - 0.05, kind: 'pit', text: `${code(p.driver)} pits${p.stop ? ` (${p.stop.toFixed(1)}s)` : ''}${next ? ` for ${next.toLowerCase()}s` : ''}`, drivers: [p.driver], hold: false });
  }
  for (const p of story.periods) {
    const name = p.type === 'RED' ? 'Red flag' : p.type === 'VSC' ? 'Virtual safety car' : 'Safety car';
    items.push({ at: p.start, kind: 'flag', text: `${name} deployed`, drivers: [], hold: false });
    if (p.end < total) items.push({ at: p.end, kind: 'flag', text: p.type === 'RED' ? 'Racing resumes' : `${name} ending`, drivers: [], hold: false });
  }
  for (const m of story.messages ?? []) {
    if (m.lap == null || (m.kind !== 'penalty' && m.kind !== 'investigation')) continue;
    items.push({ at: Math.max(0.1, Math.min(total, m.lap)), kind: 'penalty', text: tidyMessage(m.text), drivers: m.drivers, hold: false });
  }
  for (const r of story.radio ?? []) {
    if (r.lap == null) continue;
    items.push({ at: Math.min(total, r.lap), kind: 'radio', text: `Team radio · ${code(r.driver)}`, drivers: [r.driver], radio: r.url, hold: false });
  }
  // the finish is the reveal itself; never show anything past it early
  return items.filter((f) => f.at <= total).sort((a, b) => a.at - b.at);
}

/** Race control shouts in capitals; make it readable but keep codes and FIA as they are. */
export function tidyMessage(text: string): string {
  const lower = text.replace(/\s*\(\d{1,2}:\d{2}(:\d{2})?\)\s*$/, '').toLowerCase();
  return (lower.charAt(0).toUpperCase() + lower.slice(1))
    .replace(/\bfia\b/gi, 'FIA')
    .replace(/\(([a-z]{3})\)/g, (_, c: string) => `(${c.toUpperCase()})`)
    .replace(/\b(drs|vsc|sc)\b/g, (m) => m.toUpperCase());
}

