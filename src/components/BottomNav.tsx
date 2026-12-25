/**
 * Phones only: a bar fixed to the bottom of the screen (the top bar scrolls
 * away there) with the latest session, the season, this weekend and the
 * No Spoilers switch, always one tap away.
 */
import { BottomNavigation, BottomNavigationAction, Paper } from '@mui/material';
import BoltIcon from '@mui/icons-material/Bolt';
import CalendarMonthIcon from '@mui/icons-material/CalendarMonth';
import FlagIcon from '@mui/icons-material/Flag';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import { Route, routeHref } from '../hooks';
import { useSpoilers } from '../lib/spoilers';
import { colors } from '../theme';

export default function BottomNav({ route }: { route: Route }) {
  const { enabled, setEnabled } = useSpoilers();
  const year = route.page === 'latest' ? new Date().getUTCFullYear() : route.year;
  const value = route.page === 'latest' ? 'latest' : route.page === 'season' || route.page === 'league' || route.page === 'season-picks' || route.page === 'how-it-works' ? 'season' : 'weekend';
  return (
    <Paper elevation={8} sx={{ display: { xs: 'block', md: 'none' }, position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 20, borderTop: `1px solid ${colors.border}`, pb: 'env(safe-area-inset-bottom)' }}>
      <BottomNavigation showLabels value={value} sx={{ bgcolor: 'rgba(16,16,20,0.97)' }}>
        <BottomNavigationAction value="latest" label="Latest" icon={<BoltIcon />} href="#/" />
        <BottomNavigationAction value="season" label="Season" icon={<CalendarMonthIcon />} href={routeHref({ page: 'season', year })} />
        <BottomNavigationAction
          value="weekend"
          label="Weekend"
          icon={<FlagIcon />}
          disabled={route.page !== 'session'}
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        />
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
