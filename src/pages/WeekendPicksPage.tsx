/**
 * Weekend picks (#/2026/23/picks): before a weekend starts, pick the
 * qualifying top three and the race podium plus a few yes/no calls, then lock
 * them in by email. Picks close when the first qualifying session starts
 * (sprint qualifying on sprint weekends). They are stored like the per-session
 * picks (2026/23/Q, 2026/23/R), so scoring and the league work unchanged.
 */
import { useEffect, useMemo, useState } from 'react';
import { Alert, Box, Button, Chip, Container, Paper, Stack, TextField, Typography } from '@mui/material';
import type { DriverRef, SeasonEvent } from '../lib/story';
import { byLastName } from '../lib/story';
import { loadSeason, loadStory } from '../lib/data';
import { routeHref, useAsync } from '../hooks';
import { picksCloseAt, picksOpenAt } from '../lib/championship';
import { callsForSession, markSent, Picks, picksInbox, picksEmail, savePicks, sentWeekends, setPicksInbox, setPlayerName, useGame, WEEKEND_CODES } from '../lib/game';
import { sessionId } from '../lib/spoilers';
import { ErrorBox, Loading } from '../components/ui';
import { PicksEditor } from '../components/Predictions';
import { colors } from '../theme';

const empty = (): Picks => ({ top: [null, null, null], calls: {}, at: '' });
const LABEL: Record<string, { title: string; top: string; kind: 'qualifying' | 'race' }> = {
  Q: { title: 'Qualifying', top: 'Top three on the grid', kind: 'qualifying' },
  R: { title: 'Race', top: 'The podium', kind: 'race' },
};

/**
 * The entry list to pick from: the latest race of the season (its line-up is
 * what will race), else this weekend's latest practice, else last season's
 * final race.
 */
async function entryList(year: number, round: number, events: SeasonEvent[]): Promise<DriverRef[]> {
  const now = Date.now();
  const ended = (e: SeasonEvent, code: string) => e.sessions.some((s) => s.code === code && Date.parse(s.dateEnd) < now);
  const tries: [number, number, string][] = [];
  const lastRace = [...events].reverse().find((e) => e.round < round && ended(e, 'R'));
  if (lastRace) tries.push([year, lastRace.round, 'R']);
  const here = events.find((e) => e.round === round);
  for (const code of ['FP3', 'FP2', 'FP1']) if (here && ended(here, code)) tries.push([year, round, code]);
  try {
    const prev = await loadSeason(year - 1);
    const last = [...prev.events].reverse().find((e) => ended(e, 'R'));
    if (last) tries.push([year - 1, last.round, 'R']);
  } catch {
    // no previous season
  }
  for (const [y, r, c] of tries) {
    try {
      const story = await loadStory(y, r, c);
      if (story.drivers.length) return [...story.drivers].sort(byLastName);
    } catch {
      // try the next one
    }
  }
  throw new Error('No entry list available yet for this weekend.');
}

export default function WeekendPicksPage({ year, round }: { year: number; round: number }) {
  const season = useAsync(() => loadSeason(year), `season-${year}`);
  const event = season.data?.events.find((e) => e.round === round);
  const drivers = useAsync(() => (season.data ? entryList(year, round, season.data.events) : new Promise<DriverRef[]>(() => {})), `entries-${year}/${round}-${!!season.data}`);

  useEffect(() => {
    if (event) document.title = `${event.name} ${year} · Weekend picks · F1 Analysis`;
  }, [event, year]);

  return (
    <Container maxWidth="md" sx={{ py: { xs: 3, md: 5 } }}>
      {(season.loading || drivers.loading) && !season.error && !drivers.error && <Loading label="Loading the entry list…" minHeight={300} />}
      {season.error && <ErrorBox message={season.error} />}
      {season.data && !event && <ErrorBox message={`There's no round ${round} in ${year}.`} />}
      {drivers.error && <ErrorBox message={drivers.error} />}
      {event && drivers.data && <Picker year={year} event={event} drivers={drivers.data} />}
    </Container>
  );
}

function Picker({ year, event, drivers }: { year: number; event: SeasonEvent; drivers: DriverRef[] }) {
  const weekend = `${year}/${event.round}`;
  const { mine, name } = useGame();
  const closeAt = picksCloseAt(event);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const closed = closeAt != null && now >= closeAt;
  const codes = WEEKEND_CODES.filter((c) => event.sessions.some((s) => s.code === c));
  const [drafts, setDrafts] = useState<Record<string, Picks>>(() => Object.fromEntries(codes.map((c) => [c, mine[sessionId(year, event.round, c)] ?? empty()])));
  const [nameDraft, setNameDraft] = useState(name);
  const [inboxDraft, setInboxDraft] = useState(picksInbox());
  const [copied, setCopied] = useState(false);
  const sent = sentWeekends()[weekend];
  const byNumber = useMemo(() => new Map(drivers.map((d) => [d.number, d])), [drivers]);
  const calls = (c: string) => callsForSession(year, event.round, c, drivers.length);

  const picked = codes.some((c) => drafts[c].top.some((x) => x != null));
  const player = nameDraft.trim();
  const inbox = inboxDraft.trim();
  const inboxOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inbox);
  const ready = picked && !!player && inboxOk;

  const summary = codes.flatMap((c) => {
    const d = drafts[c];
    return [
      `${LABEL[c].title}: ${d.top.map((n, i) => `P${i + 1} ${n == null ? '–' : byNumber.get(n)?.code ?? n}`).join(', ')}`,
      ...calls(c).filter((q) => d.calls[q.id] != null).map((q) => `  ${q.question} ${d.calls[q.id] ? 'Yes' : 'No'}`),
    ];
  });
  const at = new Date().toISOString();
  const mail = ready ? picksEmail(inbox, { v: 1, n: player, w: weekend, p: Object.fromEntries(codes.map((c) => [c, { ...drafts[c], at }])) }, event.name, summary) : undefined;

  const lockIn = () => {
    for (const c of codes) savePicks(sessionId(year, event.round, c), { ...drafts[c], at });
    if (player !== name) setPlayerName(player);
    if (inbox !== picksInbox()) setPicksInbox(inbox);
    markSent(weekend);
  };

  const openAt = picksOpenAt(event);
  const early = openAt != null && now < openAt;
  const closes = closeAt ? new Date(closeAt).toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';

  return (
    <>
      <Typography variant="overline" sx={{ color: colors.accent }}>
        Round {event.round} · {year} · Weekend picks 🎯
      </Typography>
      <Typography variant="h2" component="h1" sx={{ fontSize: { xs: 34, md: 52 }, lineHeight: 1.05, mb: 1 }}>
        {event.name}
      </Typography>
      <Typography sx={{ color: colors.muted, mb: 3 }}>
        {early ? `Not open yet: you can make these picks from ${new Date(openAt!).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}, when the drivers are confirmed.` : closed ? 'Picks are closed: qualifying has started.' : `Pick before anything happens. Picks close when qualifying starts: ${closes}${countdown(closeAt! - now)}.`}
      </Typography>

      {sent && (
        <Alert severity="success" sx={{ mb: 2 }}>
          Picks saved, email drafted {new Date(sent).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' })}.{' '}
          {closed ? 'Good luck!' : 'Make sure you pressed Send. Changed your mind? Edit and send again: the last email before qualifying counts.'}
        </Alert>
      )}

      {!early && codes.map((c) => (
        <Paper key={c} variant="outlined" sx={{ p: 2, mb: 2, bgcolor: 'rgba(255,255,255,0.02)' }}>
          <Typography variant="h6" sx={{ mb: 0.25 }}>
            {LABEL[c].title}
          </Typography>
          <Typography variant="body2" sx={{ color: colors.muted, mb: 1.5 }}>
            {LABEL[c].top}, then the calls. Exact spot 10 pts, right driver wrong spot 5, each call 3.
          </Typography>
          {closed ? (
            <Summary picks={drafts[c]} calls={calls(c)} byNumber={byNumber} />
          ) : (
            <PicksEditor drivers={drivers} calls={calls(c)} draft={drafts[c]} setDraft={(f) => setDrafts((all) => ({ ...all, [c]: f(all[c]) }))} />
          )}
        </Paper>
      ))}

      {!closed && !early && (
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Typography variant="h6" sx={{ mb: 1.5 }}>
            Lock them in
          </Typography>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mb: 1.5 }}>
            <TextField size="small" label="Your name" value={nameDraft} onChange={(e) => setNameDraft(e.target.value.slice(0, 24))} sx={{ minWidth: 180 }} />
            {!picksInbox() && (
              <TextField
                size="small"
                label="Send picks to"
                placeholder="the address your F1 Analysis emails come from"
                value={inboxDraft}
                onChange={(e) => setInboxDraft(e.target.value)}
                error={!!inbox && !inboxOk}
                helperText="Filled in for you when you open this page from the pre-weekend email."
                sx={{ flex: 1 }}
              />
            )}
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
            <Button variant="contained" size="large" disabled={!ready} href={mail?.gmail} target="_blank" rel="noopener" onClick={lockIn} sx={{ textTransform: 'none', fontWeight: 700 }}>
              {sent ? 'Send my new picks with Gmail 📧' : 'Lock in with Gmail 📧'}
            </Button>
            <Button variant="outlined" color="inherit" disabled={!ready} href={mail?.mailto} onClick={lockIn} sx={{ textTransform: 'none' }}>
              Other mail app
            </Button>
            <Button
              color="inherit"
              disabled={!ready}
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
            Opens an email with the picks written out: just press Send. No mail app? Copy it and send it from anywhere. They're also saved on this device.
          </Typography>
        </Paper>
      )}

      <Box sx={{ mt: 3 }}>
        <Button href={routeHref({ page: 'season', year })} color="inherit" sx={{ color: colors.muted }}>
          ← {year} season
        </Button>
      </Box>
    </>
  );
}

function Summary({ picks, calls, byNumber }: { picks: Picks; calls: ReturnType<typeof callsForSession>; byNumber: Map<number, DriverRef> }) {
  if (!picks.top.some((x) => x != null)) return <Typography sx={{ color: colors.muted }}>No picks made.</Typography>;
  return (
    <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
      {picks.top.map((d, i) => (
        <Chip key={i} size="small" variant="outlined" label={`P${i + 1} ${d == null ? '–' : byNumber.get(d)?.code ?? d}`} sx={{ borderColor: d == null ? colors.border : byNumber.get(d)?.color }} />
      ))}
      {calls.map((c) => picks.calls[c.id] != null && <Chip key={c.id} size="small" variant="outlined" label={`${c.question.replace(/\?$/, '')}: ${picks.calls[c.id] ? 'yes' : 'no'}`} />)}
    </Stack>
  );
}

function countdown(ms: number): string {
  if (!(ms > 0)) return '';
  const h = Math.floor(ms / 3600_000);
  const m = Math.floor((ms % 3600_000) / 60_000);
  return h >= 48 ? ` (in ${Math.floor(h / 24)} days)` : h >= 1 ? ` (in ${h}h ${m}m)` : ` (in ${m} min)`;
}
