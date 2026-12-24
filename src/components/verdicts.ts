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

/**
 * The note as it reads under the headline "Bxf6 is a mistake", without what that already says:
 * "Allows Bxf6, which threatens the queen on d4." Empty when the note adds nothing.
 */
export function noteUnderHeadline({ san, cls, coach }: { san: string; cls: MoveClass; coach: string }): string {
  let note = coach
  // "Bc4 is an inaccuracy. Best was d4." Reviews saved before book notes named the opening still say "a book move".
  for (const same of [`${san} is ${VERDICT[cls]}.`, `${san} is the best move.`, `${san} is a good move.`, `${san} is a brilliant sacrifice.`, `${san}! `, `${san} is best: `])
    if (note.startsWith(same)) note = note.slice(same.length).trim()
  if (note.startsWith(`${san} `) && !/^(is|was) /.test(note.slice(san.length + 1))) note = note.slice(san.length + 1)
  return note === coach ? note : note.charAt(0).toUpperCase() + note.slice(1)
}
