import { Chess } from 'chess.js'
import { create } from 'zustand'
import { db, type OpeningEvalRecord } from '../db/db'
import { getPool } from '../engine/pool'
import { useSettings } from '../settings'
import { evaluatePosition } from './reviewGame'
import { whiteWin } from './winChance'

interface OpeningCheckState {
  running: boolean
  done: number
  total: number
  error: string | null
  /** Evaluate the position at the end of each line ("e4 e5 Nf3") and save it. */
  run: (lines: string[]) => Promise<void>
  cancel: () => void
}

/** Results are saved in groups: each save redraws the report. */
const SAVE_EVERY = 25

let controller: AbortController | null = null

function fenAfter(line: string): string | null {
  const chess = new Chess()
  try {
    for (const san of line.split(' ')) chess.move(san)
    return chess.fen()
  } catch {
    return null
  }
}

/**
 * Engine check behind the opening report: one position per game, so hundreds of games
 * take about as long as reviewing a few. Everything runs on the device.
 */
export const useOpeningCheck = create<OpeningCheckState>((set, get) => ({
  running: false,
  done: 0,
  total: 0,
  error: null,
  async run(lines) {
    if (get().running || lines.length === 0) return
    const { signal } = (controller = new AbortController())
    set({ running: true, done: 0, total: lines.length, error: null })
    const engine = getPool()
    const depth = useSettings.getState().batchDepth
    const queue = [...lines]
    let unsaved: OpeningEvalRecord[] = []
    const save = async () => {
      const rows = unsaved
      unsaved = []
      if (rows.length) await db.openingEvals.bulkPut(rows)
    }
    const worker = async () => {
      while (queue.length && !signal.aborted) {
        const line = queue.shift()!
        const fen = fenAfter(line)
        if (fen) {
          const pe = await evaluatePosition(fen, { engine, depth, useCloud: false, useTablebase: false, signal })
          unsaved.push({ line, win: whiteWin(pe) })
          if (unsaved.length >= SAVE_EVERY) await save()
        }
        set({ done: get().done + 1 })
      }
    }
    try {
      await Promise.all(Array.from({ length: engine.size }, worker))
    } catch (e) {
      if (!signal.aborted) {
        set({ error: (e as Error).message })
        controller.abort()
      }
    } finally {
      await save()
      set({ running: false, done: 0, total: 0 })
    }
  },
  cancel() {
    controller?.abort()
  },
}))
