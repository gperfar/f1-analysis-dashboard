import { arePicksOpen } from '../lib/championship';
import { wrappedFinale } from '../lib/wrapped';
import { routeHref } from '../hooks';
import { Box, Card, CardActionArea, Chip, Container, Paper, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { useEffect, useState } from 'react';
import Plot from '../components/Plot';
import { Chapter, ErrorBox, Loading, Panel } from '../components/ui';
import { loadSeason } from '../lib/data';
import type { SeasonStory } from '../lib/story';
import { focusOpacity, useAsync, useFocus } from '../hooks';
import { colors } from '../theme';
import { useSpoilers } from '../lib/spoilers';
import { Championship } from '../components/Predictions';

export default function SeasonPage({ year }: { year: number }) {
  const season = useAsync(() => loadSeason(year), `season-${year}`);
  useEffect(() => {
    document.title = `${year} season · F1 Analysis`;
  }, [year]);
  return (
    <Container maxWidth="lg" sx={{ py: { xs: 3, md: 5 } }}>
      <Typography variant="overline" sx={{ color: colors.accent }}>
        Formula 1 · {year}
      </Typography>
      <Typography variant="h2" component="h1" sx={{ fontSize: { xs: 36, md: 52 }, mb: 1 }}>
        The {year} season
      </Typography>
      {season.loading && <Loading label="Loading the season…" />}
      {season.error && <ErrorBox message={season.error} />}
      {season.data && <SeasonContent season={season.data} />}
    </Container>
  );
}

/**
 * The season with hidden sessions (No Spoilers) taken out: their podium, pole
 * or sprint winner removed, and the standings cut off just before the first
 * hidden scoring session.
 */
function spoilerSafe(season: SeasonStory, isHidden: (year: number, round: number, code: string, end: string) => boolean) {
  const hiddenRounds = new Set<number>();
  const hiddenNames: string[] = [];
  const end = (round: number, code: string) => season.events.find((e) => e.round === round)?.sessions.find((x) => x.code === code)?.dateEnd ?? '';
  const events = season.events.map((e) => {
    const copy = { ...e };
    for (const x of e.sessions) {
      if (!isHidden(season.year, e.round, x.code, x.dateEnd)) continue;
      if (x.code === 'R') {
        copy.podium = [];
        hiddenRounds.add(e.round);
      }
      if (x.code === 'Q') copy.pole = null;
      if (x.code === 'S') copy.sprintWinner = null;
      hiddenNames.push(`${e.name.replace(' Grand Prix', ' GP')} ${x.name.toLowerCase()}`);
    }
    return copy;
  });
  const cutAt = season.standings.labels.findIndex((l) => isHidden(season.year, l.round, l.code, end(l.round, l.code)));
  const cut = <T,>(xs: T[]) => (cutAt < 0 ? xs : xs.slice(0, cutAt));
  const standings = {
    labels: cut(season.standings.labels),
    drivers: season.standings.drivers.map((r) => ({ ...r, points: cut(r.points) })),
    teams: season.standings.teams.map((r) => ({ ...r, points: cut(r.points) })),
  };
  const first = cutAt >= 0 ? season.standings.labels[cutAt] : null;
  const firstHiddenScoring = first ? `the ${first.event.replace(' Grand Prix', ' GP')} ${first.code === 'S' ? 'sprint' : 'race'}` : '';
  return { season: { ...season, events, standings }, hiddenRounds, hiddenNames, standingsCut: cutAt >= 0, firstHiddenScoring };
}

function SeasonContent({ season: full }: { season: SeasonStory }) {
  const spoilers = useSpoilers();
  const { season, hiddenRounds, hiddenNames, standingsCut, firstHiddenScoring } = spoilerSafe(full, spoilers.isHidden);
  const drivers = new Map(season.drivers.map((d) => [d.number, d]));
  const now = Date.now();
  const run = season.events.filter((e) => e.podium.length);
  const last = (p: (number | null)[]) => p[p.length - 1] ?? 0;
  const ranked = [...season.standings.drivers].sort((a, b) => last(b.points) - last(a.points));
  const leader = ranked[0];
  const second = ranked[1];
  const winners = new Map<number, number>();
  run.forEach((e) => winners.set(e.podium[0], (winners.get(e.podium[0]) ?? 0) + 1));
  const topWinner = [...winners].sort((a, b) => b[1] - a[1])[0];

  return (
    <>
      <Typography sx={{ color: colors.muted, fontSize: 18, maxWidth: 820 }}>
        {run.length || !season.events[0]?.sessions.some((s) => Date.parse(s.dateStart) > now)
          ? `${run.length} of ${season.events.length} races run.`
          : `${season.events.length} weekends, starting with the ${season.events[0].name}.`}
        {leader && second && ` ${drivers.get(leader.driver)?.name} leads the championship on ${last(leader.points)} points, ${last(leader.points) - last(second.points)} ahead of ${drivers.get(second.driver)?.name}.`}
        {topWinner && ` ${drivers.get(topWinner[0])?.name} has won the most races (${topWinner[1]}).`}
      </Typography>

      {hiddenNames.length > 0 && (
        <Paper sx={{ mt: 3, p: 1.5, px: 2, borderLeft: `4px solid ${colors.accent}` }}>
          <Typography variant="body2">
            <b>No Spoilers:</b> {hiddenNames.length > 3 ? `${hiddenNames.slice(0, 3).join(', ')} and ${hiddenNames.length - 3} more` : hiddenNames.join(' and ')} {hiddenNames.length > 1 ? 'are' : 'is'} hidden
            {standingsCut ? `; standings are shown as they stood before ${firstHiddenScoring}` : ''}. Reveal a session on its page, or turn No Spoilers off with the eye in the top bar.
          </Typography>
        </Paper>
      )}

      <Hub season={season} hiddenRounds={hiddenRounds} />

      <Box sx={{ mt: 2 }}>
        <Championship season={full} />
      </Box>

      {season.standings.labels.length > 0 && (
        <Chapter id="championship" title="Championship" takeaway="Points after every race and sprint. Click a driver in the legend to hide them; double-click to isolate.">
          <StandingsChart season={season} />
        </Chapter>
      )}

      <Chapter id="calendar" title="Calendar" takeaway={run.length ? 'Pick a weekend to read its story.' : "Each weekend's story appears here once it's run."}>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 1.5 }}>
          {season.events.map((e) => {
            const started = e.sessions.some((s) => Date.parse(s.dateStart) < now);
            const done = e.sessions.filter((s) => Date.parse(s.dateEnd) < now);
            const code = done.find((s) => s.code === 'R') ? 'R' : done[done.length - 1]?.code;
            const winner = drivers.get(e.podium[0]);
            return (
              <Card key={e.round} sx={{ opacity: started ? 1 : 0.5, borderTop: `3px solid ${winner?.color ?? colors.border}` }}>
                <CardActionArea disabled={!code} href={code ? `#/${season.year}/${e.round}/${code}` : undefined} sx={{ p: 1.5, height: '100%' }}>
                  <Typography variant="caption" sx={{ color: colors.muted }}>
                    R{e.round} · {new Date(e.dateStart).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                    {e.sessions.some((s) => s.code === 'S') && ' · Sprint'}
                  </Typography>
                  <Typography variant="subtitle1" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
                    {e.name.replace(' Grand Prix', ' GP')}
                  </Typography>
                  <Typography variant="body2" sx={{ color: colors.muted, mb: 1 }}>
                    {e.location}
                  </Typography>
                  {e.podium.length ? (
                    <Stack direction="row" spacing={0.5}>
                      {e.podium.map((n, i) => {
                        const d = drivers.get(n);
                        return <Chip key={n} size="small" label={`${i + 1}. ${d?.code ?? n}`} sx={{ bgcolor: i === 0 ? d?.color : 'transparent', border: `1px solid ${d?.color ?? colors.border}`, color: i === 0 ? '#fff' : colors.text, fontSize: 11 }} />;
                      })}
                    </Stack>
                  ) : (
                    <Typography variant="body2" sx={{ color: hiddenRounds.has(e.round) ? colors.accent : colors.muted }}>
                      {hiddenRounds.has(e.round) ? 'Result hidden' : started ? 'In progress' : 'Upcoming'}
                    </Typography>
                  )}
                </CardActionArea>
              </Card>
            );
          })}
        </Box>
      </Chapter>

    </>
  );
}

const lastPoints = (p: (number | null)[]) => {
  for (let i = p.length - 1; i >= 0; i--) if (p[i] != null) return p[i]!;
  return 0;
};

/** Top of the season page: latest and next race, then the standings at a glance. */
function Hub({ season, hiddenRounds }: { season: SeasonStory; hiddenRounds: Set<number> }) {
  const drivers = new Map(season.drivers.map((d) => [d.number, d]));
  const now = Date.now();
  const latest = [...season.events].reverse().find((e) => e.sessions.some((s) => Date.parse(s.dateEnd) < now));
  const next = season.events.find((e) => !e.sessions.some((s) => Date.parse(s.dateEnd) < now));
  const picksOpen = season.events.find((e) => arePicksOpen(e, now));
  const latestCode = latest && (latest.sessions.find((s) => s.code === 'R' && Date.parse(s.dateEnd) < now)?.code ?? [...latest.sessions].reverse().find((s) => Date.parse(s.dateEnd) < now)?.code);
  const driverRows = [...season.standings.drivers].map((r) => ({ ...r, total: lastPoints(r.points) })).sort((a, b) => b.total - a.total).slice(0, 10);
  const teamRows = [...season.standings.teams].map((r) => ({ ...r, total: lastPoints(r.points) })).sort((a, b) => b.total - a.total);
  const leaderPts = driverRows[0]?.total ?? 0;
  const teamLeaderPts = teamRows[0]?.total ?? 0;
  const date = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

  return (
    <Box sx={{ mt: 3 }}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.5 }}>
        {latest && latestCode && (
          <Card sx={{ borderLeft: `4px solid ${drivers.get(latest.podium[0])?.color ?? colors.accent}` }}>
            <CardActionArea href={`#/${season.year}/${latest.round}/${latestCode}`} sx={{ p: 2, height: '100%' }}>
              <Typography variant="overline" sx={{ color: colors.muted }}>
                Latest · R{latest.round} · {date(latest.dateStart)}
              </Typography>
              <Typography variant="h5" sx={{ lineHeight: 1.2 }}>
                {latest.name}
              </Typography>
              <Typography variant="body2" sx={{ color: colors.muted, mt: 0.5 }}>
                {latest.podium.length ? `Won by ${drivers.get(latest.podium[0])?.name ?? '?'}, ahead of ${latest.podium.slice(1).map((n) => drivers.get(n)?.code ?? n).join(' and ')}. Read the story →` : hiddenRounds.has(latest.round) ? 'Result hidden. Reveal it when you are ready →' : 'Read the story →'}
              </Typography>
            </CardActionArea>
          </Card>
        )}
        {next ? (
          <Card sx={{ p: 2 }}>
            <Typography variant="overline" sx={{ color: colors.muted }}>
              Next · R{next.round} · {date(next.dateStart)}
            </Typography>
            <Typography variant="h5" sx={{ lineHeight: 1.2 }}>
              {next.name}
            </Typography>
            <Typography variant="body2" sx={{ color: colors.muted, mt: 0.5 }}>
              {next.location}
              {next.sessions.some((s) => s.code === 'S') && ' · Sprint weekend'}
            </Typography>
          </Card>
        ) : wrappedFinale(season.events, now) ? (
          // no champion's name here: the finale may still be hidden
          <Card sx={{ background: `linear-gradient(135deg, ${colors.accent} 0%, #7a0300 100%)`, border: 'none' }}>
            <CardActionArea href={routeHref({ page: 'wrapped', year: season.year })} sx={{ p: 2, height: '100%' }}>
              <Typography variant="overline" sx={{ color: 'rgba(255,255,255,0.8)' }}>
                Season complete
              </Typography>
              <Typography variant="h5" sx={{ lineHeight: 1.2, color: '#fff' }}>
                🎁 {season.year < new Date().getUTCFullYear() ? `Relive ${season.year}: open the Wrapped` : `Your ${season.year} Wrapped is ready`}
              </Typography>
              <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.85)', mt: 0.5 }}>
                The champion, the title fight, the drives of the year and your driver, in cards to swipe through →
              </Typography>
            </CardActionArea>
          </Card>
        ) : (
          <Card sx={{ p: 2 }}>
            <Typography variant="overline" sx={{ color: colors.muted }}>
              Season complete
            </Typography>
            <Typography variant="h5">All races run</Typography>
          </Card>
        )}
      </Box>

      {picksOpen && (
        <Card sx={{ mt: 1.5, border: `1px solid ${colors.accent}` }}>
          <CardActionArea href={`#/${season.year}/${picksOpen.round}/picks`} sx={{ p: 2, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
            <Box>
              <Typography variant="overline" sx={{ color: colors.accent }}>
                🎯 Weekend picks are open
              </Typography>
              <Typography sx={{ fontWeight: 700 }}>
                {picksOpen.name}: pick the grid and the podium before qualifying starts.
              </Typography>
            </Box>
            <Typography sx={{ fontWeight: 800, whiteSpace: 'nowrap' }}>Make your picks →</Typography>
          </CardActionArea>
        </Card>
      )}

      {driverRows.length > 0 && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '3fr 2fr' }, gap: 1.5, mt: 1.5 }}>
          <Panel title="Drivers">
            {driverRows.map((r, i) => {
              const d = drivers.get(r.driver);
              return (
                <Stack key={r.driver} direction="row" spacing={1.5} alignItems="center" sx={{ py: 0.5, borderTop: i ? `1px solid ${colors.border}` : 'none', fontVariantNumeric: 'tabular-nums' }}>
                  <Typography sx={{ width: 22, color: colors.muted, fontWeight: 700 }}>{i + 1}</Typography>
                  <Box sx={{ width: 4, height: 18, bgcolor: d?.color, borderRadius: 1 }} />
                  <Typography sx={{ flex: 1, fontWeight: i === 0 ? 800 : 600 }}>
                    {d?.name ?? r.driver}
                    <Typography component="span" variant="body2" sx={{ color: colors.muted, ml: 1, display: { xs: 'none', sm: 'inline' } }}>
                      {d?.team}
                    </Typography>
                  </Typography>
                  <Typography sx={{ fontWeight: 700 }}>{r.total}</Typography>
                  <Typography variant="body2" sx={{ width: 52, textAlign: 'right', color: colors.muted }}>
                    {i ? `−${leaderPts - r.total}` : ''}
                  </Typography>
                </Stack>
              );
            })}
          </Panel>
          <Panel title="Constructors">
            {teamRows.map((r, i) => (
              <Stack key={r.team} direction="row" spacing={1.5} alignItems="center" sx={{ py: 0.5, borderTop: i ? `1px solid ${colors.border}` : 'none', fontVariantNumeric: 'tabular-nums' }}>
                <Typography sx={{ width: 22, color: colors.muted, fontWeight: 700 }}>{i + 1}</Typography>
                <Box sx={{ width: 4, height: 18, bgcolor: r.color, borderRadius: 1 }} />
                <Typography sx={{ flex: 1, fontWeight: i === 0 ? 800 : 600 }}>{r.team}</Typography>
                <Typography sx={{ fontWeight: 700 }}>{r.total}</Typography>
                <Typography variant="body2" sx={{ width: 52, textAlign: 'right', color: colors.muted }}>
                  {i ? `−${teamLeaderPts - r.total}` : ''}
                </Typography>
              </Stack>
            ))}
          </Panel>
        </Box>
      )}
    </Box>
  );
}

function StandingsChart({ season }: { season: SeasonStory }) {
  const [mode, setMode] = useState<'drivers' | 'teams'>('drivers');
  const { focused } = useFocus();
  const drivers = new Map(season.drivers.map((d) => [d.number, d]));
  const labels = season.standings.labels.map((l) => `R${l.round}${l.code === 'S' ? ' sprint' : ''}`);
  const seenTeams = new Map<string, number>();
  const traces =
    mode === 'drivers'
      ? season.standings.drivers.slice(0, 22).map((row, i) => {
          const d = drivers.get(row.driver);
          const k = seenTeams.get(d?.team ?? '') ?? 0;
          seenTeams.set(d?.team ?? '', k + 1);
          return {
            type: 'scatter',
            mode: 'lines',
            name: d?.code ?? String(row.driver),
            x: labels,
            y: row.points,
            line: { color: d?.color, width: i < 3 ? 3 : 1.6, dash: k > 0 ? 'dot' : 'solid' },
            opacity: focusOpacity(focused, row.driver),
            visible: i < 10 ? true : 'legendonly',
            hovertemplate: `${d?.name}: %{y} pts after %{x}<extra></extra>`,
          };
        })
      : season.standings.teams.map((row) => ({
          type: 'scatter',
          mode: 'lines',
          name: row.team,
          x: labels,
          y: row.points,
          line: { color: row.color, width: 2.5 },
          hovertemplate: `${row.team}: %{y} pts after %{x}<extra></extra>`,
        }));
  return (
    <Panel
      title={mode === 'drivers' ? "Drivers' championship" : "Constructors' championship"}
      actions={
        <ToggleButtonGroup size="small" exclusive value={mode} onChange={(_, v) => v && setMode(v)}>
          <ToggleButton value="drivers">Drivers</ToggleButton>
          <ToggleButton value="teams">Constructors</ToggleButton>
        </ToggleButtonGroup>
      }
    >
      <Plot filename={`championship-${season.year}-${mode}`} height={480} data={traces} layout={{ yaxis: { title: 'Points' }, xaxis: { tickangle: -45 }, legend: { orientation: 'v', x: 1.02, y: 1 }, margin: { l: 55, r: 120, t: 10, b: 70 } }} />
    </Panel>
  );
}
