import { Chess, type Square } from 'chess.js'
import type { PositionEval } from '../engine/types'
import { PIECE_NAME } from '../lib/chess'
import { JUST_PAWNS, losesAPiece, winningIdea, winsAPiece } from './coach'
import { describeSwap, lineOutcome } from './reasons'
import type { MoveClass, MoveReview } from './types'
import { moverMate } from './winChance'

/**
 * The tactics in a game, by who found, missed or allowed them. A tactic is a fork, a piece won or
 * a short forced mate, and a brilliant sacrifice is one too. Everything here is something the
 * review's notes would say, so it has passed their second search. Slips they can't explain aren't
 * counted: these are the tactics we're sure of, not all there were.
 */
export type TacticKind = 'found' | 'missed' | 'allowed' | 'hanging'
export const TACTIC_KINDS: TacticKind[] = ['found', 'missed', 'allowed', 'hanging']

export interface Tactic {
  kind: TacticKind
  move: MoveReview
  /** What happened, to follow the move: "forks the king and rook". */
  what: string
}

/** A forced mate longer than this is the engine's, not one to find over the board. */
const MATE_SOON = 5
const BAD = new Set<MoveClass>(['inaccuracy', 'mistake', 'miss', 'blunder'])
const UNCHOSEN = new Set<MoveClass>(['book', 'forced'])

/** `same` tells apart two tactics of a kind: the same one on your next move isn't a second. */
type Seen = Omit<Tactic, 'move'> & { same: string }

/** The first sentence of a note, without the move it starts with. */
const gist = (m: MoveReview) => m.coach.split(/\.(?: |$)/)[0].replace(`${m.san} `, '')

/** What a bad move's note says it missed, allowed or left hanging (see coachText in coach.ts). */
function inNote(m: MoveReview, after: PositionEval, prev?: MoveReview): Seen | null {
  const what = gist(m)
  const mate = /^(allows|misses) mate in (\d+)/.exec(what)
  if (mate) return Number(mate[2]) <= MATE_SOON ? { kind: mate[1] === 'allows' ? 'allowed' : 'missed', what, same: 'mate' } : null
  if (JUST_PAWNS.test(what)) return null
  const hangs = /^(?:hangs (?:your|the)|leaves the) \w+ on (\w\d)/.exec(what)
  if (hangs) return { kind: 'hanging', what, same: hangs[1] }
  if (/^loses |^allows .*, forking /.test(what)) return losesAPiece(after.lines[0]?.pv ?? [], m) ? { kind: 'allowed', what, same: what } : null
  if (/^misses a (fork of|chance to win) /.test(what)) return winsAPiece(m.bestPv ?? [], m, prev) ? { kind: 'missed', what, same: m.bestUci?.slice(2, 4) ?? what } : null
  return null
}

/** What a good move found. A mate comes with how many moves are left of it: none when it's on the board. */
function inGoodMove(m: MoveReview, before: PositionEval, after: PositionEval, prev?: MoveReview): (Seen & { mate?: number; hits?: string[] }) | null {
  const mate = m.san.endsWith('#') ? 0 : moverMate(after, m.color)
  if (mate !== undefined && mate >= 0) return { kind: 'found', what: mate ? `forces mate in ${mate}` : 'is checkmate', same: 'mate', mate }
  // Taking what a brilliant move offers is no find.
  const idea = prev?.cls === 'brilliant' ? null : winningIdea(m, before, after, prev)
  const hits = idea?.says.startsWith('forks') ? idea.arrows.map(([, square]) => square) : []
  if (m.cls === 'brilliant') return { kind: 'found', what: gist(m), same: 'win', hits }
  return idea && { kind: 'found', what: idea.says, same: 'win', hits }
}

/**
 * The reply both searches gave to a move that loses a piece. Taking back counts here: when a knight
 * takes a guarded pawn, the king that takes the knight has won it. `lost` is what was seen in that move.
 */
function punishes(m: MoveReview, before: PositionEval, prev: MoveReview, lost: Seen): Seen | null {
  const lines = [before.lines[0]?.pv ?? [], prev.look?.reply ?? []]
  if (lines.some((l) => l[0] !== m.uci || !losesAPiece(l, prev))) return null
  const taken = lost.kind === 'hanging' && lost.same === m.uci.slice(2, 4) && new Chess(m.fenBefore).get(lost.same as Square)
  if (taken) return { kind: 'found', what: `takes the ${PIECE_NAME[taken.type]} left hanging`, same: 'win' }
  const [swap, second] = lines.map((l) => lineOutcome(prev.fenBefore, [prev.uci, ...l], m.color)).map((o) => o && describeSwap(o.won, o.lost))
  return { kind: 'found', what: `wins ${swap && swap === second ? swap : 'material'}`, same: 'win' }
}

/** Each tactic once, in the order they came up. `positions` has the evaluation before each move and after the last. */
export function tacticsIn(moves: MoveReview[], positions: PositionEval[]): Tactic[] {
  const out: Tactic[] = []
  /** For each side: what its last move did, and the last thing it won, with the pieces a fork hit. */
  const last: Partial<Record<'w' | 'b', Seen | null>> = {}
  const won: Partial<Record<'w' | 'b', { ply: number; hits: string[] }>> = {}
  /** The last ply each side slipped. */
  const slip = { w: 0, b: 0 }
  moves.forEach((m, i) => {
    const [before, after, prev] = [positions[i], positions[i + 1], moves[i - 1]]
    const was = last[m.color]
    last[m.color] = null
    if (BAD.has(m.cls)) slip[m.color] = m.ply
    if (!before || !after || UNCHOSEN.has(m.cls)) return

    if (BAD.has(m.cls)) {
      const now = (last[m.color] = inNote(m, after, prev))
      if (now && !(was?.kind === now.kind && was.same === now.same)) out.push({ kind: now.kind, move: m, what: now.what })
      return
    }
    const slipped = prev && last[prev.color]
    const now: ReturnType<typeof inGoodMove> =
      inGoodMove(m, before, after, prev) ?? (slipped && (slipped.kind === 'allowed' || slipped.kind === 'hanging') ? punishes(m, before, prev, slipped) : null)
    last[m.color] = now
    if (!now) return
    const then = won[m.color]
    // A combination takes a few moves to pay off. Its gains aren't new ones, unless the opponent slipped again on the way.
    const paysOff = !!then && m.ply - then.ply <= PAYS_OFF && (slip[m.color === 'w' ? 'b' : 'w'] < then.ply || then.hits.includes(m.uci.slice(2, 4)))
    const again = now.same === 'mate' ? was?.same === 'mate' || now.mate! > MATE_SOON : paysOff
    if (now.same === 'win') won[m.color] = { ply: m.ply, hits: [...(now.hits ?? []), ...(paysOff ? then!.hits : [])] }
    if (!again) out.push({ kind: now.kind, move: m, what: now.what })
  })
  return out
}
/** In plies. */
const PAYS_OFF = 6
