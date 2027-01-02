import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const MINUTE = 60_000
const home = (script: string) => `<script>theme()</script>\n<script type="module" crossorigin src="/assets/${script}"></script>`

describe('updates of an open tab', () => {
  const reload = vi.fn()
  const fetched = vi.fn()
  let kept: Map<string, string>
  /** What the site serves, and what this tab runs. */
  let site: string
  let tab: string

  /** The module as a freshly loaded page has it. */
  const open = () => {
    vi.resetModules()
    return import('./update')
  }

  beforeEach(() => {
    vi.useFakeTimers()
    reload.mockClear()
    fetched.mockClear()
    kept = new Map()
    site = tab = 'index-one.js'
    vi.stubGlobal('location', { reload })
    vi.stubGlobal('navigator', { onLine: true })
    vi.stubGlobal('document', { querySelector: () => ({ getAttribute: () => `/assets/${tab}` }) })
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) })
    vi.stubGlobal('fetch', (...args: unknown[]) => {
      fetched(...args)
      return Promise.resolve(new Response(home(site)))
    })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('stays put while the site has the same version', async () => {
    const { lookForUpdate, moveToUpdate } = await open()
    vi.advanceTimersByTime(60 * MINUTE)
    await lookForUpdate()
    expect(fetched).toHaveBeenCalledTimes(1)
    expect(moveToUpdate(true)).toBeNull()
    expect(reload).not.toHaveBeenCalled()
  })

  it('reloads for a new version, at a good time only, and once', async () => {
    const { lookForUpdate, moveToUpdate } = await open()
    vi.advanceTimersByTime(60 * MINUTE)
    site = 'index-two.js'
    await lookForUpdate()
    expect(moveToUpdate(false)).toBeNull()
    expect(reload).not.toHaveBeenCalled()
    const going = moveToUpdate(true)
    expect(going).toBeInstanceOf(Promise)
    // Drawn again while the reload is on its way.
    expect(moveToUpdate(false)).toBe(going)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('gives an update seen right away a minute to settle', async () => {
    const { lookForUpdate, moveToUpdate } = await open()
    vi.advanceTimersByTime(5 * MINUTE)
    site = 'index-two.js'
    await lookForUpdate()
    expect(moveToUpdate(true)).toBeNull()
    vi.advanceTimersByTime(MINUTE)
    expect(moveToUpdate(true)).not.toBeNull()
  })

  it('asks at most once a minute', async () => {
    const { lookForUpdate } = await open()
    await lookForUpdate()
    expect(fetched).not.toHaveBeenCalled()
    vi.advanceTimersByTime(MINUTE)
    await lookForUpdate()
    await lookForUpdate()
    expect(fetched).toHaveBeenCalledTimes(1)
  })

  it("doesn't reload again for a version the reload didn't bring, but does for the next one", async () => {
    const before = await open()
    vi.advanceTimersByTime(60 * MINUTE)
    site = 'index-two.js'
    await before.lookForUpdate()
    void before.moveToUpdate(true)
    // The saved copy of the old version opened.
    const after = await open()
    vi.advanceTimersByTime(60 * MINUTE)
    await after.lookForUpdate()
    expect(after.moveToUpdate(true)).toBeNull()
    site = 'index-three.js'
    vi.advanceTimersByTime(60 * MINUTE)
    await after.lookForUpdate()
    expect(after.moveToUpdate(true)).not.toBeNull()
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it('stays put offline, when the site is down, and when storage is blocked', async () => {
    const { lookForUpdate, moveToUpdate } = await open()
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))
    vi.advanceTimersByTime(60 * MINUTE)
    await lookForUpdate()
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(home('index-two.js'), { status: 503 })))
    vi.advanceTimersByTime(60 * MINUTE)
    await lookForUpdate()
    expect(moveToUpdate(true)).toBeNull()
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(home('index-two.js'))))
    vi.advanceTimersByTime(60 * MINUTE)
    await lookForUpdate()
    vi.stubGlobal('navigator', { onLine: false })
    expect(moveToUpdate(true)).toBeNull()
    vi.stubGlobal('navigator', { onLine: true })
    vi.stubGlobal('sessionStorage', {
      setItem: () => {
        throw new Error('blocked')
      },
    })
    expect(moveToUpdate(true)).toBeNull()
    expect(reload).not.toHaveBeenCalled()
  })
})
