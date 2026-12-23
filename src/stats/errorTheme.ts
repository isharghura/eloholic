import type { MoveReview } from '../analysis/types'

export type ErrorTheme = 'hanging' | 'tactics' | 'mateThreats' | 'missedMate'

/** The theme of one error, from its coach note (see coachText in analysis/coach.ts). */
export function errorTheme(m: Pick<MoveReview, 'coach' | 'cls'>): ErrorTheme | null {
  const t = m.coach
  if (/ allows mate in /.test(t)) return 'mateThreats'
  if (/ misses mate in | still mates, but there was mate/.test(t)) return 'missedMate'
  if (/ hangs your | loses material\./.test(t)) return 'hanging'
  if (/ misses a fork | misses a chance to win material | misses the chance to punish/.test(t) || m.cls === 'miss') return 'tactics'
  return null
}
