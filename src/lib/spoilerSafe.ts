import type { SeasonStory } from './story';

/**
 * The season with hidden sessions (No Spoilers) taken out: their podium, pole
 * or sprint winner removed, and the standings cut off just before the first
 * hidden scoring session.
 */
export function spoilerSafe(season: SeasonStory, isHidden: (year: number, round: number, code: string, end: string) => boolean) {
  const hiddenRounds = new Set<number>();
  const hiddenNames: string[] = [];
  const end = (round: number, code: string) => season.events.find((e) => e.round === round)?.sessions.find((x) => x.code === code)?.dateEnd ?? '';
  const events = season.events.map((e) => {
    const copy = { ...e };
    for (const x of e.sessions) {
      if (!isHidden(season.year, e.round, x.code, x.dateEnd)) continue;
      if (x.code === 'R') {
        copy.podium = [];
        hiddenRounds.add(e.round);
      }
      if (x.code === 'Q') copy.pole = null;
      if (x.code === 'S') copy.sprintWinner = null;
      hiddenNames.push(`${e.name.replace(' Grand Prix', ' GP')} ${x.name.toLowerCase()}`);
    }
    return copy;
  });
  const cutAt = season.standings.labels.findIndex((l) => isHidden(season.year, l.round, l.code, end(l.round, l.code)));
  const cut = <T,>(xs: T[]) => (cutAt < 0 ? xs : xs.slice(0, cutAt));
  const standings = {
    labels: cut(season.standings.labels),
    drivers: season.standings.drivers.map((r) => ({ ...r, points: cut(r.points) })),
    teams: season.standings.teams.map((r) => ({ ...r, points: cut(r.points) })),
  };
  const first = cutAt >= 0 ? season.standings.labels[cutAt] : null;
  const firstHiddenScoring = first ? `the ${first.event.replace(' Grand Prix', ' GP')} ${first.code === 'S' ? 'sprint' : 'race'}` : '';
  return { season: { ...season, events, standings }, hiddenRounds, hiddenNames, standingsCut: cutAt >= 0, firstHiddenScoring };
}
