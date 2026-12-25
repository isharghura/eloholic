import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flagFile } from './profiles'

describe('flagFile', () => {
  it('maps ISO codes and the home nations', () => {
    expect(flagFile('chesscom', 'US')).toBe('US')
    expect(flagFile('chesscom', 'XE')).toBe('GB-ENG')
    expect(flagFile('lichess', 'GB-SCT')).toBe('GB-SCT')
    expect(flagFile('lichess', 'de')).toBe('DE')
  })
  it('gives no flag for codes without one', () => {
    expect(flagFile('chesscom', 'XX')).toBeUndefined()
    expect(flagFile('lichess', '_rainbow')).toBeUndefined()
    expect(flagFile('lichess', 'ES-EU')).toBeUndefined()
    expect(flagFile('chesscom', undefined)).toBeUndefined()
  })
})

describe('playerProfile', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
    store.clear()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

  it('asks chess.com for three players at a time, and each only once', async () => {
    let open = 0
    let most = 0
    const fetch = vi.fn(async () => {
      most = Math.max(most, ++open)
      await new Promise((r) => setTimeout(r, 10))
      open--
      return json({ avatar: 'a.png', country: 'https://api.chess.com/pub/country/CA' })
    })
    vi.stubGlobal('fetch', fetch)
    const { playerProfile, savedProfile } = await import('./profiles')
    const all = Promise.all([...Array.from({ length: 10 }, (_, i) => playerProfile('chesscom', `p${i}`)), playerProfile('chesscom', 'P0')])
    await vi.runAllTimersAsync()
    expect((await all)[0]).toEqual({ avatar: 'a.png', flag: 'CA', country: 'Canada' })
    expect(fetch).toHaveBeenCalledTimes(10)
    expect(most).toBe(3)
    expect(savedProfile('chesscom', 'P9')?.flag).toBe('CA')
  })

  it('waits and asks again when chess.com refuses', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(json({}, 429)).mockImplementation(async () => json({ avatar: 'a.png' }))
    vi.stubGlobal('fetch', fetch)
    const { playerProfile } = await import('./profiles')
    const p = playerProfile('chesscom', 'alice')
    await vi.advanceTimersByTimeAsync(1900)
    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(200)
    expect((await p).avatar).toBe('a.png')
  })

  it('asks lichess for everyone in one request', async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => json([{ id: 'bob', profile: { flag: 'DE' } }]))
    vi.stubGlobal('fetch', fetch)
    const { playerProfile, savedProfile } = await import('./profiles')
    const both = Promise.all([playerProfile('lichess', 'Bob'), playerProfile('lichess', 'Gone')])
    await vi.runAllTimersAsync()
    const [bob, gone] = await both
    expect(bob.flag).toBe('DE')
    expect(gone).toEqual({})
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0][1].body).toBe('Bob,Gone')
    expect(savedProfile('lichess', 'gone')).toEqual({})
  })

  it('keeps nothing after a failed lookup', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')))
    const { playerProfile, savedProfile } = await import('./profiles')
    const both = Promise.all([playerProfile('chesscom', 'alice'), playerProfile('lichess', 'bob')])
    await vi.runAllTimersAsync()
    expect(await both).toEqual([{}, {}])
    expect(savedProfile('chesscom', 'alice')).toBeUndefined()
    expect(savedProfile('lichess', 'bob')).toBeUndefined()
  })
})
