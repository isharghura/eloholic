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
  /** The move was the engine's second choice. */
  playedIsSecond?: boolean
  legalMoves: number
  isBook: boolean
  /** Theory, but not on the way to a named line: a sacrifice there can still be brilliant, as on chess.com. */
  unnamedBook?: boolean
  /** Material the move offers (from offeredMaterial). Only needed near the best move, and at a loss of THRESHOLDS.hangingLoss or more. */
  sacrifice: number
  /**
   * Evaluation in centipawns, from the mover's side, of the best move other than
   * the played one: the engine's second choice when the played move was its
   * first, its first otherwise.
   */
  alternativeCp?: number
  /** Moves to mate the mover had with best play, when there was a forced mate; negative when being mated. */
  mateBefore?: number
  /** Moves to mate the mover has after the played move, when there still is one; negative when being mated. */
  mateAfter?: number
  /** The move is checkmate. */
  givesMate?: boolean
  /** Evaluation after the move in centipawns, from the mover's side. */
  afterCp?: number
  /** The mover's rating, when known. */
  rating?: number
  /** The move recaptures on the square the opponent just captured on. */
  isRecapture: boolean
  /** Material the move wins by capturing, after the best recaptures (from captureGain). 0 when it isn't a capture. */
  materialWon?: number
  /** The move only takes an attacked piece to safety (from plainRetreat). */
  plainRetreat?: boolean
  /** The game's move number, counted as in the move list. */
  moveNumber?: number
  /** Evaluation before the move with best play, in centipawns from the mover's side. */
  beforeCp?: number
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

/**
 * chess.com's label for a move that isn't the engine's when a forced mate was on the
 * board, or null when the usual loss bands apply. Win chances can't tell: every
 * forced mate is a sure win on them. Read off its labels of 1,005 games, where the
 * number of moves lost decides it almost without exception (tables in the PR).
 */
function mateLabel(m: ClassifyInput): MoveClass | null {
  const { mateBefore: had, mateAfter: has } = m
  if (had === undefined || had === 0) return null
  if (had < 0) {
    // Being mated either way: at worst it comes sooner.
    return has !== undefined && has < 0 ? (has > had ? 'excellent' : 'best') : null
  }
  if (has !== undefined && has > 0) {
    // The best move leaves one move fewer to mate.
    const slower = m.givesMate ? 0 : has - (had - 1)
    if (slower <= 0) return 'best'
    if (had <= 2 && slower > had) return 'miss'
    if (slower <= T.mateSlowerExcellent[had - 1] || had > T.mateSlowerExcellent.length) return 'excellent'
    return had === 1 ? 'miss' : 'good'
  }
  if (had <= ((m.rating ?? 0) >= T.missMateStrongRating ? T.missMateInStrong : T.missMateIn)) return 'miss'
  return (m.afterCp ?? Infinity) >= T.missMateStillWinningCp ? 'good' : 'miss'
}

/**
 * In how many moves the opponent can now force a mate that wasn't there before, or
 * undefined. In a lost position win chances hardly move, so the loss alone can't tell.
 */
function allowedMate({ mateBefore, mateAfter }: ClassifyInput): number | undefined {
  return mateBefore === undefined && mateAfter !== undefined && mateAfter < 0 ? -mateAfter : undefined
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

  // Without a rating, judge it as most players' moves are judged.
  const obviousCapture = (m.materialWon ?? 0) > 0 && (m.rating ?? Infinity) >= T.greatWinsMaterialRating
  const quiet = (m.prevOpponentLoss ?? 0) < T.greatQuietLoss
  const obviousRetreat = !!m.plainRetreat && quiet && (m.rating ?? Infinity) < T.greatRetreatRating
  if (
    m.playedIsBest &&
    // chess.com calls checkmate Best, even when it was the only good move.
    !m.givesMate &&
    m.epSecond !== undefined &&
    !m.isRecapture &&
    !obviousCapture &&
    !obviousRetreat &&
    m.epBefore - m.epSecond >= T.greatGap &&
    m.epSecond < (quiet ? T.greatMaxSecondQuiet : T.greatMaxSecond) &&
    m.epAfter >= T.greatMinWinAfter
  )
    return 'great'

  if (m.playedIsBest) return 'best'
  const mate = mateLabel(m)
  if (mate) return mate
  const allowed = allowedMate(m)
  const allowsQuickMate = allowed !== undefined && allowed <= T.mistakeMateIn
  // The engine scores it the same as its own choice, which isn't enough for chess.com.
  if (loss < 0.001 && !allowsQuickMate && m.playedIsSecond && (m.rating ?? 0) >= T.tieBestRating) return 'best'

  if (
    m.prevOpponentLoss !== undefined &&
    m.prevOpponentLoss >= T.missOpponentLoss &&
    m.epBefore >= T.missMinBest &&
    loss >= T.missLoss &&
    loss <= m.prevOpponentLoss + T.missGiveBack
  )
    return 'miss'

  let band = lossBand(loss, m.plainLoss)
  if (band === 'mistake' && loss >= T.hangingLoss && m.sacrifice >= T.hangingMaterial) band = 'blunder'
  if (allowsQuickMate) return band === 'blunder' ? band : 'mistake'
  if (band === 'mistake' && m.epAfter >= T.aheadWin && loss < T.aheadMistake) band = 'inaccuracy'
  // chess.com is kinder about a strong player's small slips while the game is still as good as won.
  if ((band === 'good' || band === 'inaccuracy') && m.epAfter >= T.wonWin && (m.rating ?? 0) >= T.wonExcellentRating) return 'excellent'
  if ((band === 'excellent' || band === 'good') && allowed !== undefined) return 'good'
  // Shuffling in a level ending: every move that keeps it level is as good as the engine's.
  const levelEnding = (m.moveNumber ?? 0) >= T.levelEndingMove && Math.abs(m.beforeCp ?? Infinity) <= T.levelEndingCp
  if (levelEnding && loss <= T.levelEndingLoss) return 'best'
  // chess.com is kinder about small slips once the game is as good as lost.
  if (band === 'good' && m.epAfter < T.lostExcellentWin && (m.rating ?? Infinity) >= T.lostExcellentRating) return 'excellent'
  const strong = (m.rating ?? 0) >= T.losingGoodRating
  if (band === 'inaccuracy' && strong && m.epAfter < T.losingGoodWin && loss < T.losingGoodLoss) return 'good'
  return band
}
