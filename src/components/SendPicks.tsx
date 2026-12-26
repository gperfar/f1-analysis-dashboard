/**
 * "Lock them in": the player's name and the buttons that open the picks email.
 * Shared by the weekend picks and the season picks, and by the join page with its own words.
 */
import { useState } from 'react';
import { Button, Paper, Stack, TextField, Typography } from '@mui/material';
import { picksInbox, setPicksInbox, setPlayerName, useGame } from '../lib/game';
import { colors } from '../theme';

interface Mail {
  subject: string;
  body: string;
  mailto: string;
  gmail: string;
}

interface Words {
  title: string;
  /** The Gmail button, and the same once it's been sent. */
  send: string;
  again: string;
  note: string;
}
const PICKS: Words = {
  title: 'Lock them in',
  send: 'Lock in with Gmail 📧',
  again: 'Send my new picks with Gmail 📧',
  note: "Opens an email with the picks written out: just press Send. No mail app? Copy it and send it from anywhere. They're also saved on this device.",
};

export default function SendPicks({ picked, sent, build, onSend, words = PICKS }: { picked: boolean; sent: boolean; build: (inbox: string, player: string) => Mail; onSend: () => void; words?: Words }) {
  const { name } = useGame();
  const [nameDraft, setNameDraft] = useState(name);
  const [inboxDraft, setInboxDraft] = useState('');
  const [copied, setCopied] = useState(false);
  const player = nameDraft.trim();
  // the saved address always wins: a link to this page may have just replaced it
  const inbox = picksInbox() || inboxDraft.trim();
  const inboxOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inbox);
  const mail = picked && player && inboxOk ? build(inbox, player) : undefined;
  const lockIn = () => {
    if (player !== name) setPlayerName(player);
    if (inbox !== picksInbox()) setPicksInbox(inbox);
    onSend();
  };
  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Typography variant="h6" sx={{ mb: 1.5 }}>
        {words.title}
      </Typography>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mb: 1.5 }}>
        <TextField size="small" label="Your name" value={nameDraft} onChange={(e) => setNameDraft(e.target.value.slice(0, 24))} helperText="Your name in the table all season. Everyone can see it." sx={{ minWidth: 180 }} />
        {!picksInbox() && (
          <TextField
            size="small"
            label="Send picks to"
            placeholder="the address your F1 emails come from"
            value={inboxDraft}
            onChange={(e) => setInboxDraft(e.target.value)}
            error={!!inbox && !inboxOk}
            helperText="Filled in for you when you open this page from one of our emails."
            sx={{ flex: 1 }}
          />
        )}
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
        <Button variant="contained" size="large" disabled={!mail} href={mail?.gmail} target="_blank" rel="noopener" onClick={lockIn} sx={{ textTransform: 'none', fontWeight: 700 }}>
          {sent ? words.again : words.send}
        </Button>
        <Button variant="outlined" color="inherit" disabled={!mail} href={mail?.mailto} onClick={lockIn} sx={{ textTransform: 'none' }}>
          Other mail app
        </Button>
        <Button
          color="inherit"
          disabled={!mail}
          onClick={async () => {
            if (!mail) return;
            lockIn();
            try {
              await navigator.clipboard.writeText(`To: ${inbox}\nSubject: ${mail.subject}\n\n${mail.body}`);
              setCopied(true);
            } catch {
              // clipboard blocked
            }
          }}
          sx={{ textTransform: 'none', color: colors.muted }}
        >
          {copied ? 'Copied ✓' : 'Copy instead'}
        </Button>
      </Stack>
      <Typography variant="body2" sx={{ color: colors.muted, mt: 1 }}>
        {words.note}
      </Typography>
    </Paper>
  );
}
