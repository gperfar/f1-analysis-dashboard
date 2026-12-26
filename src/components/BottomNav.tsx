/**
 * Phones only: a bar fixed to the bottom of the screen (the top bar scrolls
 * away there) with the home page, the season, this weekend, the predictions
 * championship and the No Spoilers switch, always one tap away.
 */
import { BottomNavigation, BottomNavigationAction, Paper } from '@mui/material';
import HomeIcon from '@mui/icons-material/Home';
import CalendarMonthIcon from '@mui/icons-material/CalendarMonth';
import EmojiEventsIcon from '@mui/icons-material/EmojiEvents';
import FlagIcon from '@mui/icons-material/Flag';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import { isGamePage, Route, routeHref } from '../hooks';
import { GAME_YEAR } from '../lib/seasonPicks';
import { useSpoilers } from '../lib/spoilers';
import { colors } from '../theme';

export default function BottomNav({ route }: { route: Route }) {
  const { enabled, setEnabled } = useSpoilers();
  const year = !('year' in route) ? new Date().getUTCFullYear() : route.year;
  const value = route.page === 'home' ? 'home' : isGamePage(route) ? 'picks' : route.page === 'season' ? 'season' : 'weekend';
  return (
    <Paper elevation={8} sx={{ display: { xs: 'block', md: 'none' }, position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 20, borderTop: `1px solid ${colors.border}`, pb: 'env(safe-area-inset-bottom)' }}>
      <BottomNavigation showLabels value={value} sx={{ bgcolor: 'rgba(16,16,20,0.97)', '& .MuiBottomNavigationAction-root': { minWidth: 0, px: 0.5 }, '& .MuiBottomNavigationAction-label': { whiteSpace: 'nowrap' } }}>
        <BottomNavigationAction value="home" label="Home" icon={<HomeIcon />} href="#/" />
        <BottomNavigationAction value="season" label="Season" icon={<CalendarMonthIcon />} href={routeHref({ page: 'season', year })} />
        <BottomNavigationAction
          value="weekend"
          label="Weekend"
          icon={<FlagIcon />}
          disabled={route.page !== 'session'}
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        />
        <BottomNavigationAction value="picks" label="Picks" icon={<EmojiEventsIcon />} href={routeHref({ page: 'league', year: GAME_YEAR })} />
        <BottomNavigationAction
          value="spoilers"
          label={enabled ? 'No spoilers' : 'Spoilers on'}
          icon={enabled ? <VisibilityOffIcon sx={{ color: colors.accent }} /> : <VisibilityIcon />}
          onClick={() => setEnabled(!enabled)}
        />
      </BottomNavigation>
    </Paper>
  );
}
