import type { PositionEval } from '../engine/types'
import { phaseOf, type Phase } from '../lib/chess'
import type { MoveClass, MoveReview, ReviewSummary } from './types'
import { scoreToCp } from './winChance'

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
  [75, 0.027],
  [150, 0.078],
  [250, 0.132],
  [400, 0.205],
  [600, 0.252],
  [900, 0.272],
  [1400, 0.291],
  [3000, 0.34],
] as const
/** A move's score by the worth it lost. Bad moves go well below zero, as chess.com's do. */
const GAME_SCORE = [
  [0, 100],
  [0.02, 74],
  [0.05, 35],
  [0.1, -25],
  [0.15, -48],
  [0.2, -70],
  [0.3, -86],
] as const
/** More than this many centipawns behind, the game is as good as lost. */
const GAME_LOST_CP = 500
/** How far the accuracy behind a game rating goes towards leaving out the moves made after that: 0 not at all, 1 all the way. */
const GAME_LOST_DISCOUNT = 0.37
/** Score of a move that isn't the best when there is a forced mate, for either side, before and after it. */
const GAME_SCORE_MATE = 74

type Score = Pick<PositionEval['lines'][number], 'cp' | 'mate'>

/** A score as one number for the side with this sign (White 1, Black -1), to tell which is better: any mate beats any centipawns, a quick one a slow one. */
const rank = (s: Score, sign: number) => (s.mate === undefined ? sign * (s.cp ?? 0) : Math.sign(s.mate) * sign * (30_000 - Math.abs(s.mate)))

type AccuracyMove = Pick<MoveReview, 'color' | 'cls' | 'uci'>

/**
 * Every position's score, and which moves were the best ones, settled from the last move
 * back to the first. The move played is worth what the position after it turned out to be
 * worth, and it stays the best move unless another one still beats that. Scoring each
 * position on its own instead charges players for the engine changing its mind between two
 * searches.
 *
 * chess.com works this way: in its reviews of 1,005 games, 98% of the scores it gives a
 * position equal the one it gave the last move, and its search depth depends on how far a
 * position is from the end of the game.
 */
function settle(positions: PositionEval[], moves: AccuracyMove[]): { scores: Score[]; best: boolean[] } {
  const scores: Score[] = positions.map((p) => p.lines[0] ?? {})
  const best: boolean[] = []
  for (let i = moves.length - 1; i >= 0; i--) {
    const sign = moves[i].color === 'w' ? 1 : -1
    let played = scores[i + 1]
    // For the side giving mate, the move played was one of the moves to mate. (A mate on the board is 0.5.)
    if (played.mate !== undefined && Math.sign(played.mate) === sign) played = { mate: Math.trunc(played.mate) + sign }
    const other = positions[i].lines.find((l) => l.move !== moves[i].uci)
    best[i] = !other || rank(played, sign) >= rank(other, sign)
    scores[i] = best[i] ? played : other!
  }
  return { scores, best }
}

const worth = (cp: number) => Math.sign(cp) * interpolate(GAME_WORTH, Math.abs(cp))
/** What a score is worth to the side with this sign; a mate counts as the end of GAME_WORTH. */
const worthOf = (s: Score, sign: number) => worth(sign * (s.mate === undefined ? (s.cp ?? 0) : Math.sign(s.mate) * 3000))

/** The score of one move that wasn't the best, for game accuracy: at most 100. */
function gameMoveScore(before: Score, after: Score, sign: number): number {
  if (before.mate !== undefined && after.mate !== undefined && Math.sign(before.mate) === Math.sign(after.mate)) return GAME_SCORE_MATE
  return interpolate(GAME_SCORE, Math.max(0, worthOf(before, sign) - worthOf(after, sign)))
}

/** Each move's score for game accuracy. Null for a forced one, which doesn't count. */
function scoreMoves({ scores, best }: ReturnType<typeof settle>, moves: AccuracyMove[]): (number | null)[] {
  return moves.map((m, i) => {
    if (m.cls === 'forced') return null
    return m.cls === 'book' || best[i] ? 100 : gameMoveScore(scores[i], scores[i + 1], m.color === 'w' ? 1 : -1)
  })
}

/**
 * What each move adds to the accuracy of its game: gameAccuracies is their average. Null for a
 * forced move, and for every move of a review saved without its evaluations.
 */
export const moveScores = (positions: PositionEval[], moves: AccuracyMove[]): (number | null)[] =>
  positions.length > moves.length ? scoreMoves(settle(positions, moves), moves) : moves.map(() => null)

/** The average of move scores as an accuracy, which is never below zero. Null without any. */
export const averageScore = (scores: number[]): number | null =>
  scores.length ? Math.max(0, scores.reduce((sum, x) => sum + x, 0) / scores.length) : null

/**
 * Game accuracy per colour, worked out the way chess.com does it: the plain average
 * of a score for every move, leaving out forced ones. Book moves and the best move
 * score 100; a blunder scores below zero, so one costs far more than a formula that
 * stops at zero can show. Evaluations are settled from the end of the game first.
 *
 * chess.com doesn't publish this. A review its server sent, with the score of every
 * move, averages to its accuracy for White (64.88) and to within 0.5 for Black; and
 * with chess.com's own evaluations of 1,005 games the same average lands 0.7 points
 * from its accuracy on games left out of the fit. The numbers above are that formula
 * refitted to our engine's evaluations, which is where the remaining gap comes from
 * (npm run bench:accuracy). The player's rating makes no difference.
 *
 * `ratingAccuracy` is the accuracy to work out a game rating from. Someone with a lost game
 * has little left to lose, so their moves from there on score well, and chess.com's Game
 * Rating gives them less credit for those than its accuracy does.
 * @param positions The evaluation of every position, starting with the initial one, with its two best moves.
 * @param moves The moves between them.
 */
export function gameAccuracies(positions: PositionEval[], moves: AccuracyMove[]): Required<Pick<ReviewSummary, 'accuracy' | 'ratingAccuracy'>> {
  const settled = settle(positions, moves)
  const { scores } = settled
  const moveScore = scoreMoves(settled, moves)
  const average = (xs: number[]) => xs.reduce((sum, x) => sum + x, 0) / xs.length
  const side = (color: 'w' | 'b') => {
    const sign = color === 'w' ? 1 : -1
    const all: number[] = []
    const fought: number[] = []
    moves.forEach((m, i) => {
      const score = moveScore[i]
      if (m.color !== color || score === null) return
      all.push(score)
      if (sign * scoreToCp(scores[i]) >= -GAME_LOST_CP) fought.push(score)
    })
    const none = moves.some((m) => m.color === color) ? 100 : null
    if (!all.length) return { accuracy: none, rating: none }
    const accuracy = average(all)
    const discount = fought.length ? GAME_LOST_DISCOUNT * (average(fought) - accuracy) : 0
    return { accuracy: Math.max(0, accuracy), rating: Math.max(0, accuracy + discount) }
  }
  const [white, black] = [side('w'), side('b')]
  return {
    accuracy: { white: white.accuracy, black: black.accuracy },
    ratingAccuracy: { white: white.rating, black: black.rating },
  }
}

/** Just the accuracy (see gameAccuracies). */
export const gameAccuracy = (positions: PositionEval[], moves: AccuracyMove[]) => gameAccuracies(positions, moves).accuracy

/**
 * The rating a side played like in one game: a single figure when the game lists
 * the player's rating, a range when it doesn't.
 */
export type GameRating = { rating: number } | { low: number; high: number }

/** The accuracy at which chess.com's Game Rating equals the player's own rating. */
const parAccuracy = (rating: number) => 73.5 + 0.0077 * (rating - 1500)
/** The accuracy players rated about 1500 average. */
const TYPICAL_AT_1500 = 75.5
/** The most a game rating can differ from the player's own: less for stronger players. */
const mostAway = (rating: number) => 735 - 0.145 * (rating - 1500)
/** Accuracy points from par at which a game rating gets about three quarters of the way there. */
const GAME_RATING_WIDTH = 15
/** Rating points one accuracy point says about an unknown rating: the least-squares slope of rating on accuracy. */
const RATING_PER_ACCURACY_POINT = 20
/** Half the width of the range given when the game lists no rating. */
const UNRATED_SPREAD = 500

const roundTo50 = (rating: number) => Math.round(Math.max(100, Math.min(3500, rating)) / 50) * 50

/**
 * Game rating from accuracy, fitted to chess.com's. chess.com publishes no formula,
 * only that it compares a game with what's expected at the player's rating, so when
 * the game lists that rating it is the starting point, moved by how far the accuracy
 * is from par there. The first points above or below par count most, then it levels off.
 *
 * Fitted to 51 games whose Game Ratings people have published (npm run bench:game-rating),
 * on our accuracy and chess.com's together. On games left out of the fit it lands about
 * 126 points from chess.com's number, where the straight line it replaced landed 154 away.
 * That flatters it a little, as the kind of formula was picked on the same games: picked
 * without the games it's tested on, it's 134. The result and the opponent's rating and
 * accuracy were tried and didn't help.
 *
 * Without a listed rating the answer is a range, because accuracy alone says little:
 * over 600 rated chess.com players (npm run bench:rating) the two correlate at only
 * 0.31, and the best formula we could fit landed 479 points from the real rating on
 * average, against 601 for guessing the same rating for everyone. The range held the
 * real rating of half of those players.
 * @param accuracy With a listed rating, the `ratingAccuracy` of gameAccuracies; without one, the accuracy.
 */
export function gameRating(accuracy: number, listedRating?: number): GameRating {
  if (listedRating) {
    const fromPar = (accuracy - parAccuracy(listedRating)) / GAME_RATING_WIDTH
    return { rating: roundTo50(listedRating + mostAway(listedRating) * Math.tanh(fromPar)) }
  }
  const middle = 1500 + RATING_PER_ACCURACY_POINT * (accuracy - TYPICAL_AT_1500)
  return { low: roundTo50(middle - UNRATED_SPREAD), high: roundTo50(middle + UNRATED_SPREAD) }
}

/** The rating one side of a reviewed game played like, or null when it has no accuracy. */
export function playedLike(
  summary: Pick<ReviewSummary, 'accuracy' | 'ratingAccuracy'>,
  side: 'white' | 'black',
  listedRating?: number,
): GameRating | null {
  const accuracy = summary.accuracy[side]
  if (accuracy === null) return null
  return gameRating(listedRating ? (summary.ratingAccuracy?.[side] ?? accuracy) : accuracy, listedRating)
}

/** "1450", or "1000–2000" for a range. */
export const formatGameRating = (r: GameRating) => ('rating' in r ? String(r.rating) : `${r.low}–${r.high}`)

/**
 * Accuracy in each phase of a game for one side, or null for a phase it never played. The moves
 * count as they do for the game's accuracy, so the phases fit the figure for the whole game.
 */
export function phaseAccuracy(
  positions: PositionEval[],
  moves: (AccuracyMove & Pick<MoveReview, 'ply' | 'fenBefore'>)[],
  color: 'w' | 'b',
): Record<Phase, number | null> {
  const by: Record<Phase, number[]> = { opening: [], middlegame: [], endgame: [] }
  moveScores(positions, moves).forEach((score, i) => {
    const m = moves[i]
    if (m.color === color && score !== null) by[phaseOf(m.ply, m.fenBefore)].push(score)
  })
  return { opening: averageScore(by.opening), middlegame: averageScore(by.middlegame), endgame: averageScore(by.endgame) }
}

/**
 * A phase's accuracy shown as a move-class grade. In 200 games by club players (2027-01-02), 12%
 * of phases are Best, 28% Excellent, 21% Good, 22% Inaccuracy and 16% Mistake. Best is for a
 * phase with next to nothing wrong: 2% of those with one mistake get it, and none with a blunder.
 */
export function phaseGrade(accuracy: number): MoveClass {
  if (accuracy >= 95) return 'best'
  if (accuracy >= 85) return 'excellent'
  if (accuracy >= 75) return 'good'
  if (accuracy >= 60) return 'inaccuracy'
  return 'mistake'
}
