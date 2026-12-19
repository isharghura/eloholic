import { Chess, type Move } from 'chess.js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { getPool } from '../engine/pool'
import type { PositionEval } from '../engine/types'
import { fenKey, parseUci } from '../lib/chess'
import { loadBook } from '../openings/book'
import { useSettings } from '../settings'
import { buildReview, evaluatePosition, type ParsedGame } from './reviewGame'
import type { MoveReview } from './types'

/**
 * Rate the moves of a side line the way the game's own moves are rated: the line is
 * spliced onto the game after `basePly` and the review is rebuilt over it, so book
 * moves, misses (answering the opponent's slip) and the players' rating curves all
 * work the same. `after[k]` is the eval of the position after the line's move k; the
 * result has a review for each line move whose position after it is evaluated, in
 * order (it stops at the first one still missing). Needs the opening book loaded.
 */
export function reviewVariation(
  game: ParsedGame,
  saved: { positions: PositionEval[]; moves: MoveReview[] },
  basePly: number,
  ucis: string[],
  after: (PositionEval | undefined)[],
): MoveReview[] {
  let known = 0
  while (known < ucis.length && after[known]) known++
  if (known === 0 || saved.positions.length <= basePly) return []

  const c = new Chess(game.fens[basePly])
  const line: Move[] = []
  for (const u of ucis.slice(0, known)) line.push(c.move(parseUci(u)))
  const moves = [...game.moves.slice(0, basePly), ...line]
  const spliced: ParsedGame = {
    startFen: game.startFen,
    moves,
    fens: [game.startFen, ...moves.map((m) => m.after)],
    headers: game.headers,
  }
  const evals = [...saved.positions.slice(0, basePly + 1), ...(after.slice(0, known) as PositionEval[])]
  // The game's moves before the line keep their saved verdicts; only the line is classified.
  const redo = new Set(Array.from({ length: known }, (_, k) => basePly + k))
  return buildReview(spliced, evals, { moves: saved.moves, redo }).moves.slice(basePly)
}

/**
 * Reviews of a side line's moves, filled in as the engine pool evaluates the
 * positions after them (at the review's depth). An entry is undefined while its
 * move is still being looked at. `after` holds those evals, so the best reply to
 * each move is known too.
 */
export function useVariationReview(
  game: ParsedGame,
  saved: { positions: PositionEval[]; moves: MoveReview[] } | null,
  line: { basePly: number; ucis: string[] } | null,
): { reviews: (MoveReview | undefined)[]; after: (PositionEval | undefined)[] } {
  // Evals by position, kept while the page is open, so stepping back and forth
  // through a line (or trying another move) doesn't search a position twice.
  const [evals, setEvals] = useState(() => new Map<string, PositionEval>())
  const searching = useRef(new Set<string>())
  const [bookReady, setBookReady] = useState(false)
  const basePly = line?.basePly
  const key = line ? line.ucis.join(' ') : ''

  // Searches outlive a change of line (they're few, and the line often comes back);
  // leaving the page drops the ones still waiting for an engine.
  const ctrl = useRef<AbortController | null>(null)
  useEffect(() => {
    const c = new AbortController()
    ctrl.current = c
    return () => c.abort()
  }, [])

  // Positions after each move of the line.
  const fens = useMemo(() => {
    if (basePly === undefined || !key) return []
    const c = new Chess(game.fens[basePly])
    return key.split(' ').map((u) => (c.move(parseUci(u)), c.fen()))
  }, [game, basePly, key])

  const active = !!saved && fens.length > 0
  useEffect(() => {
    if (active) loadBook().then(() => setBookReady(true))
  }, [active])

  useEffect(() => {
    if (!active || !ctrl.current) return
    const s = useSettings.getState()
    const settings = {
      engine: getPool().urgentView(),
      depth: s.analysisDepth,
      useCloud: s.useCloud,
      useTablebase: s.useTablebase,
      signal: ctrl.current.signal,
    }
    fens.forEach((fen, k) => {
      const id = fenKey(fen)
      if (evals.has(id) || searching.current.has(id)) return
      searching.current.add(id)
      evaluatePosition(fen, settings, basePly! + k + 1)
        .then((pe) => setEvals((m) => new Map(m).set(id, pe)))
        .catch(() => {}) // The page was left.
        .finally(() => searching.current.delete(id))
    })
  }, [active, fens, basePly, evals])

  return useMemo(() => {
    const after = fens.map((f) => evals.get(fenKey(f)))
    if (!saved || !bookReady || basePly === undefined || fens.length === 0) return { reviews: [], after }
    const reviews: (MoveReview | undefined)[] = reviewVariation(game, saved, basePly, key.split(' '), after)
    while (reviews.length < fens.length) reviews.push(undefined)
    return { reviews, after }
  }, [game, saved, bookReady, basePly, key, fens, evals])
}
