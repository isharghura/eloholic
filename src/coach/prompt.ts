import { playedLike } from '../analysis/accuracy'
import type { MoveClass } from '../analysis/types'
import { CLASS_META } from '../components/classMeta'
import { formatEval } from '../lib/format'
import { compactPgn } from '../share/share'
import { moveLabel, pvToSan, SYMBOL } from './board'
import type { CoachBoard } from './useBoardCoach'

/** What the prompt needs from the review page. */
export type PromptInput = Pick<CoachBoard, 'game' | 'parsed' | 'reviews' | 'summary' | 'positions' | 'ply' | 'fen' | 'variation'>

const MAX_MOMENTS = 8
const COUNTED: MoveClass[] = ['blunder', 'mistake', 'miss', 'inaccuracy']

/**
 * A self-contained prompt to paste into any AI chat (ChatGPT, Gemini, …):
 * the game, its review and the position on the board.
 */
export function gamePrompt(b: PromptInput): string {
  const g = b.game
  const p = (pl: { name: string; rating?: number }) => `${pl.name}${pl.rating ? ` (${pl.rating})` : ''}`
  const me = g.userColor ? (g.userColor === 'white' ? 'White' : 'Black') : null
  const out: string[] = []

  out.push(
    `Be my chess coach. Below is one of my games${b.summary ? ', with a computer review from the Eloholic app' : ''}.`,
    'How to coach me:',
    '- Be concrete: name squares and pieces ("the knight on f3 no longer guards e5"). I can only read your reply, so spell out arrows and lines in words.',
    '- Explain why a move was good or bad in human terms, and give me a takeaway I can reuse. Translate evals ("winning", "about equal").',
    '- Trust the review data below. Never invent moves: check that any line you give is legal from the position.',
    '- Keep it short unless I ask for depth.',
    b.summary
      ? 'Start with the 2–3 turning points of the game and 3 things I should work on. Then wait for my questions.'
      : 'This game has not been reviewed yet. Review it: find the turning points, then give me 3 things to work on. Then wait for my questions.',
    '',
  )

  // Pasted PGNs without a date get the import time: only trust a date the PGN states.
  const dated = g.platform !== 'pgn' || /^\d{4}[.-]\d\d[.-]\d\d$/.test(b.parsed.headers.UTCDate || b.parsed.headers.Date || '')
  const when = [g.timeClass !== 'unknown' ? cap(g.timeClass) : '', dated && g.date ? new Date(g.date).toISOString().slice(0, 10) : ''].filter(Boolean).join(', ')
  out.push(`Game: ${p(g.white)} (White) vs ${p(g.black)} (Black). Result ${g.result}.${when ? ` ${when}.` : ''}${g.opening ? ` Opening: ${g.opening}.` : ''}`)
  out.push(me ? `I played ${me}.` : 'It may not be my game: coach both sides.')

  const s = b.summary
  if (s) {
    const side = (c: 'white' | 'black') => {
      const acc = s.accuracy[c]
      // Only with a listed rating to start from: without one the estimate is too wide to coach on.
      const rated = g[c].rating ? playedLike(s, c, g[c].rating) : null
      const est = rated && 'rating' in rated ? rated.rating : null
      const counts = COUNTED.map((cls) => [cls, s.counts[c][cls] ?? 0] as const)
        .filter(([, n]) => n > 0)
        .map(([cls, n]) => `${n} ${CLASS_META[cls].label.toLowerCase()}${n === 1 ? '' : cls === 'miss' ? 'es' : 's'}`)
      return `${cap(c)}: accuracy ${acc === null ? '–' : `${acc.toFixed(1)}%`}${est ? `, played this game like ~${est}` : ''}${counts.length ? `; ${counts.join(', ')}` : '; no mistakes'}.`
    }
    out.push('', 'Review:', side('white'), side('black'))

    const moments = s.keyMoments.slice(0, MAX_MOMENTS).flatMap((ply) => {
      const r = b.reviews?.[ply - 1]
      if (!r) return []
      const before = b.positions[ply - 1]?.lines[0]
      const after = b.positions[ply]?.lines[0]
      const best = r.bestSan && r.bestUci !== r.uci ? ` Best was ${r.bestSan}${r.bestPv ? ` (line: ${pvToSan(r.fenBefore, r.bestPv, 6).join(' ')})` : ''}.` : ''
      const evals = before && after ? ` Eval ${formatEval(before)} → ${formatEval(after)}.` : ''
      return [`- ${moveLabel(ply, r.san)}${SYMBOL[r.cls] ?? ''} (${CLASS_META[r.cls].label}, ${r.color === 'w' ? 'White' : 'Black'}).${best}${evals} Note: "${r.coach}"`]
    })
    if (moments.length) out.push('', 'Key moments (evals from White’s point of view):', ...moments)
  }

  if (b.variation && b.variation.idx > 0) {
    const from = b.variation.basePly === 0 ? 'the start' : moveLabel(b.variation.basePly, b.parsed.moves[b.variation.basePly - 1].san)
    out.push('', `I'm looking at a side line after ${from}: ${b.variation.sans.slice(0, b.variation.idx).join(' ')}. FEN: ${b.fen}`)
  } else if (b.ply > 0) {
    out.push('', `I'm looking at the position after ${moveLabel(b.ply, b.parsed.moves[b.ply - 1].san)}. FEN: ${b.fen}`)
  }

  // chess.js always writes the seven standard tags; drop the empty ones.
  const pgn = compactPgn(g.pgn)
    .split('\n')
    .filter((l) => !/^\[\w+ "[?.]*"\]$/.test(l))
    .join('\n')
  out.push('', 'PGN:', pgn)
  return out.join('\n')
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
