/**
 * Off-season only (from the final race until the next season's first session):
 * a slim "the season is wrapped" strip on session pages, which is where the
 * home page lands. Dismissed per season on this device.
 */
import { useState } from 'react';
import { Box, ButtonBase, Container, IconButton, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { loadSeason } from '../lib/data';
import { wrappedFinale } from '../lib/wrapped';
import { routeHref, useAsync } from '../hooks';
import { colors } from '../theme';

const KEY = 'f1:wrapped-banner-hidden';

function readHidden(): number | null {
  try {
    return Number(localStorage.getItem(KEY)) || null;
  } catch {
    return null;
  }
}

/** The season whose Wrapped is the news right now, or null in season. */
async function offSeasonYear(now = Date.now()): Promise<number | null> {
  const year = new Date(now).getUTCFullYear();
  const current = await loadSeason(year).catch(() => null);
  if (current && wrappedFinale(current.events, now)) return year;
  // January to March: last season's Wrapped, until this season's first session ends
  const started = current?.events.some((e) => e.sessions.some((s) => Date.parse(s.dateEnd) < now));
  if (started) return null;
  const last = await loadSeason(year - 1).catch(() => null);
  return last && wrappedFinale(last.events, now) ? year - 1 : null;
}

export default function WrappedBanner() {
  const off = useAsync(() => offSeasonYear(), 'wrapped-offseason');
  const [hidden, setHidden] = useState(readHidden);
  const year = off.data;
  if (!year || hidden === year) return null;
  const dismiss = () => {
    setHidden(year);
    try {
      localStorage.setItem(KEY, String(year));
    } catch {
      // storage blocked: hidden for this visit
    }
  };
  return (
    <Box sx={{ background: `linear-gradient(90deg, ${colors.accent} 0%, #8a0300 100%)` }}>
      <Container maxWidth="lg" sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.5 }}>
        <ButtonBase href={routeHref({ page: 'wrapped', year })} sx={{ flex: 1, justifyContent: 'flex-start', py: 0.75, borderRadius: 1 }}>
          <Typography sx={{ fontWeight: 700, color: '#fff' }}>
            🎁 The {year} season is wrapped. <Box component="span" sx={{ textDecoration: 'underline' }}>Open it →</Box>
          </Typography>
        </ButtonBase>
        <IconButton size="small" onClick={dismiss} aria-label="Hide" sx={{ color: 'rgba(255,255,255,0.85)' }}>
          <CloseIcon fontSize="small" />
        </IconButton>
      </Container>
    </Box>
  );
}
