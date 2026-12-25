import { useEffect, useState } from 'react';
import { CssBaseline, Container, Snackbar, ThemeProvider } from '@mui/material';
import TopBar from './components/TopBar';
import BottomNav from './components/BottomNav';
import { Box } from '@mui/material';
import { ErrorBox, Loading } from './components/ui';
import SeasonPage from './pages/SeasonPage';
import SessionPage from './pages/SessionPage';
import { latestSession } from './lib/data';
import { navigate, useAsync, useRoute } from './hooks';
import { theme } from './theme';
import { setOwner } from './lib/owner';
import { importChallengeFromUrl, importInboxFromUrl } from './lib/game';
import WeekendPicksPage from './pages/WeekendPicksPage';
import WrappedPage from './pages/WrappedPage';
import SeasonPicksPage from './pages/SeasonPicksPage';
import HowItWorksPage from './pages/HowItWorksPage';
import LeaguePage from './pages/LeaguePage';
import WrappedBanner from './components/WrappedBanner';

export default function App() {
  // a friend's challenge link: store their picks, tell the user, clean the URL
  const [challenge, setChallenge] = useState<string | null>(null);
  useEffect(() => {
    const check = () => {
      importInboxFromUrl();
      const c = importChallengeFromUrl();
      if (c) setChallenge(`${c.name}'s picks are in. Make yours, then reveal to see who wins.`);
    };
    check();
    window.addEventListener('hashchange', check);
    return () => window.removeEventListener('hashchange', check);
  }, []);
  const route = useRoute();
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <TopBar route={route} />
      {route.page === 'latest' && <Latest />}
      {route.page === 'season' && <SeasonPage year={route.year} />}
      <Snackbar open={!!challenge} autoHideDuration={7000} onClose={() => setChallenge(null)} message={challenge} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} />
      {route.page === 'session' && <WrappedBanner />}
      {route.page === 'session' && <SessionPage key={`${route.year}/${route.round}/${route.code}`} year={route.year} round={route.round} code={route.code} tab={route.tab} />}
      {route.page === 'picks' && <WeekendPicksPage key={`${route.year}/${route.round}`} year={route.year} round={route.round} />}
      {route.page === 'wrapped' && <WrappedPage key={route.year} year={route.year} />}
      {route.page === 'season-picks' && <SeasonPicksPage key={route.year} year={route.year} />}
      {route.page === 'how-it-works' && <HowItWorksPage key={route.year} year={route.year} />}
      {route.page === 'league' && <LeaguePage key={`${route.year}/${route.player ?? ''}`} year={route.year} player={route.player} />}
      {/* room for the phone bottom bar */}
      <Box sx={{ height: { xs: 72, md: 0 } }} />
      <BottomNav route={route} />
    </ThemeProvider>
  );
}

/** The home page is the most recent session's story. (#/owner turns on owner mode first.) */
function Latest() {
  useEffect(() => {
    if (/^#\/?owner\/?$/.test(window.location.hash)) setOwner(true);
  }, []);
  const latest = useAsync(latestSession, 'latest');
  useEffect(() => {
    if (latest.data) navigate({ page: 'session', ...latest.data }, true);
  }, [latest.data]);
  return (
    <Container maxWidth="lg" sx={{ py: 5 }}>
      {latest.error ? <ErrorBox message={latest.error} /> : <Loading label="Finding the latest session…" minHeight={400} />}
    </Container>
  );
}
