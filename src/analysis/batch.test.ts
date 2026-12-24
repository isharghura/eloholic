import { expect, it, vi } from 'vitest'

const stop = vi.fn()
const started: string[] = []
const release = new Map<string, () => void>()
vi.mock('../engine/pool', () => ({ getPool: () => ({ size: 1, flavor: 'lite-single', stop }) }))
vi.mock('../db/db', () => ({
  db: {
    games: { get: async (id: string) => ({ id, pgn: id }) },
    analyses: { get: async () => undefined, where: () => ({ anyOf: () => ({ primaryKeys: async () => [] }) }) },
  },
  saveReviews: async () => {},
}))
vi.mock('./reviewGame', () => ({
  parseGame: (pgn: string) => pgn,
  // Like the real one, a cancelled review only ends once its running searches do.
  reviewGame: (id: string, _s: unknown, _p: unknown, signal: AbortSignal) =>
    new Promise((resolve, reject) => {
      started.push(id)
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
