import { expect, it, vi } from 'vitest'

const stop = vi.fn()
const started: string[] = []
const release = new Map<string, () => void>()
const depths = new Map<string, number>()
/** Reviews already saved: the depth each was made at. */
const saved = new Map<string, number>()
const savedReview = (id: string) => (saved.has(id) ? { gameId: id, engine: 'lite-single', depth: saved.get(id), positions: [] } : undefined)
vi.mock('../engine/pool', () => ({ getPool: () => ({ size: 1, flavor: 'lite-single', stop }) }))
vi.mock('../db/db', () => ({
  db: {
    games: { get: async (id: string) => ({ id, pgn: id }) },
    analyses: {
      get: async (id: string) => savedReview(id),
      bulkGet: async (ids: string[]) => ids.map(savedReview),
      where: () => ({ anyOf: (ids: string[]) => ({ primaryKeys: async () => ids.filter((id) => saved.has(id)) }) }),
    },
  },
  saveReviews: async () => {},
}))
vi.mock('./reviewGame', () => ({
  parseGame: (pgn: string) => pgn,
  // Like the real one, a cancelled review only ends once its running searches do.
  reviewGame: (id: string, s: { depth: number }, _p: unknown, signal: AbortSignal) =>
    new Promise((resolve, reject) => {
      started.push(id)
      depths.set(id, s.depth)
      release.set(id, () => (signal.aborted ? reject(new DOMException('', 'AbortError')) : resolve({})))
    }),
}))

it('cancelling leaves other searches alone, and games queued right after still get reviewed', async () => {
  const { useBatch } = await import('./batch')
  await useBatch.getState().enqueue(['a'])
  await vi.waitFor(() => expect(started).toEqual(['a']))
  useBatch.getState().cancel()
  // The pool is shared with the review the user has open.
  expect(stop).not.toHaveBeenCalled()
  await useBatch.getState().enqueue(['b'])
  release.get('a')!()
  await vi.waitFor(() => expect(started).toEqual(['a', 'b']))
  release.get('b')!()
  await useBatch.getState().waitIdle()
  expect(useBatch.getState()).toMatchObject({ queue: [], active: [], done: 0, total: 0, error: null })
})

it('reviews a game in full when asked, redoing a quick review but not a full one', async () => {
  const { useBatch } = await import('./batch')
  const { useSettings } = await import('../settings')
  const { analysisDepth, batchDepth } = useSettings.getState()
  expect(batchDepth).toBeLessThan(analysisDepth)
  const run = async (id: string, full: boolean) => {
    const before = started.length
    await useBatch.getState().enqueue([id], { full })
    if (useBatch.getState().total) await vi.waitFor(() => expect(started).toHaveLength(before + 1))
    release.get(id)?.()
    await useBatch.getState().waitIdle()
    return started.length > before ? depths.get(id) : null
  }
  saved.set('quick', batchDepth).set('full', analysisDepth)
  expect(await run('new', false)).toBe(batchDepth)
  expect(await run('new-full', true)).toBe(analysisDepth)
  expect(await run('quick', false)).toBeNull()
  expect(await run('quick', true)).toBe(analysisDepth)
  expect(await run('full', true)).toBeNull()

  // The full engine's review isn't replaced by one from the lite engines in the background.
  useSettings.setState({ engine: 'full' })
  expect(await run('new-with-full-engine', true)).toBe(batchDepth)
  expect(await run('quick', true)).toBeNull()
})
