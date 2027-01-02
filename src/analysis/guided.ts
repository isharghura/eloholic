import type { PositionEval } from '../engine/types'
import type { Pace } from '../settings'
import type { MoveClass, MoveReview } from './types'

/** Moves the guided review stops on. */
export const STOP_CLASSES = new Set<MoveClass>(['inaccuracy', 'mistake', 'miss', 'blunder', 'great', 'brilliant'])
/** Stops where you're asked to find a better move; the rest (great, brilliant) are there to admire. */
export const RETRY_STOP_CLASSES = new Set<MoveClass>(['inaccuracy', 'mistake', 'miss', 'blunder'])
/** What "Retry your mistakes" goes through: the bigger errors only. */
export const DRILL_CLASSES = new Set<MoveClass>(['mistake', 'miss', 'blunder'])

/** Time each move stays on the board while the guided review plays the game. */
const PACE_MS: Record<Pace, number> = { slow: 1000, normal: 600, fast: 300 }
/** The time a piece rests before the next one moves, however slow its slide is set to be. */
const REST_MS = 100

/**
 * How long each move stays on the board. Moves you haven't seen, an engine's line or a mistake
 * before its retry, are never rushed: Fast is for skipping through what you already played.
 */
export function moveMs(pace: Pace, animationMs: number, unseen = false): number {
  return Math.max(PACE_MS[pace], unseen ? PACE_MS.normal : 0, animationMs + REST_MS)
}

/** The longest a line being played waits for its next move to be rated. */
export const LINE_WAIT_MS = 3000
/** How many moves of an engine's line go on the board. */
export const LINE_MOVES = 10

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

/** An inaccuracy or worse of the user's, or of either side when we don't know which was the user. */
export function isBadMoveOfYours(review: MoveReview | undefined, color: 'w' | 'b' | null): boolean {
  return !!review && RETRY_STOP_CLASSES.has(review.cls) && (color === null || review.color === color)
}

/**
 * The opponent's best reply to a bad move (UCI), which shows what was wrong with it. Only for the
 * user's own moves: after the opponent's, the reply is the user's next move, still theirs to find.
 */
export function replyToBadMove(review: MoveReview | undefined, after: PositionEval | undefined, color: 'w' | 'b' | null): string | undefined {
  if (!isBadMoveOfYours(review, color)) return undefined
  // The engine has no move to give once the game is over.
  return after?.lines[0]?.move || undefined
}

/**
 * Has a side line left the game? `line` is the moves played so far from `basePly` (UCI);
 * a line that only repeats the game's own next moves hasn't.
 */
export function leftGame(game: readonly string[], basePly: number, line: readonly string[]): boolean {
  return line.some((uci, i) => uci !== game[basePly + i])
}

/**
 * What takes over from a move in an engine's line that turned out an inaccuracy or worse: the
 * line from the fresh search that found it so. Null when the move is fine, or nothing better is known.
 */
export function betterLine(r: MoveReview): string[] | null {
  if (!RETRY_STOP_CLASSES.has(r.cls)) return null
  const better = r.bestPv?.length ? r.bestPv : r.bestUci ? [r.bestUci] : []
  return better.length && better[0] !== r.uci ? better : null
}

/**
 * An engine's line is one search's guess. Its first move got the whole search and each later
 * one a move less, so the review, which searches every position of the line afresh, sometimes
 * finds a later move an inaccuracy or worse. From the first such move at or after `from`, that
 * search's own line takes over. Returns the mended line (UCI, `max` moves at most), or null
 * when the line stands as far as it has been rated: `reviews[k]` is the review of `line[k]`.
 */
export function mendLine(line: readonly string[], reviews: readonly (MoveReview | undefined)[], from: number, max: number): string[] | null {
  // The line's first move is the one being shown: only what follows it is the engine's guess.
  for (let k = Math.max(1, from); k < line.length; k++) {
    const r = reviews[k]
    // Moves are rated in order: nothing after this one is rated either.
    if (!r) return null
    const better = betterLine(r)
    if (better) return [...line.slice(0, k), ...better].slice(0, Math.max(max, k + 1))
  }
  return null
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
  // " Best was Nf3." or " Best was Nf3, which develops the knight.", always the last sentence.
  const at = [` Best was ${bestSan}.`, ` Best was ${bestSan},`].map((s) => coach.indexOf(s)).find((i) => i >= 0)
  return (at === undefined ? coach : coach.slice(0, at)).replace(` with ${bestSan}.`, '.')
}

/**
 * What the best move does, from the coach's note, to follow "The best move was Nf3":
 * ", which develops the knight". Empty when the note gives no reason.
 */
export function whyBest(coach: string, bestSan: string | undefined): string {
  if (!bestSan) return ''
  const start = ` Best was ${bestSan}, `
  const at = coach.indexOf(start)
  if (at >= 0) return `, ${coach.slice(at + start.length).replace(/\.$/, '')}`
  const missed = coach.endsWith(` with ${bestSan}.`) ? coach.slice(0, -` with ${bestSan}.`.length) : ''
  const fork = / misses a fork of (.+)$/.exec(missed)
  if (fork) return `, which forks ${fork[1]}`
  const chance = / misses a chance to (win|queen) (.+)$/.exec(missed)
  return chance ? `, which ${chance[1]}s ${chance[2]}` : ''
}
