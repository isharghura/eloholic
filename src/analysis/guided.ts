import type { MoveClass, MoveReview } from './types'

/** Moves the guided review stops on. */
export const STOP_CLASSES = new Set<MoveClass>(['inaccuracy', 'mistake', 'miss', 'blunder', 'great', 'brilliant'])
/** Stops where you're asked to find a better move; the rest (great, brilliant) are there to admire. */
export const RETRY_STOP_CLASSES = new Set<MoveClass>(['inaccuracy', 'mistake', 'miss', 'blunder'])
/** What "Retry your mistakes" goes through: the bigger errors only. */
export const DRILL_CLASSES = new Set<MoveClass>(['mistake', 'miss', 'blunder'])

/** Time each move stays on the board while the guided review plays the game. */
export const AUTOPLAY_MS = 600

/**
 * Is the move at `ply` (1-based) a stop? Only the user's moves stop, or both
 * sides' when we don't know which side was the user.
 */
export function isStop(reviews: readonly MoveReview[], ply: number, color: 'w' | 'b' | null): boolean {
  const r = reviews[ply - 1]
  return !!r && STOP_CLASSES.has(r.cls) && (color === null || r.color === color)
}

/** The first stop after `ply`, or null if the game has none left. */
export function nextStop(reviews: readonly MoveReview[], ply: number, color: 'w' | 'b' | null): number | null {
  for (let p = ply + 1; p <= reviews.length; p++) if (isStop(reviews, p, color)) return p
  return null
}

/**
 * Has a side line left the game? `line` is the moves played so far from `basePly` (UCI);
 * a line that only repeats the game's own next moves hasn't.
 */
export function leftGame(game: readonly string[], basePly: number, line: readonly string[]): boolean {
  return line.some((uci, i) => uci !== game[basePly + i])
}

/**
 * May the best move be shown `idx` moves into a retry's line of `length` moves? The line starts
 * with your own side's move, and your next moves in it are left for you to guess. The other
 * side's reply gives nothing away, and at the line's end there's nothing left to guess.
 */
export function showsBestInLine(idx: number, length: number): boolean {
  return idx > 0 && (idx % 2 === 1 || idx >= length)
}

export type RetryVerdict = 'solved' | 'close' | 'wrong'

/** How a move tried in a retry went: excellent or better solves it, good is close. */
export function retryVerdict(cls: MoveClass): RetryVerdict {
  switch (cls) {
    case 'brilliant':
    case 'great':
    case 'best':
    case 'excellent':
    case 'book':
    case 'forced':
      return 'solved'
    case 'good':
      return 'close'
    default:
      return 'wrong'
  }
}

/**
 * The coach's note on a tried move with the best move left out, so explaining
 * why a try fell short doesn't give away the answer.
 */
export function withoutAnswer(coach: string, bestSan: string | undefined): string {
  if (!bestSan) return coach
  return coach
    .replace(` Best was ${bestSan}.`, '')
    .replace(` with ${bestSan}.`, '.')
}
