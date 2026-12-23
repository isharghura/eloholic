import type { PositionEval } from '../engine/types'
import { phaseOf, type Phase } from '../lib/chess'
import type { MoveClass, MoveReview } from './types'

// Per-move accuracy is lichess's formula; game accuracy follows chess.com's.
// https://github.com/lichess-org/lila/blob/master/modules/analyse/src/main/AccuracyPercent.scala

/** Accuracy of a single move given the mover's win% before and after it. */
export function moveAccuracy(winBefore: number, winAfter: number): number {
  if (winAfter >= winBefore) return 100
  const diff = winBefore - winAfter
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * diff) - 3.166924740191411
  return Math.max(0, Math.min(100, raw + 1)) // +1 uncertainty bonus, as lichess does
}

/** A function given by points on it: straight lines between them, flat after the last. */
const interpolate = (points: readonly (readonly [number, number])[], x: number) => {
  const i = points.findIndex(([px]) => px >= x)
  if (i <= 0) return i === 0 ? points[0][1] : points[points.length - 1][1]
  const [[x0, y0], [x1, y1]] = [points[i - 1], points[i]]
  return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0)
}

/**
 * What an evaluation is worth in game accuracy, by centipawns ahead (behind is the
 * same, negative). Flatter than a win% curve and never quite level: chess.com still
 * charges for sloppiness in a won game.
 */
const GAME_WORTH = [
  [0, 0],
  [75, 0.028],
  [150, 0.077],
  [250, 0.135],
  [400, 0.203],
  [600, 0.252],
  [900, 0.28],
  [1400, 0.304],
  [3000, 0.353],
] as const
/** A move's score by the worth it lost. Bad moves go well below zero, as chess.com's do. */
const GAME_SCORE = [
  [0, 100],
  [0.02, 72],
  [0.05, 37],
  [0.1, -23],
  [0.15, -41],
  [0.2, -68],
  [0.3, -86],
] as const
/** Score of a move that isn't the engine's when there is a forced mate, for either side, before and after it. */
const GAME_SCORE_MATE = 76

/** The mover's evaluation in centipawns (a mate counts as the end of GAME_WORTH), and whether it is a mate. */
function moverScore(position: PositionEval, color: 'w' | 'b') {
  const top = position.lines[0]
  const sign = color === 'w' ? 1 : -1
  if (top?.mate !== undefined) return { cp: Math.sign(top.mate) * sign * 3000, mate: true }
  return { cp: (top?.cp ?? 0) * sign, mate: false }
}

const worth = (cp: number) => Math.sign(cp) * interpolate(GAME_WORTH, Math.abs(cp))

type AccuracyMove = Pick<MoveReview, 'color' | 'cls' | 'uci' | 'bestUci'>

/** One move's score for game accuracy, at most 100. */
function gameMoveScore(move: AccuracyMove, before: PositionEval, after: PositionEval): number {
  if (move.cls === 'book' || move.uci === move.bestUci) return 100
  const b = moverScore(before, move.color)
  const a = moverScore(after, move.color)
  if (b.mate && a.mate && Math.sign(b.cp) === Math.sign(a.cp)) return GAME_SCORE_MATE
  return interpolate(GAME_SCORE, Math.max(0, worth(b.cp) - worth(a.cp)))
}

/**
 * Game accuracy per colour, worked out the way chess.com does it: the plain average
 * of a score for every move, leaving out forced ones. Book moves and the engine's
 * choice score 100; a blunder scores below zero, so one costs far more than a
 * formula that stops at zero can show.
 *
 * chess.com doesn't publish this. A review its server sent, with the score of every
 * move, averages to its accuracy for White (64.88) and to within 0.5 for Black; and
 * with chess.com's own evaluations of 1,005 games the same average lands 0.7 points
 * from its accuracy on games left out of the fit. The numbers above are that formula
 * refitted to our engine's evaluations, which is where the remaining gap comes from
 * (npm run bench:accuracy). The player's rating makes no difference.
 * @param positions The evaluation of every position, starting with the initial one.
 * @param moves The moves between them.
 */
export function gameAccuracy(positions: PositionEval[], moves: AccuracyMove[]): { white: number | null; black: number | null } {
  const side = (color: 'w' | 'b') => {
    const scores = moves.flatMap((m, i) =>
      m.color === color && m.cls !== 'forced' ? [gameMoveScore(m, positions[i], positions[i + 1])] : [],
    )
    if (!scores.length) return moves.some((m) => m.color === color) ? 100 : null
    return Math.max(0, scores.reduce((sum, x) => sum + x, 0) / scores.length)
  }
  return { white: side('w'), black: side('b') }
}

/**
 * The rating a side played like in one game: a single figure when the game lists
 * the player's rating, a range when it doesn't.
 */
export type GameRating = { rating: number } | { low: number; high: number }

/** The accuracy at which chess.com's Game Rating equals the player's own rating. */
const parAccuracy = (rating: number) => 73.5 + 0.0077 * (rating - 1500)
/** The accuracy players rated about 1500 average. */
const TYPICAL_AT_1500 = 75.5
/** Rating points chess.com's Game Rating moves per accuracy point away from par (npm run bench:game-rating). */
const GAME_RATING_PER_ACCURACY_POINT = 35
/** Rating points one accuracy point says about an unknown rating: the least-squares slope of rating on accuracy. */
const RATING_PER_ACCURACY_POINT = 20
/** Half the width of the range given when the game lists no rating. */
const UNRATED_SPREAD = 500

const roundTo50 = (rating: number) => Math.round(Math.max(100, Math.min(3500, rating)) / 50) * 50

/**
 * Game rating from accuracy, fitted to chess.com's. chess.com publishes no formula,
 * only that it compares a game with what's expected at the player's rating, so when
 * the game lists that rating it is the starting point, moved by how far the accuracy
 * is from par there. The line was fitted to chess.com's own accuracies in 51 games
 * whose Game Ratings people have published (npm run bench:game-rating), so it doesn't
 * depend on our engine. It lands about 160 from chess.com's number on average with
 * our accuracy and 130 with theirs. The players' result, the opponent's rating and
 * accuracy, and playing down moves made in decided positions were all tried and
 * didn't help on held-out games.
 *
 * Without a listed rating the answer is a range, because accuracy alone says little:
 * over 600 rated chess.com players (npm run bench:rating) the two correlate at only
 * 0.31, and the best formula we could fit landed 479 points from the real rating on
 * average, against 601 for guessing the same rating for everyone. The range held the
 * real rating of half of those players.
 */
export function gameRating(accuracy: number, listedRating?: number): GameRating {
  if (listedRating) return { rating: roundTo50(listedRating + GAME_RATING_PER_ACCURACY_POINT * (accuracy - parAccuracy(listedRating))) }
  const middle = 1500 + RATING_PER_ACCURACY_POINT * (accuracy - TYPICAL_AT_1500)
  return { low: roundTo50(middle - UNRATED_SPREAD), high: roundTo50(middle + UNRATED_SPREAD) }
}

/** "1450", or "1000–2000" for a range. */
export const formatGameRating = (r: GameRating) => ('rating' in r ? String(r.rating) : `${r.low}–${r.high}`)

/** Average move accuracy per game phase for one side, or null for a phase it never played. */
export function phaseAccuracy(
  moves: Pick<MoveReview, 'ply' | 'fenBefore' | 'color' | 'accuracy'>[],
  color: 'w' | 'b',
): Record<Phase, number | null> {
  const sum: Record<Phase, number> = { opening: 0, middlegame: 0, endgame: 0 }
  const n: Record<Phase, number> = { opening: 0, middlegame: 0, endgame: 0 }
  for (const m of moves) {
    if (m.color !== color) continue
    const p = phaseOf(m.ply, m.fenBefore)
    sum[p] += m.accuracy
    n[p]++
  }
  const avg = (p: Phase) => (n[p] ? sum[p] / n[p] : null)
  return { opening: avg('opening'), middlegame: avg('middlegame'), endgame: avg('endgame') }
}

/** A phase's accuracy shown as a move-class grade. */
export function phaseGrade(accuracy: number): MoveClass {
  if (accuracy >= 90) return 'best'
  if (accuracy >= 80) return 'excellent'
  if (accuracy >= 70) return 'good'
  if (accuracy >= 55) return 'inaccuracy'
  return 'mistake'
}
