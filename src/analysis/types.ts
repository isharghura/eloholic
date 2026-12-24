export type MoveClass =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'forced'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder'

export const CLASS_ORDER: MoveClass[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
]

/**
 * What a second, deeper search found around a move. The label never uses it: a note only
 * claims what both searches show.
 */
export interface SecondLook {
  /** The best line from the position before the move, and the opponent's best line after it (UCI). */
  best: string[]
  reply: string[]
  /** The mover's expected points before the move, after it, and after the second-best move. */
  epBefore?: number
  epAfter?: number
  epSecond?: number
}

export interface MoveReview {
  ply: number // 1-based
  san: string
  uci: string
  color: 'w' | 'b'
  fenBefore: string
  fenAfter: string
  cls: MoveClass
  /** Mover's expected points before (best play) and after the move. */
  epBefore: number
  epAfter: number
  accuracy: number
  bestUci?: string
  bestSan?: string
  /** Principal variation from the position before the move (UCI). */
  bestPv?: string[]
  coach: string
  /** Only for moves whose note depends on the engine's lines. */
  look?: SecondLook
}

export interface ReviewSummary {
  accuracy: { white: number | null; black: number | null }
  /** The accuracy a game rating goes by (see gameAccuracies). Missing from old reviews saved without their evaluations. */
  ratingAccuracy?: { white: number | null; black: number | null }
  counts: { white: Partial<Record<MoveClass, number>>; black: Partial<Record<MoveClass, number>> }
  opening?: { eco: string; name: string }
  /** Plies with the largest swings, biggest first. */
  keyMoments: number[]
}
