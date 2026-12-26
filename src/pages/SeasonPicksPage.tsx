/**
 * Season picks (#/2027/season-picks): the champions, the podium of the
 * championship and a few yes/no questions, called before the first race.
 * They open after the car launches and close with the first weekend's picks.
 */
import { ReactNode, useEffect, useState } from 'react';
import { Alert, Box, Button, Chip, Container, MenuItem, Paper, Select, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import SendPicks from '../components/SendPicks';
import { ErrorBox, Loading } from '../components/ui';
import { seasonPicksCloseAt } from '../lib/championship';
import { loadSeason } from '../lib/data';
import { markSent, sentWeekends, useGame } from '../lib/game';
import { DRIVER_FIELDS, emptySeasonPicks, FIELDS, GRIDS, mySeasonPicks, PickField, saveSeasonPicks, SEASON_CALLS, SEASON_MAX, SEASON_PICKS_OPEN, seasonPicksEmail, SeasonPicks } from '../lib/seasonPicks';
import type { SeasonStory } from '../lib/story';
import { HowItWorksLink } from './HowItWorksPage';
import { routeHref, useAsync } from '../hooks';
import { byLastName } from '../lib/story';
import { colors } from '../theme';

const isDriver = (id: PickField) => (DRIVER_FIELDS as readonly string[]).includes(id);
const TOP: PickField[] = ['champion', 'second', 'third'];

export default function SeasonPicksPage({ year }: { year: number }) {
  const season = useAsync(() => loadSeason(year), `season-${year}`);
  useEffect(() => {
    document.title = `${year} season picks · F1 Analysis`;
  }, [year]);
  return (
    <Container maxWidth="md" sx={{ py: { xs: 3, md: 5 } }}>
      {season.loading && <Loading label="Loading the season…" minHeight={300} />}
      {season.error && <ErrorBox message={season.error} />}
      {season.data && (GRIDS[year] ? <Picker season={season.data} /> : <ErrorBox message={`There are no season picks for ${year}.`} />)}
    </Container>
  );
}

function Picker({ season }: { season: SeasonStory }) {
  const { year } = season;
  useGame();
  const key = `${year}/season`;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const openAt = Date.parse(SEASON_PICKS_OPEN[year]);
  const closeAt = seasonPicksCloseAt(season);
  const early = now < openAt;
  const closed = closeAt != null && now >= closeAt;
  const [draft, setDraft] = useState<SeasonPicks>(() => mySeasonPicks(year) ?? emptySeasonPicks());
  const sent = sentWeekends()[key];
  const drivers = GRIDS[year];
  const teams = [...new Set(drivers.map((d) => d.team))];
  const picked = FIELDS.some((f) => draft[f.id]);
  const blanks = FIELDS.filter((f) => !draft[f.id]).length + SEASON_CALLS.filter((c) => draft.calls[c.id] == null).length;
  const when = (t: number, time = false) => new Date(t).toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'long', ...(time ? { hour: '2-digit', minute: '2-digit' } : {}) });

  const set = (id: PickField, value: string | null) =>
    setDraft((d) => {
      const next = { ...d, [id]: value };
      // a driver can only finish in one place: picking them again moves them
      if (value && TOP.includes(id)) for (const other of TOP) if (other !== id && next[other] === value) next[other] = null;
      return next;
    });

  const row = (label: string, points: number, control: ReactNode) => (
    <Stack key={label} direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 0.75, sm: 2 }} alignItems={{ sm: 'center' }} sx={{ py: 1.25, borderTop: `1px solid ${colors.border}`, '&:first-of-type': { borderTop: 'none' } }}>
      <Box sx={{ flex: 1 }}>
        <Typography component="span" sx={{ fontWeight: 600 }}>{label}</Typography>
        <Typography component="span" variant="body2" sx={{ color: colors.muted, whiteSpace: 'nowrap' }}>{' '}{points} pts</Typography>
      </Box>
      {control}
    </Stack>
  );

  return (
    <>
      <Typography variant="overline" sx={{ color: colors.accent }}>
        {year} · Season picks 🔮
      </Typography>
      <Typography variant="h2" component="h1" sx={{ fontSize: { xs: 34, md: 52 }, lineHeight: 1.05, mb: 1 }}>
        Call the season
      </Typography>
      <Typography sx={{ color: colors.muted, mb: 3 }}>
        {early
          ? `Not open yet: you can make these picks from ${when(openAt)}, once the new cars are out.`
          : closed
            ? "Season picks are closed. Everyone's are on the championship page, and the points are paid when the last race is run."
            : `Who wins it all, called before anyone has raced. Up to ${SEASON_MAX} points, paid when the last race is run. Picks close when the first qualifying starts${closeAt ? `: ${when(closeAt, true)}` : ''}.`}
      </Typography>

      <Box sx={{ mt: -1.5, mb: 3 }}>
        <HowItWorksLink year={year} />
      </Box>

      {sent && !early && (
        <Alert severity="success" sx={{ mb: 2 }}>
          Picks saved, email drafted {new Date(sent).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}.{' '}
          {closed ? 'Good luck!' : 'Make sure you pressed Send. Changed your mind? Edit and send again: the last email before they close counts.'}
        </Alert>
      )}

      {!early && !closed && (
        <>
          <Paper variant="outlined" sx={{ p: 2, mb: 2, bgcolor: 'rgba(255,255,255,0.02)' }}>
            <Typography variant="h6">The championships</Typography>
            <Typography variant="body2" sx={{ color: colors.muted, mb: 0.5 }}>For 2nd and 3rd, a driver in the top three but in the wrong place still earns 5.</Typography>
            <Box>
              {FIELDS.map((f) =>
                row(
                  f.label,
                  f.points,
                  <Select
                    size="small"
                    displayEmpty
                    value={draft[f.id] ?? ''}
                    onChange={(e) => set(f.id, (e.target.value as string) || null)}
                    inputProps={{ 'aria-label': f.label }}
                    renderValue={(v) => (v ? drivers.find((d) => isDriver(f.id) && d.code === v)?.name ?? v : <span style={{ color: colors.muted }}>{isDriver(f.id) ? 'Pick a driver' : 'Pick a team'}</span>)}
                    sx={{ width: { xs: '100%', sm: 240 } }}
                  >
                    <MenuItem value="">
                      <em>No pick</em>
                    </MenuItem>
                    {isDriver(f.id)
                      ? [...drivers].sort(byLastName).map((d) => (
                          <MenuItem key={d.code} value={d.code}>
                            {d.name}
                            <Typography component="span" variant="caption" sx={{ color: colors.muted, ml: 1 }}>{d.team}</Typography>
                          </MenuItem>
                        ))
                      : teams.map((t) => <MenuItem key={t} value={t}>{t}</MenuItem>)}
                  </Select>
                )
              )}
            </Box>
          </Paper>
          <Paper variant="outlined" sx={{ p: 2, mb: 2, bgcolor: 'rgba(255,255,255,0.02)' }}>
            <Typography variant="h6" sx={{ mb: 0.5 }}>Yes or no</Typography>
            <Box>
              {SEASON_CALLS.map((c) =>
                row(
                  c.question,
                  5,
                  <ToggleButtonGroup size="small" exclusive value={draft.calls[c.id] ?? null} onChange={(_, v) => setDraft((d) => ({ ...d, calls: { ...d.calls, [c.id]: v } }))} aria-label={c.question}>
                    <ToggleButton value={true} sx={{ px: 2 }}>Yes</ToggleButton>
                    <ToggleButton value={false} sx={{ px: 2 }}>No</ToggleButton>
                  </ToggleButtonGroup>
                )
              )}
            </Box>
          </Paper>
          {picked && blanks > 0 && (
            <Typography variant="body2" sx={{ color: colors.muted, mb: 1.5 }}>
              {blanks} still blank. You can send them like this, but blanks score nothing.
            </Typography>
          )}
          <SendPicks
            picked={picked}
            sent={!!sent}
            build={(inbox, player) => seasonPicksEmail(inbox, { v: 1, n: player, y: year, p: draft })}
            onSend={() => {
              saveSeasonPicks(year, draft);
              markSent(key);
            }}
          />
        </>
      )}

      {closed && mySeasonPicks(year) && (
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Typography variant="h6" sx={{ mb: 1 }}>Your picks on this device</Typography>
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }}>
            {FIELDS.map((f) => draft[f.id] && <Chip key={f.id} size="small" variant="outlined" label={`${f.label}: ${draft[f.id]}`} />)}
          </Stack>
        </Paper>
      )}

      <Stack direction="row" spacing={1} sx={{ mt: 3 }}>
        <Button href={routeHref({ page: 'season', year })} color="inherit" sx={{ color: colors.muted }}>
          ← {year} season
        </Button>
        {closed && <Button href={routeHref({ page: 'league', year })}>See everyone's picks →</Button>}
      </Stack>
    </>
  );
}
