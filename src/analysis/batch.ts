import { create } from 'zustand'
import { db, saveReviews } from '../db/db'
import { isLite } from '../engine/engine'
import { getPool } from '../engine/pool'
import { useSettings } from '../settings'
import { redoDepth } from './fixStaleReview'
import { parseGame, reviewGame } from './reviewGame'

interface BatchState {
  queue: string[]
  /** Games being reviewed right now. */
  active: string[]
  done: number
  total: number
  error: string | null
  /**
   * Queue games for background review (skips games already reviewed). `full` reviews them as
   * deep as opening them would, redoing a quick review, so there's nothing left to wait for.
   */
  enqueue: (ids: string[], opts?: { full?: boolean }) => Promise<void>
  cancel: () => void
  /** Resolves when the queue is empty. */
  waitIdle: () => Promise<void>
  /** Call `fn` with each game id as soon as its review is saved. Returns an unsubscribe function. */
  onReviewed: (fn: (gameId: string) => void) => () => void
}

const GAMES_AT_ONCE = 3

let controller: AbortController | null = null
let running = false
let idleWaiters: (() => void)[] = []
const reviewedListeners = new Set<(gameId: string) => void>()

/** Queued games to review in full. */
const inFull = new Set<string>()

/** Background review of many games, at a lower depth unless asked for in full: for stats, puzzles and the next game. */
export const useBatch = create<BatchState>((set, get) => {
  async function review(id: string, signal: AbortSignal) {
    const game = await db.games.get(id)
    const saved = await db.analyses.get(id)
    const s = useSettings.getState()
    const depth = inFull.delete(id) ? (saved ? redoDepth(saved, s.analysisDepth) : s.analysisDepth) : saved ? null : s.batchDepth
    if (!game || depth === null) return
    // Single-threaded engines in parallel: far faster than one threaded engine at batch depths.
    const engine = getPool()
    const result = await reviewGame(
      parseGame(game.pgn),
      { engine, depth, concurrency: engine.size },
      undefined,
      signal,
    )
    await saveReviews([{ gameId: id, engine: engine.flavor, depth, createdAt: Date.now(), ...result }])
    reviewedListeners.forEach((fn) => fn(id))
  }

  /** Takes games off the queue until it's empty. A few run side by side, so the engines
   *  stay busy while one game waits for its last positions. */
  async function worker(signal: AbortSignal) {
    while (get().queue.length && !signal.aborted) {
      const [id, ...rest] = get().queue
      set({ queue: rest, active: [...get().active, id] })
      try {
        await review(id, signal)
      } catch (e) {
        if ((e as Error).name !== 'AbortError' && !signal.aborted) set({ error: (e as Error).message })
      }
      set({ done: get().done + 1, active: get().active.filter((x) => x !== id) })
    }
  }

  async function run() {
    if (running) return
    running = true
    controller = new AbortController()
    const signal = controller.signal
    // Loop in case games were queued just as the workers were finishing.
    while (get().queue.length && !signal.aborted) await Promise.all(Array.from({ length: GAMES_AT_ONCE }, () => worker(signal)))
    running = false
    if (get().queue.length === 0) {
      set({ done: 0, total: 0 })
      idleWaiters.forEach((r) => r())
      idleWaiters = []
    } else run() // Games queued since the last batch was cancelled.
  }

  return {
    queue: [],
    active: [],
    done: 0,
    total: 0,
    error: null,
    async enqueue(ids, opts) {
      const s = useSettings.getState()
      // The background engines are the lite ones: a full review by them would stand in for the
      // full engine's, so with that engine the next game still gets its quick review first.
      const full = !!opts?.full && isLite(s.engine)
      const existing = new Set(
        full
          ? (await db.analyses.bulkGet(ids)).flatMap((a) => (a && redoDepth(a, s.analysisDepth) === null ? [a.gameId] : []))
          : await db.analyses.where('gameId').anyOf(ids).primaryKeys(),
      )
      if (full) ids.filter((id) => !existing.has(id) && !get().active.includes(id)).forEach((id) => inFull.add(id))
      const fresh = ids.filter((id) => !existing.has(id) && !get().queue.includes(id) && !get().active.includes(id))
      if (fresh.length === 0) return
      set({ queue: [...get().queue, ...fresh], total: get().total + fresh.length, error: null })
      run()
    },
    cancel() {
      // The pool drops the searches still waiting. The few running are left to finish: they are
      // short, and stopping the pool would cut short a review the user has open, too.
      controller?.abort()
      inFull.clear()
      set({ queue: [], done: 0, total: 0 })
    },
    onReviewed(fn) {
      reviewedListeners.add(fn)
      return () => reviewedListeners.delete(fn)
    },
    waitIdle() {
      if (get().active.length === 0 && get().queue.length === 0) return Promise.resolve()
      return new Promise((r) => idleWaiters.push(r))
    },
  }
})
