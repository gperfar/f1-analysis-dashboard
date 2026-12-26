import { AppBar, Box, Button, IconButton, Toolbar, Tooltip, Typography } from '@mui/material';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { SPOILER_WINDOW_DAYS, useSpoilers } from '../lib/spoilers';
import { FIRST_YEAR } from '../lib/f1data';
import { isGamePage, Route, routeHref } from '../hooks';
import { GAME_YEAR } from '../lib/seasonPicks';
import { WeekendPicker } from './WeekendBar';
import { colors } from '../theme';

const years = Array.from({ length: new Date().getUTCFullYear() - FIRST_YEAR + 1 }, (_, i) => new Date().getUTCFullYear() - i);

/** Sticky bar: brand, the weekend picker, the season and championship links and the No Spoilers eye. */
export default function TopBar({ route }: { route: Route }) {
  const year = !('year' in route) ? years[0] : route.year;

  return (
    <AppBar position="sticky" elevation={0} sx={{ position: { xs: 'static', md: 'sticky' }, bgcolor: 'rgba(13,13,16,0.85)', backdropFilter: 'blur(10px)', borderBottom: `1px solid ${colors.border}` }}>
      <Toolbar sx={{ gap: { xs: 1, md: 2 }, py: { xs: 1, md: 0 }, minHeight: { md: 64 } }}>
        <Box component="a" href="#/" sx={{ display: 'flex', alignItems: 'center', gap: 1, textDecoration: 'none', color: 'inherit', mr: 1 }}>
          <Box sx={{ width: 10, height: 26, bgcolor: colors.accent, transform: 'skewX(-18deg)' }} />
          <Typography variant="h6" sx={{ fontWeight: 800, letterSpacing: '-0.01em', display: { xs: 'none', sm: 'block' } }}>
            F1 Analysis
          </Typography>
        </Box>

        <Box sx={{ flex: 1, minWidth: 0, display: 'flex' }}>
          <WeekendPicker route={route} />
        </Box>

        <Button href={`#/${year}`} size="small" variant={route.page === 'season' ? 'contained' : 'text'} color="inherit" sx={{ fontWeight: 700, display: { xs: 'none', md: 'inline-flex' } }}>
          {year} season
        </Button>
        <Button href={routeHref({ page: 'league', year: GAME_YEAR })} size="small" variant={isGamePage(route) ? 'contained' : 'text'} color="inherit" sx={{ fontWeight: 700, display: { xs: 'none', md: 'inline-flex' } }}>
          🏆 Picks
        </Button>
        <SpoilerToggle />
      </Toolbar>
    </AppBar>
  );
}

/** The No Spoilers switch: an eye, crossed out while results are hidden. */
function SpoilerToggle() {
  const { enabled, setEnabled } = useSpoilers();
  return (
    <Tooltip title={enabled ? `No Spoilers is on: results from the last ${SPOILER_WINDOW_DAYS} days stay hidden until you reveal them. Click to show everything.` : 'No Spoilers is off. Click to hide recent results.'}>
      <IconButton size="small" onClick={() => setEnabled(!enabled)} aria-label={enabled ? 'Turn No Spoilers off' : 'Turn No Spoilers on'} sx={{ color: enabled ? colors.accent : colors.muted, border: `1px solid ${enabled ? colors.accent : colors.border}` }}>
        {enabled ? <VisibilityOffIcon fontSize="small" /> : <VisibilityIcon fontSize="small" />}
      </IconButton>
    </Tooltip>
  );
}
