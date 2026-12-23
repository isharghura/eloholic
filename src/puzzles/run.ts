import type { PuzzleRecord } from '../db/db'

/** auto = everything ready, reviews first; the others are one kind each. */
export type Filter = 'auto' | 'tactic' | 'drill' | 'due'

/** Puzzles in one training run: short enough to finish, so the score at the end gets seen. */
export const RUN_SIZE = 10

const DAY = 86400_000

/** Next review date after an attempt (simple spaced repetition). */
export function schedule(p: PuzzleRecord, success: boolean, now = Date.now()): Pick<PuzzleRecord, 'due' | 'streak' | 'lastAttempt'> {
  if (!success) return { due: now + DAY, streak: 0, lastAttempt: now }
  const intervals = [3, 7, 21, 60, 180]
  const streak = p.streak + 1
  return { due: now + intervals[Math.min(streak - 1, intervals.length - 1)] * DAY, streak, lastAttempt: now }
}

/** In the review queue: attempted before and due again. */
const isDueReview = (p: PuzzleRecord, now: number) => p.lastAttempt !== undefined && p.due <= now

/** Whether a puzzle is ready to play now in a given queue. */
export function inQueue(p: PuzzleRecord, filter: Filter, now: number) {
  if (filter === 'due') return isDueReview(p, now)
  if (filter === 'auto') return isDueReview(p, now) || (p.source === 'mine' && p.due <= now)
  return p.source === 'mine' && p.kind === filter && p.due <= now
}

/** Due reviews first, then tactics, then opening drills. */
const priority = (p: PuzzleRecord, now: number) => (isDueReview(p, now) ? 0 : p.kind === 'tactic' ? 1 : 2)

/** The puzzles for one run, in the order to play them. */
export function pickRun(all: PuzzleRecord[], filter: Filter, now: number, size = RUN_SIZE): PuzzleRecord[] {
  return all
    .filter((p) => inQueue(p, filter, now))
    .sort((a, b) => priority(a, now) - priority(b, now) || b.createdAt - a.createdAt)
    .slice(0, size)
}

/** What a training session is made of. */
export type Mode =
  | { kind: 'mine'; filter: Filter }
  | { kind: 'opening'; family: string; color: 'white' | 'black' }
  | { kind: 'daily' }
  | { kind: 'one'; id: string }

export const KIND_TITLE: Record<Filter, string> = {
  auto: 'Your puzzles',
  tactic: 'Missed tactics',
  drill: 'Opening slips',
  due: 'Due again today',
}
