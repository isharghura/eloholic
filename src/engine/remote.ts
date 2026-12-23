import { Chess } from 'chess.js'
import { standardCastling } from '../lib/chess'
import type { PositionEval } from './types'

let cloudDisabledUntil = 0

/** lichess cloud evaluation (scores are from White's point of view). */
export async function cloudEval(fen: string, minDepth: number, multiPv: number): Promise<PositionEval | null> {
  if (Date.now() < cloudDisabledUntil) return null
  try {
    const res = await fetch(`https://lichess.org/api/cloud-eval?fen=${encodeURIComponent(fen)}&multiPv=${multiPv}`)
    if (res.status === 429) {
      cloudDisabledUntil = Date.now() + 60_000
      return null
    }
    if (!res.ok) return null
    const data = (await res.json()) as { depth: number; pvs: { moves: string; cp?: number; mate?: number }[] }
    if (data.depth < minDepth || data.pvs.length === 0) return null
    const legal = new Chess(fen).moves().length
    if (data.pvs.length < Math.min(multiPv, legal)) return null
    return {
      depth: data.depth,
      source: 'cloud',
      lines: data.pvs.map((p) => {
        const pv = standardCastling(fen, p.moves.split(' '))
        return { move: pv[0], pv, cp: p.cp, mate: p.mate }
      }),
    }
  } catch {
    return null
  }
}

/** Rewrite lichess's castling in a saved eval, in place. Returns whether anything changed. */
export function fixEvalCastling(fen: string, pe: PositionEval): boolean {
  let changed = false
  for (const l of pe.lines) {
    const pv = standardCastling(fen, l.pv)
    if (pv === l.pv) continue
    l.pv = pv
    l.move = pv[0]
    changed = true
  }
  return changed
}

interface TbMove {
  uci: string
  category: string
  dtm?: number | null
  dtz?: number | null
}

/** Score from the side-to-move's point of view for a tablebase category. */
function tbScore(category: string, dtm?: number | null): { cp?: number; mate?: number } {
  if (category === 'win') return dtm ? { mate: Math.ceil(Math.abs(dtm) / 2) } : { cp: 1000 }
  if (category === 'loss') return dtm ? { mate: -Math.ceil(Math.abs(dtm) / 2) } : { cp: -1000 }
  return { cp: 0 }
}

/** lichess endgame tablebase (positions with up to 7 pieces). */
export async function tablebaseEval(fen: string): Promise<PositionEval | null> {
  try {
    const res = await fetch(`https://tablebase.lichess.ovh/standard?fen=${encodeURIComponent(fen)}`)
    if (!res.ok) return null
    const data = (await res.json()) as { category: string; moves: TbMove[] }
    if (!data.moves?.length || data.category === 'unknown') return null
    const whiteToMove = fen.split(' ')[1] === 'w'
    const flip = (s: { cp?: number; mate?: number }) => ({
      cp: s.cp === undefined ? undefined : whiteToMove ? s.cp : -s.cp,
      mate: s.mate === undefined ? undefined : whiteToMove ? s.mate : -s.mate,
    })
    return {
      depth: 99,
      source: 'tablebase',
      lines: data.moves.slice(0, 2).map((m) => {
        // A move's category describes the position for the opponent, so invert it.
        const inverted = m.category === 'win' ? 'loss' : m.category === 'loss' ? 'win' : 'draw'
        const s = flip(tbScore(inverted, m.dtm))
        return { move: m.uci, pv: [m.uci], ...s }
      }),
    }
  } catch {
    return null
  }
}
