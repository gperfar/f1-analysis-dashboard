/**
 * The predictions championship in full (#/2025/league): the table with places
 * gained and lost, the title fight week by week, and every weekend's winner.
 * Tapping a name opens that player's picks (#/2025/league/Ana).
 * Sessions hidden by No Spoilers are left out everywhere on the page.
 */
import { useEffect, useState } from 'react';
import { Box, Button, ButtonBase, Chip, Container, Link, Paper, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import GameActions from '../components/GameActions';
import InviteFriends from '../components/InviteFriends';
import PickRows from '../components/PickRows';
import { OnTheGrid, WeekendPicksIn } from '../components/PicksIn';
import Plot from '../components/Plot';
import { ErrorBox, Loading, Panel } from '../components/ui';
import { loadChampionship, loadSeason } from '../lib/data';
import { ChampionshipData, seasonPayout, standingsHistory, WeekendStanding } from '../lib/championship';
import { homeState } from '../lib/home';
import { isHidden, useSpoilers } from '../lib/spoilers';
import { callsForSession, choicesForSession, isLeagueMe, leaguePlayer, setLeaguePlayer, useGame } from '../lib/game';
import { DRIVER_FIELDS, GRIDS, SeasonOutcome, seasonOutcome, scoreSeason, SEASON_MAX, SeasonScoreItem } from '../lib/seasonPicks';
import { spoilerSafe } from '../lib/spoilerSafe';
import type { SeasonStory } from '../lib/story';
import { routeHref, useAsync } from '../hooks';
import { colors } from '../theme';

/** Easy to tell apart on a dark background; players keep theirs all season. */
const PALETTE = ['#e10600', '#27a3ff', '#ffd12e', '#3ddc84', '#c77dff', '#ff8a3d', '#ff5fa2', '#4dd8d0', '#b5e04a', '#f0f0ec', '#8f9bff', '#c8a27a'];
const shortName = (event: string) => event.replace(' Grand Prix', ' GP');
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default function LeaguePage({ year, player }: { year: number; player?: string }) {
  useSpoilers(); // re-render when sessions are revealed
  const season = useAsync(() => loadSeason(year), `season-${year}`);
  const league = useAsync(() => loadChampionship(year), `championship-${year}`);
  const ready = !season.loading && !league.loading;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [ready]);
  if (season.error) return <ErrorBox message={String(season.error)} />;
  if (season.loading || league.loading || !season.data) return <Loading label="Loading the championship" />;
  return (
    <Container maxWidth="lg" sx={{ py: { xs: 3, md: 5 } }}>
      <League season={season.data} data={league.data ?? null} player={player} />
    </Container>
  );
}

function League({ season, data, player }: { season: SeasonStory; data: ChampionshipData | null; player?: string }) {
  useGame(); // re-render when the nickname or "This is me" changes
  const hidden = (round: number, code: string) =>
    isHidden(season.year, round, code, season.events.find((e) => e.round === round)?.sessions.find((s) => s.code === code)?.dateEnd);
  const outcome = seasonOutcome(spoilerSafe(season, isHidden).season, data?.season?.pastWinners ?? []);
  const payout = data ? seasonPayout(data, outcome) : null;
  const history = data ? standingsHistory(data, (round, code) => !hidden(round, code), payout) : [];

  const back = (
    <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
      <Button href={routeHref({ page: 'season', year: season.year })} size="small" sx={{ ml: -1 }}>
        ← {season.year} season
      </Button>
    </Stack>
  );
  const game = homeState([season]).game;
  const actions = game && (
    <Paper sx={{ mt: 2.5, mb: 3, px: { xs: 2, md: 2.5 }, pb: { xs: 2, md: 2.5 }, pt: 0.01 }}>
      <GameActions game={game} onStandings />
    </Paper>
  );
  const invite = game && <InviteFriends />;
  const grid = game ? data?.grid ?? [] : [];
  const picksIn = (isMe: (p: string) => boolean) => !!grid.length && <Box sx={{ mb: 3, '&:empty': { display: 'none' } }}><WeekendPicksIn season={season} grid={grid} isMe={isMe} /></Box>;
  if (!history.length && data?.season) {
    // season picks are in, but no weekend has been scored (or revealed) yet
    const names = [...new Set([...data.season.entries, ...grid].map((e) => e.player))].sort((a, b) => a.localeCompare(b));
    const colorOf = new Map(names.map((p, i) => [p, PALETTE[i % PALETTE.length]]));
    const isMe = (p: string) => isLeagueMe(season.year, p, names);
    if (player) return <SeasonOnlyPlayer player={player} data={data} outcome={outcome} year={season.year} />;
    return (
      <Box>
        {back}
        <Typography variant="h4" sx={{ fontWeight: 800 }}>🏆 Predictions championship {season.year}</Typography>
        <Typography sx={{ color: colors.muted, fontSize: 18, mt: 1, mb: 3, maxWidth: 820 }}>The season picks are in. The table starts once the first weekend is scored and revealed.</Typography>
        {actions}
        {picksIn(isMe)}
        <SeasonPicksTable data={data} outcome={outcome} colorOf={colorOf} isMe={isMe} year={season.year} />
        {invite}
      </Box>
    );
  }
  if (!history.length) {
    const isMe = (p: string) => isLeagueMe(season.year, p, grid.map((g) => g.player));
    return (
      <Box>
        {back}
        <Typography variant="h4" sx={{ fontWeight: 800 }}>🏆 Predictions championship {season.year}</Typography>
        <Typography sx={{ color: colors.muted, mt: 1, maxWidth: 640 }}>
          {data?.weekends.length
            ? 'The weekends played so far are still hidden by No Spoilers. Reveal them to see the table.'
            : 'The standings start here once the first weekend is scored.'}
        </Typography>
        {actions}
        {picksIn(isMe)}
        <OnTheGrid season={season} grid={grid} isMe={isMe} />
        {invite}
      </Box>
    );
  }

  const latest = history[history.length - 1];
  const players = [...new Set(history.flatMap((h) => h.table.map((r) => r.player)))];
  const colorOf = new Map([...players].sort((a, b) => a.localeCompare(b)).map((p, i) => [p, PALETTE[i % PALETTE.length]]));
  const [first, second] = latest.table;
  const isMe = (p: string) => isLeagueMe(season.year, p, players);
  if (player) return <Player player={player} season={season} outcome={outcome} data={data!} history={history} hidden={hidden} colorOf={colorOf} isMe={isMe} />;

  return (
    <Box>
      {back}
      <Typography variant="h4" sx={{ fontWeight: 800 }}>🏆 Predictions championship {season.year}</Typography>
      <Typography sx={{ color: colors.muted, fontSize: 18, mt: 1, maxWidth: 820 }}>
        {plural(history.length, 'weekend')} scored{latest.partial ? ', the last one only in part' : ''}.{' '}
        {second && first.position === second.position
          ? `${latest.table.filter((r) => r.position === 1).map((r) => r.player).join(' and ')} are level at the top on ${first.total} points.`
          : second
            ? `${first.player} leads on ${first.total} points, ${first.total - second.total} ahead of ${second.player}.`
            : `${first.player} has ${first.total} points.`}
      </Typography>
      {actions}
      {picksIn(isMe)}
      {history.some((h) => h.partial) || data!.weekends.length > history.length ? (
        <Paper sx={{ mt: 2, p: 1.5, px: 2, borderLeft: `4px solid ${colors.accent}` }}>
          <Typography variant="body2">
            <b>No Spoilers:</b> sessions you haven't revealed yet are left out of every number on this page.
          </Typography>
        </Paper>
      ) : null}

      <Box sx={{ mt: 3 }}>
        <Table weekend={latest} colorOf={colorOf} isMe={isMe} year={season.year} paid={!!payout} />
      </Box>
      {history.length > 1 && (
        <Box sx={{ mt: 3 }}>
          <TitleFight history={history} players={players} colorOf={colorOf} isMe={isMe} />
        </Box>
      )}
      {data!.season && (
        <Box sx={{ mt: 3 }}>
          <SeasonPicksTable data={data!} outcome={outcome} colorOf={colorOf} isMe={isMe} year={season.year} />
        </Box>
      )}
      <Box sx={{ mt: 3 }}>
        <Weekends history={history} colorOf={colorOf} isMe={isMe} year={season.year} />
      </Box>
      {invite}
    </Box>
  );
}

type Props = { colorOf: Map<string, string>; isMe: (player: string) => boolean };

function Dot({ color }: { color?: string }) {
  return <Box component="span" sx={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', bgcolor: color, mr: 1, flexShrink: 0 }} />;
}

function Moved({ n }: { n: number | null }) {
  if (n == null) return <Box component="span" sx={{ color: colors.muted, fontSize: 12 }}>new</Box>;
  if (n === 0) return <Box component="span" sx={{ color: colors.muted }}>–</Box>;
  return (
    <Box component="span" sx={{ color: n > 0 ? '#3ddc84' : '#ff5a52', fontWeight: 700, whiteSpace: 'nowrap' }} aria-label={n > 0 ? `up ${n}` : `down ${-n}`}>
      {n > 0 ? '▲' : '▼'}
      {Math.abs(n)}
    </Box>
  );
}

function Table({ weekend, colorOf, isMe, year, paid }: Props & { weekend: WeekendStanding; year: number; paid: boolean }) {
  return (
    <Panel title="Standings" caption={`After the ${weekend.event}. Arrows show places gained or lost that weekend. ${paid ? 'Points include the season picks. ' : ''}Tap a name to see their picks.`}>
      <Box
        component="table"
        sx={{
          width: '100%',
          borderCollapse: 'collapse',
          fontVariantNumeric: 'tabular-nums',
          '& th': { color: colors.muted, fontSize: 12, fontWeight: 600, py: 0.5 },
          '& td': { borderTop: `1px solid ${colors.border}`, py: 1 },
          '& th, & td': { textAlign: 'right', pl: { xs: 1, md: 2 } },
          '& th:nth-of-type(-n+3), & td:nth-of-type(-n+3)': { textAlign: 'left', pl: 0 },
          '& .wide': { display: { xs: 'none', sm: 'table-cell' } },
        }}
      >
        <thead>
          <tr>
            <Box component="th" sx={{ width: 32 }} aria-label="Position" />
            <Box component="th" sx={{ width: 40 }} aria-label="Places gained or lost" />
            <th>Player</th>
            <th className="wide">Weekends</th>
            <th>Wins</th>
            <th className="wide">Best</th>
            <th>Last</th>
            <th>Points</th>
          </tr>
        </thead>
        <tbody>
          {weekend.table.map((r) => (
            <tr key={r.player}>
              <Box component="td" sx={{ color: colors.muted, fontWeight: 800 }}>{r.position}</Box>
              <td><Moved n={r.moved} /></td>
              <Box component="td" sx={{ fontWeight: isMe(r.player) ? 800 : 600, wordBreak: 'break-word' }}>
                <Stack direction="row" alignItems="center">
                  <Dot color={colorOf.get(r.player)} />
                  <Link href={routeHref({ page: 'league', year, player: r.player })} color="inherit" sx={{ textDecorationColor: colors.muted, textUnderlineOffset: 3 }}>
                    {r.player}
                  </Link>
                  {isMe(r.player) && <Box component="span" sx={{ color: colors.muted, fontWeight: 400, ml: 0.75 }}>(you)</Box>}
                </Stack>
              </Box>
              <td className="wide">{r.weekends}</td>
              <td>{r.wins}</td>
              <td className="wide">{r.best}</td>
              <Box component="td" sx={{ color: colors.muted }}>{weekend.points.get(r.player) ?? '–'}</Box>
              <Box component="td" sx={{ fontWeight: 800 }}>{r.total}</Box>
            </tr>
          ))}
        </tbody>
      </Box>
    </Panel>
  );
}

function TitleFight({ history, players, colorOf, isMe }: Props & { history: WeekendStanding[]; players: string[] }) {
  const [mode, setMode] = useState<'points' | 'position'>('points');
  const labels = history.map((h) => `R${h.round}`);
  const events = history.map((h) => shortName(h.event));
  const traces = players.filter((p) => history.some((h) => h.table.find((r) => r.player === p)?.weekends)).map((p) => {
    const rows = history.map((h) => h.table.find((r) => r.player === p));
    return {
      type: 'scatter',
      mode: 'lines+markers',
      name: p,
      x: labels,
      // before a player's first weekend there's nothing to draw
      y: rows.map((r) => (!r || !r.weekends ? null : mode === 'points' ? r.total : r.position)),
      line: { color: colorOf.get(p), width: isMe(p) ? 4 : 2.2 },
      marker: { size: 6 },
      customdata: events,
      hovertemplate: mode === 'points' ? `${p}: %{y} pts after the %{customdata}<extra></extra>` : `${p}: P%{y} after the %{customdata}<extra></extra>`,
    };
  });
  return (
    <Panel
      title="The title fight"
      caption="Click a name in the legend to hide it; double-click to show only that player."
      actions={
        <ToggleButtonGroup size="small" exclusive value={mode} onChange={(_, v) => v && setMode(v)}>
          <ToggleButton value="points">Points</ToggleButton>
          <ToggleButton value="position">Position</ToggleButton>
        </ToggleButtonGroup>
      }
    >
      <Plot
        filename={`predictions-${mode}`}
        height={400}
        data={traces}
        layout={{
          yaxis: mode === 'points' ? { title: 'Points', rangemode: 'tozero' } : { title: 'Position', autorange: 'reversed', dtick: 1 },
          xaxis: { type: 'category' },
          legend: { orientation: 'h', y: -0.15 },
          margin: { l: 55, r: 16, t: 10, b: 40 },
        }}
      />
    </Panel>
  );
}

function Weekends({ history, colorOf, isMe, year }: Props & { history: WeekendStanding[]; year: number }) {
  return (
    <Panel title="Weekend by weekend" caption="Newest first. A weekend is won once its race counts.">
      <Stack divider={<Box sx={{ borderTop: `1px solid ${colors.border}` }} />}>
        {[...history].reverse().map((h) => {
          const ranked = [...h.points].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
          return (
            <Box key={h.round} sx={{ py: 1.25 }}>
              <Stack direction="row" justifyContent="space-between" alignItems="baseline" spacing={1}>
                <Typography sx={{ fontWeight: 700 }}>
                  <Box component="span" sx={{ color: colors.muted, mr: 1 }}>R{h.round}</Box>
                  {shortName(h.event)}
                </Typography>
                <Button size="small" href={routeHref({ page: 'session', year, round: h.round, code: 'R' })} sx={{ flexShrink: 0 }}>
                  Race →
                </Button>
              </Stack>
              <Typography variant="body2" sx={{ color: colors.muted, mb: 0.75 }}>
                {h.winners.length
                  ? `🏁 Won by ${h.winners.join(' and ')} with ${h.points.get(h.winners[0])} points`
                  : h.partial
                    ? 'Not all of it revealed yet'
                    : ranked.length < 2
                      ? 'Only one player'
                      : 'No winner yet'}
              </Typography>
              <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
                {ranked.map(([p, pts]) => (
                  <Chip
                    key={p}
                    component="a"
                    clickable
                    href={routeHref({ page: 'league', year, player: p })}
                    size="small"
                    variant="outlined"
                    icon={<Dot color={colorOf.get(p)} />}
                    label={`${p} ${pts}`}
                    sx={{ fontWeight: isMe(p) ? 800 : 500, borderColor: h.winners.includes(p) ? colorOf.get(p) : colors.border, pl: 0.75, '& .MuiChip-icon': { mr: -0.25 } }}
                  />
                ))}
              </Stack>
            </Box>
          );
        })}
      </Stack>
    </Panel>
  );
}

type PlayerProps = Props & { player: string; season: SeasonStory; data: ChampionshipData; outcome: SeasonOutcome; history: WeekendStanding[]; hidden: (round: number, code: string) => boolean };
const SESSION_NAMES: Record<string, string> = { Q: 'Qualifying', R: 'Race', S: 'Sprint', SQ: 'Sprint qualifying' };

/** One player's season: what they picked each weekend and what every pick earned. */
function Player({ player, season, data, outcome, history, hidden, colorOf, isMe }: PlayerProps) {
  const year = season.year;
  const row = history[history.length - 1].table.find((r) => r.player === player);
  const back = (
    <Button href={routeHref({ page: 'league', year })} size="small" sx={{ mb: 1, ml: -1 }}>
      ← Standings
    </Button>
  );
  if (!row) {
    return (
      <Box>
        {back}
        <Typography variant="h4" sx={{ fontWeight: 800 }}>{player}</Typography>
        <Typography sx={{ color: colors.muted, mt: 1 }}>No revealed picks from a player with this name in {year}.</Typography>
      </Box>
    );
  }
  const nameOf = new Map(season.drivers.map((d) => [d.number, d.name]));
  const driver = (n: number) => (nameOf.has(n) ? `${nameOf.get(n)} #${n}` : `#${n}`);

  // how good they are at each part of the game, on the sessions shown
  let exact = 0;
  let places = 0;
  let right = 0;
  let asked = 0;
  for (const w of data.weekends) {
    for (const s of w.sessions) {
      const e = s.entries.find((x) => x.player === player);
      if (!e?.points || hidden(w.round, s.code)) continue;
      e.picks.top.forEach((d, i) => {
        if (d == null) return;
        places++;
        if (e.points![i] === 10) exact++;
      });
      callsForSession(year, w.round, s.code, s.cars ?? 20).forEach((c, i) => {
        if (e.picks.calls[c.id] == null) return;
        asked++;
        if (e.points![3 + i]) right++;
      });
      const yesNo = callsForSession(year, w.round, s.code, s.cars ?? 20).length;
      choicesForSession(year, w.round, s.code).forEach((c, i) => {
        if (e.picks.choices?.[c.id] == null) return;
        asked++;
        if (e.points![3 + yesNo + i]) right++;
      });
    }
  }
  const stats: [string, string][] = [
    ['Position', `P${row.position}`],
    ['Points', String(row.total)],
    ['Weekend wins', String(row.wins)],
    ['Best weekend', String(row.best)],
    ['Exact places', `${exact} of ${places}`],
    ['Questions right', `${right} of ${asked}`],
  ];
  const claimed = leaguePlayer(year) === player;

  return (
    <Box>
      {back}
      <Stack direction="row" alignItems="center" sx={{ flexWrap: 'wrap', columnGap: 2, rowGap: 1 }}>
        <Typography variant="h4" sx={{ fontWeight: 800, wordBreak: 'break-word' }}>
          <Box component="span" sx={{ display: 'inline-block', width: 16, height: 16, borderRadius: '50%', bgcolor: colorOf.get(player), mr: 1.25 }} />
          {player}
        </Typography>
        {isMe(player) ? (
          <Stack direction="row" alignItems="center" spacing={1}>
            <Chip size="small" label="✓ This is you" />
            {claimed && <Button size="small" onClick={() => setLeaguePlayer(year, null)}>Undo</Button>}
          </Stack>
        ) : (
          <Button size="small" variant="outlined" onClick={() => setLeaguePlayer(year, player)}>This is me</Button>
        )}
      </Stack>

      <Box sx={{ mt: 2, display: 'grid', gridTemplateColumns: { xs: 'repeat(3, 1fr)', md: 'repeat(6, 1fr)' }, gap: 1 }}>
        {stats.map(([label, value]) => (
          <Paper key={label} sx={{ p: 1.25 }}>
            <Typography variant="caption" sx={{ color: colors.muted, display: 'block', lineHeight: 1.3 }}>{label}</Typography>
            <Typography sx={{ fontWeight: 800, fontSize: 18 }}>{value}</Typography>
          </Paper>
        ))}
      </Box>

      <SeasonPicksPanel player={player} data={data} outcome={outcome} year={year} />

      <Box sx={{ mt: 3 }}>
        <Panel title="Picks by weekend" caption="Tap a weekend to open it. Right place 10 points, right driver in the wrong place 5, questions 3 to 10.">
          <Stack divider={<Box sx={{ borderTop: `1px solid ${colors.border}` }} />}>
            {[...data.weekends].reverse().map((w, i) => (
              <WeekendRows key={w.round} w={w} player={player} year={year} history={history.find((x) => x.round === w.round)} hidden={hidden} driver={driver} startOpen={i === 0} />
            ))}
          </Stack>
        </Panel>
      </Box>
    </Box>
  );
}

interface WeekendRowsProps {
  w: ChampionshipData['weekends'][number];
  player: string;
  year: number;
  history?: WeekendStanding;
  hidden: (round: number, code: string) => boolean;
  driver: (n: number) => string;
  startOpen: boolean;
}

/** One weekend of a player's picks: a line with the points, which opens to show every pick. */
function WeekendRows({ w, player, year, history, hidden, driver, startOpen }: WeekendRowsProps) {
  const [open, setOpen] = useState(startOpen);
  const total = history?.points.get(player);
  const mine = w.sessions.flatMap((s) => {
    const entry = s.entries.find((x) => x.player === player);
    return entry ? [{ s, entry }] : [];
  });
  return (
    <Box>
      <ButtonBase onClick={() => setOpen(!open)} aria-expanded={open} disabled={!mine.length} sx={{ width: '100%', py: 1.75, gap: 1.5, justifyContent: 'flex-start', textAlign: 'left', font: 'inherit' }}>
        <Typography sx={{ fontWeight: 700, flex: 1 }}>
          <Box component="span" sx={{ color: colors.muted, mr: 1 }}>R{w.round}</Box>
          {shortName(w.event)}
          {history?.winners.includes(player) && ' 🏁'}
        </Typography>
        {!mine.length && <Typography variant="body2" sx={{ color: colors.muted }}>No picks sent</Typography>}
        {mine.length > 0 && total != null && <Typography sx={{ fontWeight: 800, whiteSpace: 'nowrap' }}>{total} pts</Typography>}
        {mine.length > 0 && <Box component="span" aria-hidden sx={{ color: colors.muted, fontSize: 22, lineHeight: 1, transform: open ? 'rotate(90deg)' : 'none', transition: 'transform 150ms' }}>›</Box>}
      </ButtonBase>
      {open && mine.length > 0 && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, columnGap: 6, rowGap: 3, pt: 0.5, pb: 3 }}>
          {mine.map(({ s, entry }) => {
            const isHeld = hidden(w.round, s.code);
            return (
              <Box key={s.code} sx={{ minWidth: 0 }}>
                <Stack direction="row" justifyContent="space-between" alignItems="baseline" sx={{ pb: 0.75, borderBottom: `1px solid ${colors.border}` }}>
                  <Link href={routeHref({ page: 'session', year, round: w.round, code: s.code })} color="inherit" sx={{ fontWeight: 700 }}>{SESSION_NAMES[s.code] ?? s.code}</Link>
                  <Typography variant="body2" sx={{ color: colors.muted }}>{isHeld ? 'Hidden until you reveal it' : entry.points ? `${entry.total} pts` : 'Not scored yet'}</Typography>
                </Stack>
                {!isHeld && (
                  <PickRows
                    picks={entry.picks}
                    calls={callsForSession(year, w.round, s.code, s.cars ?? 20)}
                    choices={choicesForSession(year, w.round, s.code)}
                    driver={driver}
                    points={entry.points}
                    top={s.top}
                    right={s.right}
                  />
                )}
              </Box>
            );
          })}
        </Box>
      )}
    </Box>
  );
}

// -- season picks -------------------------------------------------------------------------

const seasonCaption = (o: SeasonOutcome) =>
  o.complete ? 'Paid: these points are in the table.' : o.races ? `If the season ended today, after ${plural(o.races, 'race')}. The points are only paid when the last race is run.` : 'Points appear once the first race is run, and are paid when the last one is.';

/** Everyone's season picks and what they'd be worth now. */
function SeasonPicksTable({ data, outcome, colorOf, isMe, year }: Props & { data: ChampionshipData; outcome: SeasonOutcome; year: number }) {
  const rows = data.season!.entries.map((e) => ({ ...e, score: scoreSeason(outcome, e.picks) })).sort((a, b) => b.score.total - a.score.total || a.player.localeCompare(b.player));
  return (
    <Panel title="🔮 Season picks" caption={`${seasonCaption(outcome)} Tap a name to see all of them.`}>
      <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', fontVariantNumeric: 'tabular-nums', '& th': { color: colors.muted, fontSize: 12, fontWeight: 600, py: 0.5 }, '& td': { borderTop: `1px solid ${colors.border}`, py: 1 }, '& th, & td': { textAlign: 'left', pr: 1 }, '& th:last-of-type, & td:last-of-type': { textAlign: 'right', pr: 0 } }}>
        <thead>
          <tr>
            <th>Player</th>
            <th>Champion</th>
            <th>Constructors</th>
            <th>{outcome.complete ? 'Points' : 'Today'}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.player}>
              <Box component="td" sx={{ fontWeight: isMe(r.player) ? 800 : 600, wordBreak: 'break-word' }}>
                <Stack direction="row" alignItems="center">
                  <Dot color={colorOf.get(r.player)} />
                  <Link href={routeHref({ page: 'league', year, player: r.player })} color="inherit" sx={{ textDecorationColor: colors.muted, textUnderlineOffset: 3 }}>{r.player}</Link>
                </Stack>
              </Box>
              <td>{r.picks.champion ?? '–'}</td>
              <td>{r.picks.team ?? '–'}</td>
              <Box component="td" sx={{ fontWeight: 800 }}>{outcome.races ? r.score.total : '–'}</Box>
            </tr>
          ))}
        </tbody>
      </Box>
    </Panel>
  );
}

/** One player's season picks, each with how it stands. */
function SeasonPicksPanel({ player, data, outcome, year }: { player: string; data: ChampionshipData; outcome: SeasonOutcome; year: number }) {
  const entry = data.season?.entries.find((e) => e.player === player);
  if (!entry) return null;
  const s = scoreSeason(outcome, entry.picks);
  const names = new Map((GRIDS[year] ?? []).map((d) => [d.code, d.name]));
  const show = (it: SeasonScoreItem) => (it.pick == null ? 'No pick' : (DRIVER_FIELDS as readonly string[]).includes(it.id) ? names.get(it.pick) ?? it.pick : it.pick);
  return (
    <Box sx={{ mt: 3 }}>
      <Panel title={`🔮 Season picks${outcome.races ? ` · ${s.total} of ${SEASON_MAX}${outcome.complete ? '' : ' today'}` : ''}`} caption={seasonCaption(outcome)}>
        {s.items.map((it) => (
          <Stack key={it.id} direction="row" spacing={1.5} alignItems="baseline" sx={{ py: 0.9, borderTop: `1px solid ${colors.border}`, '&:first-of-type': { borderTop: 'none' } }}>
            <Typography variant="body2" sx={{ color: colors.muted, flex: 1 }}>{it.label}</Typography>
            <Typography sx={{ fontWeight: 700, textAlign: 'right', color: it.pick == null ? colors.muted : undefined }}>{show(it)}</Typography>
            <Typography sx={{ width: 40, textAlign: 'right', fontWeight: 800, color: it.points ? '#3ddc84' : colors.muted }}>{!it.known || it.pick == null ? '–' : it.points ? `+${it.points}` : '0'}</Typography>
          </Stack>
        ))}
      </Panel>
    </Box>
  );
}

function SeasonOnlyPlayer({ player, data, outcome, year }: { player: string; data: ChampionshipData; outcome: SeasonOutcome; year: number }) {
  return (
    <Box>
      <Button href={routeHref({ page: 'league', year })} size="small" sx={{ mb: 1, ml: -1 }}>← Standings</Button>
      <Typography variant="h4" sx={{ fontWeight: 800 }}>{player}</Typography>
      {data.season?.entries.some((e) => e.player === player) ? <SeasonPicksPanel player={player} data={data} outcome={outcome} year={year} /> : <Typography sx={{ color: colors.muted, mt: 1 }}>No revealed picks from a player with this name in {year}.</Typography>}
    </Box>
  );
}
