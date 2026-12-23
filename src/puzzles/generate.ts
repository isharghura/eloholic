import { Chess } from 'chess.js'
import type { MoveClass } from '../analysis/types'
import { evaluatePosition } from '../analysis/reviewGame'
import { winPercent } from '../analysis/winChance'
import { db, type AnalysisRecord, type GameRecord, type PuzzleRecord } from '../db/db'
import type { Searcher } from '../engine/pool'
import type { PositionEval } from '../engine/types'
import { parseUci, playUci } from '../lib/chess'

const TACTIC_CLASSES = new Set<MoveClass>(['mistake', 'miss', 'blunder'])
const DRILL_CLASSES = new Set<MoveClass>(['inaccuracy', 'mistake', 'miss', 'blunder'])

/** Mover's expected points (0–1) for line `i` of a position eval. */
function ep(pe: PositionEval, color: 'w' | 'b', i = 0): number | undefined {
  const l = pe.lines[i]
  if (!l) return undefined
  const w = winPercent({ cp: l.cp, mate: l.mate }) / 100
  return color === 'w' ? w : 1 - w
}

/** Moves within `slack` expected points of the best, besides the best itself. */
export function alternatives(pe: PositionEval, color: 'w' | 'b', slack = 0.03): string[] {
  const best = ep(pe, color)
  if (best === undefined) return []
  return pe.lines.slice(1).filter((_, i) => (ep(pe, color, i + 1) ?? 0) >= best - slack).map((l) => l.move)
}

export interface GenerateOptions {
  engine: Searcher
  depth: number
  onProgress?: (done: number, total: number) => void
  /** Called as each puzzle is saved, so training can start before the rest are checked. */
  onPuzzle?: (p: PuzzleRecord) => void
  signal?: AbortSignal
}

/**
 * Turn mistakes in reviewed games into puzzles. Tactics are extended along the
 * engine line for as long as each of the solver's moves is clearly the only good
 * one (checked with a fresh MultiPV search), like lichess's puzzle generator.
 */
export async function generatePuzzles(
  games: GameRecord[],
  analyses: Map<string, AnalysisRecord>,
  opts: GenerateOptions,
): Promise<number> {
  const existing = new Set(await db.puzzles.where('source').equals('mine').primaryKeys())
  const candidates: { game: GameRecord; analysis: AnalysisRecord; ply: number }[] = []
  for (const game of games) {
    const analysis = analyses.get(game.id)
    if (!analysis || !game.userColor) continue
    const me = game.userColor === 'white' ? 'w' : 'b'
    for (const m of analysis.moves) {
      if (m.color !== me || !m.bestUci || existing.has(`mine:${game.id}:${m.ply}`)) continue
      const loss = m.epBefore - m.epAfter
      const tactic = TACTIC_CLASSES.has(m.cls) && loss >= 0.15
      const drill = m.ply <= 24 && DRILL_CLASSES.has(m.cls) && loss >= 0.05
      if (tactic || drill) candidates.push({ game, analysis, ply: m.ply })
    }
  }

  // Candidates are independent, so check them all at once; with an engine pool
  // they run in parallel, and each puzzle is saved as soon as it's ready.
  let created = 0
  let finished = 0
  opts.onProgress?.(0, candidates.length)
  await Promise.all(
    candidates.map(async (c) => {
      if (opts.signal?.aborted) return
      try {
        const puzzle = await buildPuzzle(c.game, c.analysis, c.ply, opts)
        if (puzzle && !opts.signal?.aborted) {
          await db.puzzles.put(puzzle)
          created++
          opts.onPuzzle?.(puzzle)
        }
      } catch (e) {
        // Usually a search cancelled mid-way: skip this candidate.
        if (!opts.signal?.aborted) console.warn('Puzzle candidate skipped:', (e as Error).message)
      }
      opts.onProgress?.(++finished, candidates.length)
    }),
  )
  return created
}

async function buildPuzzle(game: GameRecord, analysis: AnalysisRecord, ply: number, opts: GenerateOptions): Promise<PuzzleRecord | null> {
  const m = analysis.moves[ply - 1]
  const pos = analysis.positions[ply - 1]
  const color = m.color
  const best = ep(pos, color) ?? 0
  const second = ep(pos, color, 1)
  const tactic = TACTIC_CLASSES.has(m.cls) && m.epBefore - m.epAfter >= 0.15
  const unique = second === undefined || best - second >= 0.08 || pos.lines[0]?.mate !== undefined
  if (tactic && !unique) return null

  const solution = [m.bestUci!]
  if (tactic) await extendSolution(m.fenBefore, solution, m.bestPv ?? [], color, opts)

  const prev = analysis.moves[ply - 2]
  const mate = pos.lines[0]?.mate
  const themes = [tactic ? 'tactic' : 'opening']
  if (mate !== undefined && (color === 'w' ? mate > 0 : mate < 0)) themes.push(`mateIn${Math.abs(mate)}`)
  if (m.cls === 'miss') themes.push('punish')
  return {
    id: `mine:${game.id}:${ply}`,
    source: 'mine',
    kind: tactic ? 'tactic' : 'drill',
    gameId: game.id,
    prevFen: prev?.fenBefore,
    lastMove: prev?.uci,
    fen: m.fenBefore,
    solution,
    accept: alternatives(pos, color),
    playedSan: m.san,
    themes,
    opening: game.opening,
    due: Date.now(),
    streak: 0,
    createdAt: game.date,
  }
}

async function extendSolution(fen: string, solution: string[], pv: string[], color: 'w' | 'b', opts: GenerateOptions) {
  let current = playUci(fen, solution[0])?.chess
  for (let k = 1; k + 1 < pv.length && solution.length < 7; k += 2) {
    if (!current || current.isGameOver()) return
    // Opponent's reply from the engine line.
    const reply = pv[k]
    try {
      current.move(parseUci(reply))
    } catch {
      return
    }
    if (current.isGameOver()) return
    const fenNow = current.fen()
    const pe = await evaluatePosition(fenNow, { engine: opts.engine, depth: opts.depth + 2, useCloud: false, useTablebase: false, multiPv: 2 })
    const top = pe.lines[0]
    if (!top?.move) return
    const b = ep(pe, color) ?? 0
    const s = ep(pe, color, 1)
    const forcedMate = top.mate !== undefined && (color === 'w' ? top.mate > 0 : top.mate < 0)
    // Stop once the solver's move is no longer clearly the only one.
    if (!(forcedMate || s === undefined || b - s >= 0.15)) return
    // Stop once the position is simply won and the line is just conversion.
    if (!forcedMate && s !== undefined && s > 0.9) return
    solution.push(reply, top.move)
    try {
      current.move(parseUci(top.move))
    } catch {
      solution.splice(-2)
      return
    }
    if (current.isCheckmate()) return
  }
}

/** Is `uci` a correct answer at this step? Any mating move also counts. */
export function isCorrect(fen: string, uci: string, expected: string, accept: string[] = []): boolean {
  if (uci === expected || accept.includes(uci)) return true
  const c = new Chess(fen)
  try {
    c.move(parseUci(uci))
    return c.isCheckmate()
  } catch {
    return false
  }
}
