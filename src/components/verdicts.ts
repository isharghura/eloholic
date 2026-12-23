import type { MoveClass } from '../analysis/types'

/** Verdicts that come with an arrow for the better move. */
export const SHOW_BETTER = new Set<MoveClass>(['inaccuracy', 'mistake', 'miss', 'blunder', 'good', 'excellent'])

/** The coach card's headline: "Nf3 is best", "Bxe7 is a blunder". */
export const VERDICT: Record<MoveClass, string> = {
    brilliant: 'brilliant',
    great: 'great',
    best: 'best',
    excellent: 'excellent',
    good: 'good',
    book: 'a book move',
    forced: 'forced',
    inaccuracy: 'an inaccuracy',
    mistake: 'a mistake',
    miss: 'a miss',
    blunder: 'a blunder',
}