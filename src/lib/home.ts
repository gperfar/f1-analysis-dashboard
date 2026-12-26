/**
 * What the home page shows at a given moment: the next weekend, what the
 * predictions championship needs from people, the latest session and the
 * newest Wrapped. Kept apart from the page so every moment can be tested.
 */
import { arePicksOpen, areSeasonPicksOpen, seasonPicksCloseAt } from './championship';
import { GRIDS, SEASON_PICKS_OPEN } from './seasonPicks';
import type { SeasonEvent, SeasonStory } from './story';
import { wrappedFinale } from './wrapped';

export type GameMoment =
  /** Before the season picks open. */
  | { kind: 'soon'; opensAt: number }
  /** Season picks are open; from two weeks before the first race, that weekend's are too. */
  | { kind: 'season-picks'; closesAt: number; weekend: SeasonEvent | null }
  | { kind: 'weekend-picks'; weekend: SeasonEvent }
  | { kind: 'standings'; over: boolean };

export interface HomeState {
  /** The weekend coming up or under way. */
  next: { year: number; event: SeasonEvent; live: boolean; session: SeasonEvent['sessions'][number] } | null;
  game: { year: number; moment: GameMoment } | null;
  latest: { year: number; event: SeasonEvent; code: string; dateEnd: string } | null;
  wrapped: number | null;
}

/** Give a session's data half an hour after the flag. */
const READY_MS = 30 * 60_000;

export function homeState(seasons: SeasonStory[], now = Date.now()): HomeState {
  const byYear = [...seasons].sort((a, b) => a.year - b.year);
  const state: HomeState = { next: null, game: null, latest: null, wrapped: null };
  for (const { year, events } of byYear) {
    for (const event of events) {
      const session = event.sessions.find((s) => Date.parse(s.dateEnd) > now);
      if (!state.next && session) state.next = { year, event, session, live: event.sessions.some((s) => Date.parse(s.dateStart) <= now) };
      const done = event.sessions.filter((s) => Date.parse(s.dateEnd) < now - READY_MS);
      const last = done.find((s) => s.code === 'R') ?? done[done.length - 1];
      if (last) state.latest = { year, event, code: last.code, dateEnd: last.dateEnd };
    }
    if (wrappedFinale(events, now)) state.wrapped = year;
  }

  const season = [...byYear].reverse().find((s) => GRIDS[s.year]);
  const closesAt = season ? seasonPicksCloseAt(season) : null;
  if (season && closesAt != null) {
    const weekend = season.events.find((e) => arePicksOpen(e, now)) ?? null;
    const opensAt = Date.parse(SEASON_PICKS_OPEN[season.year]);
    const moment: GameMoment = areSeasonPicksOpen(season, now)
      ? { kind: 'season-picks', closesAt, weekend }
      : now < opensAt
        ? { kind: 'soon', opensAt }
        : weekend
          ? { kind: 'weekend-picks', weekend }
          : { kind: 'standings', over: !!wrappedFinale(season.events, now) };
    state.game = { year: season.year, moment };
  }
  return state;
}
