import { Chess, type Move } from 'chess.js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { getPool } from '../engine/pool'
import type { PositionEval } from '../engine/types'
import { fenKey, parseUci } from '../lib/chess'
import { loadBook } from '../openings/book'
import { useSettings } from '../settings'
import { buildReview, evaluatePosition, type ParsedGame } from './reviewGame'
import { pathTo, ROOT, type MoveTree } from './moveTree'
import type { MoveReview } from './types'

/**
 * Rate a line of moves played from `startFen` the way a game's moves are rated.
 * `evals[0]` is the eval of the start position and `evals[k + 1]` that of the
 * position after move k. Moves are rated in order up to the first position still
 * missing an eval. Needs the opening book loaded.
 */
export function reviewLine(
  startFen: string,
  ucis: string[],
  evals: (PositionEval | undefined)[],
  /** Reviews already made for some of the moves (from the same evals), kept as they are. */
  done?: (MoveReview | undefined)[],
): MoveReview[] {
  let known = 0
  while (known < ucis.length && evals[known] && evals[known + 1]) known++
  if (known === 0) return []
  const c = new Chess(startFen)
  const moves: Move[] = ucis.slice(0, known).map((u) => c.move(parseUci(u)))
  const game: ParsedGame = { startFen, moves, fens: [startFen, ...moves.map((m) => m.after)], headers: {} }
  const reuse = done && { moves: done as MoveReview[], redo: new Set<number>() }
  return buildReview(game, evals.slice(0, known + 1) as PositionEval[], reuse).moves
}

/**
 * Reviews of every move in the tree, by node id. A move's review depends only on the
 * moves leading to it, so each line from the start to a branch's end is reviewed, and
 * moves already reviewed (in `done`, or on an earlier line) are kept.
 */
export function reviewTree(
  tree: MoveTree,
  evalOf: (fen: string) => PositionEval | undefined,
  done: Map<string, MoveReview> = new Map(),
): Map<string, MoveReview> {
  const out = new Map<string, MoveReview>()
  const start = evalOf(tree.startFen)
  for (const leaf of tree.nodes.values()) {
    if (leaf.children.length || leaf.id === ROOT) continue
    const path = pathTo(leaf.id)
    const nodes = path.map((id) => tree.nodes.get(id)!)
    const kept = path.map((id) => out.get(id) ?? done.get(id))
    const reviews = kept.every(Boolean)
      ? (kept as MoveReview[])
      : reviewLine(tree.startFen, nodes.map((n) => n.uci), [start, ...nodes.map((n) => evalOf(n.fen))], kept)
    reviews.forEach((r, i) => out.set(path[i], r))
  }
  return out
}

/**
 * Reviews of the moves on the analysis board, by node id, filled in as the engine
 * pool evaluates each position at the review's depth; and the evals themselves.
 */
export function useTreeReview(tree: MoveTree): {
  reviews: Map<string, MoveReview>
  evalOf: (fen: string) => PositionEval | undefined
} {
  // Evals by position, kept while the page is open, so going back and forth or
  // trying other moves doesn't search a position twice.
  const [evals, setEvals] = useState(() => new Map<string, PositionEval>())
  const searching = useRef(new Set<string>())
  const [bookReady, setBookReady] = useState(false)
  // Reviews made so far, by start position. A move's review never changes once
  // made (its id is the moves leading to it, and evals are only ever added).
  // (Held in state, not a ref, as it is read while rendering; it is filled in place.)
  const [done] = useState(() => new Map<string, Map<string, MoveReview>>())

  const ctrl = useRef<AbortController | null>(null)
  useEffect(() => {
    const c = new AbortController()
    ctrl.current = c
    loadBook().then(() => setBookReady(true))
    return () => c.abort()
  }, [])

  useEffect(() => {
    if (!ctrl.current) return
    const s = useSettings.getState()
    const settings = {
      engine: getPool().urgentView(),
      depth: s.analysisDepth,
      useCloud: s.useCloud,
      useTablebase: s.useTablebase,
      signal: ctrl.current.signal,
    }
    for (const n of tree.nodes.values()) {
      const id = fenKey(n.fen)
      if (evals.has(id) || searching.current.has(id)) continue
      searching.current.add(id)
      evaluatePosition(n.fen, settings, n.ply)
        .then((pe) => setEvals((m) => new Map(m).set(id, pe)))
        .catch(() => {}) // The page was left.
        .finally(() => searching.current.delete(id))
    }
  }, [tree, evals])

  return useMemo(() => {
    const evalOf = (fen: string) => evals.get(fenKey(fen))
    if (!bookReady) return { reviews: new Map(), evalOf }
    let made = done.get(tree.startFen)
    if (!made) done.set(tree.startFen, (made = new Map()))
    const reviews = reviewTree(tree, evalOf, made)
    for (const [id, r] of reviews) made.set(id, r)
    return { reviews, evalOf }
  }, [tree, evals, bookReady, done])
}
