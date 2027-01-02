import type { MoveReview } from '../analysis/types'

/**
 * What went wrong with a move, as far as its coach note can tell:
 * - `hung`: it gave up material, or didn't take a piece back.
 * - `threat`: the opponent was threatening something, or could with one move, and it went unseen. Mates too.
 * - `chance`: there was a mate or a win of material to find, and it wasn't played.
 */
export type ErrorTheme = 'hung' | 'threat' | 'chance'

/** The theme of one error, from its coach note (see coachText in analysis/coach.ts). */
export function errorTheme(m: Pick<MoveReview, 'coach' | 'cls'>): ErrorTheme | null {
  const t = m.coach
  if (/ allows mate in /.test(t)) return 'threat'
  if (/ misses mate in | still mates, but there was mate/.test(t)) return 'chance'
  // One pawn is too little to count as left hanging, or as a chance missed.
  if (!/ (hangs|leaves|loses) the pawn on | (loses|win) a pawn (after|with) /.test(t)) {
    if (/ leaves the .* hanging\.| allows .*, (forking|which threatens) | lets (White|Black) queen a pawn\./.test(t)) return 'threat'
    if (/ hangs (your|the) | loses | misses a chance to take back /.test(t)) return 'hung'
    if (/ misses a fork | misses a chance to | misses the chance to punish/.test(t)) return 'chance'
  }
  return m.cls === 'miss' ? 'chance' : null
}
