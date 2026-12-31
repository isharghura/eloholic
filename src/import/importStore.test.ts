import { beforeEach, expect, it, vi } from 'vitest'
import type { ImportProgress } from './types'

interface Opts {
  signal: AbortSignal
  onProgress: (p: ImportProgress) => void
}
/** The import under way, for a test to move along. */
let current: Opts & { finish: () => void; fail: (e: Error) => void }
const fakeImport = (_username: string, opts: Opts) =>
  new Promise<number>((resolve, reject) => {
    current = { ...opts, finish: () => resolve(50), fail: reject }
    opts.signal.addEventListener('abort', () => reject(new DOMException('', 'AbortError')))
  })
vi.mock('./lichess', () => ({ importLichess: fakeImport }))
vi.mock('./chesscom', () => ({ importChesscom: fakeImport }))
vi.mock('../lib/analytics', () => ({ track: () => {} }))
vi.mock('../db/db', () => ({ db: { games: { where: () => ({ equals: () => ({ count: async () => 0 }) }) } } }))

const { useImport } = await import('./importStore')
const { useSettings } = await import('../settings')

const ANNA = { platform: 'lichess', username: 'Anna' } as const
const saved = () => useSettings.getState().accounts.map((a) => a.username)
const start = async (opts?: { friend?: boolean }) => {
  const result = useImport.getState().start(ANNA, opts)
  await vi.waitFor(() => expect(current).toBeDefined())
  return { result }
}

beforeEach(() => {
  current = undefined as unknown as typeof current
  useSettings.setState({ accounts: [], friends: [] })
})

it('saves a new account with its first games, not at the end', async () => {
  const { result } = await start()
  current.onProgress({ phase: '', games: 0 })
  expect(saved()).toEqual([])
  current.onProgress({ phase: '', games: 50 })
  expect(saved()).toEqual(['anna'])
  expect(useImport.getState().running?.first).toBe(true)
  current.finish()
  await result
  expect(saved()).toEqual(['anna'])
})

it('keeps the account when a first import breaks off part-way', async () => {
  const { result } = await start()
  current.onProgress({ phase: '', games: 50 })
  current.fail(new TypeError('Failed to fetch'))
  expect(await result).toBeNull()
  expect(saved()).toEqual(['anna'])
})

it("doesn't save an account that was never found", async () => {
  const { result } = await start()
  current.fail(new Error('Player not found on lichess'))
  await result
  expect(saved()).toEqual([])
})

it('drops the account when you cancel its first import, but not a later refresh', async () => {
  const first = await start()
  current.onProgress({ phase: '', games: 50 })
  useImport.getState().cancel()
  await first.result
  expect(saved()).toEqual([])

  useSettings.getState().addAccount(ANNA)
  current = undefined as unknown as typeof current
  const refresh = await start()
  expect(useImport.getState().running?.first).toBe(false)
  current.onProgress({ phase: '', games: 50 })
  useImport.getState().cancel()
  await refresh.result
  expect(saved()).toEqual(['anna'])
})

it("never saves a friend's account as yours", async () => {
  const { result } = await start({ friend: true })
  current.onProgress({ phase: '', games: 50 })
  expect(saved()).toEqual([])
  current.finish()
  await result
  expect(saved()).toEqual([])
})
