/**
 * Weekend picks (#/2026/23/picks): before a weekend starts, pick the
 * qualifying top three and the race podium plus a few yes/no calls, then lock
 * them in by email. Picks close when the first qualifying session starts
 * (sprint qualifying on sprint weekends). They are stored like the per-session
 * picks (2026/23/Q, 2026/23/R), so scoring and the league work unchanged.
 */
import { useEffect, useMemo, useState } from 'react';
import { Alert, Box, Button, Container, Paper, Stack, Typography } from '@mui/material';
import type { DriverRef, SeasonEvent, SeasonStory } from '../lib/story';
import { byLastName } from '../lib/story';
import { loadSeason, loadStory } from '../lib/data';
import { HowItWorksLink } from './HowItWorksPage';
import { routeHref, useAsync } from '../hooks';
import { picksCloseAt, picksOpenAt } from '../lib/championship';
import { callsForSession, choicesForSession, choiceText, markSent, Picks, picksEmail, POINTS, savePicks, sentWeekends, useGame, WEEKEND_CODES } from '../lib/game';
import { gridEntries, GRIDS } from '../lib/seasonPicks';
import { sessionId } from '../lib/spoilers';
import { ErrorBox, Loading } from '../components/ui';
import PickRows from '../components/PickRows';
import SendPicks from '../components/SendPicks';
import { PicksEditor } from '../components/Predictions';
import { colors } from '../theme';

const empty = (): Picks => ({ top: [null, null, null], calls: {}, at: '' });
const LABEL: Record<string, { title: string; top: string; kind: 'qualifying' | 'race' }> = {
  Q: { title: 'Qualifying', top: 'The top three in qualifying (grid penalties don\'t count)', kind: 'qualifying' },
  R: { title: 'Race', top: 'The podium', kind: 'race' },
};

/**
 * The entry list to pick from: the latest race of the season, plus our
 * line-up's drivers who missed it. Before the first one, our own line-up with this season's car
 * numbers, or without one, this weekend's latest practice or last season's
 * final race.
 */
async function entryList({ year, events, drivers }: SeasonStory, round: number): Promise<DriverRef[]> {
  const now = Date.now();
  const ended = (e: SeasonEvent, code: string) => e.sessions.some((s) => s.code === code && Date.parse(s.dateEnd) < now);
  const latest = async (tries: [number, number, string][]) => {
    for (const [y, r, c] of tries) {
      try {
        const story = await loadStory(y, r, c);
        if (story.drivers.length) return [...story.drivers].sort(byLastName);
      } catch {
        // try the next one
      }
    }
    return null;
  };
  const lastRace = [...events].reverse().find((e) => e.round < round && ended(e, 'R'));
  const racing = lastRace && (await latest([[year, lastRace.round, 'R']]));
  // plus anyone on our grid who missed that race: they may well be back for this one
  if (racing) return [...racing, ...gridEntries(year, drivers, []).filter((g) => !racing.some((d) => d.code === g.code))].sort(byLastName);
  const prev = await loadSeason(year - 1).catch(() => null);
  // never last season's list as it is: its car numbers can belong to nobody now
  if (GRIDS[year]) return gridEntries(year, drivers, prev?.drivers ?? []).sort(byLastName);
  const here = events.find((e) => e.round === round);
  const tries = ['FP3', 'FP2', 'FP1'].filter((code) => here && ended(here, code)).map((code): [number, number, string] => [year, round, code]);
  const last = [...(prev?.events ?? [])].reverse().find((e) => ended(e, 'R'));
  if (last) tries.push([year - 1, last.round, 'R']);
  const found = await latest(tries);
  if (!found) throw new Error('No entry list available yet for this weekend.');
  return found;
}

export default function WeekendPicksPage({ year, round }: { year: number; round: number }) {
  const season = useAsync(() => loadSeason(year), `season-${year}`);
  const event = season.data?.events.find((e) => e.round === round);
  const drivers = useAsync(() => (season.data ? entryList(season.data, round) : new Promise<DriverRef[]>(() => {})), `entries-${year}/${round}-${!!season.data}`);

  useEffect(() => {
    if (event) document.title = `${event.name} ${year} · Weekend picks · F1 Analysis`;
  }, [event, year]);

  return (
    <Container maxWidth="md" sx={{ py: { xs: 3, md: 5 } }}>
      {(season.loading || drivers.loading) && !season.error && !drivers.error && <Loading label="Loading the entry list…" minHeight={300} />}
      {season.error && <ErrorBox message={season.error} />}
      {season.data && !event && <ErrorBox message={`There's no round ${round} in ${year}.`} />}
      {drivers.error && <ErrorBox message={drivers.error} />}
      {event && drivers.data && <Picker year={year} event={event} drivers={drivers.data} />}
    </Container>
  );
}

function Picker({ year, event, drivers }: { year: number; event: SeasonEvent; drivers: DriverRef[] }) {
  const weekend = `${year}/${event.round}`;
  const { mine } = useGame();
  const closeAt = picksCloseAt(event);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const closed = closeAt != null && now >= closeAt;
  const codes = WEEKEND_CODES.filter((c) => event.sessions.some((s) => s.code === c));
  const [drafts, setDrafts] = useState<Record<string, Picks>>(() => Object.fromEntries(codes.map((c) => [c, mine[sessionId(year, event.round, c)] ?? empty()])));
  const sent = sentWeekends()[weekend];
  const byNumber = useMemo(() => new Map(drivers.map((d) => [d.number, d])), [drivers]);
  // a stand-in can make the list longer than the grid
  const calls = (c: string) => callsForSession(year, event.round, c, GRIDS[year]?.length ?? drivers.length);
  const choices = (c: string) => choicesForSession(year, event.round, c);
  const codeOf = (n: number) => byNumber.get(n)?.code ?? `#${n}`;

  const picked = codes.some((c) => drafts[c].top.some((x) => x != null));

  const summary = codes.flatMap((c) => {
    const d = drafts[c];
    return [
      `${LABEL[c].title}: ${d.top.map((n, i) => `P${i + 1} ${n == null ? '–' : byNumber.get(n)?.code ?? n}`).join(', ')}`,
      ...calls(c).filter((q) => d.calls[q.id] != null).map((q) => `  ${q.question} ${d.calls[q.id] ? 'Yes' : 'No'}`),
      ...choices(c).filter((q) => d.choices?.[q.id] != null).map((q) => `  ${q.question} ${choiceText(q, d.choices![q.id], codeOf)}`),
    ];
  });
  const openAt = picksOpenAt(event);
  const early = openAt != null && now < openAt;
  const closes = closeAt ? new Date(closeAt).toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';

  return (
    <>
      <Typography variant="overline" sx={{ color: colors.accent }}>
        Round {event.round} · {year} · Weekend picks 🎯
      </Typography>
      <Typography variant="h2" component="h1" sx={{ fontSize: { xs: 34, md: 52 }, lineHeight: 1.05, mb: 1 }}>
        {event.name}
      </Typography>
      <Typography sx={{ color: colors.muted, mb: 3 }}>
        {early ? `Not open yet: you can make these picks from ${new Date(openAt!).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}, when the drivers are confirmed.` : closed ? 'Picks are closed: qualifying has started.' : `Pick before anything happens. Picks close when qualifying starts: ${closes}${countdown(closeAt! - now)}.`}
      </Typography>

      <Box sx={{ mt: -1.5, mb: 3 }}>
        <HowItWorksLink year={year} />
      </Box>

      {sent && (
        <Alert severity="success" sx={{ mb: 2 }}>
          Picks saved, email drafted {new Date(sent).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' })}.{' '}
          {closed ? 'Good luck!' : 'Make sure you pressed Send. Changed your mind? Edit and send again: the last email before qualifying counts.'}
        </Alert>
      )}

      {!early && codes.map((c) => (
        <Paper key={c} variant="outlined" sx={{ p: 2, mb: 2, bgcolor: 'rgba(255,255,255,0.02)' }}>
          <Typography variant="h6" sx={{ mb: 0.25 }}>
            {LABEL[c].title}
          </Typography>
          <Typography variant="body2" sx={{ color: colors.muted, mb: 1.5 }}>
            {LABEL[c].top}, then the questions. Right place {POINTS.exact} points, right driver in the wrong place {POINTS.inTop3}, each yes/no {POINTS.call}.
          </Typography>
          {closed ? (
            <Summary picks={drafts[c]} calls={calls(c)} choices={choices(c)} byNumber={byNumber} />
          ) : (
            <PicksEditor drivers={drivers} calls={calls(c)} choices={choices(c)} draft={drafts[c]} setDraft={(f) => setDrafts((all) => ({ ...all, [c]: f(all[c]) }))} />
          )}
        </Paper>
      ))}

      {!closed && !early && (
        <SendPicks
          picked={picked}
          sent={!!sent}
          build={(inbox, player) => {
            const at = new Date().toISOString();
            return picksEmail(inbox, { v: 1, n: player, w: weekend, p: Object.fromEntries(codes.map((c) => [c, { ...drafts[c], at }])) }, event.name, summary);
          }}
          onSend={() => {
            const at = new Date().toISOString();
            for (const c of codes) savePicks(sessionId(year, event.round, c), { ...drafts[c], at });
            markSent(weekend);
          }}
        />
      )}

      <Box sx={{ mt: 3 }}>
        <Button href={routeHref({ page: 'season', year })} color="inherit" sx={{ color: colors.muted }}>
          ← {year} season
        </Button>
      </Box>
    </>
  );
}

function Summary({ picks, calls, choices, byNumber }: { picks: Picks; calls: ReturnType<typeof callsForSession>; choices: ReturnType<typeof choicesForSession>; byNumber: Map<number, DriverRef> }) {
  if (!picks.top.some((x) => x != null)) return <Typography sx={{ color: colors.muted }}>No picks made.</Typography>;
  return <PickRows picks={picks} calls={calls} choices={choices} driver={(n) => (byNumber.has(n) ? `${byNumber.get(n)!.name} #${n}` : `#${n}`)} />;
}

function countdown(ms: number): string {
  if (!(ms > 0)) return '';
  const h = Math.floor(ms / 3600_000);
  const m = Math.floor((ms % 3600_000) / 60_000);
  return h >= 48 ? ` (in ${Math.floor(h / 24)} days)` : h >= 1 ? ` (in ${h}h ${m}m)` : ` (in ${m} min)`;
}
