import { Chess } from 'chess.js'
import { PIECE_NAME, PIECE_VALUE, materialBalance, parseUci, playUci } from '../lib/chess'
import { openingName } from '../openings/book'
import { hangingValue } from './sacrifice'
import type { MoveClass } from './types'

/** Material change for `color` along a PV (first `plies` moves). */
function pvMaterialSwing(fen: string, pv: string[], color: 'w' | 'b', plies = 4): number {
  const chess = new Chess(fen)
  const start = materialBalance(chess)
  for (const uci of pv.slice(0, plies)) {
    try {
      chess.move(parseUci(uci))
    } catch {
      break
    }
  }
  const diff = materialBalance(chess) - start
  return color === 'w' ? diff : -diff
}

/** Does the move land on a square attacking two or more valuable enemy targets? */
function isFork(fen: string, uci: string): boolean {
  const played = playUci(fen, uci)
  if (!played) return false
  const { chess, move } = played
  const enemy = move.color === 'w' ? 'b' : 'w'
  const attackerValue = PIECE_VALUE[move.piece]
  let targets = 0
  for (const row of chess.board()) {
    for (const p of row) {
      if (!p || p.color !== enemy) continue
      if (!chess.attackers(p.square, move.color).includes(move.to)) continue
      if (p.type === 'k' || PIECE_VALUE[p.type] > attackerValue || chess.attackers(p.square, enemy).length === 0)
        targets++
    }
  }
  return targets >= 2
}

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
}

/**
 * Short, rule-based explanation of a move. errorTheme() in stats/errorTheme.ts sorts errors by
 * these sentences: keep the two in step (workOn.test.ts checks them).
 */
export function coachText(c: CoachInput): string {
  const better = c.bestSan ? ` Best was ${c.bestSan}.` : ''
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
        return `${c.san} is good, but there was mate in ${c.mateBefore}.${better}`
      return `${c.san} is a good move.${better}`
  }

  // Inaccuracies, mistakes, misses and blunders: find a concrete reason.
  if (c.mateAfter !== undefined && c.mateAfter < 0) return `${c.san} allows mate in ${-c.mateAfter}.${better}`
  if (c.mateBefore !== undefined && c.mateBefore > 0 && !(c.mateAfter && c.mateAfter > 0))
    return `${c.san} misses mate in ${c.mateBefore}.${better}`
  if (c.cls === 'miss' && c.mateBefore !== undefined && c.mateBefore > 0)
    return `${c.san} still mates, but there was mate in ${c.mateBefore}.${better}`

  const after = new Chess(c.fenAfter)
  const hanging = hangingValue(after, c.color)
  if (c.replyPv?.length && hanging.square && hanging.value >= 2) {
    const reply = parseUci(c.replyPv[0])
    if (reply.to === hanging.square) {
      const piece = after.get(hanging.square)
      if (piece) return `${c.san} hangs your ${PIECE_NAME[piece.type]} on ${hanging.square}.${better}`
    }
  }
  if (c.replyPv?.length) {
    const lost = -pvMaterialSwing(c.fenAfter, c.replyPv, c.color === 'w' ? 'b' : 'w')
    if (lost <= -2) return `${c.san} loses material.${better}`
  }
  if (c.bestUci && c.bestPv?.length) {
    if (isFork(c.fenBefore, c.bestUci)) return `${c.san} misses a fork with ${c.bestSan}.`
    const gain = pvMaterialSwing(c.fenBefore, c.bestPv, c.color)
    if (gain >= 2) return `${c.san} misses a chance to win material with ${c.bestSan}.`
  }
  if (c.cls === 'miss') return `${c.san} misses the chance to punish your opponent's mistake.${better}`
  const label = c.cls === 'inaccuracy' ? 'an inaccuracy' : c.cls === 'mistake' ? 'a mistake' : 'a blunder'
  return `${c.san} is ${label}.${better}`
}
