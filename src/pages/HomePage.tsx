/**
 * The front door (#/): what's next, the predictions championship, the latest
 * race and the seasons so far. Shows no results, so it's safe to open at any
 * time. (#/owner turns on owner mode on the way in; #/latest skips to the
 * most recent session.)
 */
import { ReactNode, useEffect, useState } from 'react';
import { Box, Button, Card, CardActionArea, Container, Paper, Stack, Typography } from '@mui/material';
import { ErrorBox, Loading } from '../components/ui';
import { picksCloseAt } from '../lib/championship';
import { loadSeason } from '../lib/data';
import { FIRST_YEAR } from '../lib/f1data';
import { CHOICE_POINTS, POINTS, sentWeekends, useGame } from '../lib/game';
import { HomeState, homeState } from '../lib/home';
import { setOwner } from '../lib/owner';
import type { SeasonEvent, SeasonStory } from '../lib/story';
import { wrappedFinale } from '../lib/wrapped';
import { routeHref, useAsync } from '../hooks';
import { colors } from '../theme';

const DAY = 24 * 3600_000;
const date = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
const dateTime = (t: number) => new Date(t).toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

/** This season and the last, plus the next one's calendar once this one is over. */
async function homeSeasons(): Promise<SeasonStory[]> {
  const year = new Date().getUTCFullYear();
  const [last, current] = await Promise.all([year - 1, year].map((y) => loadSeason(y).catch(() => null)));
  const next = current && wrappedFinale(current.events) ? await loadSeason(year + 1).catch(() => null) : null;
  const found = [last, current, next].filter((s): s is SeasonStory => !!s?.events.length);
  if (!found.length) throw new Error("The calendar couldn't be loaded. Try again in a moment.");
  return found;
}

export default function HomePage() {
  useGame(); // re-render when picks are sent
  useEffect(() => {
    document.title = 'F1 Analysis';
    if (/^#\/?owner\/?$/.test(window.location.hash)) setOwner(true);
  }, []);
  const seasons = useAsync(homeSeasons, 'home');
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  if (seasons.loading) return <Loading label="Loading…" minHeight={400} />;
  if (seasons.error || !seasons.data) return <Container maxWidth="lg" sx={{ py: 5 }}><ErrorBox message={seasons.error ?? 'Nothing to show.'} /></Container>;
  const home = homeState(seasons.data, now);
  return (
    <Container maxWidth="lg" sx={{ py: { xs: 2, md: 4 } }}>
      <Typography component="h1" sx={{ position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>F1 Analysis</Typography>
      {home.next && <Next next={home.next} now={now} />}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: home.game ? '3fr 2fr' : '1fr' }, gap: 2, mt: 2 }}>
        {home.game && <Game game={home.game} />}
        <Stack spacing={2}>
          {home.latest && <Latest latest={home.latest} />}
          <Seasons wrapped={home.wrapped} newest={home.next?.year ?? home.latest?.year ?? FIRST_YEAR} />
        </Stack>
      </Box>
    </Container>
  );
}

/** "March 12 – 14", in the viewer's own language and order. */
function weekendDates(e: SeasonEvent): string {
  const from = new Date(e.sessions[0].dateStart);
  const to = new Date(e.sessions[e.sessions.length - 1].dateStart);
  // formatRange is in every current browser, but not in this project's TypeScript library yet
  const format = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long' }) as Intl.DateTimeFormat & { formatRange(a: Date, b: Date): string };
  return format.formatRange(from, to);
}

function Next({ next, now }: { next: NonNullable<HomeState['next']>; now: number }) {
  const { year, event, live, session } = next;
  const race = event.sessions.find((s) => s.code === 'R') ?? event.sessions[event.sessions.length - 1];
  // calendar days where the viewer is, so "tomorrow" means tomorrow
  const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(Date.parse(race.dateStart)) - midnight(now)) / DAY);
  const running = Date.parse(session.dateStart) <= now;
  return (
    <Box sx={{ borderRadius: 2.5, p: { xs: 2.5, md: 4 }, color: '#fff', background: `linear-gradient(170deg, ${colors.accent} 0%, #8a0300 100%)`, display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, justifyContent: 'space-between', alignItems: { sm: 'flex-end' }, gap: 2 }}>
      <Box sx={{ minWidth: 0 }}>
        <Typography sx={{ fontWeight: 700, fontSize: 14 }}>
          {live ? 'This weekend' : 'Next race'} · Round {event.round} of {year}
        </Typography>
        <Typography component="h2" sx={{ fontWeight: 900, fontSize: { xs: 38, md: 60 }, lineHeight: 1, letterSpacing: '-0.02em', my: 1 }}>
          {event.name}
        </Typography>
        <Typography sx={{ fontSize: 17 }}>
          {weekendDates(event)}
          {event.sessions.some((s) => s.code === 'S') && ' · Sprint weekend'}
        </Typography>
        <Typography sx={{ mt: 0.5, opacity: 0.9 }}>
          {running ? `${session.name} is on now` : live ? `Next: ${session.name}, ${dateTime(Date.parse(session.dateStart))}` : `Race starts ${dateTime(Date.parse(race.dateStart))}, your time`}
        </Typography>
      </Box>
      {days >= 1 && (
        <Stack direction={{ xs: 'row', sm: 'column' }} alignItems={{ xs: 'baseline', sm: 'flex-end' }} spacing={{ xs: 1, sm: 0 }} sx={{ flexShrink: 0 }}>
          <Typography sx={{ fontWeight: 900, fontSize: { xs: 44, md: 72 }, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>{days}</Typography>
          <Typography sx={{ fontWeight: 700 }}>{days === 1 ? 'day' : 'days'} to the race</Typography>
        </Stack>
      )}
    </Box>
  );
}

function Game({ game: { year, moment } }: { game: NonNullable<HomeState['game']> }) {
  const sent = sentWeekends();
  const rules = routeHref({ page: 'how-it-works', year });
  const table = routeHref({ page: 'league', year });
  const weekendButton = (e: SeasonEvent) => ({ label: `${sent[`${year}/${e.round}`] ? 'Change' : 'Make'} your ${e.name.replace(' Grand Prix', ' GP')} picks`, href: routeHref({ page: 'picks', year, round: e.round }) });

  let status: ReactNode;
  let main: { label: string; href: string };
  const others: { label: string; href: string }[] = [];
  if (moment.kind === 'soon') {
    status = <>Season picks open <b>{date(moment.opensAt)}</b>. Until then, see how it works.</>;
    main = { label: 'How it works', href: rules };
  } else {
    if (moment.kind === 'season-picks') {
      status = <>Season picks are open until <b>{dateTime(moment.closesAt)}</b>.{moment.weekend && ' The first weekend’s picks are open too, and close at the same time.'}</>;
      main = { label: `${sent[`${year}/season`] ? 'Change' : 'Make'} your season picks`, href: routeHref({ page: 'season-picks', year }) };
      if (moment.weekend) others.push(weekendButton(moment.weekend));
    } else if (moment.kind === 'weekend-picks') {
      status = <>{moment.weekend.name} picks are open until <b>{dateTime(picksCloseAt(moment.weekend)!)}</b>.</>;
      main = weekendButton(moment.weekend);
      others.push({ label: 'See the standings', href: table });
    } else {
      status = moment.over ? <>The {year} championship is over. See who called it best.</> : 'Picks are closed for now. The next weekend’s open two weeks before it starts.';
      main = { label: 'See the standings', href: table };
    }
    others.push({ label: 'How it works', href: rules });
  }
  return (
    <Paper sx={{ p: { xs: 2.5, md: 3.5 }, display: 'flex', flexDirection: 'column' }}>
      <Typography component="h2" variant="h4" sx={{ fontWeight: 800, fontSize: { xs: 28, md: 36 }, lineHeight: 1.1 }}>
        🏆 Predictions championship {year}
      </Typography>
      <Typography sx={{ color: colors.muted, fontSize: 17, mt: 1 }}>Guess the top three before each weekend, score points, and beat your friends over the whole season.</Typography>
      <Stack direction="row" spacing={{ xs: 2, md: 4 }} sx={{ mt: 2.5 }}>
        {([[POINTS.exact, 'right driver, right place'], [POINTS.inTop3, 'right driver, wrong place'], [`${POINTS.call}–${CHOICE_POINTS.driver}`, 'each bonus question']] as const).map(([n, what]) => (
          <Box key={what} sx={{ flex: { xs: 1, md: '0 1 130px' } }}>
            <Typography sx={{ fontWeight: 900, fontSize: 30, lineHeight: 1 }}>{n}<Box component="span" sx={{ fontSize: 14, fontWeight: 700, ml: 0.5 }}>pts</Box></Typography>
            <Typography variant="body2" sx={{ color: colors.muted, lineHeight: 1.3, mt: 0.5 }}>{what}</Typography>
          </Box>
        ))}
      </Stack>
      <Typography sx={{ mt: 2.5, mb: 2.5 }}>{status}</Typography>
      <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ gap: 1, flexWrap: 'wrap', mt: 'auto' }}>
        <Button variant="contained" size="large" href={main.href} sx={{ textTransform: 'none', fontWeight: 800 }}>{main.label} →</Button>
        {others.map((o) => (
          <Button key={o.href} variant="outlined" color="inherit" size="large" href={o.href} sx={{ textTransform: 'none', fontWeight: 700, borderColor: colors.border }}>{o.label}</Button>
        ))}
      </Stack>
    </Paper>
  );
}

function Latest({ latest: { year, event, code } }: { latest: NonNullable<HomeState['latest']> }) {
  const session = event.sessions.find((s) => s.code === code)!;
  return (
    <Card>
      <CardActionArea href={routeHref({ page: 'session', year, round: event.round, code })} sx={{ p: 2.5 }}>
        <Typography variant="body2" sx={{ color: colors.muted }}>Latest analysis</Typography>
        <Typography component="h2" sx={{ fontWeight: 800, fontSize: 22, lineHeight: 1.2, mt: 0.25 }}>
          {event.name} {year}
        </Typography>
        <Typography sx={{ color: colors.muted }}>{session.name}: {code === 'R' || code === 'S' ? 'strategy, pace' : 'lap times'}, telemetry and radio</Typography>
        <Typography sx={{ color: colors.accent, fontWeight: 700, mt: 1 }}>Open it →</Typography>
      </CardActionArea>
    </Card>
  );
}

function Seasons({ wrapped, newest }: { wrapped: number | null; newest: number }) {
  const years = Array.from({ length: newest - FIRST_YEAR + 1 }, (_, i) => newest - i);
  return (
    <Paper sx={{ p: 2.5 }}>
      <Typography component="h2" sx={{ fontWeight: 800, fontSize: 22, mb: 1.5 }}>Seasons</Typography>
      {wrapped && (
        <Button fullWidth variant="outlined" color="inherit" href={routeHref({ page: 'wrapped', year: wrapped })} sx={{ textTransform: 'none', fontWeight: 700, borderColor: colors.border, mb: 1 }}>
          🎁 {wrapped} Wrapped: the season in two minutes
        </Button>
      )}
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(52px, 1fr))', gap: 1 }}>
        {years.map((y) => (
          <Button key={y} color="inherit" href={routeHref({ page: 'season', year: y })} sx={{ fontWeight: 700, border: `1px solid ${colors.border}`, minWidth: 0, px: 0.5 }}>{y}</Button>
        ))}
      </Box>
    </Paper>
  );
}
