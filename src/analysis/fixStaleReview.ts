import type { PositionEval } from '../engine/types'
import { gameAccuracies } from './accuracy'
import { lossBand } from './classify'
import { coachText } from './coach'
import { offeredMaterial } from './sacrifice'
import { THRESHOLDS as T } from './thresholds'
import type { MoveReview, ReviewSummary } from './types'

/**
 * Reviews saved under an older Brilliant rule can hold brilliants the current one
 * rejects (a promotion such as h8=Q, a trade, a threat left standing). Re-check
 * each saved brilliant against the current offer rule and demote the ones that no
 * longer qualify, in place. A demoted move gets the label its loss earns.
 * Returns whether anything changed.
 */
export function demoteStaleBrilliants(review: { moves: MoveReview[]; summary: ReviewSummary }): boolean {
  let changed = false
  review.moves.forEach((m) => {
    if (m.cls !== 'brilliant') return
    if (offeredMaterial(m.fenBefore, m.fenAfter, m.uci.slice(2, 4)) >= T.brilliantMinSacrifice) return
    const cls = m.bestUci === undefined || m.bestUci === m.uci ? 'best' : lossBand(Math.max(0, m.epBefore - m.epAfter))
    m.cls = cls
    m.coach = coachText({ cls, san: m.san, color: m.color, fenBefore: m.fenBefore, fenAfter: m.fenAfter })
    const counts = m.color === 'w' ? review.summary.counts.white : review.summary.counts.black
    counts.brilliant = (counts.brilliant ?? 1) - 1
    if (!counts.brilliant) delete counts.brilliant
    counts[cls] = (counts[cls] ?? 0) + 1
    review.summary.keyMoments = review.summary.keyMoments.filter((ply) => ply !== m.ply)
    changed = true
  })
  return changed
}

/**
 * Recompute a saved review's game accuracy from its stored evals, in place:
 * reviews saved under an earlier accuracy formula hold its harsher numbers,
 * which would mix with the new ones in stats.
 */
export function refreshAccuracy(review: { positions: PositionEval[]; moves: MoveReview[]; summary: ReviewSummary }) {
  if (!review.positions?.length || !review.moves.length) return
  Object.assign(review.summary, gameAccuracies(review.positions, review.moves))
}

/**
 * The depth to redo a saved review at when its game is opened, or null if it's fine as it is.
 * Redone are the quick background reviews, and those holding scores from lichess's endgame
 * tablebase: it turned some lookups down, so their labels and accuracy came out differently
 * each time. A shared review stays as its sender saw it.
 */
export function redoDepth(review: { engine: string; depth: number; positions: PositionEval[] }, analysisDepth: number): number | null {
  if (review.engine === 'shared') return null
  const mixed = review.positions?.some((p) => p.source === 'tablebase')
  return mixed || review.depth < analysisDepth ? Math.max(review.depth, analysisDepth) : null
}
