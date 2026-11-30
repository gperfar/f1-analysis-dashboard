/**
 * Optional AI-written recap of a session, generated with Claude during the
 * data build (only when ANTHROPIC_API_KEY is set). The prompt only contains
 * facts computed from the session data, and the model is told to use nothing
 * else, so the recap can't invent results.
 */

import Anthropic from '@anthropic-ai/sdk';
import type { SessionStory } from '../src/lib/story';
import { formatTime } from '../src/lib/narrative';
import { keyMoments, momentKey } from '../src/lib/moments';

const client = new Anthropic();

const SYSTEM = `You write short recaps of Formula 1 sessions for a data dashboard.
Use only the facts you are given: never add results, causes, quotes or context
that aren't in them. Write one paragraph of 70-110 words in plain, lively
British-English sports prose. No headings, lists, emoji or markdown. Mention
the winner (or fastest driver), how the session unfolded, and what stands out
in the numbers. Use drivers' full names the first time, surnames after.`;

function facts(story: SessionStory): string {
  const byNumber = new Map(story.drivers.map((d) => [d.number, d]));
  const name = (n: number) => `${byNumber.get(n)?.name ?? n} (${byNumber.get(n)?.team ?? '?'})`;
  const lines: string[] = [
    `Event: ${story.meta.event} ${story.meta.year}, round ${story.meta.round}, ${story.meta.name}, at ${story.meta.location}.`,
  ];
  if (story.meta.weather) lines.push(`Weather: air ${story.meta.weather.air}°C, track ${story.meta.weather.track}°C${story.meta.weather.rain ? ', rain at some point' : ', dry'}.`);
  lines.push('Classification (top 10):');
  for (const r of story.classification.slice(0, 10)) {
    const extra =
      story.meta.kind === 'race'
        ? `grid ${r.grid ?? '?'}, ${typeof r.gap === 'number' && r.gap > 0 ? `+${r.gap}s` : r.gap ?? ''} ${r.status !== 'Finished' ? r.status : ''}`
        : r.qTimes
          ? `Q times ${r.qTimes.map((t) => formatTime(t)).join(' / ')}`
          : '';
    lines.push(`  P${r.position}: ${name(r.driver)} ${extra}`.trimEnd());
  }
  const out = story.classification.filter((r) => r.status === 'DNF' || r.status === 'DNS' || r.status === 'DSQ');
  if (out.length) lines.push(`Did not finish / start / disqualified: ${out.map((r) => `${name(r.driver)} ${r.status}`).join('; ')}.`);
  if (story.periods.length) lines.push(`Interruptions: ${story.periods.map((p) => `${p.type} laps ${Math.ceil(p.start) || 1}-${Math.ceil(p.end)}`).join(', ')}.`);
  const compounds = [...new Set(story.stints.map((s) => s.compound))];
  if (compounds.length) lines.push(`Tyre compounds used: ${compounds.join(', ').toLowerCase()}.`);
  lines.push('Computed highlights:');
  story.headlines.forEach((h) => lines.push(`  ${h.label}: ${h.value} (${h.detail})`));
  lines.push(`Template summary: ${story.summary.join(' ')}`);
  return lines.join('\n');
}

export async function aiSummary(story: SessionStory): Promise<string | null> {
  const response = await client.beta.messages.create({
    model: 'claude-opus-5-5',
    max_tokens: 4000,
    output_config: { effort: 'medium' },
    // If a safety classifier declines, retry on a fallback model chosen by the API.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    messages: [{ role: 'user', content: `Write the recap from these facts:\n\n${facts(story)}` }],
  });
  if (response.stop_reason === 'refusal' || response.stop_reason === 'max_tokens') return null;
  const text = response.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();
  return text || null;
}

// -- No Spoilers reveal ---------------------------------------------------------------------

const REVEAL_SYSTEM = `You write copy for a spoiler-free "reveal" of a Formula 1 session on a
data dashboard. Use only the facts you are given; never invent causes, quotes
or context. Plain, lively British English, no emoji or markdown.

Return JSON only, shaped {"teaser": string, "lines": {"<car number>": string}}.

teaser: 2-3 sentences (max 60 words) that make someone want to watch, WITHOUT
spoiling anything: never name or hint at any driver, team, winner, pole
sitter, podium, retirement, or who gained or lost. You may describe the kind of
session (weather, safety cars or red flags, how close it was at the front,
how much overtaking, strategy variety).

lines: one entry for every car number listed, max 20 words each, about that
driver's own session and result. They are revealed one at a time from the back
of the field, so never mention any other driver by name, nor anyone else's
position or result.

If key moments are listed, also return "commentary": {"<moment id>": string},
one entry per moment id, max 22 words each, written like live TV commentary in
the present tense AT THAT MOMENT of the race: describe only what is happening
then, using the moment's own facts. Never hint at anything that happens later,
nor at the final result (except for the moment whose type is "finish").`;

function revealFacts(story: SessionStory): string {
  const byNumber = new Map(story.drivers.map((d) => [d.number, d]));
  const stops = new Map<number, number>();
  story.pits.forEach((p) => stops.set(p.driver, (stops.get(p.driver) ?? 0) + 1));
  const penalties = (n: number) => story.messages.filter((m) => m.kind === 'penalty' && m.drivers.includes(n) && !/SERVED/i.test(m.text)).map((m) => m.text);
  const deleted = (n: number) => story.messages.filter((m) => m.kind === 'track-limits' && m.drivers.includes(n)).length;
  const lines = [facts(story), '', 'Per driver:'];
  for (const r of story.classification) {
    const d = byNumber.get(r.driver);
    const bits = [`#${r.driver} ${d?.name ?? ''} (${d?.team ?? '?'})`, `result ${r.position ? `P${r.position}` : '-'} ${r.status}`];
    if (story.meta.kind === 'race') {
      bits.push(`grid ${r.grid ?? '?'}`, `laps ${r.laps}`, `stops ${stops.get(r.driver) ?? 0}`);
      if (typeof r.gap === 'number') bits.push(`gap to winner ${r.gap}s`);
      const start = story.start.find((s) => s.driver === r.driver);
      if (start?.grid && start.afterLap1) bits.push(`lap 1: P${start.grid} to P${start.afterLap1}`);
      if (story.fastest[0]?.driver === r.driver) bits.push('fastest lap of the race');
    } else if (r.qTimes) {
      bits.push(`Q times ${r.qTimes.map((t) => (t == null ? '-' : formatTime(t))).join(' / ')}`);
    }
    const pen = penalties(r.driver);
    if (pen.length) bits.push(`penalties: ${pen.join(' | ')}`);
    const del = deleted(r.driver);
    if (del) bits.push(`${del} lap times deleted for track limits`);
    lines.push(`  ${bits.join('; ')}`);
  }
  const moments = keyMoments(story);
  if (moments.length) {
    lines.push('', 'Key moments (id | lap | type | what happened):');
    for (const m of moments) lines.push(`  ${momentKey(m)} | lap ${m.lap} | ${m.type} | ${m.title}${m.detail ? ` (${m.detail})` : ''}`);
  }
  return lines.join('\n');
}

export async function aiReveal(story: SessionStory): Promise<{ teaser: string; lines: Record<string, string>; commentary?: Record<string, string> } | null> {
  const response = await client.beta.messages.create({
    model: 'claude-opus-5-5',
    max_tokens: 8000,
    output_config: { effort: 'medium' },
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: REVEAL_SYSTEM,
    messages: [{ role: 'user', content: `Facts:\n\n${revealFacts(story)}` }],
  });
  if (response.stop_reason === 'refusal' || response.stop_reason === 'max_tokens') return null;
  const text = response.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('');
  const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  try {
    const parsed = JSON.parse(json) as { teaser?: unknown; lines?: unknown; commentary?: unknown };
    if (typeof parsed.teaser !== 'string' || !parsed.lines || typeof parsed.lines !== 'object') return null;
    const lines: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed.lines as Record<string, unknown>)) if (typeof v === 'string' && v.trim()) lines[k.replace(/^#/, '')] = v.trim();
    const commentary: Record<string, string> = {};
    if (parsed.commentary && typeof parsed.commentary === 'object')
      for (const [k, v] of Object.entries(parsed.commentary as Record<string, unknown>)) if (typeof v === 'string' && v.trim()) commentary[k] = v.trim();
    return { ...checkSpoilers(story, { teaser: parsed.teaser.trim(), lines }), ...(story.meta.kind === 'race' ? { commentary } : {}) };
  } catch {
    return null;
  }
}

/**
 * Safety net for the reveal copy: the teaser may not name any driver or team,
 * and a driver's line may not name another driver. Anything that does is
 * dropped (the page falls back to its own spoiler-free text).
 */
export function checkSpoilers(story: SessionStory, reveal: { teaser: string; lines: Record<string, string> }) {
  const esc = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // surnames and team names in any case; three-letter codes only in capitals ("GAS", not "gas")
  const names = (d: SessionStory['drivers'][number]) => [new RegExp(`\\b${esc(d.name.split(' ').slice(-1)[0])}\\b`, 'i'), new RegExp(`\\b${esc(d.code)}\\b`)];
  const generic = new Set(['racing', 'team', 'red']);
  const teams = [...new Set(story.drivers.map((d) => d.team))]
    .flatMap((t) => [t, t.split(' ')[0]])
    .filter((w) => w.length >= 4 && !generic.has(w.toLowerCase()))
    .map((w) => new RegExp(`\\b${esc(w)}\\b`, 'i'));
  const leaky = [...story.drivers.flatMap(names), ...teams].some((re) => re.test(reveal.teaser));
  const lines: Record<string, string> = {};
  for (const [num, line] of Object.entries(reveal.lines)) {
    const others = story.drivers.filter((d) => String(d.number) !== num).flatMap(names);
    if (!others.some((re) => re.test(line))) lines[num] = line;
  }
  return { teaser: leaky ? '' : reveal.teaser, lines };
}
