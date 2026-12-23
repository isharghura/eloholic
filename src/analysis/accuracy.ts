import { phaseOf, type Phase } from '../lib/chess'
import type { MoveClass, MoveReview } from './types'

// Per-move accuracy is lichess's formula; game accuracy is fitted to chess.com's.
// https://github.com/lichess-org/lila/blob/master/modules/analyse/src/main/AccuracyPercent.scala

/** Accuracy of a single move given the mover's win% before and after it. */
export function moveAccuracy(winBefore: number, winAfter: number): number {
  if (winAfter >= winBefore) return 100
  const diff = winBefore - winAfter
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * diff) - 3.166924740191411
  return Math.max(0, Math.min(100, raw + 1)) // +1 uncertainty bonus, as lichess does
}

/** How much faster a move's score falls with lost win% in game accuracy than in moveAccuracy. */
const GAME_DECAY = 1.4
/** The lowest score one move can get in game accuracy. */
const GAME_FLOOR = 20

/** One move's score for game accuracy: moveAccuracy's curve, steeper and floored. */
function gameMoveScore(winBefore: number, winAfter: number): number {
  if (winAfter >= winBefore) return 100
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * GAME_DECAY * (winBefore - winAfter)) - 3.166924740191411
  return Math.max(GAME_FLOOR, Math.min(100, raw + 1))
}

/**
 * Game accuracy per colour, fitted to chess.com's: the harmonic mean of every
 * move's score, where a score falls 1.4 times as fast with lost win% as
 * moveAccuracy and never drops below 20. On 300 chess.com games across ratings
 * (npm run bench:accuracy) it lands 4.3 points from chess.com's accuracy on
 * average. Lichess's formula, used before (a volatility-weighted mean averaged
 * with an unfloored harmonic mean), was 7.8 points off and far harsher on bad
 * games: 25 points below chess.com's for a side we put under 40.
 * @param whiteWin White's win% for every position, starting with the initial one.
 * @param whiteToMoveFirst Whether the first move in the list was played by White.
 */
export function gameAccuracy(whiteWin: number[], whiteToMoveFirst = true): { white: number | null; black: number | null } {
  const scores: Record<'white' | 'black', number[]> = { white: [], black: [] }
  for (let i = 0; i + 1 < whiteWin.length; i++) {
    const white = (i % 2 === 0) === whiteToMoveFirst
    const [before, after] = white ? [whiteWin[i], whiteWin[i + 1]] : [100 - whiteWin[i], 100 - whiteWin[i + 1]]
    scores[white ? 'white' : 'black'].push(gameMoveScore(before, after))
  }
  const harmonic = (xs: number[]) => (xs.length ? xs.length / xs.reduce((s, x) => s + 1 / x, 0) : null)
  return { white: harmonic(scores.white), black: harmonic(scores.black) }
}

/**
 * The rating a side played like in one game: a single figure when the game lists
 * the player's rating, a range when it doesn't.
 */
export type GameRating = { rating: number } | { low: number; high: number }

/** The accuracy a player of this rating typically scores. */
const typicalAccuracy = (rating: number) => TYPICAL_AT_1500 + TYPICAL_PER_RATING_POINT * (rating - 1500)
const TYPICAL_AT_1500 = 75.5
const TYPICAL_PER_RATING_POINT = 0.0048
/** Rating points chess.com's Game Rating moves per accuracy point away from typical (npm run bench:game-rating). */
const GAME_RATING_PER_ACCURACY_POINT = 35
/** Rating points one accuracy point says about an unknown rating: the least-squares slope of rating on accuracy. */
const RATING_PER_ACCURACY_POINT = 20
/** Half the width of the range given when the game lists no rating. */
const UNRATED_SPREAD = 500

const roundTo50 = (rating: number) => Math.round(Math.max(100, Math.min(3500, rating)) / 50) * 50

/**
 * Game rating from accuracy, fitted to chess.com's. chess.com publishes no formula,
 * only that it compares a game with what's expected at the player's rating, so when
 * the game lists that rating it is the starting point, moved by how the accuracy
 * compares with what's typical there. On 51 games whose chess.com Game Ratings
 * people have published (npm run bench:game-rating), 35 points per accuracy point
 * lands about 195 from chess.com's number on average; 20, used before, was 215.
 * The players' result, the opponent's rating and accuracy, and playing down moves
 * made in decided positions were all tried and didn't help on held-out games.
 *
 * Without a listed rating the answer is a range, because accuracy alone says little:
 * over 600 rated chess.com players (npm run bench:rating) the two correlate at only
 * 0.27, and the best formula we could fit landed 534 points from the real rating on
 * average, against 601 for guessing the same rating for everyone. The range held the
 * real rating of half of those players.
 */
export function gameRating(accuracy: number, listedRating?: number): GameRating {
  if (listedRating) return { rating: roundTo50(listedRating + GAME_RATING_PER_ACCURACY_POINT * (accuracy - typicalAccuracy(listedRating))) }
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
