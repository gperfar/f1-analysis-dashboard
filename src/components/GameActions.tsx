/**
 * What the predictions championship needs from you right now, with the button
 * for it: on the home page and at the top of the standings.
 */
import type { ReactNode } from 'react';
import { Button, Stack, Typography } from '@mui/material';
import { picksCloseAt } from '../lib/championship';
import { sentWeekends } from '../lib/game';
import type { HomeState } from '../lib/home';
import type { SeasonEvent } from '../lib/story';
import { routeHref } from '../hooks';
import { colors } from '../theme';

const date = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
const dateTime = (t: number) => new Date(t).toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

export default function GameActions({ game: { year, moment }, onStandings = false }: { game: NonNullable<HomeState['game']>; onStandings?: boolean }) {
  const sent = sentWeekends();
  const rules = routeHref({ page: 'how-it-works', year });
  const table = routeHref({ page: 'league', year });
  const weekendButton = (e: SeasonEvent) => ({ label: `${sent[`${year}/${e.round}`] ? 'Change' : 'Make'} your ${e.name.replace(' Grand Prix', ' GP')} picks`, href: routeHref({ page: 'picks', year, round: e.round }) });

  let status: ReactNode;
  let main: { label: string; href: string } | null;
  const others: { label: string; href: string }[] = [];
  if (moment.kind === 'soon') {
    status = <>Season picks open <b>{date(moment.opensAt)}</b>. Until then, see how it works.</>;
    main = { label: 'How it works', href: rules };
  } else {
    if (moment.kind === 'season-picks') {
      status = <>Season picks are open until <b>{dateTime(moment.closesAt)}</b>.{moment.weekend && ' The first weekend’s picks are open too, and close at the same time.'}</>;
      main = { label: `${sent[`${year}/season`] ? 'Change' : 'Make'} your season picks`, href: routeHref({ page: 'season-picks', year }) };
      if (moment.weekend) others.push(weekendButton(moment.weekend));
    } else if (moment.kind === 'weekend-picks') {
      status = <>{moment.weekend.name} picks are open until <b>{dateTime(picksCloseAt(moment.weekend)!)}</b>.</>;
      main = weekendButton(moment.weekend);
      if (!onStandings) others.push({ label: 'See the standings', href: table });
    } else {
      status = moment.over ? <>The {year} championship is over. See who called it best.</> : 'Picks are closed for now. The next weekend’s open two weeks before it starts.';
      main = onStandings ? null : { label: 'See the standings', href: table };
    }
    others.push({ label: 'How it works', href: rules });
  }
  return (
    <>
      <Typography sx={{ mt: 2.5, mb: 2.5 }}>{status}</Typography>
      <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ gap: 1, flexWrap: 'wrap', mt: 'auto' }}>
        {main && <Button variant="contained" size="large" href={main.href} sx={{ textTransform: 'none', fontWeight: 800 }}>{main.label} →</Button>}
        {others.map((o) => (
          <Button key={o.href} variant="outlined" color="inherit" size="large" href={o.href} sx={{ textTransform: 'none', fontWeight: 700, borderColor: colors.border }}>{o.label}</Button>
        ))}
      </Stack>
    </>
  );
}
