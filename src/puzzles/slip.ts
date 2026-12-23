import { Chess } from 'chess.js'
import { evaluatePosition } from '../analysis/reviewGame'
import { db } from '../db/db'
import { getPool } from '../engine/pool'
import { moveToUci } from '../lib/chess'
import { useSettings } from '../settings'
import { SLIP_DEPTH, type OpeningSlip } from '../stats/openingSlips'
import { alternatives } from './generate'

/**
 * Save a repeated opening slip as a puzzle and return its id. It joins the spaced
 * repetition with your other puzzles; asking again keeps the progress it has.
 */
export async function slipPuzzle(slip: OpeningSlip): Promise<string> {
  const id = `slip:${slip.color}:${slip.line.join(' ')}`
  if (await db.puzzles.get(id)) return id
  // The check searched this position, so this is normally read from the eval cache.
  const depth = Math.max(useSettings.getState().batchDepth, SLIP_DEPTH)
  const pe = await evaluatePosition(slip.fen, { engine: getPool().urgentView(), depth, useCloud: false, useTablebase: false })
  const chess = new Chess()
  let prev
  for (const san of slip.line) prev = chess.move(san)
  await db.puzzles.put({
    id,
    source: 'mine',
    kind: 'drill',
    gameId: slip.gameId,
    prevFen: prev?.before,
    lastMove: prev && moveToUci(prev),
    fen: slip.fen,
    solution: [slip.bestUci],
    accept: alternatives(pe, slip.color === 'white' ? 'w' : 'b'),
    playedSan: slip.san,
    themes: ['opening'],
    opening: slip.opening,
    due: Date.now(),
    streak: 0,
    createdAt: Date.now(),
  })
  return id
}
