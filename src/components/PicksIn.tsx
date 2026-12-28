/**
 * Who's playing, and who has sent their picks: never what they picked.
 * On the championship page, from the first sign-ups until each weekend closes.
 */
import { Box, Paper, Stack, Typography } from '@mui/material';
import { Panel } from './ui';
import { areSeasonPicksOpen, arePicksOpen, ChampionshipData } from '../lib/championship';
import type { SeasonStory } from '../lib/story';
import { colors } from '../theme';

type Grid = NonNullable<ChampionshipData['grid']>;
interface Props {
  season: SeasonStory;
  grid: Grid;
  isMe: (player: string) => boolean;
}

function Names({ of, isMe }: { of: Grid; isMe: (player: string) => boolean }) {
  return (
    <>
      {of.map((p, i) => (
        <span key={p.player}>
          {i > 0 && ', '}
          <Box component="span" sx={{ fontWeight: 700, wordBreak: 'break-word' }}>{p.player}</Box>
          {isMe(p.player) && <Box component="span" sx={{ color: colors.muted }}> (you)</Box>}
        </span>
      ))}
    </>
  );
}

/** Before there's a table: everyone who has joined, and their season picks once those are open. */
export function OnTheGrid({ season, grid, isMe }: Props) {
  if (!grid.length) return null;
  const open = areSeasonPicksOpen(season);
  return (
    <Panel title={`🏁 On the grid: ${grid.length} ${grid.length === 1 ? 'player' : 'players'}`} caption={`In the order they joined.${open ? ' A tick appears a few minutes after someone sends their season picks. What they picked stays secret until picks close.' : ''}`}>
      {grid.map((p) => {
        const sent = p.sent.includes('season');
        return (
          <Stack key={p.player} direction="row" spacing={1.5} alignItems="baseline" justifyContent="space-between" sx={{ py: 1.1, borderTop: `1px solid ${colors.border}`, '&:first-of-type': { borderTop: 'none' } }}>
            <Typography sx={{ minWidth: 0 }}><Names of={[p]} isMe={isMe} /></Typography>
            {open && <Typography variant="body2" sx={{ flexShrink: 0, fontWeight: sent ? 700 : 400, color: sent ? '#3ddc84' : colors.muted }}>{sent ? 'Season picks in ✓' : 'Still thinking 🤔'}</Typography>}
          </Stack>
        );
      })}
    </Panel>
  );
}

/** While a weekend's picks are open: whose are in, and who everyone is waiting for. */
export function WeekendPicksIn({ season, grid, isMe }: Props) {
  const event = season.events.find((e) => arePicksOpen(e));
  if (!event || !grid.length) return null;
  const done = grid.filter((p) => p.sent.includes(event.round));
  const waiting = grid.filter((p) => !p.sent.includes(event.round));
  return (
    <Paper sx={{ p: { xs: 2, md: 2.5 } }}>
      <Typography variant="h6" sx={{ mb: 0.5 }}>
        {event.name.replace(' Grand Prix', ' GP')} picks: {done.length} of {grid.length} in
      </Typography>
      {done.length > 0 && <Typography>✅ In: <Names of={done} isMe={isMe} /></Typography>}
      <Typography>{waiting.length ? <>⏳ Still to come: <Names of={waiting} isMe={isMe} /></> : 'Everyone is ready. Nobody to chase this time.'}</Typography>
    </Paper>
  );
}
