/**
 * Prediction game UI: the picks panel on the spoiler screen, the score
 * card after the reveal, and the league table on the season page.
 */
import { useState } from 'react';
import { Box, Button, Chip, MenuItem, Paper, Select, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import type { DriverRef, SessionStory } from '../lib/story';
import { byLastName } from '../lib/story';
import { Call, callsFor, canPick, challengeLink, Choice, choicesForSession, choiceText, MANY, POINTS, isLeagueMe, Picks, savePicks, score, setPlayerName, useGame } from '../lib/game';
import { isHidden, isRevealed, sessionId } from '../lib/spoilers';
import { loadChampionship, loadStory } from '../lib/data';
import { seasonPayout, standings } from '../lib/championship';
import { seasonOutcome } from '../lib/seasonPicks';
import { spoilerSafe } from '../lib/spoilerSafe';
import { routeHref, useAsync } from '../hooks';
import type { SeasonStory } from '../lib/story';
import { colors } from '../theme';

/** Make (or edit) your picks for a hidden session, and share them as a challenge. */
export function PicksPanel({ story }: { story: SessionStory }) {
  const { year, round, code, kind, dateStart } = story.meta;
  const id = sessionId(year, round, code);
  const { mine, friends, name } = useGame();
  const saved = mine[id];
  const [editing, setEditing] = useState(!saved);
  const [draft, setDraft] = useState<Picks>(saved ?? { top: [null, null, null], calls: {}, at: '' });
  const [nameDraft, setNameDraft] = useState(name);
  const [shareState, setShareState] = useState<'idle' | 'name' | 'copied'>('idle');
  const calls = callsFor(story);
  const choices = choicesForSession(year, round, code);
  const drivers = new Map(story.drivers.map((d) => [d.number, d]));
  // In a race, list drivers in grid order, but only once its qualifying has been revealed.
  const gridKnown = kind === 'race' && !isHidden(year, round, 'Q', dateStart);
  const options = [...story.drivers].sort((a, b) => {
    if (gridKnown) {
      const ga = story.classification.find((r) => r.driver === a.number)?.grid ?? 99;
      const gb = story.classification.find((r) => r.driver === b.number)?.grid ?? 99;
      return ga - gb;
    }
    return byLastName(a, b);
  });
  const rivals = Object.entries(friends).filter(([, s]) => s[id]).map(([n]) => n);
  const label = kind === 'race' ? 'Podium' : 'Top three';

  const share = async (who: string) => {
    const link = challengeLink(id, who, saved!);
    const text = `My ${story.meta.event} ${story.meta.name.toLowerCase()} picks are in. Make yours, no spoilers:`;
    try {
      if (navigator.share) await navigator.share({ title: 'F1 prediction challenge', text, url: link });
      else {
        await navigator.clipboard.writeText(`${text} ${link}`);
        setShareState('copied');
      }
    } catch {
      // share sheet dismissed
    }
  };

  return (
    <Paper id="picks" variant="outlined" sx={{ mt: 3, p: 2, bgcolor: 'rgba(255,255,255,0.02)', scrollMarginTop: 120 }}>
      <Typography variant="overline" sx={{ color: colors.accent }}>
        🎯 Prediction game
      </Typography>
      {rivals.length > 0 && (
        <Typography variant="body2" sx={{ mb: 1 }}>
          {rivals.join(' and ')} {rivals.length > 1 ? 'have' : 'has'} made their picks. {saved ? "You're in too: reveal to see who wins." : 'Make yours, then reveal to see who wins.'}
        </Typography>
      )}
      {editing ? (
        <>
          <Typography variant="body2" sx={{ color: colors.muted, mb: 1.5 }}>
            Pick the {label.toLowerCase()} and answer the questions. Right place {POINTS.exact} points, right driver in the wrong place {POINTS.inTop3}, each yes/no {POINTS.call}.
            {kind === 'race' && !gridKnown && ' (Reveal the qualifying first to see drivers in grid order.)'}
          </Typography>
          <PicksEditor drivers={options} calls={calls} choices={choices} draft={draft} setDraft={setDraft} gridOf={gridKnown ? (n) => story.classification.find((r) => r.driver === n)?.grid ?? null : undefined} />
          <Button
            variant="contained"
            sx={{ mt: 2 }}
            disabled={draft.top.every((x) => x == null)}
            onClick={() => {
              savePicks(id, { ...draft, at: new Date().toISOString() });
              setEditing(false);
            }}
          >
            Lock in my picks 🔒
          </Button>
        </>
      ) : (
        saved && (
          <>
            <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
              {saved.top.map((d, i) => (
                <Chip key={i} size="small" label={`P${i + 1} ${d == null ? '–' : drivers.get(d)?.code ?? d}`} sx={{ border: `1px solid ${d == null ? colors.border : drivers.get(d)?.color}` }} variant="outlined" />
              ))}
              {choices.map((c) => saved.choices?.[c.id] != null && <Chip key={c.id} size="small" variant="outlined" label={`${c.question} ${choiceText(c, saved.choices[c.id], (n) => drivers.get(n)?.code ?? `#${n}`)}`} />)}
              {calls.map((c) => saved.calls[c.id] != null && <Chip key={c.id} size="small" variant="outlined" label={`${c.question.replace(/\?$/, '')}: ${saved.calls[c.id] ? 'yes' : 'no'}`} />)}
            </Stack>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 1.5, flexWrap: 'wrap', rowGap: 1 }}>
              <Button size="small" variant="outlined" color="inherit" onClick={() => setEditing(true)}>
                Change picks
              </Button>
              {shareState === 'name' ? (
                <>
                  <TextField size="small" placeholder="Your name" value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} sx={{ width: 150 }} />
                  <Button
                    size="small"
                    variant="contained"
                    disabled={!nameDraft.trim()}
                    onClick={() => {
                      setPlayerName(nameDraft);
                      setShareState('idle');
                      share(nameDraft.trim());
                    }}
                  >
                    Share
                  </Button>
                </>
              ) : (
                <Button size="small" variant="contained" onClick={() => (name ? share(name) : setShareState('name'))}>
                  Challenge friends
                </Button>
              )}
              {shareState === 'copied' && (
                <Typography variant="body2" sx={{ color: colors.muted }}>
                  Link copied. Paste it in your group chat.
                </Typography>
              )}
            </Stack>
          </>
        )
      )}
    </Paper>
  );
}

/** The three position pickers, the yes/no calls and the "pick one" questions. */
export function PicksEditor({ drivers, calls, choices = [], draft, setDraft, gridOf }: { drivers: DriverRef[]; calls: Call[]; choices?: Choice[]; draft: Picks; setDraft: (f: (d: Picks) => Picks) => void; gridOf?: (driver: number) => number | null }) {
  const byNumber = new Map(drivers.map((d) => [d.number, d]));
  return (
    <>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mb: 1.5 }}>
        {[0, 1, 2].map((i) => (
          <Select
            key={i}
            size="small"
            displayEmpty
            value={draft.top[i] ?? ''}
            onChange={(e) => {
              const raw = e.target.value as number | string;
              const pick = raw === '' ? null : Number(raw);
              // a driver can only be picked once: picking them again moves them
              setDraft((d) => ({ ...d, top: d.top.map((x, j) => (j === i ? pick : x === pick ? null : x)) }));
            }}
            sx={{ minWidth: 170 }}
            renderValue={(v: number | string) => (v === '' ? <span style={{ color: colors.muted }}>P{i + 1}</span> : `P${i + 1} · ${byNumber.get(v as number)?.name ?? v}`)}
          >
            {drivers.map((d) => (
              <MenuItem key={d.number} value={d.number}>
                <Box sx={{ width: 4, height: 14, bgcolor: d.color, mr: 1, borderRadius: 1 }} />
                {gridOf ? `P${gridOf(d.number) ?? '?'} · ` : ''}
                {d.name}
                <Typography component="span" variant="caption" sx={{ color: colors.muted, ml: 1 }}>
                  {d.team}
                </Typography>
              </MenuItem>
            ))}
          </Select>
        ))}
      </Stack>
      <Stack spacing={0.75}>
        {calls.map((c) => (
          <Stack key={c.id} direction="row" alignItems="center" spacing={1.5}>
            <ToggleButtonGroup size="small" exclusive value={draft.calls[c.id] ?? null} onChange={(_, v) => setDraft((d) => ({ ...d, calls: { ...d.calls, [c.id]: v } }))}>
              <ToggleButton value={true} sx={{ px: 1.5 }}>Yes</ToggleButton>
              <ToggleButton value={false} sx={{ px: 1.5 }}>No</ToggleButton>
            </ToggleButtonGroup>
            <Typography variant="body2">{c.question}</Typography>
          </Stack>
        ))}
      </Stack>
      {choices.map((c) => (
        <Box key={c.id} sx={{ mt: 2 }}>
          <Typography variant="body2" sx={{ mb: 0.75 }}>
            {c.question} <Box component="span" sx={{ color: colors.muted, whiteSpace: 'nowrap' }}>{c.points} pts</Box>
          </Typography>
          {c.kind === 'number' ? (
            <ToggleButtonGroup size="small" exclusive value={draft.choices?.[c.id] ?? null} onChange={(_, v) => setDraft((d) => ({ ...d, choices: { ...d.choices, [c.id]: v } }))} aria-label={c.question}>
              {Array.from({ length: MANY + 1 }, (_, n) => (
                <ToggleButton key={n} value={n} sx={{ px: 2, textTransform: 'none' }}>{choiceText(c, n, String)}</ToggleButton>
              ))}
            </ToggleButtonGroup>
          ) : (
            <Select
              size="small"
              displayEmpty
              value={draft.choices?.[c.id] ?? ''}
              onChange={(e) => {
                const v = e.target.value;
                setDraft((d) => ({ ...d, choices: { ...d.choices, [c.id]: v === '' ? null : v } }));
              }}
              inputProps={{ 'aria-label': c.question }}
              sx={{ width: { xs: '100%', sm: 260 } }}
              renderValue={(v: number | string) => (v === '' ? <span style={{ color: colors.muted }}>{c.kind === 'team' ? 'Pick a team' : 'Pick a driver'}</span> : choiceText(c, v, (n) => byNumber.get(n)?.name ?? `#${n}`))}
            >
              <MenuItem value=""><em>No pick</em></MenuItem>
              {c.kind === 'team'
                ? [...new Set(drivers.map((d) => d.team))].filter((t) => canPick(c, t)).sort((a, b) => a.localeCompare(b)).map((t) => (
                    <MenuItem key={t} value={t}>
                      <Box sx={{ width: 4, height: 14, bgcolor: drivers.find((d) => d.team === t)?.color, mr: 1, borderRadius: 1 }} />
                      {t}
                    </MenuItem>
                  ))
                : drivers.filter((d) => canPick(c, d.team)).map((d) => (
                    <MenuItem key={d.number} value={d.number}>
                      <Box sx={{ width: 4, height: 14, bgcolor: d.color, mr: 1, borderRadius: 1 }} />
                      {d.name}
                      <Typography component="span" variant="caption" sx={{ color: colors.muted, ml: 1 }}>{d.team}</Typography>
                    </MenuItem>
                  ))}
            </Select>
          )}
        </Box>
      ))}
    </>
  );
}

/** Scores for a revealed session: yours and every friend whose link you opened. */
export function SessionScores({ story }: { story: SessionStory }) {
  const { year, round, code } = story.meta;
  const id = sessionId(year, round, code);
  const { mine, friends, name } = useGame();
  const players = [
    ...(mine[id] ? [{ who: name || 'You', me: true, picks: mine[id] }] : []),
    ...Object.entries(friends).filter(([, s]) => s[id]).map(([who, s]) => ({ who, me: false, picks: s[id] })),
  ]
    .map((p) => ({ ...p, score: score(story, p.picks) }))
    .sort((a, b) => b.score.total - a.score.total);
  if (!players.length) return null;
  return (
    <Paper variant="outlined" sx={{ mt: 2, p: 2 }}>
      <Typography variant="overline" sx={{ color: colors.accent }}>
        🎯 Your predictions
      </Typography>
      {players.map((p, i) => (
        <Box key={p.who} sx={{ py: 0.75, borderTop: i ? `1px solid ${colors.border}` : 'none' }}>
          <Stack direction="row" alignItems="baseline" spacing={1}>
            <Typography sx={{ fontWeight: 800, flex: 1 }}>
              {i === 0 && players.length > 1 && players[0].score.total > players[1].score.total ? '🏆 ' : ''}
              {p.who}
            </Typography>
            <Typography sx={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
              {p.score.total}
              <Typography component="span" variant="body2" sx={{ color: colors.muted }}>
                /{p.score.max}
              </Typography>
            </Typography>
          </Stack>
          <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', rowGap: 0.5, mt: 0.5 }}>
            {p.score.items.map((it) => (
              <Chip key={it.label} size="small" label={`${it.points > 0 ? '✓' : '✗'} ${it.label.replace(/\?$/, '')}${it.points ? ` +${it.points}` : ''}`} sx={{ fontSize: 11, bgcolor: it.points === it.max ? 'rgba(105,219,124,0.15)' : it.points ? 'rgba(245,197,24,0.12)' : 'transparent' }} variant="outlined" />
            ))}
          </Stack>
        </Box>
      ))}
    </Paper>
  );
}

/**
 * The league: everyone whose picks are on this device (you, plus friends whose
 * challenge links you opened), scored on every session of the season that's
 * no longer hidden here.
 */
export function League({ season }: { season: SeasonStory }) {
  const { mine, friends, name } = useGame();
  const prefix = `${season.year}/`;
  const players: { who: string; me: boolean; picks: Record<string, Picks> }[] = [
    { who: name || 'You', me: true, picks: mine },
    ...Object.entries(friends).map(([who, p]) => ({ who, me: false, picks: p })),
  ];
  const end = (id: string) => {
    const [, round, code] = id.split('/');
    return season.events.find((e) => e.round === Number(round))?.sessions.find((x) => x.code === code)?.dateEnd ?? null;
  };
  const ids = [...new Set(players.flatMap((p) => Object.keys(p.picks)))]
    .filter((id) => id.startsWith(prefix))
    .filter((id) => {
      const [y, r, c] = id.split('/');
      return isRevealed(id) || !isHidden(Number(y), Number(r), c, end(id));
    })
    .sort();
  const stories = useAsync(
    () =>
      Promise.all(
        ids.map((id) => {
          const [y, r, c] = id.split('/');
          return loadStory(Number(y), Number(r), c).catch(() => null);
        })
      ),
    `league:${ids.join(',')}`
  );
  if (!ids.length) return null;
  const rows = players
    .map((p) => {
      let total = 0;
      let played = 0;
      let best = 0;
      ids.forEach((id, i) => {
        const story = stories.data?.[i];
        if (!story || !p.picks[id]) return;
        const s = score(story, p.picks[id]).total;
        total += s;
        played++;
        best = Math.max(best, s);
      });
      return { ...p, total, played, best };
    })
    .filter((p) => p.played)
    .sort((a, b) => b.total - a.total);
  return (
    <Paper sx={{ p: { xs: 1.5, md: 2.5 } }}>
      <Typography variant="h6">🎯 Prediction league</Typography>
      <Typography variant="body2" sx={{ color: colors.muted, mb: 1 }}>
        You and every friend whose challenge link you've opened, on {ids.length} session{ids.length === 1 ? '' : 's'}. Swap links in your group chat and everyone's table matches.
      </Typography>
      {stories.loading && <Typography variant="body2">Scoring…</Typography>}
      {rows.map((r, i) => (
        <Stack key={r.who} direction="row" spacing={1.5} alignItems="center" sx={{ py: 0.75, borderTop: `1px solid ${colors.border}`, fontVariantNumeric: 'tabular-nums' }}>
          <Typography sx={{ width: 24, fontWeight: 800, color: colors.muted }}>{i === 0 && rows.length > 1 && rows[0].total > rows[1].total ? '🏆' : i + 1}</Typography>
          <Typography sx={{ flex: 1, fontWeight: r.me ? 800 : 600 }}>{r.who}</Typography>
          <Typography variant="body2" sx={{ color: colors.muted }}>
            {r.played} played · best {r.best}
          </Typography>
          <Typography sx={{ fontWeight: 800, width: 48, textAlign: 'right' }}>{r.total}</Typography>
        </Stack>
      ))}
    </Paper>
  );
}

/**
 * The predictions championship: the same table for everyone, scored from the
 * picks emails. Seasons nobody has played by email fall back to this device's league.
 */
export function Championship({ season }: { season: SeasonStory }) {
  useGame(); // re-render when the nickname changes
  const { data, loading } = useAsync(() => loadChampionship(season.year), `championship-${season.year}`);
  if (loading) return null;
  if (!data?.weekends.length && !data?.season) return <League season={season} />;
  const hidden = (round: number, code: string) =>
    isHidden(season.year, round, code, season.events.find((e) => e.round === round)?.sessions.find((s) => s.code === code)?.dateEnd);
  const safe = spoilerSafe(season, isHidden).season;
  const rows = standings(data, (round, code) => !hidden(round, code), seasonPayout(data, seasonOutcome(safe, data.season?.pastWinners ?? [])));
  const held = data.weekends.some((w) => w.sessions.some((s) => hidden(w.round, s.code)));
  const names = rows.map((r) => r.player);
  return (
    <Paper sx={{ p: { xs: 1.5, md: 2.5 } }}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
        <Typography variant="h6">🏆 Predictions championship</Typography>
        <Button size="small" href={routeHref({ page: 'league', year: season.year })} sx={{ flexShrink: 0 }}>
          Full standings →
        </Button>
      </Stack>
      <Typography variant="body2" sx={{ color: colors.muted, mb: 1 }}>
        Everyone's emailed weekend picks, in one table.{held ? ' Sessions you have not revealed yet are left out.' : ''}
      </Typography>
      <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', fontVariantNumeric: 'tabular-nums', '& th': { color: colors.muted, fontSize: 12, fontWeight: 600, py: 0.5 }, '& td': { borderTop: `1px solid ${colors.border}`, py: 1 }, '& th, & td': { textAlign: 'right', pl: { xs: 1, md: 2 } }, '& th:nth-of-type(-n+2), & td:nth-of-type(-n+2)': { textAlign: 'left', pl: 0 } }}>
        <thead>
          <tr>
            <Box component="th" sx={{ width: 36 }} aria-label="Position" />
            <th>Player</th>
            <th>Weekends</th>
            <th>Wins</th>
            <th>Best</th>
            <th>Points</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.player}>
              <Box component="td" sx={{ color: colors.muted, fontWeight: 800 }}>{r.position}</Box>
              <Box component="td" sx={{ fontWeight: isLeagueMe(season.year, r.player, names) ? 800 : 600, wordBreak: 'break-word' }}>{r.player}</Box>
              <td>{r.weekends}</td>
              <td>{r.wins}</td>
              <td>{r.best}</td>
              <Box component="td" sx={{ fontWeight: 800 }}>{r.total}</Box>
            </tr>
          ))}
        </tbody>
      </Box>
    </Paper>
  );
}
