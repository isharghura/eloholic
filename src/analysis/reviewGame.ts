import { Chess, type Move } from 'chess.js'
import { db } from '../db/db'
import type { Searcher } from '../engine/pool'
import type { PositionEval } from '../engine/types'
import { fenKey, moveToUci, uciLineToSan } from '../lib/chess'
import { identifyOpening, isBookPosition, isNamedLine, loadBook } from '../openings/book'
import { gameAccuracies, moveAccuracy } from './accuracy'
import { classifyMove } from './classify'
import { NOTES_VERSION, lookFrom, noteFor, wantsLook } from './coach'
import { captureGain, offeredMaterial, plainRetreat } from './sacrifice'
import { THRESHOLDS as T } from './thresholds'
import type { MoveClass, MoveReview, ReviewSummary } from './types'
import { moverMate, moverWin, ratingScale, scoreToCp } from './winChance'

export interface ParsedGame {
  startFen: string
  moves: Move[]
  /** fens[i] is the position before move i; fens[moves.length] is the final position. */
  fens: string[]
  headers: Record<string, string>
}

export function parseGame(pgn: string): ParsedGame {
  const chess = new Chess()
  chess.loadPgn(pgn, { strict: false })
  const headers = chess.getHeaders()
  const moves = chess.history({ verbose: true })
  const startFen = moves[0]?.before ?? chess.fen()
  return { startFen, moves, fens: [startFen, ...moves.map((m) => m.after)], headers }
}

/** Evaluation of a position that needs no engine (mate, stalemate, draw), or null. */
export function terminalEval(fen: string): PositionEval | null {
  const chess = new Chess(fen)
  if (chess.isCheckmate()) {
    // The side to move is mated.
    return { depth: 0, source: 'terminal', lines: [{ move: '', pv: [], mate: chess.turn() === 'w' ? -0.5 : 0.5 }] }
  }
  if (chess.isStalemate() || chess.isInsufficientMaterial() || chess.isThreefoldRepetition())
    return { depth: 0, source: 'terminal', lines: [{ move: '', pv: [], cp: 0 }] }
  return null
}

export interface EvalSettings {
  engine: Searcher
  depth: number
  multiPv?: number
  /** Positions to evaluate at once (with an engine pool). Default 1. */
  concurrency?: number
  /** Drops searches still waiting for an engine once the review is cancelled. */
  signal?: AbortSignal
}

/**
 * Evaluate one position: cache → terminal → engine.
 *
 * Nothing is looked up on lichess, neither openings in its cloud nor endgames in its tablebase:
 * it turns requests down after a few, and which ones changed the labels and accuracy from one
 * review of a game to the next (2026-12-24).
 */
export async function evaluatePosition(fen: string, s: EvalSettings): Promise<PositionEval> {
  const multiPv = s.multiPv ?? 2
  const term = terminalEval(fen)
  if (term) return term
  // With the halfmove clock: the engine's score drifts towards a draw as it runs up.
  const key = `${s.engine.flavor}:${s.depth}:${multiPv}:${fen.split(' ').slice(0, 5).join(' ')}`
  const cached = await db.evalCache.get(key)
  if (cached) return cached.eval

  const lines = await s.engine.search({ fen, depth: s.depth, multiPv, signal: s.signal })
  // A search that was stopped early must not be saved as this depth's score.
  if (lines.length === 0 || lines.some((l) => l.depth < s.depth)) throw new Error('The engine was stopped before it finished')
  const whiteToMove = fen.split(' ')[1] === 'w'
  const sign = whiteToMove ? 1 : -1
  const result: PositionEval = {
    depth: Math.max(0, ...lines.map((l) => l.depth)),
    source: 'engine',
    lines: lines.map((l) => ({
      move: l.pv[0],
      pv: l.pv,
      cp: l.score.cp === undefined ? undefined : sign * l.score.cp,
      mate: l.score.mate === undefined ? undefined : sign * l.score.mate,
    })),
  }
  await db.evalCache.put({ key, eval: result })
  return result
}

/**
 * Turn per-position evals into per-move classifications and a summary. Pure.
 * With `reuse`, moves outside `redo` are taken from an earlier build of the same
 * game rather than classified again (the costly part: each near-best move gets a
 * scan of every legal move for sacrifices).
 */
export function buildReview(
  game: ParsedGame,
  evals: PositionEval[],
  reuse?: { moves: MoveReview[]; redo: Set<number> },
): { moves: MoveReview[]; notes: number; summary: ReviewSummary } {
  const reviews: MoveReview[] = []
  let prevLoss: number | undefined
  // Labels are judged on the win-chance curve for each player's rating; the stored
  // expected points and the accuracy stay on the plain curve.
  const ratings = {
    w: Number(game.headers.WhiteElo) || undefined,
    b: Number(game.headers.BlackElo) || undefined,
  }
  const scales = { w: ratingScale(ratings.w), b: ratingScale(ratings.b) }

  game.moves.forEach((move, i) => {
    const color = move.color
    const scale = scales[color]
    const before = evals[i]
    const after = evals[i + 1]
    const ratedBefore = (moverWin(before, color, 0, scale) ?? 50) / 100
    const ratedAfter = (moverWin(after, color, 0, scale) ?? 50) / 100
    const kept = reuse && !reuse.redo.has(i) ? reuse.moves[i] : undefined
    if (kept) {
      reviews.push(kept)
      prevLoss = Math.max(0, ratedBefore - ratedAfter)
      return
    }
    const epBefore = (moverWin(before, color) ?? 50) / 100
    const epAfter = (moverWin(after, color) ?? 50) / 100
    const second = moverWin(before, color, 1, scale)
    const uci = moveToUci(move)
    const best = before.lines[0]
    const playedIsBest = !!best && best.move === uci
    const legalMoves = new Chess(move.before).moves().length
    // A game can leave theory and come back to it by another move order.
    const isBook = isBookPosition(move.before) && isBookPosition(move.after)
    const unnamedBook = isBook && !isNamedLine(move.after)
    const prev = game.moves[i - 1]
    const isRecapture = !!prev?.captured && !!move.captured && prev.to === move.to
    const mateBefore = moverMate(before, color)
    const givesMate = after.source === 'terminal' && after.lines[0]?.mate !== undefined
    const mateAfter = givesMate ? 1 : moverMate(after, color)
    // Only a near-best move can be brilliant, and only a big slip a blunder for what it leaves
    // hanging. The offer check costs a few scans of the legal moves: skip it for the rest.
    const ratedLoss = ratedBefore - ratedAfter
    const checkOffer = playedIsBest || ratedLoss <= T.brilliantMaxLoss || ratedLoss >= T.hangingLoss
    const other = before.lines[playedIsBest ? 1 : 0]

    const cls: MoveClass = classifyMove({
      epBefore: ratedBefore,
      epAfter: ratedAfter,
      epSecond: second === undefined ? undefined : second / 100,
      playedIsBest,
      playedIsSecond: before.lines[1]?.move === uci,
      legalMoves,
      isBook,
      unnamedBook,
      sacrifice: checkOffer && (!isBook || unnamedBook) ? offeredMaterial(move.before, move.after, move.to) : 0,
      alternativeCp: other && (color === 'w' ? 1 : -1) * scoreToCp(other),
      mateBefore,
      mateAfter,
      givesMate,
      afterCp: after.lines[0] && (color === 'w' ? 1 : -1) * scoreToCp(after.lines[0]),
      rating: ratings[color],
      isRecapture,
      // Only decides between great and best, so only the best move needs it.
      materialWon: playedIsBest && move.captured ? captureGain(move.after, move.to, move.captured) : 0,
      plainRetreat: playedIsBest && plainRetreat(move.before, move.after, move.from, move.to),
      moveNumber: Number(move.before.split(' ')[5]),
      beforeCp: best && (color === 'w' ? 1 : -1) * scoreToCp(best),
      prevOpponentLoss: prevLoss,
      plainLoss: Math.max(0, epBefore - epAfter),
    })

    const bestSan = best?.move ? uciLineToSan(move.before, [best.move])[0] : undefined
    const review: MoveReview = {
      ply: i + 1,
      san: move.san,
      uci,
      color,
      fenBefore: move.before,
      fenAfter: move.after,
      cls,
      epBefore,
      epAfter,
      accuracy: moveAccuracy(epBefore * 100, epAfter * 100),
      bestUci: best?.move || undefined,
      bestSan,
      bestPv: best?.pv,
      coach: '',
    }
    review.coach = noteFor(review, before, after, reviews[i - 1])
    reviews.push(review)
    prevLoss = Math.max(0, ratedBefore - ratedAfter)
  })

  const counts: ReviewSummary['counts'] = { white: {}, black: {} }
  for (const r of reviews) {
    const side = r.color === 'w' ? counts.white : counts.black
    side[r.cls] = (side[r.cls] ?? 0) + 1
  }
  const notable = new Set<MoveClass>(['brilliant', 'great', 'mistake', 'miss', 'blunder'])
  const keyMoments = reviews
    .filter((r) => notable.has(r.cls))
    .sort((a, b) => Math.abs(b.epBefore - b.epAfter) - Math.abs(a.epBefore - a.epAfter))
    .slice(0, 6)
    .map((r) => r.ply)
    .sort((a, b) => a - b)

  return {
    moves: reviews,
    notes: NOTES_VERSION,
    summary: {
      ...gameAccuracies(evals, reviews),
      counts,
      opening: identifyOpening(game.fens) ?? undefined,
      keyMoments,
    },
  }
}

/** How much deeper the second look at a doubtful move searches. */
export const RECHECK_EXTRA_DEPTH = 4

/**
 * Moves whose verdict a deeper search could change, as move indexes: a sacrifice
 * the engine doesn't rank first (shallow searches underrate sacrifices, so this is
 * where brilliant moves get lost), or a near-tie where the played move came second.
 */
export function movesToRecheck(evals: PositionEval[], moves: MoveReview[]): number[] {
  const out: number[] = []
  moves.forEach((r, i) => {
    if (r.cls === 'book' || r.cls === 'forced' || !r.bestUci || r.bestUci === r.uci) return
    const loss = r.epBefore - r.epAfter
    if (loss > T.inaccuracy) return
    const nearTie = loss <= T.excellent && evals[i]?.lines[1]?.move === r.uci
    if (nearTie || offeredMaterial(r.fenBefore, r.fenAfter, r.uci.slice(2, 4)) >= T.brilliantMinSacrifice) out.push(i)
  })
  return out
}

export interface ReviewProgress {
  done: number
  total: number
  /** Once every position has a score: how much of the deeper looks at some of them is done. */
  deeper?: { done: number; total: number }
}

/**
 * How far along a review is, 0 to 1. The deeper looks can take as long as everything before
 * them, so they're half of it; a review that needs none finishes from halfway.
 */
export function reviewFraction({ done, total, deeper }: ReviewProgress): number {
  return done / total / 2 + (deeper?.total ? deeper.done / deeper.total / 2 : 0)
}

/**
 * For each position, where it first came up in the game. A fresh search of a repeated
 * position gives another score (the 50-move counter has moved on), which would make a
 * harmless shuffle look like a slip: the first score holds for all of them.
 */
function firstSeen(fens: string[]): number[] {
  const seen = new Map<string, number>()
  return fens.map((fen, i) => {
    const key = fenKey(fen)
    if (!seen.has(key)) seen.set(key, i)
    return seen.get(key)!
  })
}

/** Evaluate every position of a game and build its review. */
export async function reviewGame(
  game: ParsedGame,
  s: EvalSettings,
  onProgress?: (p: ReviewProgress, partial: PositionEval[]) => void,
  signal?: AbortSignal,
): Promise<{ positions: PositionEval[]; moves: MoveReview[]; summary: ReviewSummary }> {
  await loadBook()
  s = { ...s, signal }
  const total = game.fens.length
  const positions: PositionEval[] = new Array(total)
  const first = firstSeen(game.fens)
  const last = total - 1
  // The engine sees one position at a time, so it can't tell that the game is drawn by repetition.
  const repetitionDraw = game.headers.Result === '1/2-1/2' && first.filter((f) => f === first[last]).length >= 3
  const score = (p: number, settings: EvalSettings, searches: Promise<PositionEval>[]): Promise<PositionEval> =>
    p === last && repetitionDraw
      ? Promise.resolve({ depth: 0, source: 'terminal', lines: [{ move: '', pv: [], cp: 0 }] })
      : (searches[first[p]] ??= evaluatePosition(game.fens[first[p]], settings))
  const searches: Promise<PositionEval>[] = []
  let done = 0
  const check = () => {
    if (signal?.aborted) throw new DOMException('Review cancelled', 'AbortError')
  }
  const finish = (i: number, pe: PositionEval) => {
    positions[i] = pe
    done++
    // Report the evaluated prefix so live views never see a gap.
    let prefix = 0
    while (prefix < total && positions[prefix]) prefix++
    onProgress?.({ done, total }, positions.slice(0, prefix))
  }

  // The positions are independent: a pool gets them all at once and schedules them.
  const evaluate = async (i: number) => {
    check()
    finish(i, await score(i, s, searches))
  }
  if ((s.concurrency ?? 1) > 1) await Promise.all(game.fens.map((_, i) => evaluate(i)))
  else for (let i = 0; i < total; i++) await evaluate(i)
  check()

  // A second, deeper look at the moves whose verdict depends on depth, so a sound
  // sacrifice isn't called "good" because the first search was too shallow for it.
  const shallow = buildReview(game, positions)
  const recheck = movesToRecheck(positions, shallow.moves)
  const looks: LookSearches = new Map()
  const extra = { done: 0, total: 0 }
  /** Count a search in the progress; `weight` is roughly how long it takes next to the others. */
  const count = (search: Promise<unknown>, weight: number) => {
    extra.total += weight
    search.then(
      () => {
        extra.done += weight
        onProgress?.({ done, total, deeper: { ...extra } }, positions)
      },
      () => {}, // Whoever waits for the search handles it.
    )
  }
  if (recheck.length === 0) {
    const looked = secondLook(game.fens, positions, shallow.moves, s, looks)
    looks.forEach((l) => count(l, 1))
    return { positions, ...shallow, moves: await looked }
  }
  const deeper = { ...s, depth: s.depth + RECHECK_EXTRA_DEPTH }
  const plies = [...new Set(recheck.flatMap((m) => [m, m + 1]))]
  const deepSearches: Promise<PositionEval>[] = []
  // Only these plies get the deeper score, not every repeat of them: the moves around a
  // repeat would then compare a deep score with a shallow one.
  const rechecked = plies.map((p) => score(p, deeper, deepSearches))
  rechecked.forEach((r) => count(r, 4))
  // These few long searches leave most engines idle: search for the notes meanwhile. Few labels
  // change, so nearly all of it is what the final notes ask for, and those are written below.
  secondLook(game.fens, [...positions], shallow.moves, s, looks).catch(() => {})
  looks.forEach((l) => count(l, 1))
  const scores = await Promise.all(rechecked)
  check()
  plies.forEach((p, k) => (positions[p] = scores[k]))
  const review = buildReview(game, positions)
  return { positions, ...review, moves: await secondLook(game.fens, positions, review.moves, s, looks) }
}

/** How much deeper the search that confirms a note goes. */
export const LOOK_EXTRA_DEPTH = 2

/** Second-look searches, by position, so two passes over a game share them. */
type LookSearches = Map<string, Promise<PositionEval>>

/**
 * Search again around the moves whose notes lean on the engine's lines, and rewrite those notes
 * to claim only what both searches show. Labels, accuracy and `positions` stay as they are.
 * Against depth 20, 95% of the claims held on 276 unseen notes, and 90% without this (2026-12-24).
 * It adds about 10-30% to a review.
 */
export async function secondLook(
  fens: string[],
  positions: PositionEval[],
  moves: MoveReview[],
  s: EvalSettings,
  searches: LookSearches = new Map(),
): Promise<MoveReview[]> {
  const deeper = { ...s, depth: s.depth + LOOK_EXTRA_DEPTH }
  const search = (fen: string) => {
    const key = fenKey(fen)
    if (!searches.has(key)) searches.set(key, evaluatePosition(fen, deeper))
    return searches.get(key)!
  }
  return Promise.all(
    moves.map(async (m, i) => {
      const [before, after, prev] = [positions[i], positions[i + 1], moves[i - 1]]
      if (!before || !after || !wantsLook(m, before, after, prev)) return m
      const [b, a] = await Promise.all([search(fens[i]), search(fens[i + 1])])
      if (s.signal?.aborted) throw new DOMException('Review cancelled', 'AbortError')
      const looked = { ...m, look: lookFrom(m, b, a) }
      return { ...looked, coach: noteFor(looked, before, after, prev) }
    }),
  )
}
