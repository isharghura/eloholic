import type { AnalysisRecord, PuzzleRecord } from '../db/db'
import type { PositionEval } from '../engine/types'
import { standardCastling, uciLineToSan } from '../lib/chess'
import { gameAccuracies } from './accuracy'
import { noteFor } from './coach'
import type { MoveClass } from './types'

/** Labels that already say as much as "best", or don't depend on the engine's move. */
const KEEP = new Set<MoveClass>(['brilliant', 'great', 'best', 'book', 'forced'])

/** Rewrite lichess's castling in a saved eval, in place. Returns whether anything changed. */
function fixEvalCastling(fen: string, pe: PositionEval): boolean {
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

/**
 * Reviews saved before castling was converted hold lichess's e1h1 as the best move: no
 * "Best was O-O", no arrow, and castling yourself wasn't seen as the best move. Repair
 * one in place. Returns whether anything changed.
 */
export function fixReviewCastling(a: Pick<AnalysisRecord, 'positions' | 'moves' | 'summary'>): boolean {
  let changed = false
  a.moves.forEach((m, i) => {
    const before = a.positions[i]
    const after = a.positions[i + 1]
    const fixedBefore = !!before && fixEvalCastling(m.fenBefore, before)
    if (i === a.moves.length - 1 && after) changed = fixEvalCastling(m.fenAfter, after) || changed
    changed ||= fixedBefore

    if (!m.bestUci) return
    const line = m.bestPv?.length ? m.bestPv : [m.bestUci]
    const pv = standardCastling(m.fenBefore, line)
    if (pv === line) return
    changed = true
    if (m.bestPv?.length) m.bestPv = pv
    // Castling further down the line changes nothing about the move itself.
    if (pv[0] === m.bestUci) return
    m.bestUci = pv[0]
    m.bestSan = uciLineToSan(m.fenBefore, [pv[0]])[0]
    const counts = m.color === 'w' ? a.summary.counts.white : a.summary.counts.black
    const isBest = m.uci === m.bestUci
    if (isBest && !KEEP.has(m.cls)) {
      counts[m.cls] = (counts[m.cls] ?? 1) - 1
      if (!counts[m.cls]) delete counts[m.cls]
      counts.best = (counts.best ?? 0) + 1
      m.cls = 'best'
      a.summary.keyMoments = a.summary.keyMoments.filter((ply) => ply !== m.ply)
    }
    // The text for these doesn't name the best move, and a book move's needs the book, which isn't loaded here.
    if (m.cls === 'book' || m.cls === 'forced' || !before || !after) return
    m.coach = noteFor(m, before, after, a.moves[i - 1])
  })
  // The engine's own move scores full marks, so accuracy can go up.
  if (changed && a.positions.length) Object.assign(a.summary, gameAccuracies(a.positions, a.moves))
  return changed
}

/** The same for a saved puzzle, whose answer couldn't be played. Returns whether anything changed. */
export function fixPuzzleCastling(p: Pick<PuzzleRecord, 'fen' | 'solution' | 'accept'>): boolean {
  const solution = standardCastling(p.fen, p.solution)
  const accept = p.accept?.map((uci) => standardCastling(p.fen, [uci])[0])
  const changed = solution !== p.solution || !!accept?.some((uci, i) => uci !== p.accept![i])
  if (changed) Object.assign(p, { solution, accept })
  return changed
}
