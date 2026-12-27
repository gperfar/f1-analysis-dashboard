/**
 * Pre-computes session stories as static JSON for the website, so pages load
 * instantly and visitors don't each hit OpenF1's rate limit.
 *
 *   npx tsx scripts/build-data.ts [--out public/data] [--budget-minutes 40] [--years 2026,2025]
 *
 * Writes, under --out:
 *   {year}/season.json
 *   {year}/{round}/{CODE}.json             (every finished session)
 *   {year}/{round}/{CODE}.telemetry.json   (races, sprints, qualifying)
 *
 * Existing files are kept, so each run only adds what's new; newest sessions
 * are built first. AI text (see ai-summary.ts) is only written for sessions
 * or weekends someone asked for (see ai-requests.ts), and only when
 * ANTHROPIC_API_KEY is set: --ai-request 2026/22/R or --ai-request 2026/23
 * adds a request.
 */

import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setResponseStore } from '../src/lib/openf1';
import { clearSessionCache, FIRST_YEAR } from '../src/lib/f1data';
import { buildEnergy, buildPositions, buildSeason, buildStory, buildTelemetry, ENERGY_VERSION, kindOf, POSITIONS_VERSION, SessionStory, STORY_VERSION, TELEMETRY_VERSION } from '../src/lib/story';
import { fsStore } from './fs-store';
import { aiReveal, aiSummary } from './ai-summary';
import { collectVideos } from './videos';
import { collectPress, SessionRef } from './press';
import { aiAllowed, loadRequests } from './ai-requests';
import { writeWrapped } from './wrapped';
import { sendWrappedEmail } from './wrapped-email';
import { runGameEmails } from './game-email';
import { RECAP_ID, runMondayRecaps } from './monday-recap';
import { REMINDER_ID, runWeeklyReminders } from './weekly-reminder';
import { confirmPicks } from './confirm-picks';
import { loadGameInbox, updateChampionship } from './picks-inbox';
import { runPlayers } from './players';
import { EMAIL_CODES, EMAIL_WINDOW_MS, emailConfigured, sendSessionEmails } from './email';
import type { EventRef } from '../src/lib/videos';

const args = new Map<string, string>();
process.argv.slice(2).forEach((a, i, all) => a.startsWith('--') && args.set(a.slice(2), all[i + 1] ?? ''));

const OUT = args.get('out') ?? 'public/data';
const CACHE = args.get('cache') ?? '.openf1-cache';
const BUDGET_MS = Number(args.get('budget-minutes') ?? 40) * 60_000;
const currentYear = new Date().getUTCFullYear();
const YEARS = (args.get('years') ?? '')
  .split(',')
  .filter(Boolean)
  .map(Number);
// in December, next season's calendar too, so it's there when the January emails link to it
const newestYear = currentYear + (new Date().getUTCMonth() === 11 ? 1 : 0);
if (!YEARS.length) for (let y = newestYear; y >= FIRST_YEAR; y--) YEARS.push(y);

// A session is first built this long after it ends (OpenF1 has it all by then), which
// sends its email; it's rebuilt once after FINAL_AFTER_MS to pick up late penalties.
const BUILD_AFTER_MS = 1 * 3600_000;
const FINAL_AFTER_MS = 4 * 3600_000;
const TELEMETRY_CODES = new Set(['R', 'S', 'Q', 'SQ']);
// Energy analysis downloads every driver's full car data (~6 MB each), so only races and sprints.
const ENERGY_CODES = new Set(['R', 'S']);
const started = Date.now();
const withAi = !!process.env.ANTHROPIC_API_KEY;

setResponseStore(fsStore(CACHE));

async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T;
  } catch {
    return null;
  }
}

async function writeJson(path: string, data: unknown) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(data));
}

const outOfTime = () => Date.now() - started > BUDGET_MS;

/** Game emails the owner turns on once and that then go out by themselves. */
const REPEATING = [
  [REMINDER_ID, runWeeklyReminders],
  [RECAP_ID, runMondayRecaps],
] as const;

async function main() {
  const requests = await loadRequests(OUT, args.get('ai-request'));
  const aiFor = (year: number, round: number, code: string) => withAi && kindOf(code) !== 'practice' && aiAllowed(requests, year, round, code);
  console.log(`Building data into ${OUT} for ${YEARS.join(', ')} (budget ${BUDGET_MS / 60_000} min; AI ${withAi ? `on request: ${requests.sessions.length} sessions, ${requests.weekends.length} weekends` : 'off (no key)'})`);
  const todo: { year: number; round: number; code: string; end: number }[] = [];
  const events: EventRef[] = [];
  const sessionRefs: SessionRef[] = [];

  for (const year of YEARS) {
    if (outOfTime()) break;
    try {
      const season = await buildSeason(year);
      await writeJson(join(OUT, String(year), 'season.json'), season);
      for (const e of season.events) {
        events.push({ year, round: e.round, name: e.name, location: e.location, country: e.country });
        e.sessions.forEach((x, i) => {
          const end = Date.parse(x.dateEnd);
          if (end < Date.now())
            sessionRefs.push({
              year, round: e.round, code: x.code, name: x.name, event: e.name, location: e.location, country: e.country,
              start: Date.parse(x.dateStart), end, nextStart: e.sessions[i + 1] ? Date.parse(e.sessions[i + 1].dateStart) : null,
            });
        });
        for (const s of e.sessions) {
          const end = Date.parse(s.dateEnd);
          if (end < Date.now() - BUILD_AFTER_MS) todo.push({ year, round: e.round, code: s.code, end });
        }
      }
      console.log(`✓ ${year} season (${season.events.length} events)`);
    } catch (e) {
      console.warn(`✗ ${year} season: ${(e as Error).message}`);
    }
  }

  // newest first, but sessions with an AI request go first of all
  const requested = (s: { year: number; round: number; code: string }) => (aiFor(s.year, s.round, s.code) ? 1 : 0);
  todo.sort((a, b) => requested(b) - requested(a) || b.end - a.end);

  // Official highlight videos (cheap: one feed request, plus searches if YOUTUBE_API_KEY is set)
  try {
    const videos = await collectVideos(join(OUT, 'videos.json'), events, todo.map((s) => `${s.year}/${s.round}/${s.code}`));
    console.log(`✓ videos: ${videos.added} new, ${videos.total} in total${process.env.YOUTUBE_API_KEY ? '' : ' (set YOUTUBE_API_KEY to back-fill older sessions)'}`);
  } catch (e) {
    console.warn(`✗ videos: ${(e as Error).message}`);
  }

  // Press coverage from outlets' RSS feeds (headlines, teasers and links)
  try {
    const press = await collectPress(OUT, sessionRefs, (s) => aiFor(s.year, s.round, s.code));
    console.log(`✓ press: ${press.archived} articles archived, ${press.sessions} sessions updated`);
  } catch (e) {
    console.warn(`✗ press: ${(e as Error).message}`);
  }
  let built = 0;
  let skipped = 0;
  let failed = 0;

  for (const s of todo) {
    if (outOfTime()) {
      console.log('Time budget reached; the rest will be built on the next run.');
      break;
    }
    const base = join(OUT, String(s.year), String(s.round), s.code);
    const label = `${s.year} R${s.round} ${s.code}`;
    try {
      let story = await readJson<SessionStory>(`${base}.json`);
      // built before the result was final (stewards' decisions can come hours later): build once more
      const provisional = !!story && Date.parse(story.builtAt) < s.end + FINAL_AFTER_MS && Date.now() >= s.end + FINAL_AFTER_MS;
      const needsStory = !story || story.version !== STORY_VERSION || provisional;
      const wantsAi = aiFor(s.year, s.round, s.code);
      const needsCommentary = kindOf(s.code) === 'race' && !story?.reveal?.commentary;
      const needsAi = wantsAi && (!story?.aiSummary || !story?.reveal || needsCommentary);
      const needsTelemetry =
        TELEMETRY_CODES.has(s.code) && (await readJson<{ version: number }>(`${base}.telemetry.json`))?.version !== TELEMETRY_VERSION;

      const needsEnergy =
        ENERGY_CODES.has(s.code) && (await readJson<{ version: number }>(`${base}.energy.json`))?.version !== ENERGY_VERSION;

      const needsPositions =
        TELEMETRY_CODES.has(s.code) && (await readJson<{ version: number }>(`${base}.positions.json`))?.version !== POSITIONS_VERSION;

      if (!needsStory && !needsAi && !needsTelemetry && !needsEnergy && !needsPositions) {
        skipped++;
        continue;
      }
      let changed = false;
      if (needsStory) {
        const previous = story;
        story = await buildStory(s.year, s.round, s.code);
        // keep the AI text (don't pay twice), unless a late change moved the result it describes
        const order = (x: SessionStory) => x.classification.map((r) => `${r.driver}:${r.position}:${r.status}`).join();
        changed = provisional && !!previous && order(previous) !== order(story);
        if (changed) console.log(`  ${label}: the result changed since the first build`);
        if (previous?.aiSummary && !changed) story.aiSummary = previous.aiSummary;
        if (previous?.reveal && !changed) story.reveal = previous.reveal;
      }
      if ((needsAi || (changed && wantsAi)) && story) {
        if (!story.aiSummary) {
          try {
            const text = await aiSummary(story);
            if (text) story.aiSummary = text;
          } catch (e) {
            console.warn(`  AI recap failed for ${label}: ${(e as Error).message}`);
          }
        }
        if (!story.reveal || (kindOf(s.code) === 'race' && !story.reveal.commentary)) {
          try {
            const reveal = await aiReveal(story);
            // an empty reveal marks it as tried, so a bad answer isn't paid for again on every run
            story.reveal = reveal ?? { teaser: '', lines: {}, commentary: {} };
          } catch (e) {
            console.warn(`  AI reveal failed for ${label}: ${(e as Error).message}`);
          }
        }
      }
      if (story && (needsStory || needsAi)) await writeJson(`${base}.json`, story);
      if (needsTelemetry) await writeJson(`${base}.telemetry.json`, await buildTelemetry(s.year, s.round, s.code));
      if (needsEnergy) await writeJson(`${base}.energy.json`, await buildEnergy(s.year, s.round, s.code));
      if (needsPositions) await writeJson(`${base}.positions.json`, await buildPositions(s.year, s.round, s.code));
      built++;
      console.log(`✓ ${label}${needsAi ? ` (AI:${story?.aiSummary ? ' recap' : ''}${story?.reveal ? ' reveal' : ''})` : ''}`);
    } catch (e) {
      failed++;
      console.warn(`✗ ${label}: ${(e as Error).message}`);
    } finally {
      clearSessionCache();
    }
  }

  // Season Wrapped: re-tallied from the stories every run (it takes well under a second)
  for (const year of YEARS) {
    try {
      const w = await writeWrapped(OUT, year);
      if (w) console.log(`✓ ${year} wrapped (${w.racesRun} races${w.complete ? ', season complete' : ''})`);
    } catch (e) {
      console.warn(`✗ ${year} wrapped: ${(e as Error).message}`);
    }
  }

  // Predictions championship: read the game's inbox, add or remove players, then score this season (and last, for January)
  const publish = async (name: string, report: string[]) => {
    for (const line of report) console.log(`• game: ${line}`);
    if (report.length && process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `${name}=${report.join(' ')}\n`);
  };
  const forPlayers = process.env.PLAYERS?.trim() ?? '';
  const inbox = await loadGameInbox();
  if (inbox) {
    try {
      await publish('players_result', await runPlayers({ out: OUT, inbox, request: forPlayers }));
    } catch {
      await publish('players_result', ['That failed and may not have been done: ask for the player list to check.']); // no details: they can name an address, and logs are public
    }
  } else if (forPlayers) await publish('players_result', ["Nothing was done: the game's inbox couldn't be read. Try again later."]);
  try {
    await updateChampionship(OUT, YEARS.filter((y) => y >= currentYear - 1), inbox);
  } catch (e) {
    console.warn(`✗ championship: ${(e as Error).message}`);
  }

  // "Ready to reveal" emails for sessions that just finished (spoiler-free)
  if (emailConfigured()) {
    try {
      const recent = todo.filter((s) => EMAIL_CODES.has(s.code) && Date.now() - s.end < EMAIL_WINDOW_MS);
      const stories = (await Promise.all(recent.map((s) => readJson<SessionStory>(join(OUT, String(s.year), String(s.round), `${s.code}.json`))))).filter(
        (x): x is SessionStory => !!x
      );
      const sent = await sendSessionEmails(OUT, stories);
      if (sent) console.log(`✓ emails: ${sent} session${sent > 1 ? 's' : ''}`);
      // a manual re-send (workflow input), whatever its age or whether it went out before
      // "Your Wrapped is ready": the Monday after the season finale (or "2025/wrapped" to re-send)
      const resendWrapped = process.env.RESEND_EMAIL?.trim().toLowerCase().match(/^(\d{4})\/wrapped$/);
      for (const year of YEARS) {
        const force = resendWrapped?.[1] === String(year);
        const result = await sendWrappedEmail(OUT, year, force);
        if (result === 'sent') console.log(`✓ emails: ${year} wrapped`);
        else if (force) console.warn(`✗ emails: couldn't send the ${year} wrapped (${result})`);
      }
      const resend = process.env.RESEND_EMAIL?.trim().toUpperCase().match(/^(\d{4})\/(\d{1,2})\/([A-Z0-9]{1,3})$/);
      if (resend) {
        const story = await readJson<SessionStory>(join(OUT, resend[1], resend[2], `${resend[3]}.json`));
        if (story && (await sendSessionEmails(OUT, [story], true))) console.log(`✓ emails: re-sent ${resend[0]}`);
        else console.warn(`✗ emails: couldn't re-send ${resend[0]}`);
      }
    } catch (e) {
      console.warn(`✗ emails: ${(e as Error).message}`);
    }
  }

  // "Got your picks": to whoever sent some since the last run
  if (inbox && emailConfigured()) {
    try {
      const confirmed = await confirmPicks({ out: OUT, received: inbox.received, players: inbox.players.filter((p) => !p.stopped) });
      if (confirmed) console.log(`• game: confirmed picks to ${confirmed} player${confirmed === 1 ? '' : 's'}`);
    } catch {
      console.warn('✗ game: confirming picks failed'); // no details, as above
    }
  }

  // Emails to everyone in the championship: previews for the owner when due, sent on once approved
  const sends = (process.env.GAME_EMAIL ?? '').split(',').map((r) => r.trim()).filter(Boolean);
  if (inbox) {
    const report: string[] = [];
    for (const request of sends.length ? sends : ['']) {
      try {
        const run = { out: OUT, request, friends: inbox.players.filter((p) => !p.stopped), received: inbox.received };
        const job = REPEATING.find(([id]) => request.endsWith(` ${id}`))?.[1] ?? runGameEmails;
        report.push(...(await job(run)));
      } catch {
        report.push('The game email failed and may not have gone out.'); // no details, as above
      }
    }
    // the weekly reminder and the Monday recap also run by themselves, once they're on
    for (const [id, job] of REPEATING) {
      if (sends.some((r) => r.endsWith(` ${id}`))) continue;
      try {
        report.push(...(await job({ out: OUT, friends: inbox.players.filter((p) => !p.stopped), received: inbox.received })));
      } catch {
        console.warn(`✗ game: ${id} failed`); // no details, as above
      }
    }
    await publish('game_result', report);
  } else if (sends.length) await publish('game_result', ["Nothing was sent: the game's inbox couldn't be read. Approve it again later."]);

  console.log(`Done in ${Math.round((Date.now() - started) / 1000)}s: ${built} built, ${skipped} up to date, ${failed} failed, ${todo.length - built - skipped - failed} left for later.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
