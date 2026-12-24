import type { MoveReview } from '../analysis/types'

export type ErrorTheme = 'hanging' | 'tactics' | 'mateThreats' | 'missedMate'

/** The theme of one error, from its coach note (see coachText in analysis/coach.ts). */
export function errorTheme(m: Pick<MoveReview, 'coach' | 'cls'>): ErrorTheme | null {
  const t = m.coach
  // One pawn is too little to count as left hanging, or as a tactic missed.
  const pawn = / (hangs|leaves|loses) the pawn on | (loses|win) a pawn (after|with) /.test(t)
  if (/ allows mate in /.test(t)) return 'mateThreats'
  if (/ misses mate in | still mates, but there was mate/.test(t)) return 'missedMate'
  if (!pawn && / hangs (your|the) | leaves the .* hanging\.| loses | allows .*, forking /.test(t)) return 'hanging'
  if ((!pawn && / misses a fork | misses a chance to | misses the chance to punish/.test(t)) || m.cls === 'miss') return 'tactics'
  return null
}
