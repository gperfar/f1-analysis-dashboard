/**
 * "Watch it unfold": the race replayed in a few minutes, spoiler-safe until
 * the flag. Cars sit around the track outline at their real gap to the
 * leader (a "gap circle"), a timing tower keeps the order, and a feed pops up
 * overtakes, pit stops, safety cars, penalties and team radio as they happen,
 * with commentary at the key moments. The winner is only shown at the end.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, Chip, IconButton, Paper, Slider, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { keyframes } from '@mui/system';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import PauseIcon from '@mui/icons-material/Pause';
import SkipNextIcon from '@mui/icons-material/SkipNext';
import type { DriverRef, SessionStory } from '../lib/story';
import { buildFeed, buildModel, FeedItem, Model } from '../lib/unfold';
import { colors, fontFamily, tyreColors } from '../theme';
import { PlayButton } from './radio';
import { SessionScores } from './Predictions';

const slideIn = keyframes`from { opacity: 0; transform: translateX(-12px); } to { opacity: 1; transform: none; }`;
const fall = keyframes`0% { transform: translateY(-20px) rotate(0deg); opacity: 1; } 100% { transform: translateY(460px) rotate(540deg); opacity: 0; }`;

interface Props {
  story: SessionStory;
  onDone: (tab?: string) => void;
}

/** Seconds per lap at each speed. */
const SPEEDS = { slow: 4, normal: 2.4, fast: 1.3 } as const;
type Speed = keyof typeof SPEEDS;
const HOLD_SECONDS = 2.6;

export default function RaceUnfold({ story, onDone }: Props) {
  const drivers = useMemo(() => new Map(story.drivers.map((d) => [d.number, d])), [story]);
  const total = story.meta.totalLaps || Math.max(...story.laps.map((s) => s.lap[s.lap.length - 1] ?? 0));
  const model = useMemo(() => buildModel(story, total), [story, total]);
  const feed = useMemo(() => buildFeed(story, drivers, total), [story, drivers, total]);

  const [lap, setLap] = useState(0); // fractional laps on the leader's timeline
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>('normal');
  const [focus, setFocus] = useState<number | null>(null);
  const holdUntil = useRef(0);
  const lastLap = useRef(0);
  const finished = lap >= total;

  // the clock; pauses briefly when a key moment appears
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let last: number | null = null;
    const tick = (now: number) => {
      const dt = last === null ? 0 : (now - last) / 1000;
      last = now;
      if (now >= holdUntil.current) {
        setLap((l) => {
          const next = Math.min(total, l + dt / SPEEDS[speed]);
          const held = feed.find((f) => f.hold && f.at > l && f.at <= next);
          if (held) holdUntil.current = now + HOLD_SECONDS * 1000;
          if (next >= total) setPlaying(false);
          return held ? held.at : next;
        });
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, speed, total, feed]);
  useEffect(() => {
    lastLap.current = lap;
  }, [lap]);

  const nextMoment = () => {
    const next = feed.find((f) => f.hold && f.at > lap + 0.01);
    setLap(next ? next.at : total);
  };

  const state = model.at(lap);
  const shownFeed = feed.filter((f) => f.at <= lap).slice(-40).reverse();
  const sc = story.periods.find((p) => p.start <= lap && lap <= p.end);
  const winner = finished ? drivers.get(state.order[0]?.driver) : undefined;

  return (
    <Box sx={{ mt: 3 }}>
      {/* Controls */}
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} alignItems={{ md: 'center' }} sx={{ mb: 1.5 }}>
        <Stack direction="row" alignItems="center" spacing={1} sx={{ flex: 1 }}>
          <IconButton color="primary" onClick={() => (finished ? (setLap(0), setPlaying(true)) : setPlaying((p) => !p))} aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? <PauseIcon /> : <PlayArrowIcon />}
          </IconButton>
          <IconButton size="small" onClick={nextMoment} aria-label="Next key moment" title="Next key moment">
            <SkipNextIcon fontSize="small" />
          </IconButton>
          <Slider size="small" min={0} max={total} step={0.05} value={lap} onChange={(_, v) => setLap(v as number)} sx={{ mx: 1 }} aria-label="Lap" />
        </Stack>
        <Stack direction="row" spacing={1} alignItems="center">
          <ToggleButtonGroup size="small" exclusive value={speed} onChange={(_, v) => v && setSpeed(v)}>
            <ToggleButton value="slow">Slow</ToggleButton>
            <ToggleButton value="normal">Normal</ToggleButton>
            <ToggleButton value="fast">Fast</ToggleButton>
          </ToggleButtonGroup>
        </Stack>
      </Stack>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '230px 1fr 300px' }, gap: 1.5, alignItems: 'start' }}>
        {/* Tower */}
        <Paper sx={{ p: 1, order: { xs: 2, md: 1 } }}>
          <Typography variant="overline" sx={{ color: colors.muted, px: 0.5 }}>
            Lap {Math.min(total, Math.floor(lap) + 1)}/{total}
          </Typography>
          {state.order.map((c, i) => {
            const d = drivers.get(c.driver);
            return (
              <Stack
                key={c.driver}
                direction="row"
                spacing={0.75}
                alignItems="center"
                onClick={() => setFocus((f) => (f === c.driver ? null : c.driver))}
                sx={{ py: 0.25, px: 0.5, cursor: 'pointer', borderRadius: 1, fontVariantNumeric: 'tabular-nums', opacity: c.out ? 0.4 : 1, bgcolor: focus === c.driver ? 'rgba(255,255,255,0.08)' : undefined, transition: 'background 200ms' }}
              >
                <Typography variant="caption" sx={{ width: 18, color: colors.muted, fontWeight: 700 }}>
                  {c.out ? '–' : i + 1}
                </Typography>
                <Box sx={{ width: 3, height: 14, bgcolor: d?.color }} />
                <Typography variant="caption" sx={{ fontWeight: 700, flex: 1 }}>
                  {d?.code}
                </Typography>
                {c.pit && <Chip label="PIT" size="small" sx={{ height: 16, fontSize: 9, bgcolor: '#2b6cb0', color: '#fff' }} />}
                {c.out && <Chip label="OUT" size="small" sx={{ height: 16, fontSize: 9 }} />}
                {c.compound && !c.out && <Box title={c.compound} sx={{ width: 10, height: 10, borderRadius: '50%', border: `2px solid ${tyreColors[c.compound] ?? colors.muted}` }} />}
                <Typography variant="caption" sx={{ width: 50, textAlign: 'right', color: colors.muted }}>
                  {i === 0 || c.out ? '' : c.gap == null ? '' : c.lapsDown > 0 ? `+${c.lapsDown}L` : `+${c.gap.toFixed(1)}`}
                </Typography>
              </Stack>
            );
          })}
        </Paper>

        {/* Gap circle */}
        <Paper sx={{ p: 1, position: 'relative', overflow: 'hidden', order: { xs: 1, md: 2 }, border: sc ? `2px solid ${sc.type === 'RED' ? '#e03131' : '#f5c518'}` : undefined }}>
          <GapCircle story={story} model={model} lap={lap} drivers={drivers} focus={focus} sc={sc?.type ?? null} />
          <Box sx={{ position: 'absolute', left: 12, top: 10, pointerEvents: 'none' }}>
            <Typography sx={{ fontSize: 28, fontWeight: 800, lineHeight: 1 }}>
              LAP {Math.min(total, Math.floor(lap) + 1)}
              <Typography component="span" sx={{ fontSize: 16, color: colors.muted }}>
                /{total}
              </Typography>
            </Typography>
            {sc && <Chip size="small" label={sc.type === 'RED' ? 'RED FLAG' : sc.type === 'VSC' ? 'VIRTUAL SAFETY CAR' : 'SAFETY CAR'} sx={{ mt: 0.5, bgcolor: sc.type === 'RED' ? '#e03131' : '#f5c518', color: '#111', fontWeight: 800 }} />}
          </Box>
          {lap === 0 && !playing && (
            <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', bgcolor: 'rgba(13,13,16,0.55)' }}>
              <Stack alignItems="center" spacing={1.5} sx={{ px: 2, textAlign: 'center' }}>
                <Typography sx={{ fontSize: 22, fontWeight: 800 }}>Lights out and away we go</Typography>
                <Typography variant="body2" sx={{ color: colors.muted, maxWidth: 360 }}>
                  Cars sit around the track at their real gap to the leader. It pauses at key moments; tap a driver to follow them.
                </Typography>
                <Button variant="contained" startIcon={<PlayArrowIcon />} onClick={() => setPlaying(true)}>
                  Start the race
                </Button>
              </Stack>
            </Box>
          )}
          {finished && winner && (
            <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', bgcolor: 'rgba(13,13,16,0.72)' }}>
              <Confetti colors={[winner.color, '#ffffff', '#f5c518']} />
              <Stack alignItems="center" spacing={1} sx={{ textAlign: 'center', px: 2 }}>
                <Typography sx={{ fontSize: 40 }}>🏁</Typography>
                <Typography sx={{ color: '#f5c518', fontWeight: 800 }}>Winner</Typography>
                <Typography sx={{ fontSize: { xs: 30, md: 40 }, fontWeight: 800, lineHeight: 1.1 }}>{winner.name}</Typography>
                <Typography sx={{ color: winner.color, fontWeight: 700 }}>{winner.team}</Typography>
                <Stack direction="row" spacing={1} sx={{ mt: 1.5, flexWrap: 'wrap', justifyContent: 'center', rowGap: 1 }}>
                  <Button variant="contained" onClick={() => onDone()}>
                    Read the full story
                  </Button>
                  <Button variant="outlined" color="inherit" onClick={() => onDone('championship')}>
                    What it means for the title
                  </Button>
                </Stack>
              </Stack>
            </Box>
          )}
        </Paper>

        {/* Feed */}
        <Paper sx={{ p: 1, order: 3, maxHeight: { md: 540 }, overflowY: 'auto' }}>
          <Typography variant="overline" sx={{ color: colors.muted, px: 0.5 }}>
            Race feed
          </Typography>
          {shownFeed.length === 0 && (
            <Typography variant="body2" sx={{ color: colors.muted, px: 0.5 }}>
              Nothing yet.
            </Typography>
          )}
          {shownFeed.map((f, i) => (
            <FeedCard key={`${f.at}:${f.text}`} item={f} drivers={drivers} fresh={i === 0 && lap - f.at < 1.2} />
          ))}
        </Paper>
      </Box>
      {finished && <SessionScores story={story} />}
    </Box>
  );
}

const KIND_STYLE: Record<FeedItem['kind'], { icon: string; color: string }> = {
  moment: { icon: '⚡', color: colors.accent },
  pass: { icon: '↗', color: '#69db7c' },
  pit: { icon: '🔧', color: '#4dabf7' },
  flag: { icon: '🚩', color: '#f5c518' },
  penalty: { icon: '⚖️', color: '#ff8787' },
  radio: { icon: '📻', color: '#b197fc' },
};

function FeedCard({ item, drivers, fresh }: { item: FeedItem; drivers: Map<number, DriverRef>; fresh: boolean }) {
  const style = KIND_STYLE[item.kind];
  const d = item.drivers.length ? drivers.get(item.drivers[0]) : undefined;
  return (
    <Box sx={{ my: 0.75, p: 1, borderRadius: 1.5, borderLeft: `3px solid ${d?.color ?? style.color}`, bgcolor: fresh ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.02)', animation: `${slideIn} 300ms ease-out`, transition: 'background 600ms' }}>
      <Stack direction="row" spacing={1} alignItems="center">
        <Typography variant="caption" sx={{ color: colors.muted, minWidth: 34 }}>
          L{Math.max(1, Math.ceil(item.at))}
        </Typography>
        <Typography variant="body2" sx={{ flex: 1, fontWeight: item.kind === 'moment' ? 700 : 500 }}>
          {style.icon} {item.text}
        </Typography>
        {item.radio && <PlayButton url={item.radio} />}
      </Stack>
      {item.commentary && (
        <Typography variant="body2" sx={{ mt: 0.5, color: colors.text, fontStyle: 'italic' }}>
          “{item.commentary}”
        </Typography>
      )}
    </Box>
  );
}

// -- the circle --------------------------------------------------------------------------

function GapCircle({ story, model, lap, drivers, focus, sc }: { story: SessionStory; model: Model; lap: number; drivers: Map<number, DriverRef>; focus: number | null; sc: string | null }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const height = 500;
  // outline as a loop with cumulative length, to place a car at any fraction of the lap
  const path = useMemo(() => {
    const c = story.circuit;
    if (!c) return null;
    const xs = [...c.x, c.x[0]];
    const ys = [...c.y, c.y[0]];
    const cum = [0];
    for (let i = 1; i < xs.length; i++) cum.push(cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]));
    return { xs, ys, cum, length: cum[cum.length - 1] };
  }, [story.circuit]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !path) return;
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    if (canvas.width !== Math.round(width * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const minX = Math.min(...path.xs);
    const maxX = Math.max(...path.xs);
    const minY = Math.min(...path.ys);
    const maxY = Math.max(...path.ys);
    const pad = 46;
    const k = Math.min((width - pad * 2) / (maxX - minX), (height - pad * 2) / (maxY - minY));
    const ox = (width - (maxX - minX) * k) / 2;
    const oy = (height - (maxY - minY) * k) / 2;
    const P = (x: number, y: number): [number, number] => [ox + (x - minX) * k, oy + (maxY - y) * k];
    const at = (fraction: number): [number, number] => {
      const target = (((fraction % 1) + 1) % 1) * path.length;
      let i = 1;
      while (i < path.cum.length - 1 && path.cum[i] < target) i++;
      const u = (target - path.cum[i - 1]) / (path.cum[i] - path.cum[i - 1] || 1);
      return P(path.xs[i - 1] + (path.xs[i] - path.xs[i - 1]) * u, path.ys[i - 1] + (path.ys[i] - path.ys[i - 1]) * u);
    };

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    path.xs.forEach((x, i) => {
      const [sx, sy] = P(x, path.ys[i]);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    });
    ctx.strokeStyle = sc === 'RED' ? 'rgba(224,49,49,0.5)' : sc ? 'rgba(245,197,24,0.45)' : '#34343d';
    ctx.lineWidth = 12;
    ctx.stroke();
    // start/finish
    const [fx, fy] = at(0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(fx - 2, fy - 9, 4, 18);

    const { order } = model.at(lap);
    const leader = order[0];
    // the leader drives round the lap; everyone else sits at their gap behind
    const placed = order
      .filter((c) => !c.out)
      .map((c) => ({ c, d: drivers.get(c.driver), pos: at(c.progress) }))
      .reverse(); // leader drawn last, on top
    for (const { c, d, pos } of placed) {
      const isFocus = focus === c.driver;
      const dim = focus !== null && !isFocus;
      ctx.globalAlpha = dim ? 0.35 : 1;
      ctx.beginPath();
      ctx.arc(pos[0], pos[1], c === leader || isFocus ? 9 : 7, 0, Math.PI * 2);
      ctx.fillStyle = d?.color ?? '#888';
      ctx.fill();
      ctx.lineWidth = c === leader || isFocus ? 2.5 : 1.2;
      ctx.strokeStyle = c === leader ? '#f5c518' : isFocus ? '#ffffff' : '#0d0d10';
      ctx.stroke();
      if (c === leader || isFocus || !dim) {
        ctx.font = `700 ${c === leader || isFocus ? 12 : 10}px ${fontFamily}`;
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.fillText(d?.code ?? '', pos[0], pos[1] - 12);
      }
    }
    ctx.globalAlpha = 1;
  });

  return <canvas ref={canvasRef} style={{ width: '100%', height, display: 'block' }} />;
}

function Confetti({ colors: palette }: { colors: string[] }) {
  const pieces = useMemo(
    () => Array.from({ length: 80 }, (_, i) => ({ left: Math.random() * 100, delay: Math.random() * 0.8, size: 6 + Math.random() * 6, color: palette[i % palette.length], duration: 1.8 + Math.random() * 1.4 })),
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
