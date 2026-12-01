/**
 * The weekend bar at the top of every session page: where you are
 * (2026 › Qatar GP, with ‹ › to the previous and next weekends), the
 * weekend's sessions (🔒 while their result is hidden) and the No Spoilers
 * experiences for this session (Watch it unfold, Reveal, Picks).
 */
import { Box, Chip, IconButton, Link, Stack, Tooltip, Typography } from '@mui/material';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import LockIcon from '@mui/icons-material/Lock';
import PlayCircleIcon from '@mui/icons-material/PlayCircle';
import ReplayIcon from '@mui/icons-material/Replay';
import type { SeasonEvent, SessionStory } from '../lib/story';
import { loadSeason } from '../lib/data';
import { routeHref, useAsync } from '../hooks';
import { SPOILER_CODES, useSpoilers } from '../lib/spoilers';
import { colors } from '../theme';

const SHORT: Record<string, string> = { FP1: 'FP1', FP2: 'FP2', FP3: 'FP3', SQ: 'Sprint quali', S: 'Sprint', Q: 'Quali', R: 'Race' };

/** The session to open for a weekend: the race if it's run, else the latest finished one. */
export function defaultSession(e: SeasonEvent, now = Date.now()): string | null {
  const done = e.sessions.filter((s) => Date.parse(s.dateEnd) < now);
  return done.find((s) => s.code === 'R')?.code ?? done[done.length - 1]?.code ?? null;
}

interface Props {
  story: SessionStory;
  hidden: boolean;
  /** The open tab or experience, to highlight it. */
  current: string | null;
}

export default function WeekendBar({ story, hidden, current }: Props) {
  const { year, round, code, kind } = story.meta;
  const season = useAsync(() => loadSeason(year), `season-${year}`);
  const spoilers = useSpoilers();
  const events = season.data?.events ?? [];
  const index = events.findIndex((e) => e.round === round);
  const event = events[index];
  const now = Date.now();
  const neighbour = (step: number) => {
    for (let i = index + step; i >= 0 && i < events.length; i += step) {
      const c = defaultSession(events[i], now);
      if (c) return { e: events[i], code: c };
    }
    return null;
  };
  const prev = index >= 0 ? neighbour(-1) : null;
  const next = index >= 0 ? neighbour(1) : null;
  const href = (r: number, c: string, tab?: string) => routeHref({ page: 'session', year, round: r, code: c, ...(tab ? { tab } : {}) });
  const experiences = SPOILER_CODES.has(code)
    ? [
        ...(kind === 'race' && story.circuit ? [{ id: 'unfold', label: 'Watch it unfold', icon: <PlayCircleIcon fontSize="small" /> }] : []),
        { id: 'reveal', label: hidden ? 'Reveal' : 'Replay the reveal', icon: <ReplayIcon fontSize="small" /> },
        { id: 'picks', label: hidden ? 'Make your picks' : 'Predictions', icon: <span style={{ fontSize: 14, paddingLeft: 6 }}>🎯</span> },
      ]
    : [];

  return (
    <Box sx={{ mb: 2.5, pb: 1.5, borderBottom: `1px solid ${colors.border}` }}>
      {/* Breadcrumb with previous / next weekend */}
      <Stack direction="row" alignItems="center" spacing={0.5} sx={{ mb: 1 }}>
        <Tooltip title={prev ? `Previous: ${prev.e.name}` : ''}>
          <span>
            <IconButton size="small" disabled={!prev} href={prev ? href(prev.e.round, prev.code) : undefined} aria-label="Previous weekend">
              <ChevronLeftIcon />
            </IconButton>
          </span>
        </Tooltip>
        <Typography variant="body2" sx={{ color: colors.muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          <Link href={routeHref({ page: 'season', year })} color="inherit" underline="hover">
            {year}
          </Link>
          {' › '}
          <Typography component="span" variant="body2" sx={{ color: colors.text, fontWeight: 700 }}>
            R{round} · {event?.name ?? story.meta.event}
          </Typography>
        </Typography>
        <Tooltip title={next ? `Next: ${next.e.name}` : ''}>
          <span>
            <IconButton size="small" disabled={!next} href={next ? href(next.e.round, next.code) : undefined} aria-label="Next weekend">
              <ChevronRightIcon />
            </IconButton>
          </span>
        </Tooltip>
      </Stack>

      <Stack direction={{ xs: 'column', md: 'row' }} spacing={{ xs: 1, md: 2 }} alignItems={{ md: 'center' }}>
        {/* The weekend's sessions */}
        <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
          {(event?.sessions ?? []).map((s) => {
            const done = Date.parse(s.dateEnd) < now;
            const locked = done && spoilers.isHidden(year, round, s.code, s.dateEnd);
            const active = s.code === code;
            return (
              <Chip
                key={s.code}
                size="small"
                label={SHORT[s.code] ?? s.code}
                title={s.name}
                icon={locked ? <LockIcon sx={{ fontSize: '14px !important' }} /> : undefined}
                component="a"
                href={done ? href(round, s.code) : undefined}
                clickable={done}
                disabled={!done}
                color={active ? 'primary' : 'default'}
                variant={active ? 'filled' : 'outlined'}
              />
            );
          })}
        </Stack>

        {/* What you can do with this session */}
        {experiences.length > 0 && (
          <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75, pl: { md: 2 }, borderLeft: { md: `1px solid ${colors.border}` } }}>
            {experiences.map((x) => (
              <Chip
                key={x.id}
                size="small"
                icon={x.icon}
                label={x.label}
                component="a"
                href={href(round, code, x.id)}
                clickable
                variant={current === x.id ? 'filled' : 'outlined'}
                sx={{ borderColor: colors.accent, ...(current === x.id ? { bgcolor: 'rgba(225,6,0,0.25)' } : {}) }}
              />
            ))}
            {!hidden && current && EXPERIENCES_SET.has(current) && (
              <Chip size="small" label="Back to the story" component="a" href={href(round, code)} clickable variant="outlined" />
            )}
          </Stack>
        )}
      </Stack>
    </Box>
  );
}

const EXPERIENCES_SET = new Set(['reveal', 'unfold', 'picks']);
