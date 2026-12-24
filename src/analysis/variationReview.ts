import { Chess, type Move } from 'chess.js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { getPool } from '../engine/pool'
import type { PositionEval } from '../engine/types'
import { fenKey, moveToUci, parseUci } from '../lib/chess'
import { loadBook } from '../openings/book'
import { useSettings } from '../settings'
import { lookFrom, noteFor, wantsLook } from './coach'
import { LOOK_EXTRA_DEPTH, buildReview, evaluatePosition, type ParsedGame } from './reviewGame'
import type { MoveReview, SecondLook } from './types'

/** How many of a side line's first moves are the game's own (a retry of the move played, say). */
function gameMoves(game: ParsedGame, basePly: number, ucis: string[]): number {
  let k = 0
  while (k < ucis.length && game.moves[basePly + k] && moveToUci(game.moves[basePly + k]) === ucis[k]) k++
  return k
}

/**
 * The evals of the positions after each move of a side line. Where the line repeats the game,
 * the review's own evals are used: a fresh search scores a little differently, and the same
 * move would get another label than it has in the review.
 */
export function lineEvals(
  game: ParsedGame,
  positions: PositionEval[],
  basePly: number,
  ucis: string[],
  searched: (PositionEval | undefined)[],
): (PositionEval | undefined)[] {
  const same = gameMoves(game, basePly, ucis)
  return ucis.map((_, k) => (k < same ? positions[basePly + k + 1] : undefined) ?? searched[k])
}

/**
 * Rate the moves of a side line the way the game's own moves are rated: the line is
 * spliced onto the game after `basePly` and the review is rebuilt over it, so book
 * moves, misses (answering the opponent's slip) and the players' rating curves all
 * work the same. `after[k]` is the eval of the position after the line's move k; the
 * result has a review for each line move whose position after it is evaluated, in
 * order (it stops at the first one still missing). Moves that repeat the game's keep the
 * verdict they have there. Needs the opening book loaded.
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
  // The game's own moves keep their saved verdicts; only where the line leaves it is classified.
  const same = gameMoves(game, basePly, ucis)
  const redo = new Set(Array.from({ length: known }, (_, k) => basePly + k).filter((i) => i >= basePly + same || !saved.moves[i]))
  return buildReview(spliced, evals, { moves: saved.moves, redo }).moves.slice(basePly)
}

/**
 * Reviews of a side line's moves, filled in as the engine pool evaluates the
 * positions after them. They're searched to the depth of the review on screen, not the
 * one in settings: a quick background review can still be up, and a move is judged by
 * comparing its score with the review's score before it. An entry is undefined while its
 * move is still being looked at. `after` holds those evals, so the best reply to
 * each move is known too.
 */
export function useVariationReview(
  game: ParsedGame,
  saved: { depth: number; positions: PositionEval[]; moves: MoveReview[] } | null,
  line: { basePly: number; ucis: string[] } | null,
): { reviews: (MoveReview | undefined)[]; after: (PositionEval | undefined)[] } {
  // Evals by depth and position (evalKey), kept while the page is open, so stepping back and forth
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
  // A review from an old share link doesn't say how deep it is.
  const depth = saved?.depth || useSettings.getState().analysisDepth
  const after = useMemo(() => {
    const searched = fens.map((f) => evals.get(evalKey(depth, f)))
    return saved && basePly !== undefined && fens.length ? lineEvals(game, saved.positions, basePly, key.split(' '), searched) : searched
  }, [game, saved, basePly, key, fens, evals, depth])

  useEffect(() => {
    if (active) loadBook().then(() => setBookReady(true))
  }, [active])

  useEffect(() => {
    if (!active || !ctrl.current) return
    const settings = {
      engine: getPool().urgentView(),
      depth,
      signal: ctrl.current.signal,
    }
    fens.forEach((fen, k) => {
      const id = evalKey(depth, fen)
      if (after[k] || searching.current.has(id)) return
      searching.current.add(id)
      evaluatePosition(fen, settings)
        .then((pe) => setEvals((m) => new Map(m).set(id, pe)))
        .catch(() => {}) // The page was left.
        .finally(() => searching.current.delete(id))
    })
  }, [active, fens, after, depth])

  const rated = useMemo(() => {
    if (!saved || !bookReady || basePly === undefined || fens.length === 0) return []
    return reviewVariation(game, saved, basePly, key.split(' '), after)
  }, [game, saved, bookReady, basePly, key, fens, after])

  // A second look behind the notes that need one, like the game's own moves get (secondLook in reviewGame.ts).
  const [looks, setLooks] = useState(() => new Map<string, SecondLook>())
  useEffect(() => {
    if (!saved || basePly === undefined || !ctrl.current) return
    const s = useSettings.getState()
    const settings = {
      engine: getPool().urgentView(),
      depth: s.analysisDepth + LOOK_EXTRA_DEPTH,
      signal: ctrl.current.signal,
    }
    rated.forEach((m, k) => {
      const id = lookKey(m)
      if (looks.has(id) || searching.current.has(id)) return
      const [before, prev] = k ? [after[k - 1], rated[k - 1]] : [saved.positions[basePly], saved.moves[basePly - 1]]
      if (!before || !after[k] || !wantsLook(m, before, after[k], prev)) return
      searching.current.add(id)
      Promise.all([evaluatePosition(m.fenBefore, settings), evaluatePosition(m.fenAfter, settings)])
        .then(([b, a]) => setLooks((all) => new Map(all).set(id, lookFrom(m, b, a))))
        .catch(() => {}) // The page was left.
        .finally(() => searching.current.delete(id))
    })
  }, [saved, basePly, rated, after, looks])

  return useMemo(() => {
    const reviews: (MoveReview | undefined)[] = rated.map((m, k) => {
      const look = looks.get(lookKey(m))
      const [before, prev] = k ? [after[k - 1], rated[k - 1]] : [saved!.positions[basePly!], saved!.moves[basePly! - 1]]
      return look && before && after[k] ? { ...m, look, coach: noteFor({ ...m, look }, before, after[k], prev) } : m
    })
    while (reviews.length < fens.length) reviews.push(undefined)
    return { reviews, after }
  }, [saved, basePly, rated, after, looks, fens])
}

const evalKey = (depth: number, fen: string) => `${depth}:${fenKey(fen)}`
const lookKey = (m: MoveReview) => `${fenKey(m.fenBefore)} ${m.uci}`
