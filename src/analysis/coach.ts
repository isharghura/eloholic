import { Chess } from 'chess.js'
import type { PositionEval } from '../engine/types'
import { PIECE_NAME, PIECE_VALUE, moveToUci, parseUci, standardCastling, uciLineToSan } from '../lib/chess'
import { openingName } from '../openings/book'
import { describeSwap, forkInLine, hangingPiece, ideaOf, materialReason, standingShift, wasHanging } from './reasons'
import type { MoveClass, MoveReview } from './types'
import { moverMate } from './winChance'

/** Raise this when the notes below change, and saved reviews get the new ones when they're opened. */
export const NOTES_VERSION = 1

export interface CoachInput {
  cls: MoveClass
  san: string
  color: 'w' | 'b'
  fenBefore: string
  fenAfter: string
  bestSan?: string
  bestUci?: string
  bestPv?: string[]
  /** Best line for the opponent after the played move. */
  replyPv?: string[]
  /** Mate scores from the mover's point of view. */
  mateBefore?: number
  mateAfter?: number
  /** The mover's expected points before (best play) and after the move. */
  epBefore?: number
  epAfter?: number
}

const other = (color: 'w' | 'b') => (color === 'w' ? 'Black' : 'White')

/** The played move in UCI. */
function moveOf(c: CoachInput): string | null {
  try {
    return moveToUci(new Chess(c.fenBefore).move(c.san))
  } catch {
    return null
  }
}

/** " Best was Nf3, which develops the knight." withoutAnswer() in guided.ts cuts this sentence out. */
function bestWas(c: CoachInput, wins?: string): string {
  if (!c.bestSan) return ''
  const played = c.bestUci && !wins ? moveOf(c) : null
  const idea = wins ? `which wins ${wins}` : played ? ideaOf(c.fenBefore, c.bestUci!, played, c.bestPv, c.replyPv) : null
  return ` Best was ${c.bestSan}${idea ? `, ${idea}` : ''}.`
}

/**
 * Short, rule-based explanation of a move. errorTheme() in stats/errorTheme.ts sorts errors by
 * these sentences: keep the two in step (workOn.test.ts checks them).
 */
export function coachText(c: CoachInput): string {
  const better = () => bestWas(c)
  switch (c.cls) {
    case 'book': {
      // The headline already says it's a book move: name the opening instead, when it has a name.
      const opening = openingName(c.fenAfter)
      return opening ? `Opening theory: ${opening.name}.` : `${c.san} is a book move.`
    }
    case 'forced':
      return `${c.san} was the only legal move.`
    case 'brilliant':
      return c.mateAfter && c.mateAfter > 0
        ? `${c.san}!! A brilliant sacrifice that forces mate.`
        : `${c.san}!! A brilliant sacrifice.`
    case 'great':
      return `${c.san}! The only good move here.`
    case 'best':
      return c.mateAfter && c.mateAfter > 0 ? `${c.san} is best: mate in ${c.mateAfter}.` : `${c.san} is the best move.`
    case 'excellent':
      return `${c.san} is excellent.`
    case 'good':
      if (c.mateBefore !== undefined && c.mateBefore > 0)
        return `${c.san} is good, but there was mate in ${c.mateBefore}.${better()}`
      return `${c.san} is a good move.${better()}`
  }

  // Inaccuracies, mistakes, misses and blunders: find a concrete reason.
  if (c.mateAfter !== undefined && c.mateAfter < 0) return `${c.san} allows mate in ${-c.mateAfter}.${better()}`
  if (c.mateBefore !== undefined && c.mateBefore > 0 && !(c.mateAfter && c.mateAfter > 0))
    return `${c.san} misses mate in ${c.mateBefore}.${better()}`
  if (c.cls === 'miss' && c.mateBefore !== undefined && c.mateBefore > 0)
    return `${c.san} still mates, but there was mate in ${c.mateBefore}.${better()}`

  const after = new Chess(c.fenAfter)
  if (after.isStalemate()) return `${c.san} is stalemate, so the game is drawn.${better()}`

  const reply = c.replyPv ?? []
  const best = c.bestPv ?? []
  const played = moveOf(c)
  // A pawn doesn't explain a blunder: say how the game turned instead.
  const material = played && reply.length ? materialReason(c.fenBefore, [played, ...reply], best, c.color, c.cls === 'blunder' ? 2 : 1) : null

  if (material?.kind === 'loses') {
    const { net, lost, won, lostOn, opponentQueens } = material.outcome
    const better = () => bestWas(c, material.best && !material.best.queens ? describeSwap(material.best.won, material.best.lost) : undefined)
    if (opponentQueens) return `${c.san} lets ${other(c.color)} queen a pawn.${better()}`
    const next = uciLineToSan(c.fenAfter, reply, 1)[0]
    const fork = forkInLine(c.fenAfter, reply)
    if (fork) return `${c.san} allows ${next}, forking ${fork}.${better()}`
    const { to } = parseUci(reply[0])
    const taken = hangingPiece(after, to)
    // Some of it can come back later; it still hangs if most of it doesn't.
    if (taken && net * 2 <= -PIECE_VALUE[taken]) {
      const already = to !== parseUci(played!).to && wasHanging(c.fenBefore, to)
      return `${c.san} ${already ? 'leaves' : 'hangs'} the ${PIECE_NAME[taken]} on ${to}${already ? ' hanging' : ''}.${better()}`
    }
    return `${c.san} loses ${lostOn ? `the ${PIECE_NAME[lost[0]]} on ${lostOn}` : describeSwap(lost, won)} after ${next}.${better()}`
  }
  if (material && c.bestSan) {
    const { won, lost, queens } = material.outcome
    if (queens) return `${c.san} misses a chance to queen a pawn with ${c.bestSan}.`
    const fork = forkInLine(c.fenBefore, best)
    if (fork) return `${c.san} misses a fork of ${fork} with ${c.bestSan}.`
    return `${c.san} misses a chance to win ${describeSwap(won, lost)} with ${c.bestSan}.`
  }

  const shift = c.epBefore !== undefined && c.epAfter !== undefined ? standingShift(c.color, c.epBefore, c.epAfter) : null
  // Short, so the whole note fits under the board on a small phone.
  if (c.cls === 'miss' && shift) return `${c.san} lets ${other(c.color)} off. ${shift}${better()}`
  if (c.cls === 'miss') return `${c.san} misses the chance to punish ${other(c.color)}'s last move.${better()}`
  const label = c.cls === 'inaccuracy' ? 'an inaccuracy' : c.cls === 'mistake' ? 'a mistake' : 'a blunder'
  // The headline already gives the label, so the shift can stand on its own.
  return `${shift ?? `${c.san} is ${label}.`}${better()}`
}

/** The note for a saved move, from the evals of the positions before and after it. */
export function noteFor(m: MoveReview, before: PositionEval, after: PositionEval): string {
  const isBest = m.uci === m.bestUci
  return coachText({
    cls: m.cls,
    san: m.san,
    color: m.color,
    fenBefore: m.fenBefore,
    fenAfter: m.fenAfter,
    bestSan: isBest ? undefined : m.bestSan,
    bestUci: isBest ? undefined : m.bestUci,
    bestPv: isBest ? undefined : m.bestPv,
    replyPv: standardCastling(m.fenAfter, after.lines[0]?.pv ?? []),
    mateBefore: moverMate(before, m.color),
    mateAfter: after.source === 'terminal' && after.lines[0]?.mate !== undefined ? 1 : moverMate(after, m.color),
    epBefore: m.epBefore,
    epAfter: m.epAfter,
  })
}

/** Labels whose note gives a reason or names a better move. */
const EXPLAINED = new Set<MoveClass>(['good', 'inaccuracy', 'mistake', 'miss', 'blunder'])

/** A saved review with its notes rewritten if they come from older rules. Labels stay as they are. */
export function freshNotes<T extends { positions: PositionEval[]; moves: MoveReview[]; notes?: number }>(review: T): T {
  if (review.notes === NOTES_VERSION) return review
  const moves = review.moves.map((m, i) => {
    const before = review.positions[i]
    const after = review.positions[i + 1]
    return EXPLAINED.has(m.cls) && before && after ? { ...m, coach: noteFor(m, before, after) } : m
  })
  return { ...review, moves, notes: NOTES_VERSION }
}
