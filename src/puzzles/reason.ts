import { Chess } from 'chess.js'
import { describeSwap, forkInLine, lineOutcome } from '../analysis/reasons'
import type { PuzzleRecord } from '../db/db'
import { playUci } from '../lib/chess'

/**
 * What a theme means, for the ones a line of moves doesn't explain by itself. The first that fits
 * is used. lichess gives a theme to a whole solution, so these can't be about one move of it.
 */
const THEMES: [string, string][] = [
  ['smotheredMate', 'A smothered mate: the king is boxed in by its own pieces.'],
  ['backRankMate', 'A back-rank mate: the king is stuck behind its own pawns.'],
  ['doubleCheck', 'A double check: two pieces give check at once, so only the king could answer it.'],
  ['underPromotion', 'The pawn is better off as something other than a queen.'],
  ['zugzwang', 'Zugzwang: every move the other side has makes things worse for it.'],
  ['trappedPiece', 'A trapped piece: it has no safe square to go to.'],
  ['capturingDefender', 'The idea is to take the piece that guards another one.'],
  ['skewer', 'A skewer: the piece in front has to move, and the one behind it falls.'],
  ['deflection', 'A deflection: a defender is pulled away from what it was guarding.'],
  ['attraction', 'An attraction: a piece is drawn onto a square where it can be hit.'],
  ['interference', 'An interference: the line between a piece and what it guards gets cut.'],
  ['xRayAttack', 'An X-ray: a piece attacks or guards through another one.'],
  ['clearance', 'A clearance: a piece gets out of the way of another one.'],
  ['intermezzo', 'An in-between move: it comes before the capture everyone expects.'],
  ['discoveredAttack', 'A discovered attack: one piece moves and opens the way for the one behind it.'],
  ['pin', "A pin: a piece can't move without giving up what's behind it."],
]

/**
 * Why the solution works: what it wins, read off the board at the end of the line, and the
 * idea behind it. Null when there's nothing definite to say.
 */
export function puzzleReason(p: Pick<PuzzleRecord, 'fen' | 'solution' | 'themes'>): string | null {
  const first = playUci(p.fen, p.solution[0])
  if (!first) return null
  const { san, color } = first.move
  const out: string[] = []

  const chess = new Chess(p.fen)
  for (const uci of p.solution) {
    const next = playUci(chess.fen(), uci)
    if (!next) return null
    chess.load(next.chess.fen())
  }
  const moves = Math.ceil(p.solution.length / 2)
  const fork = forkInLine(p.fen, p.solution)
  const outcome = lineOutcome(p.fen, p.solution, color, p.solution.length)
  // A swap is only worth calling a win when it leaves you ahead.
  const wins = outcome && outcome.net >= 1 && outcome.won.length > 0 ? `wins ${describeSwap(outcome.won, outcome.lost)}` : null
  if (chess.isCheckmate()) out.push(moves === 1 ? `${san} is mate.` : `${san} forces mate in ${moves}.`)
  else if (fork) out.push(`${san} forks ${fork}${wins ? ` and ${wins}` : ''}.`)
  else if (outcome?.queens) out.push(`${san} gets a new queen.`)
  else if (wins) out.push(`${san} ${wins}.`)

  const theme = THEMES.find(([name]) => p.themes?.includes(name))
  if (theme && !(fork && !chess.isCheckmate())) out.push(theme[1])
  else if (p.themes?.includes('quietMove') && !first.move.captured && !first.chess.inCheck()) out.push('No check and no capture, which makes it easy to miss.')
  else if (!out.length && p.themes?.includes('defensiveMove')) out.push('A defensive move: it stops what the other side was about to do.')
  else if (!out.length && p.themes?.includes('equality')) out.push('It gets back to a level game.')
  return out.join(' ') || null
}
