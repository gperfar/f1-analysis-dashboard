/**
 * Someone's picks for one session, one per row: the question, the answer and,
 * once scored, what it earned and what the right answer was.
 */
import { Box, Stack, Typography } from '@mui/material';
import { Call, Choice, choiceText, Picks, POINTS } from '../lib/game';
import { colors } from '../theme';

/** The question without its small print, which only matters while picking. */
const brief = (q: string) => q.replace(/ \([^)]*\)/g, '').replace(/, (leaving out|just missing) [^?]*/, '');

interface Props {
  picks: Picks;
  calls: Call[];
  choices: Choice[];
  /** Driver number to what to show for them. */
  driver: (n: number) => string;
  /** Points per pick (P1, P2, P3, yes/no, "pick ones") once scored. */
  points?: number[] | null;
  /** The actual top three, and the right "pick one" answers. */
  top?: number[] | null;
  right?: Record<string, (number | string)[] | null>;
}

export default function PickRows({ picks, calls, choices, driver, points, top, right }: Props) {
  const at = (i: number) => points?.[i] ?? null;
  return (
    <Box>
      {picks.top.map((d, i) => (
        <Row key={i} question={`P${i + 1}`} answer={d == null ? null : driver(d)} points={at(i)} max={POINTS.exact} was={top?.[i] != null ? driver(top[i]) : undefined} />
      ))}
      {calls.map((c, i) => {
        const a = picks.calls[c.id];
        return <Row key={c.id} question={brief(c.question)} answer={a == null ? null : a ? 'Yes' : 'No'} points={at(3 + i)} max={POINTS.call} />;
      })}
      {choices.map((c, i) => {
        const a = picks.choices?.[c.id];
        return (
          <Row
            key={c.id}
            question={brief(c.question)}
            answer={a == null ? null : choiceText(c, a, driver)}
            points={at(3 + calls.length + i)}
            max={c.points}
            was={right?.[c.id]?.map((x) => choiceText(c, x, driver)).join(' or ')}
          />
        );
      })}
    </Box>
  );
}

function Row({ question, answer, points, max, was }: { question: string; answer: string | null; points: number | null; max: number; was?: string }) {
  const color = !points ? colors.muted : points === max ? '#3ddc84' : '#f5c518';
  return (
    <Stack direction="row" spacing={2} alignItems="center" sx={{ py: 1, borderTop: `1px solid ${colors.border}`, '&:first-of-type': { borderTop: 'none' } }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" sx={{ color: colors.muted, lineHeight: 1.4 }}>{question}</Typography>
        <Typography sx={{ fontWeight: 700, lineHeight: 1.4, color: answer == null ? colors.muted : undefined }}>{answer ?? 'No pick'}</Typography>
        {points != null && points < max && was && <Typography variant="body2" sx={{ color: colors.muted, lineHeight: 1.4 }}>It was {was}</Typography>}
      </Box>
      {points != null && <Typography sx={{ fontWeight: 800, color, whiteSpace: 'nowrap' }}>{points ? `+${points}` : '0'}</Typography>}
    </Stack>
  );
}
