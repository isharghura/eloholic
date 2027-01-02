import { Chess, type Square } from 'chess.js'
import type { PositionEval } from '../engine/types'
import { PIECE_NAME, PIECE_VALUE, moveToUci, parseUci, standardCastling, uciLineToSan } from '../lib/chess'
import { openingName } from '../openings/book'
import {
  type Arrow,
  captureDoes,
  describeSwap,
  forkIdea,
  forkInLine,
  hangingPiece,
  type Idea,
  type LineOutcome,
  ideaOf,
  materialReason,
  newThreat,
  otherwise,
  quietReason,
  sacrificed,
  sacrificePoint,
  standingShift,
  wasHanging,
  winsInLine,
} from './reasons'
import type { MoveClass, MoveReview, SecondLook } from './types'
import { moverMate, moverWin } from './winChance'

/** Raise this when the notes below change, and saved reviews get the new ones when they're opened. */
export const NOTES_VERSION = 5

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
  /** The same after the second-best move. */
  epSecond?: number
  /** The move takes back on the square where the opponent just captured. */
  takesBack?: boolean
  /** The best move would have: the piece it takes back. */
  bestTakesBack?: string
  /** A second search. Whatever it doesn't bear out is left unsaid. */
  look?: SecondLook
}

/** What `say` makes of the engine's lines, if the second search leads to the same words. */
function agreed(c: CoachInput, say: (l: SecondLook) => string | null): string | null {
  const first = say({ best: c.bestPv ?? [], reply: c.replyPv ?? [], epBefore: c.epBefore, epAfter: c.epAfter, epSecond: c.epSecond })
  return first && c.look && say(c.look) !== first ? null : first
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
  // Both may take back: then that isn't what sets the best move apart, and nothing is won by it.
  if (c.bestTakesBack) return ` Best was ${c.bestSan}${c.takesBack ? '' : `, which takes back the ${c.bestTakesBack}`}.`
  const played = c.bestUci && !wins ? moveOf(c) : null
  const idea = wins ? `wins ${wins}` : played ? ideaOf(c.fenBefore, c.bestUci!, played, c.bestPv, c.replyPv)?.says : null
  return ` Best was ${c.bestSan}${idea ? `, which ${idea}` : ''}.`
}

/** What a played move does to the enemy pieces: takes, trades or forks. */
function gains(c: CoachInput, played: string): Idea | null {
  // What a capture does is on its own square: nothing to draw.
  const takes = agreed(c, ({ reply }) => captureDoes(c.fenBefore, [played, ...reply], !!c.takesBack))
  if (takes) return { says: takes, arrows: [] }
  const forks = (reply: string[]) => {
    const line = [played, ...reply]
    const fork = forkIdea(c.fenBefore, line)
    return fork && winsInLine(c.fenBefore, line, c.color) ? fork : null
  }
  const fork = agreed(c, ({ reply }) => forks(reply)?.says ?? null)
  return fork ? { says: `forks ${fork}`, arrows: forks(c.replyPv!)!.arrows } : null
}

/** What a played move does: "develops the knight". Null when nothing simple stands out. */
function whatItDoes(c: CoachInput): Idea | null {
  const played = c.replyPv ? moveOf(c) : null
  return played ? (gains(c, played) ?? ideaOf(c.fenBefore, played, null, [played, ...c.replyPv!])) : null
}

/** The same as a note: "Nf3 develops the knight." */
function doesNote(c: CoachInput): string | null {
  const does = whatItDoes(c)
  return does && `${c.san} ${does.says}.`
}

/**
 * Short, rule-based explanation of a move. errorTheme() in stats/errorTheme.ts sorts errors by
 * these sentences: keep the two in step (coach.test.ts checks them).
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
    case 'brilliant': {
      const piece = sacrificed(c.fenAfter)
      const mates = c.mateAfter && c.mateAfter > 0
      const played = piece && c.replyPv ? moveOf(c) : null
      const point = played ? agreed(c, ({ reply, epAfter }) => sacrificePoint(c.fenBefore, [played, ...reply], epAfter, c.mateAfter)) : null
      if (!piece) return `${c.san} is a brilliant sacrifice${mates ? ' that forces mate' : ''}.`
      return `${c.san} gives up ${piece}${mates && !point ? ` and forces mate in ${c.mateAfter}` : ''}.${point ? ` ${point}` : ''}`
    }
    case 'great': {
      const rest = agreed(c, ({ epAfter, epSecond }) => (epAfter !== undefined && epSecond !== undefined ? otherwise(c.color, epAfter, epSecond) : null))
      return `${c.san}! ${rest ? `The only good move here. ${rest}` : 'Clearly the best move here.'}`
    }
    case 'best':
      if (c.mateAfter && c.mateAfter > 0) return `${c.san} is best: mate in ${c.mateAfter}.`
      return doesNote(c) ?? `${c.san} is the best move.`
    case 'excellent':
      return doesNote(c) ?? `${c.san} is excellent.`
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
  const enough = c.cls === 'blunder' ? 2 : 1
  const material = played && reply.length ? materialReason(c.fenBefore, [played, ...reply], best, c.color, enough) : null
  const second = material && c.look?.reply.length ? materialReason(c.fenBefore, [played!, ...c.look.reply], c.look.best, c.color, enough) : null
  const sameBest = !c.look || c.look.best[0] === best[0]

  if (material?.kind === 'loses' && (!c.look || second?.kind === 'loses')) {
    const { net, lost, won, opponentQueens } = material.outcome
    const wins = (m: typeof material | null) => (m?.best && !m.best.queens ? describeSwap(m.best.won, m.best.lost) : undefined)
    const better = () => bestWas(c, sameBest && (!c.look || wins(second) === wins(material)) ? wins(material) : undefined)
    if (opponentQueens && (!second || second.outcome.opponentQueens)) return `${c.san} lets ${other(c.color)} queen a pawn.${better()}`
    const next = uciLineToSan(c.fenAfter, reply, 1)[0]
    const sameReply = !c.look || c.look.reply[0] === reply[0]
    const fork = agreed(c, (l) => forkInLine(c.fenAfter, l.reply))
    if (fork && sameReply) return `${c.san} allows ${next}, forking ${fork}.${better()}`
    const { to } = parseUci(reply[0])
    const taken = hangingPiece(after, to)
    // Some of it can come back later; it still hangs if most of it doesn't.
    if (taken && sameReply && Math.max(net, second?.outcome.net ?? net) * 2 <= -PIECE_VALUE[taken]) {
      const already = to !== parseUci(played!).to && wasHanging(c.fenBefore, to)
      return `${c.san} ${already ? 'leaves' : 'hangs'} the ${PIECE_NAME[taken]} on ${to}${already ? ' hanging' : ''}.${better()}`
    }
    // Both searches lose something: name it only if they lose the same.
    const what = (o: LineOutcome) => (o.lostOn ? `the ${PIECE_NAME[o.lost[0]]} on ${o.lostOn}` : describeSwap(o.lost, o.won))
    const swap = second && describeSwap(second.outcome.lost, second.outcome.won) !== describeSwap(lost, won)
    const loses = !second || what(second.outcome) === what(material.outcome) ? what(material.outcome) : swap ? 'material' : describeSwap(lost, won)
    return `${c.san} loses ${loses}${sameReply ? ` after ${next}` : ''}.${better()}`
  }
  if (material?.kind === 'misses' && c.bestSan && (!c.look || (second?.kind === 'misses' && sameBest))) {
    const { won, lost, queens } = material.outcome
    // Taking back isn't winning anything.
    if (c.bestTakesBack) return c.takesBack ? `${c.san} takes back with the wrong piece.${better()}` : `${c.san} misses a chance to take back the ${c.bestTakesBack} with ${c.bestSan}.`
    if (queens && (!second || second.outcome.queens)) return `${c.san} misses a chance to queen a pawn with ${c.bestSan}.`
    const fork = agreed(c, (l) => forkInLine(c.fenBefore, l.best))
    if (fork) return `${c.san} misses a fork of ${fork} with ${c.bestSan}.`
    const swap = describeSwap(won, lost)
    const wins = second && describeSwap(second.outcome.won, second.outcome.lost) !== swap ? 'material' : swap
    return `${c.san} misses a chance to win ${wins} with ${c.bestSan}.`
  }

  if (played && c.bestUci) {
    const threat = newThreat(c.fenBefore, played, reply, c.bestUci)
    if (threat && threat.value >= (c.cls === 'inaccuracy' ? 1 : 2))
      return `${c.san} allows ${uciLineToSan(c.fenAfter, reply, 1)[0]}, which threatens ${threat.what}.${better()}`
  }

  // Bigger errors need a bigger reason than these.
  if (c.cls === 'inaccuracy' && played && !c.bestTakesBack) {
    const quiet = agreed(c, (l) => quietReason(c.fenBefore, [played, ...l.reply], l.best))
    if (quiet) return `${quiet}${better()}`
  }

  const shift = agreed(c, ({ epBefore, epAfter }) => (epBefore !== undefined && epAfter !== undefined ? standingShift(c.color, epBefore, epAfter) : null))
  // Short, so the whole note fits under the board on a small phone.
  if (c.cls === 'miss' && shift) return `${c.san} lets ${other(c.color)} off. ${shift}${better()}`
  if (c.cls === 'miss') return `${c.san} misses the chance to punish ${other(c.color)}'s last move.${better()}`
  const label = c.cls === 'inaccuracy' ? 'an inaccuracy' : c.cls === 'mistake' ? 'a mistake' : 'a blunder'
  // The headline already gives the label, so the shift can stand on its own.
  return `${shift ?? `${c.san} is ${label}.`}${better()}`
}

/** A second search that bears nothing out: what's left is what the board alone shows. */
const NOTHING: SecondLook = { best: [], reply: [] }

/**
 * The note for a saved move, from the evals of the positions before and after it and the move
 * before it. Without a second look, it leaves out whatever needs one.
 */
export function noteFor(m: MoveReview, before: PositionEval, after: PositionEval, prev?: MoveReview): string {
  return coachText({ ...inputFor(m, before, after, prev), look: m.look ?? NOTHING })
}

/**
 * Arrows for the point of a move that was played: what it threatens, forks, protects or looks at.
 * They come from the findings the notes are written from, so the board never claims more than a
 * note would.
 */
export function pointArrows(m: MoveReview, before: PositionEval, after: PositionEval, prev?: MoveReview): Arrow[] {
  return whatItDoes({ ...inputFor(m, before, after, prev), look: m.look ?? NOTHING })?.arrows ?? []
}

/**
 * What a good move wins, when it forks two pieces or takes one for good: "forks the king and
 * rook", "wins a knight". Null for anything less than {@link TACTIC_WINS}. Like a note, it
 * needs the second look to agree.
 */
export function winningIdea(m: MoveReview, before: PositionEval, after: PositionEval, prev?: MoveReview): Idea | null {
  // A fork needs the second look; only a capture can show on the board alone. Saves reading every quiet move.
  if (!m.look && !m.san.includes('x')) return null
  const c = { ...inputFor(m, before, after, prev), look: m.look ?? NOTHING }
  const idea = gains(c, m.uci)
  if (!idea || !/^(forks|wins) /.test(idea.says) || JUST_PAWNS.test(idea.says)) return null
  return agreed(c, ({ reply }) => (winsAPiece([m.uci, ...reply], m, prev) ? 'wins' : null)) ? idea : null
}

/** Nothing but pawns, in an idea or a note: "wins two pawns", but not "wins a knight and a pawn". */
export const JUST_PAWNS = /\b(wins?|loses|hangs|leaves) (a pawn|(the|your) pawn|(two|three) pawns)\b(?! (and|for) )/
/** What a tactic has to win, in pawns: a rook for a knight counts, two rooks for a queen don't. */
const TACTIC_WINS = 2

/**
 * Whether the mover wins that much in a line from the position before `m`. What the opponent took
 * or queened the move before counts against it: evening up a trade on another square wins nothing.
 */
export function winsAPiece(line: string[], m: MoveReview, prev?: MoveReview): boolean {
  return winsInLine(m.fenBefore, line, m.color, TACTIC_WINS) && (!prev || !/[x=]/.test(prev.san) || winsInLine(prev.fenBefore, [prev.uci, ...line], m.color, TACTIC_WINS))
}
/** Whether the opponent wins that much after `m`. */
export function losesAPiece(reply: string[], m: MoveReview): boolean {
  return winsInLine(m.fenBefore, [m.uci, ...reply], m.color === 'w' ? 'b' : 'w', TACTIC_WINS)
}

/** Whether a second look could let the note say more than it does. */
export function wantsLook(m: MoveReview, before: PositionEval, after: PositionEval, prev?: MoveReview): boolean {
  if (m.look || FIXED.has(m.cls)) return false
  const c = inputFor(m, before, after, prev)
  return coachText(c) !== coachText({ ...c, look: NOTHING })
}

/** What a second search of the positions before and after a move says about it. */
export function lookFrom(m: MoveReview, before: PositionEval, after: PositionEval): SecondLook {
  const ep = (pe: PositionEval, line = 0) => {
    const win = moverWin(pe, m.color, line)
    return win === undefined ? undefined : win / 100
  }
  return {
    // As far as a note reads into a line, and one move more, to see whether a trade is over.
    best: standardCastling(m.fenBefore, before.lines[0]?.pv ?? []).slice(0, LOOK_PLIES),
    reply: standardCastling(m.fenAfter, after.lines[0]?.pv ?? []).slice(0, LOOK_PLIES),
    epBefore: ep(before),
    epAfter: ep(after),
    epSecond: ep(before, 1),
  }
}
const LOOK_PLIES = 16

function inputFor(m: MoveReview, before: PositionEval, after: PositionEval, prev?: MoveReview): CoachInput {
  const isBest = m.uci === m.bestUci
  const tookOn = prev?.san.includes('x') ? prev.uci.slice(2, 4) : null
  const bestTakesBack = !isBest && tookOn && m.bestSan?.includes('x') && m.bestUci?.slice(2, 4) === tookOn
  return {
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
    epSecond: secondBest(before, m.color),
    takesBack: !!tookOn && m.san.includes('x') && m.uci.slice(2, 4) === tookOn,
    bestTakesBack: bestTakesBack ? PIECE_NAME[new Chess(m.fenBefore).get(tookOn as Square)!.type] : undefined,
  }
}

/** The mover's expected points after the second-best move, when the engine gave one. */
export function secondBest(before: PositionEval, color: 'w' | 'b'): number | undefined {
  const win = moverWin(before, color, 1)
  return win === undefined ? undefined : win / 100
}

/** Labels whose note says the same whatever the engine found. A book move's needs the book, too. */
const FIXED = new Set<MoveClass>(['book', 'forced'])

/** A saved review with its notes rewritten if they come from older rules. Labels stay as they are. */
export function freshNotes<T extends { positions: PositionEval[]; moves: MoveReview[]; notes?: number }>(review: T): T {
  if (review.notes === NOTES_VERSION) return review
  const moves = review.moves.map((m, i) => {
    const before = review.positions[i]
    const after = review.positions[i + 1]
    return !FIXED.has(m.cls) && before && after ? { ...m, coach: noteFor(m, before, after, review.moves[i - 1]) } : m
  })
  return { ...review, moves, notes: NOTES_VERSION }
}
