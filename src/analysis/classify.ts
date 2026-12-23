import { THRESHOLDS as T } from './thresholds'
import type { MoveClass } from './types'

export interface ClassifyInput {
  /** Mover's expected points with best play before the move (0–1). */
  epBefore: number
  /** Mover's expected points after the played move. */
  epAfter: number
  /** Mover's expected points for the second-best move, if known. */
  epSecond?: number
  playedIsBest: boolean
  legalMoves: number
  isBook: boolean
  /** Theory, but not on the way to a named line: a sacrifice there can still be brilliant, as on chess.com. */
  unnamedBook?: boolean
  /** Material the move offers (from offeredMaterial). */
  sacrifice: number
  /**
   * Evaluation in centipawns, from the mover's side, of the best move other than
   * the played one: the engine's second choice when the played move was its
   * first, its first otherwise.
   */
  alternativeCp?: number
  /** Moves to mate the mover had with best play, when there was a forced mate. */
  mateBefore?: number
  /** Moves to mate the mover has after the played move, when there still is one. */
  mateAfter?: number
  /** The move recaptures on the square the opponent just captured on. */
  isRecapture: boolean
  /** Expected-points loss of the opponent's previous move, if any. */
  prevOpponentLoss?: number
  /**
   * The move's loss on the plain win-chance curve, without the rating scale: what
   * separates a blunder from a mistake (THRESHOLDS.blunder). Defaults to the loss.
   */
  plainLoss?: number
}

/** The label a loss earns. `plainLoss` (default: `loss`) decides between mistake and blunder. */
export function lossBand(loss: number, plainLoss = loss): MoveClass {
  if (loss <= T.excellent) return 'excellent'
  if (loss <= T.good) return 'good'
  if (loss <= T.inaccuracy) return 'inaccuracy'
  return plainLoss > T.blunder ? 'blunder' : 'mistake'
}

/** A quick forced mate was there and the move lost it, or at least doubled its length. */
function missedMate(m: ClassifyInput): boolean {
  if (m.mateBefore === undefined || m.mateBefore <= 0 || m.mateBefore > T.missMateIn) return false
  return m.mateAfter === undefined || m.mateAfter <= 0 || m.mateAfter >= 2 * m.mateBefore
}

export function classifyMove(m: ClassifyInput): MoveClass {
  const loss = Math.max(0, m.epBefore - m.epAfter)
  if (m.isBook && !m.unnamedBook) return 'book'
  if (m.legalMoves === 1) return m.isBook ? 'book' : 'forced'

  const nearBest = m.playedIsBest || loss <= T.brilliantMaxLoss
  const mating = (m.mateAfter ?? 0) > 0
  // With a forced mate already on the board, a sacrifice is only brilliant if it keeps the
  // quickest one: giving up a rook on the way to a longer mate wasn't needed.
  const hadMate = (m.mateBefore ?? 0) > 0
  const keepsMate = !hadMate || (mating && m.mateAfter! <= m.mateBefore!)
  if (
    nearBest &&
    keepsMate &&
    m.sacrifice >= T.brilliantMinSacrifice &&
    m.epAfter >= T.brilliantMinWinAfter &&
    (mating || (m.alternativeCp ?? -Infinity) < T.brilliantMaxAlternativeCp)
  )
    return 'brilliant'
  if (m.isBook) return 'book'

  if (
    m.playedIsBest &&
    m.epSecond !== undefined &&
    !m.isRecapture &&
    m.epBefore - m.epSecond >= T.greatGap &&
    m.epAfter >= T.greatMinWinAfter
  )
    return 'great'

  if (m.playedIsBest) return 'best'
  if (missedMate(m)) return 'miss'
  if (loss < 0.001) return 'best'

  if (
    m.prevOpponentLoss !== undefined &&
    m.prevOpponentLoss >= T.missOpponentLoss &&
    loss >= T.missLoss &&
    loss <= m.prevOpponentLoss + T.missGiveBack
  )
    return 'miss'

  return lossBand(loss, m.plainLoss)
}
