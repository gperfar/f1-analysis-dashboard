import { createContext, useContext, useEffect, useState } from 'react';
import { subscribeProgress, Progress } from './lib/openf1';

// -- routing ---------------------------------------------------------------------------
// Hash routes work on GitHub Pages without server-side rewrites:
//   #/                      -> home page
//   #/latest                -> the most recent session
//   #/2026                  -> season page
//   #/2026/20/R             -> session story
//   #/2026/20/R/telemetry   -> one tab of it
//   #/2026/23/picks         -> weekend picks (before qualifying)
//   #/2025/wrapped          -> the season's Wrapped cards
//   #/2027/season-picks     -> season-long picks, before the first race
//   #/join                  -> ask to join the predictions championship
//   #/2027/how-it-works     -> the predictions championship's rules
//   #/2025/league           -> the predictions championship
//   #/2025/league/Ana       -> one player's picks

export type Route =
  | { page: 'home' }
  | { page: 'latest' }
  | { page: 'join' }
  | { page: 'season'; year: number }
  | { page: 'session'; year: number; round: number; code: string; tab?: string }
  | { page: 'picks'; year: number; round: number }
  | { page: 'wrapped'; year: number }
  | { page: 'season-picks'; year: number }
  | { page: 'how-it-works'; year: number }
  | { page: 'league'; year: number; player?: string };

/** Part of the predictions championship. */
export const isGamePage = (r: Route) => r.page === 'league' || r.page === 'picks' || r.page === 'season-picks' || r.page === 'how-it-works' || r.page === 'join';

const decode = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

export function parseRoute(hash: string): Route {
  // anything after '?' (e.g. a challenge link's ?c=...) isn't part of the route
  const parts = hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean);
  const [year, round, code, tab] = parts;
  if (year && /^\d{4}$/.test(year)) {
    if (round?.toLowerCase() === 'wrapped') return { page: 'wrapped', year: +year };
    if (round?.toLowerCase() === 'season-picks') return { page: 'season-picks', year: +year };
    if (round?.toLowerCase() === 'how-it-works') return { page: 'how-it-works', year: +year };
    if (round?.toLowerCase() === 'league') return { page: 'league', year: +year, ...(code ? { player: decode(code) } : {}) };
    if (round && /^\d+$/.test(round) && code?.toLowerCase() === 'picks') return { page: 'picks', year: +year, round: +round };
    if (round && /^\d+$/.test(round)) return { page: 'session', year: +year, round: +round, code: (code ?? 'R').toUpperCase(), ...(tab ? { tab: tab.toLowerCase() } : {}) };
    return { page: 'season', year: +year };
  }
  const page = year?.toLowerCase();
  return { page: page === 'latest' || page === 'join' ? page : 'home' };
}

export function routeHref(route: Route): string {
  if (route.page === 'season') return `#/${route.year}`;
  if (route.page === 'wrapped') return `#/${route.year}/wrapped`;
  if (route.page === 'season-picks') return `#/${route.year}/season-picks`;
  if (route.page === 'how-it-works') return `#/${route.year}/how-it-works`;
  if (route.page === 'league') return `#/${route.year}/league${route.player ? `/${encodeURIComponent(route.player)}` : ''}`;
  if (route.page === 'picks') return `#/${route.year}/${route.round}/picks`;
  if (route.page === 'session') return `#/${route.year}/${route.round}/${route.code}${route.tab && route.tab !== 'story' ? `/${route.tab}` : ''}`;
  if (route.page === 'latest') return '#/latest';
  if (route.page === 'join') return '#/join';
  return '#/';
}

export function navigate(route: Route, replace = false) {
  const href = routeHref(route);
  if (replace) window.history.replaceState(null, '', href);
  else window.location.hash = href;
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

// -- async data ------------------------------------------------------------------------

export interface AsyncState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
}

/** Run a loader when `key` changes; ignores results of stale loads. */
export function useAsync<T>(load: () => Promise<T>, key: string): AsyncState<T> {
  const [state, setState] = useState<AsyncState<T>>({ data: null, error: null, loading: true });
  useEffect(() => {
    let active = true;
    setState({ data: null, error: null, loading: true });
    load().then(
      (data) => active && setState({ data, error: null, loading: false }),
      (e) => active && setState({ data: null, error: e?.message ?? String(e), loading: false })
    );
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

/** Live count of OpenF1 requests in progress, for loading indicators. */
export function useProgress(): Progress {
  const [progress, setProgress] = useState<Progress>({ started: 0, finished: 0 });
  useEffect(() => subscribeProgress(setProgress), []);
  return progress;
}

// -- driver focus ----------------------------------------------------------------------
// Clicking a driver highlights them in every chart and dims everyone else.

export interface FocusState {
  focused: Set<number>;
  toggle: (driver: number) => void;
  clear: () => void;
}

export const FocusContext = createContext<FocusState>({ focused: new Set(), toggle: () => {}, clear: () => {} });

export function useFocusState(): FocusState {
  const [focused, setFocused] = useState<Set<number>>(new Set());
  return {
    focused,
    toggle: (driver) =>
      setFocused((current) => {
        const next = new Set(current);
        if (next.has(driver)) next.delete(driver);
        else next.add(driver);
        return next;
      }),
    clear: () => setFocused(new Set()),
  };
}

export function useFocus() {
  return useContext(FocusContext);
}

/** Opacity for a driver's marks: full when nobody is focused or they are. */
export function focusOpacity(focused: Set<number>, driver: number, dim = 0.15) {
  return focused.size === 0 || focused.has(driver) ? 1 : dim;
}
