/**
 * Build {year}/wrapped.json from the season and session stories already in the
 * data folder. Used by build-data.ts; can also run on its own:
 *   npx tsx scripts/wrapped.ts public/data 2025
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SeasonStory, SessionStory } from '../src/lib/story';
import { buildWrapped, WrappedData } from '../src/lib/wrapped';
import { FIRST_YEAR } from '../src/lib/f1data';

async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T;
  } catch {
    return null;
  }
}

/** Grand Prix starts per driver code in the seasons before `year` that we have data for. */
async function previousStarts(out: string, year: number): Promise<Map<string, number> | null> {
  const starts = new Map<string, number>();
  let seasons = 0;
  for (let y = FIRST_YEAR; y < year; y++) {
    const season = await readJson<SeasonStory>(join(out, String(y), 'season.json'));
    if (!season) continue;
    seasons++;
    for (const e of season.events) {
      const race = await readJson<SessionStory>(join(out, String(y), String(e.round), 'R.json'));
      if (!race) continue;
      for (const r of race.classification) {
        if (r.status === 'DNS') continue;
        const code = race.drivers.find((d) => d.number === r.driver)?.code;
        if (code) starts.set(code, (starts.get(code) ?? 0) + 1);
      }
    }
  }
  return seasons ? starts : null;
}

export async function writeWrapped(out: string, year: number): Promise<WrappedData | null> {
  const season = await readJson<SeasonStory>(join(out, String(year), 'season.json'));
  if (!season?.events.length) return null;
  const stories = new Map<string, SessionStory>();
  for (const e of season.events)
    for (const code of ['R', 'S', 'Q', 'SQ']) {
      if (!e.sessions.some((s) => s.code === code)) continue;
      const story = await readJson<SessionStory>(join(out, String(year), String(e.round), `${code}.json`));
      if (story) stories.set(`${e.round}/${code}`, story);
    }
  if (![...stories.keys()].some((k) => k.endsWith('/R'))) return null;
  const wrapped = buildWrapped({ season, stories, previousStarts: await previousStarts(out, year) });
  await writeFile(join(out, String(year), 'wrapped.json'), JSON.stringify(wrapped));
  return wrapped;
}

if (process.argv[1]?.endsWith('wrapped.ts')) {
  const [out = 'public/data', year = String(new Date().getUTCFullYear())] = process.argv.slice(2);
  const w = await writeWrapped(out, Number(year));
  console.log(w ? `Wrote ${out}/${year}/wrapped.json (${w.racesRun} races, complete: ${w.complete})` : 'Nothing to build');
}
