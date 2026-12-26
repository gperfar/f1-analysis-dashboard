/**
 * Passing the invite link on, for those who have it (it came with their own
 * invite or emails), and the way in for everyone else. On the owner's devices,
 * also an admin part with a button that emails them the player list.
 */
import { useState } from 'react';
import { Box, Button, Link, Paper, Typography } from '@mui/material';
import { inviteUrl, picksInbox } from '../lib/game';
import { isOwner, playerListUrl } from '../lib/owner';
import { routeHref } from '../hooks';
import { colors } from '../theme';

export default function InviteFriends() {
  const [copied, setCopied] = useState(false);
  const inbox = picksInbox();
  const share = async () => {
    const url = inviteUrl(`${window.location.origin}${window.location.pathname}`.replace(/\/$/, ''), inbox);
    const text = "Join our F1 predictions championship! Guess the results before each race weekend and beat the rest of us:";
    try {
      if (navigator.share) await navigator.share({ title: 'F1 predictions championship', text, url });
      else {
        await navigator.clipboard.writeText(`${text} ${url}`);
        setCopied(true);
      }
    } catch {
      // share sheet dismissed, or the clipboard is blocked
    }
  };
  return (
    <Paper sx={{ mt: 3, p: { xs: 2, md: 2.5 } }}>
      <Typography variant="h6">{inbox ? 'Invite a friend' : 'Want to play?'}</Typography>
      <Typography sx={{ color: colors.muted, mb: inbox ? 1.5 : 0 }}>
        {inbox ? 'Anyone can join at any time, starting from zero. Send the link privately: it contains the address picks are sent to.' : <>Ask a friend who's playing for their <Link href={routeHref({ page: 'join' })} color="inherit">invite link</Link>.</>}
      </Typography>
      {inbox && (
        <Button variant="outlined" color="inherit" onClick={share} sx={{ textTransform: 'none', fontWeight: 700, borderColor: colors.border }}>
          {copied ? 'Copied ✓ Paste it in your chat' : 'Share the invite link'}
        </Button>
      )}
      {isOwner() && (
        <Box sx={{ mt: 2.5, pt: 2, borderTop: `1px dashed ${colors.border}` }}>
          <Typography sx={{ fontWeight: 700 }}>🔧 Admin</Typography>
          <Typography variant="body2" sx={{ color: colors.muted, mb: 1.5 }}>
            Your friends don't see this part. It shows only on devices where you turned on owner mode.
          </Typography>
          <Button variant="outlined" color="inherit" href={playerListUrl()} target="_blank" rel="noopener" sx={{ textTransform: 'none', fontWeight: 700, borderColor: colors.border }}>
            I'm the admin: email me the player list
          </Button>
        </Box>
      )}
    </Paper>
  );
}
