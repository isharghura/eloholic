import { expect, it, vi } from 'vitest'

vi.mock('react', async (original) => ({ ...(await original<object>()), useEffect: (f: () => void) => void f() }))
vi.mock('../engine/pool', () => ({ getPool: () => ({}) }))
vi.mock('../import/lichess', () => ({ importLichess: async () => 0 }))
vi.mock('../import/chesscom', () => ({ importChesscom: async () => 0 }))
vi.mock('../db/db', () => {
  const none = { reverse: () => none, until: () => none, each: async () => {} }
  return { db: { games: { orderBy: () => none } } }
})

it('looks for puzzles with the first games of a first import, and again once it finishes', async () => {
  const { useAutoPuzzles, usePuzzleFinder } = await import('./find')
  const { useImport } = await import('../import/importStore')
  const run = vi.fn(async () => 0)
  usePuzzleFinder.setState({ run })
  useAutoPuzzles()
  const running = { platform: 'chesscom', username: 'anna', friend: false, first: true } as const

  useImport.setState({ running, progress: { phase: '', games: 0 } })
  useImport.setState({ progress: { phase: '', games: 3 } })
  await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1))
  usePuzzleFinder.setState({ running: true })
  useImport.setState({ progress: { phase: '', games: 40 } })

  // It ends while those first games are still being searched: the rest wait their turn.
  useImport.setState({ running: null, progress: null })
  await Promise.resolve()
  expect(run).toHaveBeenCalledTimes(1)
  usePuzzleFinder.setState({ running: false })
  await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2))
})

it('leaves a refresh until it has finished', async () => {
  const { usePuzzleFinder } = await import('./find')
  const { useImport } = await import('../import/importStore')
  const run = vi.fn(async () => 0)
  usePuzzleFinder.setState({ run, running: false })
  const running = { platform: 'chesscom', username: 'anna', friend: false, first: false } as const
  useImport.setState({ running, progress: { phase: '', games: 0 } })
  useImport.setState({ progress: { phase: '', games: 3 } })
  await new Promise((r) => setTimeout(r))
  expect(run).not.toHaveBeenCalled()
  useImport.setState({ running: null, progress: null })
  await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1))
})
