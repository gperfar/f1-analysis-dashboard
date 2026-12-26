/**
 * Asking to join the predictions championship (#/join). It only works from an
 * invite link, which carries the address to write to; the owner then approves
 * each person (scripts/players.ts).
 */
import { useEffect } from 'react';
import { Alert, Box, Button, Container, Paper, Typography } from '@mui/material';
import SendPicks from '../components/SendPicks';
import { joinEmail, joinSent, markJoinSent, picksInbox, useGame } from '../lib/game';
import { GAME_YEAR } from '../lib/seasonPicks';
import { routeHref } from '../hooks';
import { colors } from '../theme';

const WORDS = {
  title: 'Choose your nickname',
  send: 'Sign up with Gmail 📧',
  again: 'Sign up with Gmail 📧',
  note: "Opens an email that's already written: just press Send. Use the address you'll send your picks from, because that's how the game knows it's you.",
};

export default function JoinPage() {
  useGame(); // re-render once it's sent
  useEffect(() => {
    document.title = 'Join the predictions championship · F1 Analysis';
    window.scrollTo(0, 0);
  }, []);
  const rules = routeHref({ page: 'how-it-works', year: GAME_YEAR });
  const invited = !!picksInbox();
  const sent = !!joinSent();
  return (
    <Container maxWidth="md" sx={{ py: { xs: 3, md: 5 } }}>
      <Typography variant="overline" sx={{ color: colors.accent }}>
        {GAME_YEAR} · Predictions championship 🏆
      </Typography>
      <Typography variant="h2" component="h1" sx={{ fontSize: { xs: 34, md: 52 }, lineHeight: 1.05, mb: 1 }}>
        {invited ? "You're invited" : 'Join the championship'}
      </Typography>
      <Typography sx={{ color: colors.muted, fontSize: 18, mb: 3 }}>
        Before each race weekend, guess the top three and answer a few questions. The more you get right, the more points you score. It takes about two minutes, and you don't need to be an expert.
      </Typography>
      {invited ? (
        <>
          {sent && (
            <Alert severity="success" sx={{ mb: 2 }}>
              Almost there. Once you've pressed Send in your email, whoever runs the championship adds you, and you'll get a welcome email. It can take a day or so. Didn't send it? Just sign up again below.
            </Alert>
          )}
          <SendPicks picked sent={sent} build={joinEmail} onSend={markJoinSent} words={WORDS} />
        </>
      ) : (
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Typography variant="h6">You need an invite</Typography>
          <Typography sx={{ color: colors.muted }}>This is a championship between friends. Ask one who's playing for their invite link, and open it on this device.</Typography>
        </Paper>
      )}
      <Box sx={{ mt: 3 }}>
        <Button href={rules} sx={{ ml: -1, textTransform: 'none', fontWeight: 700 }}>How it works: rules, points and questions →</Button>
      </Box>
    </Container>
  );
}
