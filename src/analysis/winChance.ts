import type { PositionEval } from '../engine/types'

// Win-probability model used by lichess (fit on rated games).
// https://github.com/lichess-org/lila/blob/master/modules/analyse/src/main/WinPercent.scala

const MATE_CP = 1000

/** Centipawns from a score, with mates mapped to the cap. */
export function scoreToCp(score: { cp?: number; mate?: number }): number {
  if (score.mate !== undefined) {
    if (score.mate === 0) return -MATE_CP
    return score.mate > 0 ? MATE_CP : -MATE_CP
  }
  return Math.max(-MATE_CP, Math.min(MATE_CP, score.cp ?? 0))
}

/**
 * How much steeper than lichess's curve the win-chance curve is for a player of
 * this rating, for labelling moves. chess.com's cutoffs move with rating: the
 * same centipawns cost a strong player more expected points. Fitted to its
 * labels on games from 200 to 3400 (npm run bench:classify): about 0.7 fits
 * players under 1000 best and 1.75 those over 2400. 1 (the plain curve) without
 * a rating.
 */
export function ratingScale(rating?: number): number {
  if (!rating) return 1
  return Math.max(0.6, Math.min(2.2, 0.5 + rating / 2000))
}

/**
 * Win chance in percent (0–100) for the side the score belongs to. `scale`
 * steepens the curve (see ratingScale); accuracy and the eval bar use the plain one.
 */
export function winPercent(score: { cp?: number; mate?: number }, scale = 1): number {
  if (score.mate !== undefined) return score.mate > 0 ? 100 : 0
  const cp = scoreToCp(score)
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * scale * cp)) - 1)
}

/** Same as winPercent but from a clamped centipawn value (for the accuracy formula). */
export function winPercentFromCp(cp: number): number {
  const c = Math.max(-MATE_CP, Math.min(MATE_CP, cp))
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1)
}

/** White's win% for a position eval. */
export function whiteWin(pe: PositionEval): number {
  const top = pe.lines[0]
  if (!top) return 50
  return winPercent({ cp: top.cp, mate: top.mate })
}

/** Win chance in percent for `color` after the engine's first (or `line`th) choice. */
export const moverWin = (pe: PositionEval, color: 'w' | 'b', line = 0, scale = 1): number | undefined => {
  const l = pe.lines[line]
  if (!l) return undefined
  const w = winPercent({ cp: l.cp, mate: l.mate }, scale)
  return color === 'w' ? w : 100 - w
}

/** Moves to mate for `color` in a position (negative when being mated), if there is a forced mate. */
export const moverMate = (pe: PositionEval, color: 'w' | 'b'): number | undefined => {
  const m = pe.lines[0]?.mate
  if (m === undefined || pe.source === 'terminal') return undefined
  return color === 'w' ? m : -m
}
