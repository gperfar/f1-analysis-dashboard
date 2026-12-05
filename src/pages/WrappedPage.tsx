/**
 * Season Wrapped: a swipe-through deck of 9:16 cards (#/2025/wrapped).
 * Tap the right side or swipe left for the next card, the left side or swipe
 * right to go back; arrow keys and Esc work on a keyboard.
 *
 * Text is sized in container units (cqw) so a card looks the same on a phone,
 * on a desktop and (later) as a 1080×1920 share image.
 */
import { CSSProperties, ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, CircularProgress, IconButton, Stack, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { loadSeason, loadStory, loadWrapped } from '../lib/data';
import type { DriverSeason, WrappedData } from '../lib/wrapped';
import type { SeasonStory } from '../lib/story';
import { byLastName } from '../lib/story';
import { navigate, routeHref, useAsync } from '../hooks';
import { useSpoilers } from '../lib/spoilers';
import { friendsPicks, myPicks, playerName, score } from '../lib/game';
import { fontFamily } from '../theme';

const RED = '#e10600';
const INK = '#15151e';
const DRIVER_KEY = 'f1:wrapped-driver';

// -- small helpers -------------------------------------------------------------------------

const fmt = (n: number) => n.toLocaleString('en-GB');
const TEAM_SHORT: Record<string, string> = { 'Red Bull Racing': 'Red Bull', 'Racing Bulls': 'RB', 'Kick Sauber': 'Sauber', 'Aston Martin': 'Aston', 'Haas F1 Team': 'Haas', 'Alfa Romeo': 'Alfa', AlphaTauri: 'AlphaTauri' };
const shortTeam = (team: string) => TEAM_SHORT[team] ?? team;
const shortName = (event: string) => event.replace(' Grand Prix', ' GP');
const lastName = (name: string) => name.split(' ').slice(1).join(' ') || name;
const ordinal = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10 < 4 ? n % 10 : 0]}`;
const plural = (n: number, one: string, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;

/** A colour darkened (amount < 0) or lightened (amount > 0) towards black / white. */
function shade(hex: string, amount: number) {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16);
  if (Number.isNaN(n)) return hex;
  const mix = (c: number) => Math.round(amount < 0 ? c * (1 + amount) : c + (255 - c) * amount);
  return `rgb(${mix(n >> 16)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`;
}
const teamGradient = (color: string) => `linear-gradient(165deg, ${shade(color, 0.05)} 0%, ${shade(color, -0.35)} 55%, ${shade(color, -0.7)} 100%)`;

/** Bigger headshots than the 1col thumbnails OpenF1 links to. */
const bigHeadshot = (url: string | null) => url?.replace('/1col/', '/4col/') ?? null;

function readDriver(): string | null {
  try {
    return localStorage.getItem(DRIVER_KEY);
  } catch {
    return null;
  }
}
function saveDriver(code: string | null) {
  try {
    if (code) localStorage.setItem(DRIVER_KEY, code);
    else localStorage.removeItem(DRIVER_KEY);
  } catch {
    // storage blocked: the choice lasts for this visit
  }
}

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Counts up from 0 when the card appears. */
function useCountUp(target: number, duration = 1100, delay = 150) {
  const [value, setValue] = useState(reducedMotion() ? target : 0);
  useEffect(() => {
    if (reducedMotion()) return setValue(target);
    let raf = 0;
    const start = performance.now() + delay;
    const tick = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - start) / duration));
      setValue(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration, delay]);
  return value;
}

function Count({ value, decimals = 0, suffix = '', delay }: { value: number; decimals?: number; suffix?: string; delay?: number }) {
  const v = useCountUp(value, 1100, delay);
  return (
    <>
      {decimals ? v.toFixed(decimals) : fmt(Math.round(v))}
      {suffix}
    </>
  );
}

// -- card building blocks ------------------------------------------------------------------

const cq = (n: number) => `${n}cqw`;

function Kicker({ children, color }: { children: ReactNode; color?: string }) {
  return <Box sx={{ fontSize: cq(3.6), letterSpacing: '0.14em', textTransform: 'uppercase', fontWeight: 700, opacity: color ? 1 : 0.8, color }}>{children}</Box>;
}

function Big({ children, size = 14, sx }: { children: ReactNode; size?: number; sx?: object }) {
  return <Box sx={{ fontSize: cq(size), fontWeight: 900, lineHeight: 0.95, letterSpacing: '-0.02em', ...sx }}>{children}</Box>;
}

function Small({ children, sx }: { children: ReactNode; sx?: object }) {
  return <Box sx={{ fontSize: cq(3.8), lineHeight: 1.4, opacity: 0.85, ...sx }}>{children}</Box>;
}

function Headshot({ d, size = 22, ring }: { d: { headshot: string | null; code: string; color: string }; size?: number; ring?: string }) {
  const [failed, setFailed] = useState(false);
  const src = bigHeadshot(d.headshot);
  return (
    <Box
      sx={{
        width: cq(size),
        height: cq(size),
        borderRadius: '50%',
        overflow: 'hidden',
        flexShrink: 0,
        bgcolor: shade(d.color, -0.45),
        border: `${cq(size / 22)} solid ${ring ?? 'rgba(255,255,255,0.85)'}`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontWeight: 900,
        fontSize: cq(size / 3.4),
      }}
    >
      {src && !failed ? (
        <img
          src={src}
          alt=""
          onError={() => setFailed(true)}
          style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'top' }}
        />
      ) : (
        d.code
      )}
    </Box>
  );
}

/** A horizontal bar row: label, bar in a colour, value. */
function BarRow({ label, value, max, color, right, delay = 0, labelWidth = 12 }: { label: ReactNode; value: number; max: number; color: string; right?: ReactNode; delay?: number; labelWidth?: number }) {
  const [on, setOn] = useState(reducedMotion());
  useEffect(() => {
    const t = setTimeout(() => setOn(true), 120 + delay);
    return () => clearTimeout(t);
  }, [delay]);
  return (
    <Stack direction="row" alignItems="center" sx={{ gap: cq(2.5), fontSize: cq(3.8) }}>
      <Box sx={{ width: cq(labelWidth), fontWeight: 700, flexShrink: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</Box>
      <Box sx={{ flex: 1, height: cq(4.2), borderRadius: cq(1), bgcolor: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
        <Box sx={{ height: '100%', width: on ? `${Math.max(2, (value / Math.max(1, max)) * 100)}%` : 0, bgcolor: color, borderRadius: cq(1), transition: 'width 900ms cubic-bezier(.2,.8,.2,1)' }} />
      </Box>
      <Box sx={{ minWidth: cq(9), textAlign: 'right', fontWeight: 800 }}>{right ?? value}</Box>
    </Stack>
  );
}

interface CardDef {
  id: string;
  bg: string;
  body: ReactNode;
}

// -- the cards -----------------------------------------------------------------------------

interface Ctx {
  data: WrappedData;
  season: SeasonStory | null;
  by: Map<number, DriverSeason>;
  mine: DriverSeason | null;
  league: LeagueYear | null;
  chooseDriver: () => void;
}

function buildCards(ctx: Ctx): CardDef[] {
  const { data, by } = ctx;
  const n = data.numbers;
  const cards: CardDef[] = [];
  const champ = data.champion ? by.get(data.champion.driver) : undefined;
  const totalRaces = ctx.season?.events.filter((e) => e.sessions.some((s) => s.code === 'R')).length ?? n.races;

  // 1. intro
  cards.push({
    id: 'intro',
    bg: `linear-gradient(170deg, ${RED} 0%, #a80400 100%)`,
    body: (
      <>
        <Kicker>F1 analysis</Kicker>
        <Box sx={{ my: 'auto' }}>
          <Big size={30}>{data.year}</Big>
          <Big size={17} sx={{ fontStyle: 'italic', fontWeight: 700 }}>
            wrapped
          </Big>
          <Small sx={{ mt: cq(5), fontSize: cq(4.6) }}>
            {data.complete ? (
              <>
                {plural(n.races, 'race')}. One title.
                <br />
                Let's relive it.
              </>
            ) : (
              <>
                The season so far: {n.races} of {totalRaces} races.
                <br />
                The full story lands after the finale.
              </>
            )}
          </Small>
        </Box>
        <Small sx={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>Tap or swipe to start</span>
          <span>→</span>
        </Small>
      </>
    ),
  });

  // 2. numbers
  const fastest = data.pitLane.fastest[0];
  const stats: [number, string, number?][] = [
    [n.laps, 'laps raced'],
    [n.overtakes, 'overtakes on track'],
    [n.pitStops, 'pit stops'],
    [n.safetyCars + n.vscs, `safety cars (${n.vscs} virtual)`],
    [n.redFlags, n.redFlags === 1 ? 'red flag' : 'red flags'],
    [n.dnfs, 'retirements'],
  ];
  if (n.wetRaces) stats.push([n.wetRaces, n.wetRaces === 1 ? 'session with rain' : 'sessions with rain']);
  cards.push({
    id: 'numbers',
    bg: INK,
    body: (
      <>
        <Kicker color="#ff6b63">{data.year} in numbers</Kicker>
        <Box sx={{ mt: cq(6), display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: cq(5), rowGap: cq(5.5) }}>
          {stats.map(([v, label], i) => (
            <Box key={label}>
              <Big size={11} sx={{ color: i % 3 === 1 ? '#ff6b63' : undefined }}>
                <Count value={v} delay={100 + i * 90} />
              </Big>
              <Small sx={{ opacity: 0.7, mt: cq(1) }}>{label}</Small>
            </Box>
          ))}
          {fastest && (
            <Box>
              <Big size={11}>
                <Count value={fastest.stop} decimals={2} suffix="s" delay={100 + stats.length * 90} />
              </Big>
              <Small sx={{ opacity: 0.7, mt: cq(1) }}>fastest pit stop</Small>
            </Box>
          )}
        </Box>
        <Small sx={{ mt: 'auto', opacity: 0.7 }}>
          {plural(n.races, 'Grand Prix', 'Grands Prix')}
          {n.sprints ? ` and ${plural(n.sprints, 'sprint')}` : ''}.
        </Small>
      </>
    ),
  });

  // 3. champion
  if (champ && data.champion) {
    const c = data.champion;
    const team = data.constructors[0];
    cards.push({
      id: 'champion',
      bg: teamGradient(champ.color),
      body: (
        <>
          <Kicker>{data.complete ? `${data.year} world champion` : 'Leading the championship'}</Kicker>
          <Box sx={{ position: 'absolute', right: cq(-6), top: cq(8), fontSize: cq(95), fontWeight: 900, lineHeight: 1, opacity: 0.12, pointerEvents: 'none' }}>1</Box>
          <Box sx={{ mt: 'auto' }}>
            <Headshot d={champ} size={42} />
            <Small sx={{ mt: cq(5), fontSize: cq(5) }}>{champ.name.split(' ')[0]}</Small>
            <Big size={15}>{lastName(champ.name).toUpperCase()}</Big>
            <Small sx={{ mt: cq(4), fontSize: cq(4.4) }}>
              <b>
                <Count value={c.points} />
              </b>{' '}
              points · {plural(champ.wins, 'win')} · {plural(champ.podiums, 'podium')}
              <br />
              {c.margin > 0 ? `${plural(c.margin, 'point')} clear of ${by.get(data.titleFight.drivers[1])?.name ?? 'second'}` : 'Level on points at the top'}
              <br />
              {c.clinched &&
                (c.clinched.racesLeft > 0
                  ? `Clinched at the ${shortName(c.clinched.event)} with ${plural(c.clinched.racesLeft, 'race')} to spare`
                  : `Decided at the final race, the ${shortName(c.clinched.event)}`)}
            </Small>
            {team && data.complete && (
              <Small sx={{ mt: cq(4), opacity: 0.75 }}>
                Constructors' title: <b>{team.team}</b>, {fmt(team.points)} pts
              </Small>
            )}
          </Box>
        </>
      ),
    });
  }

  // 4. the title fight
  if (data.titleFight.drivers.length >= 2) cards.push({ id: 'fight', bg: INK, body: <TitleFight data={data} by={by} /> });

  // 5. wins and poles
  const winners = data.drivers.filter((d) => d.wins > 0 || d.poles > 0).sort((a, b) => b.wins - a.wins || b.poles - a.poles);
  if (winners.length) {
    const maxWins = Math.max(...winners.map((d) => d.wins), 1);
    const maxPoles = Math.max(...winners.map((d) => d.poles), 1);
    cards.push({
      id: 'wins',
      bg: INK,
      body: (
        <>
          <Kicker color="#ff6b63">Wins & poles</Kicker>
          <Big size={10} sx={{ mt: cq(3) }}>
            {n.winners} different {n.winners === 1 ? 'winner' : 'winners'}
          </Big>
          <Small sx={{ mt: cq(2) }}>
            and {n.poleSitters} different pole {n.poleSitters === 1 ? 'sitter' : 'sitters'}
          </Small>
          <Small sx={{ mt: cq(6), fontWeight: 700, opacity: 1 }}>Grand Prix wins</Small>
          <Stack sx={{ mt: cq(2.5), gap: cq(2.4) }}>
            {winners.filter((d) => d.wins).map((d, i) => (
              <BarRow key={d.number} label={d.code} value={d.wins} max={maxWins} color={d.color} delay={i * 80} />
            ))}
          </Stack>
          <Small sx={{ mt: cq(6), fontWeight: 700, opacity: 1 }}>Pole positions</Small>
          <Stack sx={{ mt: cq(2.5), gap: cq(2.4) }}>
            {[...winners].filter((d) => d.poles).sort((a, b) => b.poles - a.poles).map((d, i) => (
              <BarRow key={d.number} label={d.code} value={d.poles} max={maxPoles} color={d.color} delay={300 + i * 80} />
            ))}
          </Stack>
          <Box sx={{ mt: 'auto' }} />
          {winners.some((d) => d.sprintWins) && (
            <Small sx={{ mt: cq(4), opacity: 0.7 }}>
              Sprint wins: {data.drivers.filter((d) => d.sprintWins).sort((a, b) => b.sprintWins - a.sprintWins).map((d) => `${d.code} ${d.sprintWins}`).join(' · ')}
            </Small>
          )}
        </>
      ),
    });
  }

  // 6. team-mate ladder
  if (data.teammates.length) {
    cards.push({
      id: 'teammates',
      bg: INK,
      body: (
        <>
          <Kicker color="#ff6b63">Team-mate battles</Kicker>
          <Big size={8} sx={{ mt: cq(3) }}>
            Who beat their team-mate
          </Big>
          <Small sx={{ mt: cq(1.5), opacity: 0.7 }}>Qualifying head-to-head (races in brackets)</Small>
          <Stack sx={{ mt: cq(5), gap: cq(2.6) }}>
            {data.teammates.map((t) => {
              const a = by.get(t.a);
              const b = by.get(t.b);
              const total = Math.max(1, t.quali[0] + t.quali[1]);
              return (
                <Box key={t.team} sx={{ fontSize: cq(3.6) }}>
                  <Stack direction="row" justifyContent="space-between" sx={{ fontWeight: 700, mb: cq(0.8) }}>
                    <span style={{ opacity: t.quali[0] >= t.quali[1] ? 1 : 0.6 }}>
                      {a?.code} {t.quali[0]} <span style={{ opacity: 0.6, fontWeight: 400 }}>({t.race[0]})</span>
                    </span>
                    <span style={{ opacity: t.quali[1] >= t.quali[0] ? 1 : 0.6 }}>
                      <span style={{ opacity: 0.6, fontWeight: 400 }}>({t.race[1]})</span> {t.quali[1]} {b?.code}
                    </span>
                  </Stack>
                  <Box sx={{ display: 'flex', height: cq(2.4), borderRadius: cq(1), overflow: 'hidden', bgcolor: 'rgba(255,255,255,0.08)' }}>
                    <Box sx={{ width: `${(t.quali[0] / total) * 100}%`, bgcolor: t.color }} />
                    <Box sx={{ flex: 1, bgcolor: shade(t.color, -0.55) }} />
                  </Box>
                </Box>
              );
            })}
          </Stack>
        </>
      ),
    });
  }

  // 7. drives of the year
  if (data.drives.length) {
    const top = data.drives[0];
    const d = by.get(top.driver);
    cards.push({
      id: 'drives',
      bg: d ? teamGradient(d.color) : INK,
      body: (
        <>
          <Kicker>Drive of the year</Kicker>
          <Stack direction="row" alignItems="center" sx={{ gap: cq(5), mt: cq(7) }}>
            {d && <Headshot d={d} size={30} />}
            <Box>
              <Big size={9}>{d ? lastName(d.name) : top.driver}</Big>
              <Small sx={{ mt: cq(1.5) }}>{shortName(top.event)}</Small>
            </Box>
          </Stack>
          <Stack direction="row" alignItems="baseline" sx={{ mt: cq(8), gap: cq(3) }}>
            <Box>
              <Small sx={{ opacity: 0.7 }}>started</Small>
              <Big size={20}>P{top.grid}</Big>
            </Box>
            <Big size={10} sx={{ opacity: 0.6 }}>
              →
            </Big>
            <Box>
              <Small sx={{ opacity: 0.7 }}>finished</Small>
              <Big size={20}>P{top.finish}</Big>
            </Box>
          </Stack>
          <Box sx={{ mt: cq(6), display: 'inline-flex', alignSelf: 'flex-start', px: cq(4), py: cq(2), borderRadius: 99, bgcolor: 'rgba(0,0,0,0.25)', fontSize: cq(5), fontWeight: 800 }}>
            +<Count value={top.gained} delay={400} /> places
          </Box>
          <Box sx={{ mt: 'auto' }}>
            <Small sx={{ fontWeight: 700, mb: cq(2), opacity: 1 }}>The rest of the top five</Small>
            {data.drives.slice(1, 5).map((x) => (
              <Small key={`${x.driver}-${x.round}`} sx={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>
                  <b>{by.get(x.driver)?.code ?? x.driver}</b> · {shortName(x.event)}
                </span>
                <span>
                  P{x.grid} → P{x.finish}
                </span>
              </Small>
            ))}
          </Box>
        </>
      ),
    });
  }

  // 8. watchability
  if (data.watchability.length >= 3) {
    const best = data.watchability.slice(0, 5);
    const worst = data.watchability[data.watchability.length - 1];
    cards.push({
      id: 'watch',
      bg: 'linear-gradient(170deg, #3a1d6e 0%, #1a0f33 100%)',
      body: (
        <>
          <Kicker>Races worth rewatching</Kicker>
          <Big size={9} sx={{ mt: cq(3) }}>
            The best races of {data.year}
          </Big>
          <Stack sx={{ mt: cq(6), gap: cq(4) }}>
            {best.map((w, i) => (
              <Stack key={w.round} direction="row" alignItems="center" sx={{ gap: cq(4) }}>
                <Big size={13} sx={{ opacity: 0.35, width: cq(9) }}>
                  {i + 1}
                </Big>
                <Box sx={{ flex: 1 }}>
                  <Box sx={{ fontSize: cq(5.2), fontWeight: 800, lineHeight: 1.1 }}>{shortName(w.event)}</Box>
                  <Small sx={{ opacity: 0.7 }}>
                    Round {w.round} · {w.verdict}
                  </Small>
                </Box>
                <Box sx={{ fontSize: cq(6), fontWeight: 900 }}>{w.score}</Box>
              </Stack>
            ))}
          </Stack>
          <Box sx={{ mt: 'auto', p: cq(4), borderRadius: cq(3), bgcolor: 'rgba(255,255,255,0.08)' }}>
            <Small sx={{ opacity: 0.7 }}>😴 Snoozer of the year</Small>
            <Box sx={{ fontSize: cq(4.8), fontWeight: 800 }}>
              {shortName(worst.event)} · {worst.score}/10
            </Box>
          </Box>
          <Small sx={{ mt: cq(3), opacity: 0.55, fontSize: cq(3.2) }}>
            Scored out of 10 from the overtakes, lead changes, safety cars and the gap at the flag.
          </Small>
        </>
      ),
    });
  }

  // 9. pit lane
  if (fastest) {
    const fd = by.get(fastest.driver);
    const teams = data.pitLane.teamMedian.slice(0, 10);
    const maxMedian = Math.max(...data.pitLane.teamMedian.map((t) => t.median), 1);
    const ws = data.pitLane.winnerStops;
    const oneStop = ws['1'] ?? 0;
    cards.push({
      id: 'pits',
      bg: INK,
      body: (
        <>
          <Kicker color="#ffd12e">Pit lane</Kicker>
          <Big size={22} sx={{ mt: cq(4), color: '#ffd12e' }}>
            <Count value={fastest.stop} decimals={2} suffix="s" />
          </Big>
          <Small sx={{ mt: cq(1.5) }}>
            The fastest stop: <b>{fd?.code ?? fastest.driver}</b> ({fastest.team}) at the {shortName(fastest.event)}
          </Small>
          <Small sx={{ mt: cq(7), fontWeight: 700, opacity: 1 }}>Quickest crews (median stop)</Small>
          <Stack sx={{ mt: cq(3), gap: cq(2.6) }}>
            {teams.map((t, i) => (
              <BarRow key={t.team} label={shortTeam(t.team)} value={maxMedian - t.median + 0.4} max={maxMedian - teams[0].median + 0.4} color={t.color} delay={i * 70} labelWidth={20} right={`${t.median.toFixed(2)}s`} />
            ))}
          </Stack>
          <Small sx={{ mt: 'auto' }}>
            {oneStop} of {n.races} races were won on a one-stopper
            {data.pitLane.mostStops && data.pitLane.mostStops.stops >= 4 && (
              <>
                ; {by.get(data.pitLane.mostStops.driver)?.code} stopped {data.pitLane.mostStops.stops} times at the {shortName(data.pitLane.mostStops.event)}
              </>
            )}
            .
          </Small>
        </>
      ),
    });
  }

  // 10. naughty list
  if (data.naughty.length) {
    const top = data.naughty[0];
    const d = by.get(top.driver);
    cards.push({
      id: 'naughty',
      bg: 'linear-gradient(170deg, #2a2a33 0%, #101014 100%)',
      body: (
        <>
          <Kicker color="#ffc400">The naughty list</Kicker>
          <Stack direction="row" alignItems="center" sx={{ gap: cq(4), mt: cq(6) }}>
            {d && <Headshot d={d} size={24} ring="#ffc400" />}
            <Box>
              <Big size={8}>{d?.name ?? top.driver}</Big>
              <Small sx={{ mt: cq(1) }}>
                {plural(top.penalties, 'penalty', 'penalties')}, {plural(top.trackLimits, 'track-limits warning')}
              </Small>
            </Box>
          </Stack>
          <Box sx={{ mt: cq(8), display: 'grid', gridTemplateColumns: '1fr auto auto auto', columnGap: cq(4), rowGap: cq(2.6), fontSize: cq(3.8), alignItems: 'center' }}>
            <span />
            <Box sx={{ opacity: 0.6, fontSize: cq(3) }}>PEN</Box>
            <Box sx={{ opacity: 0.6, fontSize: cq(3) }}>LIMITS</Box>
            <Box sx={{ opacity: 0.6, fontSize: cq(3) }}>PROBED</Box>
            {data.naughty.map((x) => {
              const xd = by.get(x.driver);
              return [
                <Box key={`${x.driver}n`} sx={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: cq(2) }}>
                  <Box sx={{ width: cq(1.2), height: cq(4), bgcolor: xd?.color ?? '#888', borderRadius: 1 }} />
                  {xd?.code ?? x.driver}
                </Box>,
                <Box key={`${x.driver}p`} sx={{ fontWeight: 900, textAlign: 'center' }}>
                  {x.penalties}
                </Box>,
                <Box key={`${x.driver}t`} sx={{ textAlign: 'center' }}>
                  {x.trackLimits}
                </Box>,
                <Box key={`${x.driver}i`} sx={{ textAlign: 'center', opacity: 0.7 }}>
                  {x.investigations}
                </Box>,
              ];
            })}
          </Box>
          <Small sx={{ mt: 'auto', opacity: 0.6, fontSize: cq(3.2) }}>Counted from race-control messages in Grands Prix and sprints.</Small>
        </>
      ),
    });
  }

  // 11. rookies
  const rookies = data.drivers.filter((d) => d.rookie).sort((a, b) => b.points - a.points || (a.bestFinish ?? 99) - (b.bestFinish ?? 99));
  if (rookies.length) {
    const top = rookies[0];
    cards.push({
      id: 'rookies',
      bg: teamGradient(top.color),
      body: (
        <>
          <Kicker>Class of {data.year}</Kicker>
          <Big size={9} sx={{ mt: cq(3) }}>
            {rookies.length === 1 ? 'The rookie' : `${rookies.length} rookies`}
          </Big>
          <Stack direction="row" alignItems="center" sx={{ gap: cq(4), mt: cq(7) }}>
            <Headshot d={top} size={28} />
            <Box>
              <Small sx={{ opacity: 0.75 }}>Rookie of the year</Small>
              <Big size={8}>{top.name}</Big>
              <Small sx={{ mt: cq(1) }}>
                {ordinal(top.position ?? 0)} · {fmt(top.points)} pts{top.bestFinish ? ` · best P${top.bestFinish}` : ''}
              </Small>
            </Box>
          </Stack>
          <Stack sx={{ mt: cq(7), gap: cq(3) }}>
            {rookies.slice(1, 6).map((r) => (
              <Stack key={r.number} direction="row" alignItems="center" sx={{ gap: cq(3), fontSize: cq(4) }}>
                <Headshot d={r} size={10} />
                <Box sx={{ flex: 1, fontWeight: 700 }}>{r.name}</Box>
                <Box sx={{ opacity: 0.85 }}>
                  {fmt(r.points)} pts{r.bestFinish ? ` · P${r.bestFinish}` : ''}
                </Box>
              </Stack>
            ))}
          </Stack>
        </>
      ),
    });
  }

  // 12. your year (picks) — only if you played
  if (ctx.league && ctx.league.sessions > 0) cards.push({ id: 'picks', bg: 'linear-gradient(170deg, #2b1d5c 0%, #140d2e 100%)', body: <YourYear year={data.year} league={ctx.league} /> });

  // 13. your driver
  cards.push({ id: 'driver', bg: ctx.mine ? teamGradient(ctx.mine.color) : INK, body: <YourDriver data={data} by={by} d={ctx.mine} choose={ctx.chooseDriver} /> });

  // 14. outro
  cards.push({
    id: 'outro',
    bg: `linear-gradient(170deg, ${RED} 0%, #7a0300 100%)`,
    body: (
      <>
        <Kicker>F1 analysis</Kicker>
        <Box sx={{ my: 'auto' }}>
          <Big size={13}>That was</Big>
          <Big size={30}>{data.year}</Big>
          <Small sx={{ mt: cq(5), fontSize: cq(4.6) }}>{data.complete ? `See you on the grid in ${data.year + 1}.` : 'More to come before the season is out.'}</Small>
          <Stack direction="row" sx={{ mt: cq(8), gap: cq(3), flexWrap: 'wrap' }} data-nocard>
            <Button variant="contained" onClick={() => navigate({ page: 'season', year: data.year })} sx={{ bgcolor: '#fff', color: RED, fontWeight: 800, '&:hover': { bgcolor: '#f2f2f2' } }}>
              The {data.year} season
            </Button>
            <Button variant="outlined" onClick={() => window.dispatchEvent(new Event('wrapped:restart'))} sx={{ color: '#fff', borderColor: 'rgba(255,255,255,0.6)', fontWeight: 700 }}>
              Watch again
            </Button>
          </Stack>
        </Box>
      </>
    ),
  });

  return cards;
}

function TitleFight({ data, by }: { data: WrappedData; by: Map<number, DriverSeason> }) {
  const tf = data.titleFight;
  const series = tf.drivers.map((d) => {
    let last = 0;
    return (tf.points[d] ?? []).map((p) => (last = p ?? last));
  });
  const max = Math.max(1, ...series.flat());
  const W = 100;
  const H = 85;
  const steps = Math.max(1, tf.labels.length - 1);
  const x = (i: number) => (i / steps) * W;
  const y = (p: number) => H - (p / max) * (H - 4);
  const seen = new Map<string, number>();
  const styleOf = (color: string) => {
    const k = color.toLowerCase();
    const count = seen.get(k) ?? 0;
    seen.set(k, count + 1);
    return count ? { stroke: shade(color, 0.45), dash: '2.5 1.6' } : { stroke: color, dash: undefined };
  };
  const styles = tf.drivers.map((d) => styleOf(by.get(d)?.color ?? '#888888'));
  const changes = tf.leaders.slice(1);
  const [drawn, setDrawn] = useState(reducedMotion());
  useEffect(() => {
    const t = setTimeout(() => setDrawn(true), 100);
    return () => clearTimeout(t);
  }, []);

  return (
    <>
      <Kicker color="#ff6b63">The title fight</Kicker>
      <Big size={10} sx={{ mt: cq(3) }}>
        {tf.leadChanges === 0 ? 'Led from start to finish' : plural(tf.leadChanges, 'lead change')}
      </Big>
      <Box component="svg" viewBox={`-2 -2 ${W + 4} ${H + 6}`} sx={{ width: '100%', mt: cq(8), overflow: 'visible' }} aria-hidden>
        <line x1={0} y1={H} x2={W} y2={H} stroke="rgba(255,255,255,0.2)" strokeWidth={0.4} />
        {series.map((s, i) => {
          const d = s.map((p, j) => `${j ? 'L' : 'M'}${x(j).toFixed(2)},${y(p).toFixed(2)}`).join(' ');
          return (
            <path
              key={tf.drivers[i]}
              d={d}
              fill="none"
              stroke={styles[i].stroke}
              strokeWidth={i === 0 ? 1.3 : 0.9}
              strokeLinejoin="round"
              strokeLinecap="round"
              strokeDasharray={styles[i].dash}
              pathLength={styles[i].dash ? undefined : 1}
              style={
                styles[i].dash
                  ? { opacity: drawn ? 1 : 0, transition: 'opacity 900ms ease 600ms' }
                  : { strokeDasharray: 1, strokeDashoffset: drawn ? 0 : 1, transition: `stroke-dashoffset 1600ms cubic-bezier(.3,.7,.3,1) ${i * 200}ms` }
              }
            />
          );
        })}
        {changes.map((c) => {
          const i = tf.labels.findIndex((l) => l.round === c.round && l.code === c.code);
          const k = tf.drivers.indexOf(c.driver);
          if (i < 0 || k < 0) return null;
          return <circle key={`${c.round}${c.code}`} cx={x(i)} cy={y(series[k][i])} r={1.4} fill="#fff" style={{ opacity: drawn ? 1 : 0, transition: 'opacity 400ms ease 1500ms' }} />;
        })}
      </Box>
      <Stack direction="row" sx={{ mt: cq(4), gap: cq(4), flexWrap: 'wrap', fontSize: cq(3.8) }}>
        {tf.drivers.map((d, i) => {
          const p = by.get(d);
          return (
            <Stack key={d} direction="row" alignItems="center" sx={{ gap: cq(1.5) }}>
              <svg width="18" height="6" viewBox="0 0 18 6" aria-hidden>
                <line x1={1} y1={3} x2={17} y2={3} stroke={styles[i].stroke} strokeWidth={3} strokeDasharray={styles[i].dash ? '5 3' : undefined} />
              </svg>
              <b>{p?.code ?? d}</b>
              <span style={{ opacity: 0.7 }}>{fmt(p?.points ?? 0)}</span>
            </Stack>
          );
        })}
      </Stack>
      <Box sx={{ mt: 'auto' }}>
        <Small sx={{ fontWeight: 700, opacity: 1, mb: cq(1.5) }}>Who led, and from when</Small>
        {tf.leaders.map((l) => (
          <Small key={`${l.round}${l.code}`} sx={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>
              <b>{by.get(l.driver)?.name ?? l.driver}</b>
            </span>
            <span style={{ opacity: 0.7 }}>
              from round {l.round}
              {l.code === 'S' ? ' (sprint)' : ''}
            </span>
          </Small>
        ))}
      </Box>
    </>
  );
}

function YourDriver({ data, by, d, choose }: { data: WrappedData; by: Map<number, DriverSeason>; d: DriverSeason | null; choose: () => void }) {
  if (!d)
    return (
      <>
        <Kicker>Your driver</Kicker>
        <Box sx={{ my: 'auto', textAlign: 'center' }}>
          <Big size={9}>Who were you cheering for?</Big>
          <Small sx={{ mt: cq(3) }}>Pick a driver to see their season on one card.</Small>
          <Button data-nocard variant="contained" onClick={choose} sx={{ mt: cq(6), fontWeight: 800 }}>
            Choose a driver
          </Button>
        </Box>
      </>
    );
  const mate = d.teammate ? by.get(d.teammate.driver) : null;
  const drive = d.bestDrive && d.bestDrive.finish < d.bestDrive.grid ? d.bestDrive : null;
  const tiles: [ReactNode, string][] = [
    [d.wins, d.wins === 1 ? 'win' : 'wins'],
    [d.podiums, d.podiums === 1 ? 'podium' : 'podiums'],
    [d.poles, d.poles === 1 ? 'pole' : 'poles'],
    [fmt(d.lapsLed), 'laps led'],
    [d.overtakes, 'overtakes'],
    [d.bestFinish ? `P${d.bestFinish}` : '–', 'best finish'],
  ];
  return (
    <>
      <Stack direction="row" justifyContent="space-between" alignItems="center">
        <Kicker>Your driver</Kicker>
        <Box data-nocard component="button" onClick={choose} sx={{ all: 'unset', cursor: 'pointer', fontSize: cq(3.4), textDecoration: 'underline', opacity: 0.8 }}>
          Change
        </Box>
      </Stack>
      <Box sx={{ position: 'absolute', right: cq(-4), top: cq(6), fontSize: cq(60), fontWeight: 900, lineHeight: 1, opacity: 0.12, pointerEvents: 'none' }}>{d.position ?? ''}</Box>
      <Stack direction="row" alignItems="center" sx={{ gap: cq(4), mt: cq(7) }}>
        <Headshot d={d} size={30} />
        <Box>
          <Small sx={{ fontSize: cq(4.6) }}>{d.name.split(' ')[0]}</Small>
          <Big size={10}>{lastName(d.name).toUpperCase()}</Big>
          <Small sx={{ mt: cq(1) }}>
            {d.team}
            {d.rookie ? ' · rookie' : ''}
          </Small>
        </Box>
      </Stack>
      <Stack direction="row" alignItems="center" sx={{ mt: cq(7), gap: cq(4) }}>
        <Big size={16}>{d.position ? ordinal(d.position) : '–'}</Big>
        <Box>
          <Small sx={{ fontSize: cq(4.2) }}>in the championship</Small>
          <Box sx={{ fontSize: cq(5.4), fontWeight: 800 }}>
            <Count value={d.points} /> points
          </Box>
        </Box>
      </Stack>
      <Box sx={{ mt: cq(6), display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', rowGap: cq(4), columnGap: cq(3) }}>
        {tiles.map(([v, l]) => (
          <Box key={l}>
            <Big size={8}>{v}</Big>
            <Small sx={{ fontSize: cq(3.2), opacity: 0.75 }}>{l}</Small>
          </Box>
        ))}
      </Box>
      <Box sx={{ mt: 'auto' }}>
        {drive && (
          <Small>
            Best drive: P{drive.grid} → P{drive.finish} at the {shortName(drive.event)}
          </Small>
        )}
        {mate && d.teammate && (
          <Small>
            vs {mate.code}: {d.teammate.quali[0]}–{d.teammate.quali[1]} in qualifying, {d.teammate.race[0]}–{d.teammate.race[1]} in races
          </Small>
        )}
        <Small>
          {plural(d.starts, 'start')}
          {d.dnfs ? `, ${plural(d.dnfs, 'retirement')}` : ', no retirements'}
          {data.complete ? '' : ' so far'}
        </Small>
      </Box>
    </>
  );
}

// -- your year of picks ----------------------------------------------------------------------

interface LeagueYear {
  sessions: number;
  points: number;
  max: number;
  best: { id: string; points: number; max: number } | null;
  /** Your place among everyone with picks for the same sessions (1 = top), and how many played. */
  rank: number | null;
  players: number;
}

/** Scores every session you made picks for this year (loads those stories). */
async function leagueYear(year: number): Promise<LeagueYear | null> {
  const mine = Object.entries(myPicks()).filter(([id]) => id.startsWith(`${year}/`));
  if (!mine.length) return null;
  const friends = friendsPicks();
  const totals = new Map<string, number>();
  let points = 0;
  let max = 0;
  let best: LeagueYear['best'] = null;
  let sessions = 0;
  for (const [id, picks] of mine) {
    const [, round, code] = id.split('/');
    let story;
    try {
      story = await loadStory(year, Number(round), code);
    } catch {
      continue;
    }
    if (!story.classification.some((r) => r.position)) continue;
    const s = score(story, picks);
    sessions++;
    points += s.total;
    max += s.max;
    if (!best || s.total > best.points) best = { id, points: s.total, max: s.max };
    for (const [name, all] of Object.entries(friends)) if (all[id]) totals.set(name, (totals.get(name) ?? 0) + score(story, all[id]).total);
  }
  const others = [...totals.values()];
  return { sessions, points, max, best, rank: others.length ? 1 + others.filter((p) => p > points).length : null, players: others.length + 1 };
}

function YourYear({ year, league }: { year: number; league: LeagueYear }) {
  const pct = league.max ? league.points / league.max : 0;
  const name = playerName();
  const [, round, code] = league.best?.id.split('/') ?? [];
  const r = 34;
  const c = 2 * Math.PI * r;
  const [on, setOn] = useState(reducedMotion());
  useEffect(() => {
    const t = setTimeout(() => setOn(true), 120);
    return () => clearTimeout(t);
  }, []);
  return (
    <>
      <Kicker>{name ? `${name}'s year` : 'Your year'} of picks</Kicker>
      <Box sx={{ my: 'auto', textAlign: 'center' }}>
        <Box sx={{ position: 'relative', width: cq(56), height: cq(56), mx: 'auto' }}>
          <svg viewBox="0 0 80 80" width="100%" height="100%" aria-hidden>
            <circle cx={40} cy={40} r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth={7} />
            <circle cx={40} cy={40} r={r} fill="none" stroke={RED} strokeWidth={7} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={on ? c * (1 - pct) : c} transform="rotate(-90 40 40)" style={{ transition: 'stroke-dashoffset 1300ms cubic-bezier(.2,.8,.2,1)' }} />
          </svg>
          <Box sx={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
            <Big size={15}>
              <Count value={league.points} />
            </Big>
            <Small sx={{ opacity: 0.7 }}>points</Small>
          </Box>
        </Box>
        <Small sx={{ mt: cq(6), fontSize: cq(4.8), opacity: 1 }}>
          {plural(league.sessions, 'session')} played in {year}
        </Small>
        {league.rank != null && (
          <Small sx={{ mt: cq(2), fontSize: cq(4.6) }}>
            {ordinal(league.rank)} of {league.players} in your league
          </Small>
        )}
        {league.best && (
          <Small sx={{ mt: cq(2), opacity: 0.75 }}>
            Best weekend: round {round} {code === 'Q' ? 'qualifying' : code === 'R' ? 'race' : code}, {league.best.points}/{league.best.max}
          </Small>
        )}
      </Box>
    </>
  );
}

// -- the driver picker -----------------------------------------------------------------------

function DriverPicker({ data, onPick, onSkip }: { data: WrappedData; onPick: (code: string) => void; onSkip: () => void }) {
  return (
    <>
      <Kicker>{data.year} wrapped</Kicker>
      <Big size={9} sx={{ mt: cq(3) }}>
        Who's your driver?
      </Big>
      <Small sx={{ mt: cq(1.5) }}>They get a card of their own at the end.</Small>
      <Box data-nocard sx={{ mt: cq(5), display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: cq(3), overflowY: 'auto', minHeight: 0, flex: 1, alignContent: 'start', pb: cq(2) }}>
        {[...data.drivers].sort(byLastName).map((d) => (
          <Box key={d.number} component="button" onClick={() => onPick(d.code)} sx={{ all: 'unset', cursor: 'pointer', textAlign: 'center', borderRadius: cq(2), p: cq(1), '&:hover, &:focus-visible': { bgcolor: 'rgba(255,255,255,0.1)' } }}>
            <Box sx={{ display: 'flex', justifyContent: 'center' }}>
              <Headshot d={d} size={15} ring={d.color} />
            </Box>
            <Box sx={{ fontSize: cq(3.4), fontWeight: 700, mt: cq(1) }}>{d.code}</Box>
          </Box>
        ))}
      </Box>
      <Button data-nocard onClick={onSkip} sx={{ mt: cq(3), color: '#fff', opacity: 0.8, fontWeight: 700 }}>
        Skip
      </Button>
    </>
  );
}

// -- the deck --------------------------------------------------------------------------------

const frame: CSSProperties = {
  position: 'relative',
  width: 'min(100vw, calc(100dvh * 9 / 16))',
  // 9:16, but a taller phone screen gets filled (up to about 9:20)
  height: 'min(100dvh, calc(100vw * 20 / 9))',
  containerType: 'inline-size',
  overflow: 'hidden',
  color: '#fff',
  fontFamily,
  userSelect: 'none',
  WebkitUserSelect: 'none',
};

function Deck({ cards, close, start = 0 }: { cards: CardDef[]; close: () => void; start?: number }) {
  const [i, setI] = useState(start);
  const index = Math.min(i, cards.length - 1);
  const card = cards[index];
  const go = (step: number) => setI((v) => Math.max(0, Math.min(cards.length - 1, Math.min(v, cards.length - 1) + step)));
  const down = useRef<{ x: number; y: number; t: number } | null>(null);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === ' ') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'Escape') close();
      else return;
      e.preventDefault();
    };
    const restart = () => setI(0);
    window.addEventListener('keydown', key);
    window.addEventListener('wrapped:restart', restart);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('wrapped:restart', restart);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards.length]);

  const isControl = (t: EventTarget | null) => t instanceof Element && !!t.closest('[data-nocard], button, a');

  return (
    <Stack direction="row" alignItems="center" justifyContent="center" sx={{ gap: 3, height: '100%' }}>
      <IconButton onClick={() => go(-1)} disabled={index === 0} aria-label="Previous card" sx={{ display: { xs: 'none', md: 'inline-flex' }, color: '#fff' }}>
        <ChevronLeftIcon fontSize="large" />
      </IconButton>
      <Box
        style={frame}
        sx={{ borderRadius: { xs: 0, sm: 3 }, boxShadow: '0 20px 60px rgba(0,0,0,0.6)', touchAction: 'pan-y', cursor: 'pointer' }}
        onPointerDown={(e) => {
          if (isControl(e.target)) return;
          down.current = { x: e.clientX, y: e.clientY, t: Date.now() };
        }}
        onPointerUp={(e) => {
          const d = down.current;
          down.current = null;
          if (!d || isControl(e.target)) return;
          const dx = e.clientX - d.x;
          const dy = e.clientY - d.y;
          if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) return go(dx < 0 ? 1 : -1);
          if (Math.abs(dx) > 10 || Math.abs(dy) > 10) return;
          const box = e.currentTarget.getBoundingClientRect();
          go(e.clientX - box.left < box.width * 0.3 ? -1 : 1);
        }}
      >
        <Box key={card.id} sx={{ position: 'absolute', inset: 0, background: card.bg, p: `${cq(11)} ${cq(6)} ${cq(6)}`, display: 'flex', flexDirection: 'column', animation: reducedMotion() ? undefined : 'wrappedIn 380ms ease-out' }}>
          <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>{card.body}</Box>
          <Box sx={{ mt: cq(4), display: 'flex', justifyContent: 'space-between', fontSize: cq(3), opacity: 0.55, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
            <span>F1 analysis</span>
            <span>
              {index + 1} / {cards.length}
            </span>
          </Box>
        </Box>
        {/* progress */}
        <Box sx={{ position: 'absolute', top: cq(3), left: cq(3.5), right: cq(14), display: 'flex', gap: cq(0.8), pointerEvents: 'none' }}>
          {cards.map((c, k) => (
            <Box key={c.id} sx={{ flex: 1, height: cq(0.7), minHeight: 2, borderRadius: 2, bgcolor: k <= index ? '#fff' : 'rgba(255,255,255,0.3)', transition: 'background-color 200ms' }} />
          ))}
        </Box>
        <IconButton data-nocard onClick={close} aria-label="Close" sx={{ position: 'absolute', top: cq(0.5), right: cq(1.5), color: '#fff' }}>
          <CloseIcon />
        </IconButton>
      </Box>
      <IconButton onClick={() => go(1)} disabled={index === cards.length - 1} aria-label="Next card" sx={{ display: { xs: 'none', md: 'inline-flex' }, color: '#fff' }}>
        <ChevronRightIcon fontSize="large" />
      </IconButton>
    </Stack>
  );
}

/** A single card-sized screen outside the deck (gate, picker, errors). */
function Screen({ bg, children, close }: { bg: string; children: ReactNode; close: () => void }) {
  return (
    <Box style={frame} sx={{ borderRadius: { xs: 0, sm: 3 }, boxShadow: '0 20px 60px rgba(0,0,0,0.6)' }}>
      <Box sx={{ position: 'absolute', inset: 0, background: bg, p: `${cq(11)} ${cq(6)} ${cq(6)}`, display: 'flex', flexDirection: 'column' }}>{children}</Box>
      <IconButton onClick={close} aria-label="Close" sx={{ position: 'absolute', top: cq(0.5), right: cq(1.5), color: '#fff' }}>
        <CloseIcon />
      </IconButton>
    </Box>
  );
}

export default function WrappedPage({ year }: { year: number }) {
  const wrapped = useAsync(() => loadWrapped(year), `wrapped-${year}`);
  const season = useAsync(() => loadSeason(year), `season-${year}`);
  const league = useAsync(() => leagueYear(year), `league-${year}`);
  const spoilers = useSpoilers();
  const [driverCode, setDriverCode] = useState<string | null>(() => readDriver());
  const [picking, setPicking] = useState<'first' | 'change' | null>(null);
  const [skipped, setSkipped] = useState(false);
  const [openAnyway, setOpenAnyway] = useState(false);
  // after changing driver from the driver card, land back on it
  const [deckStart, setDeckStart] = useState(0);
  const close = () => navigate({ page: 'season', year });

  // Keep the page behind still and dark while the deck is open.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const data = wrapped.data;
  const by = useMemo(() => new Map((data?.drivers ?? []).map((d) => [d.number, d])), [data]);
  const mine = data?.drivers.find((d) => d.code === driverCode) ?? null;

  // The season finale (or the latest race) still hidden by No Spoilers?
  const lastEvent = season.data?.events.find((e) => e.round === data?.lastRound);
  const lastRace = lastEvent?.sessions.find((s) => s.code === 'R');
  const hidden = !!lastEvent && !!lastRace && spoilers.isHidden(year, lastEvent.round, 'R', lastRace.dateEnd);

  const cards = useMemo(
    () => (data ? buildCards({ data, season: season.data, by, mine, league: league.data, chooseDriver: () => setPicking('change') }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, season.data, by, mine, league.data]
  );
  const driverCard = cards.findIndex((c) => c.id === 'driver');

  let content: ReactNode;
  if (wrapped.error)
    content = (
      <Screen bg={INK} close={close}>
        <Kicker color="#ff6b63">{year} wrapped</Kicker>
        <Big size={9} sx={{ mt: 'auto' }}>
          Not ready yet
        </Big>
        <Small sx={{ mt: cq(3), mb: 'auto' }}>{wrapped.error} It's built with the race data, so check back after the next race.</Small>
      </Screen>
    );
  else if (!data || season.loading || league.loading)
    content = (
      <Screen bg={`linear-gradient(170deg, ${RED} 0%, #a80400 100%)`} close={close}>
        <Box sx={{ m: 'auto', textAlign: 'center' }}>
          <CircularProgress sx={{ color: '#fff' }} />
          <Small sx={{ mt: 2 }}>Wrapping up {year}…</Small>
        </Box>
      </Screen>
    );
  else if (hidden && !openAnyway && lastEvent)
    content = (
      <Screen bg={INK} close={close}>
        <Kicker color="#ff6b63">{year} wrapped</Kicker>
        <Box sx={{ my: 'auto' }}>
          <Big size={12}>🙈</Big>
          <Big size={9} sx={{ mt: cq(4) }}>
            You haven't seen the {shortName(lastEvent.name)} yet
          </Big>
          <Small sx={{ mt: cq(3) }}>Wrapped is full of results, the last race included. Reveal it first, or open it anyway.</Small>
          <Stack sx={{ mt: cq(7), gap: cq(3) }}>
            <Button variant="contained" href={routeHref({ page: 'session', year, round: lastEvent.round, code: 'R' })} sx={{ fontWeight: 800 }}>
              Reveal the {shortName(lastEvent.name)} first
            </Button>
            <Button variant="outlined" onClick={() => setOpenAnyway(true)} sx={{ color: '#fff', borderColor: 'rgba(255,255,255,0.5)', fontWeight: 700 }}>
              Open it anyway
            </Button>
          </Stack>
        </Box>
      </Screen>
    );
  else if (picking || (!mine && !skipped))
    content = (
      <Screen bg={INK} close={close}>
        <DriverPicker
          data={data}
          onPick={(code) => {
            saveDriver(code);
            setDriverCode(code);
            if (picking === 'change') setDeckStart(driverCard);
            setPicking(null);
          }}
          onSkip={() => {
            setSkipped(true);
            if (picking === 'change') setDeckStart(driverCard);
            setPicking(null);
          }}
        />
      </Screen>
    );
  else content = <Deck cards={cards} close={close} start={deckStart} />;

  return (
    <Box sx={{ position: 'fixed', inset: 0, zIndex: 1300, bgcolor: '#050507', display: 'flex', alignItems: 'center', justifyContent: 'center', '@keyframes wrappedIn': { from: { opacity: 0, transform: 'scale(0.985)' }, to: { opacity: 1, transform: 'none' } } }}>
      {content}
      <Typography component="h1" sx={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
        {year} Wrapped
      </Typography>
    </Box>
  );
}
