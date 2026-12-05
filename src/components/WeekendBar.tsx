/**
 * Getting around a weekend:
 * - WeekendPicker sits in the top bar: ‹ 2026 · R22 Qatar GP ▾ › with the
 *   previous / next weekend arrows and a menu of every weekend (any year).
 *   Once the final race is run, the season's Wrapped is its last "weekend".
 * - SessionChips sit under the session title: the weekend's sessions, with a
 *   🔒 while a result is hidden.
 */
import { useEffect, useState } from 'react';
import { Box, Button, Chip, Divider, IconButton, ListSubheader, Menu, MenuItem, Stack, Tooltip, Typography } from '@mui/material';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import LockIcon from '@mui/icons-material/Lock';
import type { SeasonEvent } from '../lib/story';
import { loadSeason } from '../lib/data';
import { FIRST_YEAR } from '../lib/f1data';
import { navigate, Route, routeHref, useAsync } from '../hooks';
import { useSpoilers } from '../lib/spoilers';
import { colors } from '../theme';
import { picksCloseAt } from '../pages/WeekendPicksPage';
import { wrappedFinale } from '../lib/wrapped';

const SHORT: Record<string, string> = { FP1: 'FP1', FP2: 'FP2', FP3: 'FP3', SQ: 'Sprint quali', S: 'Sprint', Q: 'Quali', R: 'Race' };
const LAST_YEAR = new Date().getUTCFullYear();
const short = (name: string) => name.replace(' Grand Prix', ' GP');

/** The session to open for a weekend: the race if it's run, else the latest finished one. */
export function defaultSession(e: SeasonEvent, now = Date.now()): string | null {
  const done = e.sessions.filter((s) => Date.parse(s.dateEnd) < now);
  return done.find((s) => s.code === 'R')?.code ?? done[done.length - 1]?.code ?? null;
}

/** ‹ 2026 · R22 Qatar GP ▾ ›: the one place to choose a weekend. */
export function WeekendPicker({ route }: { route: Route }) {
  const year = route.page === 'latest' ? LAST_YEAR : route.year;
  const round = route.page === 'session' || route.page === 'picks' ? route.round : null;
  const season = useAsync(() => loadSeason(year), `season-${year}`);
  const events = season.data?.events ?? [];
  const index = round == null ? -1 : events.findIndex((e) => e.round === round);
  const event = index >= 0 ? events[index] : undefined;
  const now = Date.now();

  const isWrapped = route.page === 'wrapped';
  const finale = wrappedFinale(events, now);
  const wrappedHref = routeHref({ page: 'wrapped', year });
  const sessionHref = (r: number, code: string) => routeHref({ page: 'session', year, round: r, code });

  type Target = { label: string; href: string } | null;
  const neighbour = (step: number): Target => {
    const from = isWrapped ? events.length : index;
    if (from < 0) return null;
    for (let i = from + step; i >= 0 && i < events.length; i += step) {
      const code = defaultSession(events[i], now);
      if (code) return { label: events[i].name, href: sessionHref(events[i].round, code) };
    }
    // past the finale: the season's Wrapped
    if (step > 0 && !isWrapped && finale) return { label: `${year} Wrapped`, href: wrappedHref };
    return null;
  };
  const prev = neighbour(-1);
  const next = neighbour(1);

  // The menu can browse another year without leaving the page.
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [menuYear, setMenuYear] = useState(year);
  useEffect(() => setMenuYear(year), [year]);
  const menuSeason = useAsync(() => loadSeason(menuYear), `season-${menuYear}`);
  const close = () => setAnchor(null);
  const menuFinale = wrappedFinale(menuSeason.data?.events ?? [], now);

  const arrow = (target: Target, label: string, icon: React.ReactNode) =>
    (round != null || isWrapped) && (
      <Tooltip title={target ? `${label}: ${target.label}` : ''}>
        <span>
          <IconButton size="small" disabled={!target} href={target?.href} aria-label={`${label} weekend`}>
            {icon}
          </IconButton>
        </span>
      </Tooltip>
    );

  return (
    <Stack direction="row" alignItems="center" spacing={0.25} sx={{ minWidth: 0 }}>
      {arrow(prev, 'Previous', <ChevronLeftIcon />)}
      <Button
        onClick={(e) => setAnchor(e.currentTarget)}
        endIcon={<ArrowDropDownIcon />}
        color="inherit"
        sx={{ textTransform: 'none', fontSize: { xs: 15, md: 17 }, fontWeight: 700, px: 1.25, minWidth: 0, border: `1px solid ${colors.border}`, borderRadius: 2, whiteSpace: 'nowrap', overflow: 'hidden' }}
      >
        <Box component="span" sx={{ color: colors.muted, fontWeight: 500, mr: 0.75, display: event ? { xs: 'none', sm: 'inline' } : 'inline' }}>
          {year}
        </Box>
        {isWrapped ? (
          <Box component="span">🎁 Wrapped</Box>
        ) : event ? (
          <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
            <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' }, color: colors.muted, fontWeight: 500 }}>· </Box>
            R{event.round} {short(event.name)}
          </Box>
        ) : (
          <Box component="span" sx={{ color: colors.muted, fontWeight: 500 }}>Choose a weekend</Box>
        )}
      </Button>
      {arrow(next, 'Next', <ChevronRightIcon />)}

      <Menu anchorEl={anchor} open={!!anchor} onClose={close} slotProps={{ paper: { sx: { maxHeight: 480, minWidth: 260 } } }}>
        <ListSubheader sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', bgcolor: 'background.paper', lineHeight: '44px' }}>
          <IconButton size="small" disabled={menuYear <= FIRST_YEAR} onClick={() => setMenuYear(menuYear - 1)} aria-label="Previous year">
            <ChevronLeftIcon />
          </IconButton>
          <Typography sx={{ fontWeight: 800, color: colors.text }}>{menuYear}</Typography>
          <IconButton size="small" disabled={menuYear >= LAST_YEAR} onClick={() => setMenuYear(menuYear + 1)} aria-label="Next year">
            <ChevronRightIcon />
          </IconButton>
        </ListSubheader>
        <MenuItem
          onClick={() => {
            close();
            navigate({ page: 'season', year: menuYear });
          }}
          sx={{ fontWeight: 700 }}
        >
          {menuYear} season overview
        </MenuItem>
        <Divider />
        {(menuSeason.data?.events ?? []).map((e) => {
          const code = defaultSession(e, now);
          return (
            <MenuItem
              key={e.round}
              disabled={!code}
              selected={menuYear === year && e.round === round}
              onClick={() => {
                close();
                if (code) navigate({ page: 'session', year: menuYear, round: e.round, code });
              }}
            >
              <Box component="span" sx={{ color: colors.muted, width: 36, flexShrink: 0 }}>R{e.round}</Box>
              {e.name}
            </MenuItem>
          );
        })}
        {menuFinale && <Divider />}
        {menuFinale && (
          <MenuItem
            selected={isWrapped && menuYear === year}
            onClick={() => {
              close();
              navigate({ page: 'wrapped', year: menuYear });
            }}
            sx={{ fontWeight: 700 }}
          >
            <Box component="span" sx={{ width: 36, flexShrink: 0 }}>🎁</Box>
            {menuYear} Wrapped
          </MenuItem>
        )}
      </Menu>
    </Stack>
  );
}

/** The weekend's sessions, under the session title. */
export function SessionChips({ year, round, code }: { year: number; round: number; code: string }) {
  const season = useAsync(() => loadSeason(year), `season-${year}`);
  const spoilers = useSpoilers();
  const event = season.data?.events.find((e) => e.round === round);
  const now = Date.now();
  if (!event) return null;
  return (
    <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
      {event.sessions.map((s) => {
        const done = Date.parse(s.dateEnd) < now;
        const locked = done && spoilers.isHidden(year, round, s.code, s.dateEnd);
        const active = s.code === code;
        return (
          <Chip
            key={s.code}
            label={SHORT[s.code] ?? s.code}
            title={s.name}
            icon={locked ? <LockIcon sx={{ fontSize: '15px !important' }} /> : undefined}
            component="a"
            href={done ? routeHref({ page: 'session', year, round, code: s.code }) : undefined}
            clickable={done}
            disabled={!done}
            color={active ? 'primary' : 'default'}
            variant={active ? 'filled' : 'outlined'}
            sx={{ fontWeight: 600 }}
          />
        );
      })}
      {wrappedFinale(season.data?.events ?? [], now)?.round === round && (
        <Chip label="🎁 Wrapped" component="a" href={routeHref({ page: 'wrapped', year })} clickable variant="outlined" sx={{ fontWeight: 600, borderColor: colors.accent }} />
      )}
      {(picksCloseAt(event) ?? 0) > now && (
        <Chip
          label="🎯 Weekend picks"
          component="a"
          href={routeHref({ page: 'picks', year, round })}
          clickable
          variant="outlined"
          sx={{ fontWeight: 600, borderColor: colors.accent }}
        />
      )}
    </Stack>
  );
}
