/**
 * What a hidden session shows instead of its story: a spoiler-free "worth
 * watching?" teaser, then (if you like) a step-by-step reveal of the result:
 * a timing tower that fills in from the back, one driver at a time.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Avatar, Box, Button, Chip, Paper, Stack, Switch, Typography } from '@mui/material';
import { keyframes } from '@mui/system';
import type { DriverRef, SessionStory } from '../lib/story';
import { revealSteps, teaserText, watchability } from '../lib/reveal';
import { readProgress, revealSession, saveProgress, sessionId } from '../lib/spoilers';
import { lazy, Suspense } from 'react';
import PlayCircleIcon from '@mui/icons-material/PlayCircle';
import CloseIcon from '@mui/icons-material/Close';
import { colors } from '../theme';
import { contrastText } from './ui';
import { PicksPanel, SessionScores } from './Predictions';
import { useGame } from '../lib/game';

const RaceUnfold = lazy(() => import('./RaceUnfold'));

const slideIn = keyframes`from { opacity: 0; transform: translateY(14px) scale(0.98); } to { opacity: 1; transform: none; }`;
const pulse = keyframes`0%, 100% { opacity: 0.35; } 50% { opacity: 1; }`;
const fall = keyframes`0% { transform: translateY(-20px) rotate(0deg); opacity: 1; } 100% { transform: translateY(420px) rotate(540deg); opacity: 0; }`;
const pop = keyframes`0% { transform: scale(0.6); opacity: 0; } 60% { transform: scale(1.06); opacity: 1; } 100% { transform: scale(1); }`;

export type Experience = 'gate' | 'reveal' | 'unfold' | 'picks';

interface Props {
  story: SessionStory;
  /** Which screen to show; it comes from the URL (#/2026/22/R/reveal etc.). */
  mode: Experience;
  /** Whether the session's result is still hidden on this device. */
  hidden: boolean;
  /** Go to another experience, or back to the session (null). */
  go: (mode: Experience | null) => void;
  /** Called after the session is marked revealed; `tab` opens a tab of the story. */
  onRevealed: (tab?: string) => void;
}

/**
 * The No Spoilers screens of a session: the teaser ("gate"), the step-by-step
 * reveal, Watch it unfold and the picks. Each has its own URL, so the back
 * button works and they can be linked to (e.g. from the email).
 */
export default function SpoilerGate({ story, mode, hidden, go, onRevealed }: Props) {
  const { year, round, code } = story.meta;
  const id = sessionId(year, round, code);
  const myPicks = useGame().mine[id];
  const reveal = (tab?: string) => {
    revealSession(id);
    onRevealed(tab);
  };
  useEffect(() => {
    if (mode === 'picks' && hidden) setTimeout(() => document.getElementById('picks')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 300);
  }, [mode, hidden]);

  if (mode === 'unfold' && story.meta.kind === 'race' && story.circuit)
    return (
      <Frame title="Watch it unfold" onExit={() => go(null)}>
        <Suspense fallback={null}>
          <RaceUnfold story={story} onDone={reveal} />
        </Suspense>
      </Frame>
    );
  if (mode === 'reveal')
    return (
      <Frame title={story.meta.kind === 'race' ? 'The result, back to front' : 'The grid, Q1 to pole'} onExit={() => go(null)}>
        <RevealShow story={story} id={id} resume={hidden} onDone={reveal} />
      </Frame>
    );
  if (mode === 'picks' && !hidden)
    return (
      <Frame title="Predictions" onExit={() => go(null)}>
        <SessionScores story={story} />
        {!myPicks && (
          <Typography sx={{ mt: 2, color: colors.muted }}>
            You didn't make picks for this one. Picks open on sessions you haven't revealed yet, so look out for the next qualifying or race.
          </Typography>
        )}
      </Frame>
    );
  return <Teaser story={story} onStart={() => go('reveal')} onUnfold={story.meta.kind === 'race' && story.circuit ? () => go('unfold') : undefined} onShowAll={() => reveal()} />;
}

/** Title row with an ✕ to leave the experience. */
function Frame({ title, onExit, children }: { title: string; onExit: () => void; children: React.ReactNode }) {
  return (
    <Box sx={{ mt: 2 }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between">
        <Typography variant="overline" sx={{ color: colors.accent, fontSize: 14 }}>
          {title}
        </Typography>
        <Button size="small" color="inherit" startIcon={<CloseIcon />} onClick={onExit} sx={{ color: colors.muted }}>
          Exit
        </Button>
      </Stack>
      {children}
    </Box>
  );
}

// -- teaser ------------------------------------------------------------------------------

function Teaser({ story, onStart, onUnfold, onShowAll }: { story: SessionStory; onStart: () => void; onUnfold?: () => void; onShowAll: () => void }) {
  const w = useMemo(() => watchability(story), [story]);
  const race = story.meta.kind === 'race';
  const ring = `conic-gradient(${colors.accent} ${w.score * 36}deg, ${colors.border} 0deg)`;
  return (
    <Paper sx={{ mt: 3, p: { xs: 2.5, md: 4 }, animation: `${slideIn} 400ms ease-out` }}>
      <Typography variant="overline" sx={{ color: colors.accent }}>
        No spoilers
      </Typography>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3} alignItems={{ sm: 'center' }} sx={{ mt: 1 }}>
        <Box sx={{ width: 112, height: 112, borderRadius: '50%', background: ring, display: 'grid', placeItems: 'center', flexShrink: 0 }}>
          <Box sx={{ width: 92, height: 92, borderRadius: '50%', bgcolor: colors.panel, display: 'grid', placeItems: 'center' }}>
            <Typography sx={{ fontSize: 34, fontWeight: 800, lineHeight: 1 }}>
              {w.score}
              <Typography component="span" sx={{ fontSize: 15, color: colors.muted }}>
                /10
              </Typography>
            </Typography>
          </Box>
        </Box>
        <Box>
          <Typography variant="h4" component="h2" sx={{ fontSize: { xs: 26, md: 32 } }}>
            Worth watching? {w.verdict}.
          </Typography>
          <Stack direction="row" spacing={0.75} sx={{ mt: 1, flexWrap: 'wrap', rowGap: 0.75 }}>
            {w.reasons.map((r) => (
              <Chip key={r} size="small" label={r} variant="outlined" />
            ))}
          </Stack>
        </Box>
      </Stack>
      <Typography sx={{ mt: 2.5, fontSize: 18, lineHeight: 1.6, maxWidth: 760 }}>{teaserText(story, w)}</Typography>
      <PicksPanel story={story} />
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mt: 3 }}>
        {onUnfold && (
          <Button variant="contained" size="large" startIcon={<PlayCircleIcon />} onClick={onUnfold}>
            Watch it unfold
          </Button>
        )}
        <Button variant={onUnfold ? 'outlined' : 'contained'} size="large" color={onUnfold ? 'inherit' : 'primary'} onClick={onStart}>
          {race ? 'Reveal the result, back to front' : 'Reveal the grid, Q1 to pole'}
        </Button>
        <Button variant="outlined" size="large" color="inherit" onClick={onShowAll}>
          Show me everything
        </Button>
      </Stack>
      <Typography variant="body2" sx={{ color: colors.muted, mt: 2 }}>
        Results from the last week stay hidden until you reveal them, on this device. Turn No Spoilers off with the eye in the top bar.
      </Typography>
    </Paper>
  );
}

// -- step-by-step reveal -------------------------------------------------------------------

function RevealShow({ story, id, resume, onDone }: { story: SessionStory; id: string; resume: boolean; onDone: (tab?: string) => void }) {
  const steps = useMemo(() => revealSteps(story), [story]);
  const myPick = useGame().mine[id];
  const drivers = useMemo(() => new Map(story.drivers.map((d) => [d.number, d])), [story]);
  // `shown` steps are revealed; the next one may be in its suspense phase
  // a hidden session picks up where you left; a revealed one replays from the start
  const [shown, setShown] = useState(() => (resume ? Math.min(readProgress(id), steps.length) : 0));
  const [suspense, setSuspense] = useState(false);
  const [auto, setAuto] = useState(false);
  const race = story.meta.kind === 'race';
  const done = shown >= steps.length;
  const current = shown > 0 ? steps[shown - 1] : null;
  const upcoming = steps[shown];

  const next = () => {
    if (done || suspense) return;
    setSuspense(true);
  };
  // suspense, then reveal; the finale waits longer
  useEffect(() => {
    if (!suspense) return;
    const t = setTimeout(() => {
      setSuspense(false);
      setShown((s) => {
        saveProgress(id, s + 1);
        return s + 1;
      });
    }, upcoming?.finale ? 1800 : 750);
    return () => clearTimeout(t);
  }, [suspense, upcoming, id]);
  // auto-play: next driver a moment after each reveal
  useEffect(() => {
    if (!auto || suspense || done) return;
    const t = setTimeout(next, steps[shown]?.finale ? 1600 : 1400);
    return () => clearTimeout(t);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  // keyboard: space or right arrow
  const nextRef = useRef(next);
  nextRef.current = next;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === ' ' || e.key === 'ArrowRight') && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        nextRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const skipToFinale = () => {
    const finale = steps.findIndex((s) => s.finale);
    const to = finale >= 0 ? finale : steps.length - 1;
    setShown(to);
    saveProgress(id, to);
    setSuspense(true);
  };

  // tower slots in final order; a slot fills in when its step is revealed
  const revealedDrivers = new Set(steps.slice(0, shown).map((s) => s.row.driver));
  const tower = [...steps].reverse();
  const groupChanged = upcoming && (!current || current.group !== upcoming.group);

  return (
    <Box sx={{ mt: 3, display: 'grid', gridTemplateColumns: { xs: '1fr', md: '3fr 2fr' }, gap: 2, alignItems: 'start' }}>
      {/* Spotlight */}
      <Paper sx={{ p: { xs: 2, md: 3 }, position: 'relative', overflow: 'hidden', minHeight: 320 }}>
        <Typography variant="overline" sx={{ color: colors.accent }}>
          {suspense ? upcoming?.group : current?.group ?? (race ? 'The result, from the back' : 'Qualifying, from Q1 to pole')}
        </Typography>
        {suspense && upcoming ? (
          <Box sx={{ py: 5, textAlign: 'center' }}>
            <Typography sx={{ fontSize: { xs: 44, md: 64 }, fontWeight: 800, animation: `${pulse} 700ms ease-in-out infinite` }}>
              {upcoming.row.status !== 'Finished' && race ? 'DNF' : `P${upcoming.row.position}`} is…
            </Typography>
          </Box>
        ) : current ? (
          <Spotlight key={shown} step={current} driver={drivers.get(current.row.driver)} race={race} picked={myPick?.top.indexOf(current.row.driver) ?? -1} />
        ) : (
          <Box sx={{ py: 5 }}>
            <Typography sx={{ fontSize: 20, lineHeight: 1.5, maxWidth: 520 }}>
              {race
                ? 'Retirements first, then the classification from the back of the field to the winner. Press Next (or space) for each driver, or let it play.'
                : 'Q1 knock-outs first, then Q2, then the top ten up to pole. Press Next (or space) for each driver, or let it play.'}
            </Typography>
          </Box>
        )}
        {current?.finale && !suspense && <Confetti colors={[drivers.get(current.row.driver)?.color ?? colors.accent, '#ffffff', '#f5c518']} />}

        <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 2, flexWrap: 'wrap', rowGap: 1 }}>
          {!done ? (
            <>
              <Button variant="contained" onClick={next} disabled={suspense}>
                {shown === 0 ? 'Start' : groupChanged ? `Next: ${upcoming!.group.toLowerCase()}` : 'Next'}
              </Button>
              <Stack direction="row" alignItems="center">
                <Switch size="small" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
                <Typography variant="body2" sx={{ color: colors.muted }}>
                  Auto-play
                </Typography>
              </Stack>
              <Button size="small" color="inherit" sx={{ color: colors.muted }} onClick={skipToFinale} disabled={suspense || !!current?.finale}>
                Skip to {race ? 'the winner' : 'pole'}
              </Button>
              <Button size="small" color="inherit" sx={{ color: colors.muted }} onClick={() => onDone()}>
                Show everything
              </Button>
            </>
          ) : (
            <>
              <Button variant="contained" onClick={() => onDone()}>
                Read the full story
              </Button>
              <Button variant="outlined" color="inherit" onClick={() => onDone('telemetry')}>
                {race ? 'Explore the telemetry' : 'Watch the pole lap'}
              </Button>
              {race && (
                <Button variant="outlined" color="inherit" onClick={() => onDone('championship')}>
                  What it means for the title
                </Button>
              )}
            </>
          )}
        </Stack>
        {done && <SessionScores story={story} />}
      </Paper>

      {/* Tower */}
      <Paper sx={{ p: 1.5 }}>
        <Typography variant="overline" sx={{ color: colors.muted, px: 0.5 }}>
          {race ? 'Classification' : 'Grid'} · {revealedDrivers.size}/{steps.length}
        </Typography>
        {tower.map((s) => {
          const d = drivers.get(s.row.driver);
          const open = revealedDrivers.has(s.row.driver);
          const label = race && s.row.status !== 'Finished' ? s.row.status : String(s.row.position);
          return (
            <Stack key={s.row.driver} direction="row" spacing={1} alignItems="center" sx={{ py: 0.4, px: 0.5, borderTop: `1px solid ${colors.border}`, fontVariantNumeric: 'tabular-nums', bgcolor: current?.row.driver === s.row.driver ? 'rgba(255,255,255,0.05)' : undefined }}>
              <Typography variant="body2" sx={{ width: 34, color: colors.muted, fontWeight: 700 }}>
                {label}
              </Typography>
              {open ? (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flex: 1, animation: `${slideIn} 350ms ease-out` }}>
                  <Box sx={{ width: 4, height: 16, bgcolor: d?.color, borderRadius: 1 }} />
                  <Typography variant="body2" sx={{ fontWeight: 700, flex: 1 }}>
                    {d?.name ?? s.row.driver}
                  </Typography>
                  <PickBadge picks={myPick?.top} driver={s.row.driver} position={race && s.row.status !== 'Finished' ? null : s.row.position} />
                  <Typography variant="caption" sx={{ color: colors.muted }}>
                    {s.detail.split(' · ')[0]}
                  </Typography>
                </Box>
              ) : (
                <Typography variant="body2" sx={{ flex: 1, color: colors.border, letterSpacing: 2 }}>
                  ? ? ?
                </Typography>
              )}
            </Stack>
          );
        })}
      </Paper>
    </Box>
  );
}

function Spotlight({ step, driver, race, picked }: { step: ReturnType<typeof revealSteps>[number]; driver?: DriverRef; race: boolean; picked: number }) {
  const big = step.finale;
  const pos = race && step.row.status !== 'Finished' ? step.row.status : `P${step.row.position}`;
  return (
    <Box sx={{ py: { xs: 2, md: 3 }, animation: `${big ? pop : slideIn} ${big ? 700 : 400}ms ease-out` }}>
      <Stack direction="row" spacing={2.5} alignItems="center">
        <Avatar src={driver?.headshot ?? undefined} sx={{ width: big ? 104 : 76, height: big ? 104 : 76, bgcolor: driver?.color, color: contrastText(driver?.color ?? '#888'), fontWeight: 800, border: `3px solid ${driver?.color ?? colors.border}` }}>
          {driver?.code}
        </Avatar>
        <Box>
          <Typography sx={{ fontSize: big ? 22 : 18, fontWeight: 800, color: big ? '#f5c518' : colors.muted }}>
            {big ? (race ? 'Winner' : 'Pole position') : pos}
          </Typography>
          <Typography sx={{ fontSize: { xs: big ? 34 : 28, md: big ? 46 : 36 }, fontWeight: 800, lineHeight: 1.05 }}>{driver?.name ?? step.row.driver}</Typography>
          <Typography sx={{ color: driver?.color, fontWeight: 700 }}>{driver?.team}</Typography>
        </Box>
      </Stack>
      <Typography sx={{ mt: 2, fontSize: 18, lineHeight: 1.5 }}>{step.line}</Typography>
      {picked >= 0 && (
        <Typography sx={{ mt: 1, fontWeight: 700, color: step.row.position === picked + 1 && step.row.status === 'Finished' ? '#69db7c' : step.row.position && step.row.position <= 3 && step.row.status === 'Finished' ? '#f5c518' : '#ff8787' }}>
          {step.row.position === picked + 1 && step.row.status === 'Finished' ? `🎯 You called it! P${picked + 1}, +10` : step.row.position && step.row.position <= 3 && step.row.status === 'Finished' ? `🎯 On the podium but you had them P${picked + 1}: +5` : `🎺 You had them P${picked + 1}…`}
        </Typography>
      )}
      <Typography variant="body2" sx={{ color: colors.muted, mt: 0.5, fontVariantNumeric: 'tabular-nums' }}>
        {step.detail}
      </Typography>
    </Box>
  );
}

function Confetti({ colors: palette }: { colors: string[] }) {
  const pieces = useMemo(
    () => Array.from({ length: 70 }, (_, i) => ({ left: Math.random() * 100, delay: Math.random() * 0.8, size: 6 + Math.random() * 6, color: palette[i % palette.length], duration: 1.8 + Math.random() * 1.4 })),
    [palette.join()] // eslint-disable-line react-hooks/exhaustive-deps
  );
  return (
    <Box sx={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' }}>
      {pieces.map((p, i) => (
        <Box key={i} sx={{ position: 'absolute', top: -10, left: `${p.left}%`, width: p.size, height: p.size * 0.45, bgcolor: p.color, borderRadius: 0.5, animation: `${fall} ${p.duration}s ${p.delay}s ease-in forwards`, opacity: 0 }} />
      ))}
    </Box>
  );
}

/** A small 🎯 next to drivers you picked, coloured by how the pick went. */
function PickBadge({ picks, driver, position }: { picks?: (number | null)[]; driver: number; position: number | null }) {
  const i = picks?.indexOf(driver) ?? -1;
  if (i < 0) return null;
  const exact = position === i + 1;
  const close = position != null && position <= 3;
  return (
    <Chip size="small" label={`🎯 P${i + 1}${exact ? ' +10' : close ? ' +5' : ''}`} sx={{ height: 18, fontSize: 10, bgcolor: exact ? 'rgba(105,219,124,0.2)' : close ? 'rgba(245,197,24,0.18)' : 'rgba(255,135,135,0.15)' }} />
  );
}
