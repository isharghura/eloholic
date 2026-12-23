import { Chess } from 'chess.js'
import type { GameRecord, OpeningEvalRecord } from '../db/db'
import { fenKey, moveToUci, uciLineToSan } from '../lib/chess'
import { isBookPosition } from '../openings/book'
import { openingFamily } from './compute'
import { openingMoves, toPawns } from './openingReport'

/**
 * Opening slips you repeat: positions you keep reaching where you keep playing a move
 * that loses ground. One bad move is an accident; the same one three times is a habit,
 * and the cheapest thing in chess to fix.
 */
export interface OpeningSlip {
  /** Moves to the position (SAN), and the position itself. */
  line: string[]
  fen: string
  color: 'white' | 'black'
  opening: string
  /** The move you keep playing, how often, and how often you've been there. */
  san: string
  times: number
  reached: number
  bestUci: string
  bestSan: string
  /** What the move costs, in expected points (0–1) and in pawns. */
  loss: number
  pawns: number
  /** The newest game where you played it, and the move's ply there. */
  gameId: string
  ply: number
}

/** The same move this often in one position is a habit. */
export const MIN_TIMES = 3
/** Habits are judged move by move, so they get a deeper search than the report's averages. */
export const SLIP_DEPTH = 16
const MIN_LOSS = 0.06
/** Named openings are often played on purpose (gambits), so they have to cost more to count. */
const MIN_LOSS_BOOK = 0.1
/** Haven't played it the last few times there: you've already fixed it. */
const RECENT = 3

interface Habit {
  line: string[]
  fen: string
  color: 'white' | 'black'
  san: string
  book: boolean
  /** Newest first, each game once. */
  reached: GameRecord[]
  played: GameRecord[]
}

function habits(games: GameRecord[], color: 'white' | 'black'): Habit[] {
  // By position and move, so different move orders count together.
  const found = new Map<string, Habit>()
  const chess = new Chess()
  const line: string[] = []
  const walk = (list: GameRecord[]) => {
    const next = new Map<string, GameRecord[]>()
    for (const g of list) {
      const san = openingMoves(g)[line.length]
      if (!san) continue
      const same = next.get(san)
      if (same) same.push(g)
      else next.set(san, [g])
    }
    const mine = (line.length % 2 === 0) === (color === 'white')
    const fen = chess.fen()
    for (const [san, played] of next) {
      if (played.length < MIN_TIMES) continue
      try {
        chess.move(san)
      } catch {
        continue
      }
      if (mine) {
        const key = `${fenKey(fen)}|${san}`
        const h = found.get(key)
        if (h) {
          h.reached.push(...list)
          h.played.push(...played)
        } else found.set(key, { line: [...line], fen, color, san, book: isBookPosition(chess.fen()), reached: [...list], played: [...played] })
      }
      line.push(san)
      walk(played)
      line.pop()
      chess.undo()
    }
  }
  walk(games)
  const newest = (list: GameRecord[]) => [...new Set(list)].sort((a, b) => b.date - a.date)
  return [...found.values()].filter((h) => {
    h.reached = newest(h.reached)
    h.played = newest(h.played)
    const recent = new Set(h.reached.slice(0, RECENT))
    return h.played.some((g) => recent.has(g))
  })
}

/** Your repeated slips, costliest first, and the lines still to evaluate. The opening book should be loaded. */
export function openingSlips(games: GameRecord[], evals: Map<string, OpeningEvalRecord>): { slips: OpeningSlip[]; missing: string[] } {
  const usable = games.filter((g) => g.userColor && !g.pgn.includes('[SetUp "1"]'))
  const missing = new Set<string>()
  const slips: OpeningSlip[] = []
  const get = (line: string) => {
    const e = evals.get(line)
    if (e && (e.depth ?? 0) >= SLIP_DEPTH) return e
    missing.add(line)
    return undefined
  }
  for (const color of ['white', 'black'] as const) {
    for (const h of habits(usable.filter((g) => g.userColor === color), color)) {
      // The first move is a matter of taste.
      if (h.line.length < 2) continue
      const before = get(h.line.join(' '))
      const after = get([...h.line, h.san].join(' '))
      if (!before?.best || !after) continue
      const chance = (e: OpeningEvalRecord) => (color === 'white' ? e.win : 100 - e.win) / 100
      const loss = chance(before) - chance(after)
      const bestSan = uciLineToSan(h.fen, [before.best])[0]
      if (loss < (h.book ? MIN_LOSS_BOOK : MIN_LOSS) || !bestSan || moveToUci(new Chess(h.fen).move(h.san)) === before.best) continue
      slips.push({
        line: h.line,
        fen: h.fen,
        color,
        opening: openingFamily(h.played[0].opening),
        san: h.san,
        times: h.played.length,
        reached: h.reached.length,
        bestUci: before.best,
        bestSan,
        loss,
        pawns: toPawns(chance(before)) - toPawns(chance(after)),
        gameId: h.played[0].id,
        ply: h.line.length + 1,
      })
    }
  }
  slips.sort((a, b) => b.loss * b.times - a.loss * a.times)
  return { slips, missing: [...missing] }
}

/** "1. e4 c6 2. d4" */
export const numbered = (line: string[]) => line.map((san, i) => (i % 2 ? san : `${i / 2 + 1}. ${san}`)).join(' ')
/** "4… Nf6" */
export const moveLabel = (ply: number, san: string) => `${Math.ceil(ply / 2)}${ply % 2 ? '.' : '…'} ${san}`
