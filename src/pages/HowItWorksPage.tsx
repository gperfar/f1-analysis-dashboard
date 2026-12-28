/**
 * How the predictions championship works (#/2027/how-it-works): the page to
 * send to a friend with questions. Points, dates and totals come from the
 * scoring code and the calendar, so they can't drift from what really happens.
 * Holds no results, so it's safe to open at any time.
 */
import { ReactNode, useEffect } from 'react';
import { Box, Button, Container, Link, Paper, Stack, Typography } from '@mui/material';
import { ErrorBox, Loading, Panel } from '../components/ui';
import { arePicksOpen, areSeasonPicksOpen, picksCloseAt, seasonPicksCloseAt } from '../lib/championship';
import { loadSeason } from '../lib/data';
import { CHOICE_POINTS, POINTS, QUESTIONS, WEEKEND_MAX, WEEKEND_QUESTIONS } from '../lib/game';
import { FIELDS, GRIDS, SEASON_CALL_POINTS, SEASON_CALLS, SEASON_MAX, SEASON_NEARLY, SEASON_PICKS_OPEN } from '../lib/seasonPicks';
import type { SeasonStory } from '../lib/story';
import { routeHref, useAsync } from '../hooks';
import { colors } from '../theme';

const date = (t: number) => new Date(t).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
const dateTime = (t: number) => new Date(t).toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

export default function HowItWorksPage({ year }: { year: number }) {
  const season = useAsync(() => loadSeason(year), `season-${year}`);
  useEffect(() => {
    document.title = `How it works · ${year} predictions championship · F1 Analysis`;
    window.scrollTo(0, 0);
  }, [year]);
  return (
    <Container maxWidth="md" sx={{ py: { xs: 3, md: 5 } }}>
      {season.loading && <Loading label="Loading the season…" minHeight={300} />}
      {season.error && <ErrorBox message={season.error} />}
      {season.data && (GRIDS[year] ? <Rules season={season.data} /> : <ErrorBox message={`There are no championship rules for ${year}.`} />)}
    </Container>
  );
}

function Rules({ season }: { season: SeasonStory }) {
  const { year } = season;
  const opener = season.events[0];
  const seasonOpens = Date.parse(SEASON_PICKS_OPEN[year]);
  const seasonCloses = seasonPicksCloseAt(season);
  const now = Date.now();
  const next = season.events.find((e) => arePicksOpen(e, now));

  const faqs: [string, ReactNode][] = [
    ['Do I need an account or an app?', 'No. You make your picks on this site, and it writes an email for you. You just press Send.'],
    ['Do I have to know a lot about F1?', "No. You pick from lists of drivers and teams, and answer a few questions. Guessing is allowed, and it's surprising how often it works."],
    ['Can I change my picks?', 'Yes, as often as you like until they close. Send them again: only the last email that arrives before then counts, and it replaces everything in the earlier ones.'],
    ['What if I miss a weekend?', "You score nothing that weekend, and that's all. There's no penalty, and you're still in for the next one."],
    ['How does someone join?', <>With an invite link from anyone who's playing: it's on the <Link href={routeHref({ page: 'league', year })} color="inherit">Picks page</Link>. They choose a nickname, send the email it writes, and get a welcome email once they've been added.</>],
    ['Can someone join late?', "Yes, at any weekend. They start from zero, and season picks can't be made once they've closed."],
    ['Can I leave some picks blank?', 'Yes, as long as you pick at least one driver (or, in the season picks, a team). Blanks score nothing, so a guess is always better.'],
    ['Can the others see my picks?', "Not until they close. Before that, the championship page only shows who has sent theirs and who hasn't. After that, everyone's picks are there."],
    ['What happens on sprint weekends?', "You still pick the main qualifying and the Grand Prix, not the sprint. But picks close earlier, when sprint qualifying starts, which is usually on Friday."],
    ['What are the questions like?', `There are ${WEEKEND_QUESTIONS} each weekend: ${QUESTIONS.qualifying + QUESTIONS.race} yes/no, two where you pick a driver (like the fastest lap or the most overtakes), one where you pick a team (like the fastest pit stop or the most points), and how many interruptions the race has. Apart from the interruptions, they change every weekend. Everyone gets the same ones.`],
    ['Why do some questions leave out the big teams?', 'To make them harder to guess. "Best of the rest" questions leave out Ferrari, McLaren, Mercedes and Red Bull, and you can only pick from the others.'],
    ['What if two drivers or teams are level on a question?', "Both count as right. Picking either one gets you the full points."],
    ['What counts as an interruption?', 'Every safety car, virtual safety car and red flag in the race. If a safety car turns into a red flag, that is two.'],
    ['Who counts for places gained and lost?', 'Everyone who finishes the race, comparing where they started with where they finished. Cars that retire do not count. Someone starting from the pit lane counts as starting from the back.'],
    ['Do grid penalties count?', "Not for your qualifying picks: they are compared with the qualifying result, even if someone starts further back. For places gained and lost, the real starting place counts."],
    ['What if the result changes after the race?', "The points are worked out again about four hours after the session, so a penalty or disqualification that evening still counts. Anything decided later doesn't change them."],
    ['What if a driver I picked does not race?', 'That pick scores nothing. If you hear about it before picks close, you can send new ones.'],
    ['What if two of us are level?', 'Whoever has won more weekends goes ahead. If that is level too, the best single weekend decides. After that, you share the place.'],
    ['How do I win a weekend?', 'Score the most points in it, qualifying and race together. If two of you are level at the top, you both get the win.'],
    ['Can I change my nickname?', "Not during the season: you keep the one you joined with. It goes with your email address, so always send your picks from the address you joined with. Picks from another one don't count until it's been added."],
    ['The page asks where to send my picks. What do I put?', "The address your championship emails come from. If you open the site from your invite link or one of those emails, it's filled in for you."],
    ['Can I edit the email before sending it?', "Please don't. The code at the bottom is what gets scored, so changing the text above it does nothing. To change a pick, go back to the page."],
    ['Will the site spoil the results for me?', "Not unless you want it to. Results stay hidden until you reveal them, and the championship table leaves out anything you haven't revealed. The eye at the top of the page turns this on or off."],
    ['Who can see my name and email address?', 'The site is public, so anyone can see your nickname and your picks once they close. Your email address is never shown.'],
  ];

  return (
    <>
      <Typography variant="overline" sx={{ color: colors.accent }}>
        {year} · Predictions championship 🏆
      </Typography>
      <Typography variant="h2" component="h1" sx={{ fontSize: { xs: 34, md: 52 }, lineHeight: 1.05, mb: 1 }}>
        How it works
      </Typography>
      <Typography sx={{ color: colors.muted, fontSize: 18, mb: 3 }}>
        Before each race weekend, guess the top three. The closer you are, the more points you get. Most points after {season.events.length} weekends wins.
      </Typography>

      <Panel title="Every weekend, in three steps">
        {([
          ['1', 'Make your picks', `The top three in qualifying, the top three in the race, and ${WEEKEND_QUESTIONS} questions, most of which change every weekend. They open two weeks before.`],
          ['2', 'Press Send', 'The site writes an email with your picks in it. Send it before the first qualifying starts.'],
          ['3', 'Watch the race', 'The points are added up by themselves, usually within a few hours of the race.'],
        ] as const).map(([n, title, body]) => (
          <Stack key={n} direction="row" spacing={2} sx={{ py: 1.25 }}>
            <Typography sx={{ fontSize: 30, lineHeight: 1, fontWeight: 900, color: colors.accent, width: 24, flexShrink: 0 }}>{n}</Typography>
            <Box>
              <Typography sx={{ fontWeight: 700 }}>{title}</Typography>
              <Typography sx={{ color: colors.muted }}>{body}</Typography>
            </Box>
          </Stack>
        ))}
        {next && (
          <Button variant="contained" href={routeHref({ page: 'picks', year, round: next.round })} sx={{ mt: 1, textTransform: 'none', fontWeight: 700 }}>
            Make your {next.name} picks →
          </Button>
        )}
      </Panel>

      <Box sx={{ mt: 2 }}>
        <Panel title="Points each weekend" caption={`Up to ${WEEKEND_MAX} points a weekend. The driver points are the same for qualifying and the race.`}>
          <Row label="Right driver, right place" value={POINTS.exact} />
          <Row label="Right driver, wrong place in the top three" value={POINTS.inTop3} />
          <Row label="Each yes/no question you get right" value={POINTS.call} />
          <Row label="Each driver question, like who gains the most places" value={CHOICE_POINTS.driver} />
          <Row label="Team question, and the number of interruptions" value={CHOICE_POINTS.other} />
          <Example />
        </Panel>
      </Box>

      <Box sx={{ mt: 2 }}>
        <Panel title="Season picks 🔮" caption={`Up to ${SEASON_MAX} points, added to the table after the last race. For 2nd and 3rd, a driver in the top three but in the wrong place still earns ${SEASON_NEARLY}.`}>
          <Typography sx={{ color: colors.muted, mb: 1 }}>
            One extra set of picks for the whole season, made once. They open on {date(seasonOpens)}
            {seasonCloses != null ? ` and close when the first qualifying of the ${opener.name} weekend starts: ${dateTime(seasonCloses)}, your time` : ''}.
          </Typography>
          {FIELDS.map((f) => (
            <Row key={f.id} label={f.label} value={f.points} />
          ))}
          {SEASON_CALLS.map((c) => (
            <Row key={c.id} label={c.question} value={SEASON_CALL_POINTS} />
          ))}
          {areSeasonPicksOpen(season, now) && (
            <Button variant="contained" href={routeHref({ page: 'season-picks', year })} sx={{ mt: 1.5, textTransform: 'none', fontWeight: 700 }}>
              Make your season picks →
            </Button>
          )}
        </Panel>
      </Box>

      <Typography variant="h5" component="h2" sx={{ fontWeight: 800, mt: 4, mb: 1.5 }}>
        Questions people ask
      </Typography>
      <Paper variant="outlined" sx={{ px: 2 }}>
        {faqs.map(([q, a]) => (
          <Box
            key={q}
            component="details"
            sx={{ borderTop: `1px solid ${colors.border}`, '&:first-of-type': { borderTop: 'none' }, '& summary': { cursor: 'pointer', py: 1.5, fontWeight: 700, listStyle: 'none', display: 'flex', justifyContent: 'space-between', gap: 2 }, '& summary::-webkit-details-marker': { display: 'none' }, '& summary::after': { content: '"+"', color: colors.accent, fontWeight: 800 }, '&[open] summary::after': { content: '"–"' } }}
          >
            <summary>{q}</summary>
            <Typography sx={{ color: colors.muted, pb: 2 }}>{a}</Typography>
          </Box>
        ))}
      </Paper>

      <Stack direction="row" spacing={1} sx={{ mt: 3, flexWrap: 'wrap' }}>
        <Button href={routeHref({ page: 'season', year })} color="inherit" sx={{ color: colors.muted }}>
          ← {year} season
        </Button>
        {seasonCloses != null && picksCloseAt(opener)! <= now && <Button href={routeHref({ page: 'league', year })}>See the standings →</Button>}
      </Stack>
    </>
  );
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <Stack direction="row" justifyContent="space-between" alignItems="baseline" spacing={2} sx={{ py: 0.9, borderTop: `1px solid ${colors.border}` }}>
      <Typography>{label}</Typography>
      <Typography sx={{ fontWeight: 800, whiteSpace: 'nowrap' }}>{value} pts</Typography>
    </Stack>
  );
}

/** One made-up top three, with each of the three things that can happen to a pick. */
function Example() {
  const picks = ['Norris', 'Verstappen', 'Piastri'];
  const result = ['Norris', 'Piastri', 'Leclerc'];
  const points = picks.map((d, i) => (result[i] === d ? POINTS.exact : result.includes(d) ? POINTS.inTop3 : 0));
  const why = { [POINTS.exact]: 'Right place', [POINTS.inTop3]: 'Wrong place', 0: 'Not in the top three' } as Record<number, string>;
  return (
    <Box sx={{ mt: 2, p: 1.5, borderRadius: 1, bgcolor: 'rgba(255,255,255,0.04)' }}>
      <Typography variant="body2" sx={{ color: colors.muted, mb: 0.5 }}>
        A made-up example. The top three is {result.join(', ')}:
      </Typography>
      {picks.map((d, i) => (
        <Stack key={d} direction="row" spacing={1.5} alignItems="baseline" sx={{ py: 0.4 }}>
          <Typography sx={{ color: colors.muted, width: 26, flexShrink: 0 }}>P{i + 1}</Typography>
          <Typography sx={{ fontWeight: 700, width: 92, flexShrink: 0 }}>{d}</Typography>
          <Typography variant="body2" sx={{ color: colors.muted, flex: 1 }}>{why[points[i]]}</Typography>
          <Typography sx={{ fontWeight: 800, color: points[i] ? '#3ddc84' : colors.muted }}>{points[i] ? `+${points[i]}` : '0'}</Typography>
        </Stack>
      ))}
      <Stack direction="row" justifyContent="space-between" sx={{ mt: 0.5, pt: 0.75, borderTop: `1px solid ${colors.border}` }}>
        <Typography sx={{ fontWeight: 700 }}>Your points</Typography>
        <Typography sx={{ fontWeight: 800 }}>{points.reduce((a, b) => a + b, 0)}</Typography>
      </Stack>
    </Box>
  );
}

/** The link other pages use to get here. Nothing for seasons without the championship. */
export function HowItWorksLink({ year }: { year: number }) {
  if (!GRIDS[year]) return null;
  return (
    <Link href={routeHref({ page: 'how-it-works', year })} sx={{ fontWeight: 700 }}>
      How the predictions championship works →
    </Link>
  );
}
