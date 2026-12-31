import { useEffect } from 'react'
import { create } from 'zustand'
import { useBatch } from '../analysis/batch'
import { db, type AnalysisRecord, type GameRecord } from '../db/db'
import { getPool } from '../engine/pool'
import { useImport } from '../import/importStore'
import { accountKey, useSettings } from '../settings'
import { generatePuzzles } from './generate'

interface FinderState {
  running: boolean
  /** Games reviewed and searched so far in this run, of `total`. */
  done: number
  total: number
  /** New puzzles saved in this run. */
  found: number
  /** Result of the last finished run, for the Puzzles page. */
  last: { found: number } | null
  /** Find puzzles in these games, reviewing any that haven't been reviewed yet. */
  run: (gameIds: string[]) => Promise<number>
}

/**
 * Finds puzzles in your games as fast as it can, and as early as it can:
 * games already reviewed are searched straight away, and each new game is
 * searched as soon as its (parallel) review is saved. Candidate checks jump the
 * engine pool's queue, so puzzles appear while later games are still reviewing.
 */
export const usePuzzleFinder = create<FinderState>((set, get) => ({
  running: false,
  done: 0,
  total: 0,
  found: 0,
  last: null,
  async run(gameIds) {
    if (get().running || gameIds.length === 0) return 0
    set({ running: true, done: 0, total: gameIds.length, found: 0 })
    const searcher = getPool().urgentView()
    const tasks: Promise<unknown>[] = []

    const search = (ids: string[]) =>
      (async () => {
        const games = (await db.games.bulkGet(ids)).filter((g): g is GameRecord => !!g)
        const analyses = new Map(
          (await db.analyses.bulkGet(ids)).filter((a): a is AnalysisRecord => !!a).map((a) => [a.gameId, a]),
        )
        await generatePuzzles(games, analyses, {
          engine: searcher,
          depth: useSettings.getState().batchDepth,
          onPuzzle: () => set({ found: get().found + 1 }),
        })
        set({ done: get().done + ids.length })
      })()

    try {
      const reviewed = new Set(await db.analyses.where('gameId').anyOf(gameIds).primaryKeys())
      const ready = gameIds.filter((id) => reviewed.has(id))
      const waiting = new Set(gameIds.filter((id) => !reviewed.has(id)))
      if (ready.length) tasks.push(search(ready))

      if (waiting.size) {
        const batch = useBatch.getState()
        let allReviewed!: () => void
        const reviewedAll = new Promise<void>((r) => (allReviewed = r))
        const unsubscribe = batch.onReviewed((id) => {
          if (!waiting.delete(id)) return
          tasks.push(search([id]))
          if (waiting.size === 0) allReviewed()
        })
        await batch.enqueue([...waiting])
        // Other pages may have queued more games; don't wait for those, only ours (or the queue
        // emptying, in case one of ours failed).
        await Promise.race([reviewedAll, batch.waitIdle()])
        unsubscribe()
      }
      await Promise.all(tasks)
    } finally {
      set({ running: false, last: { found: get().found } })
    }
    return get().found
  },
}))

/** Your newest games (as yourself, not friends), newest first. */
async function recentGameIds(limit: number): Promise<string[]> {
  const owners = new Set(useSettings.getState().accounts.map(accountKey))
  if (owners.size === 0) return []
  const ids: string[] = []
  await db.games
    .orderBy('date')
    .reverse()
    .until(() => ids.length >= limit)
    .each((g) => {
      if (g.userColor && owners.has(g.owner)) ids.push(g.id)
    })
  return ids
}

/** Phones review only your 5 newest games in the background, to spare the battery. */
const recentLimit = () => (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches ? 5 : 20)

/** Look for puzzles in your newest games now (20, or 5 on phones), reviewing any that need it first. */
export async function findRecentPuzzles() {
  return usePuzzleFinder.getState().run(await recentGameIds(recentLimit()))
}

/**
 * Keep puzzles coming without a button press: search your newest games as soon as a
 * first import brings some, after any import finishes, and whenever background reviews
 * (e.g. from Stats) go idle.
 */
export function useAutoPuzzles() {
  useEffect(() => {
    // "Refresh all" runs several imports in a row: wait for the last one.
    const busy = (s: ReturnType<typeof useImport.getState>) => !!s.running || !!s.queue
    // An import can finish while its first games are still being searched: look at the rest after.
    let again = false
    const unsubImport = useImport.subscribe((s, prev) => {
      const firstGames = !!s.running?.first && !!s.progress?.games && !prev.progress?.games
      const finished = busy(prev) && !busy(s) && !prev.running?.friend && (!s.error || (s.lastSync?.newGames ?? 0) > 0)
      if (!firstGames && !finished) return
      if (usePuzzleFinder.getState().running) again = true
      else findRecentPuzzles()
    })
    const unsubFinder = usePuzzleFinder.subscribe((s, prev) => {
      if (!again || !prev.running || s.running) return
      again = false
      findRecentPuzzles()
    })
    const unsubBatch = useBatch.subscribe((s, prev) => {
      if (prev.total > 0 && s.total === 0 && !usePuzzleFinder.getState().running) findRecentPuzzles()
    })
    return () => {
      unsubImport()
      unsubFinder()
      unsubBatch()
    }
  }, [])
}
