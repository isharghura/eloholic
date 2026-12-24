import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadPage } from './loadPage'

const gone = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module'))
const fine = () => Promise.resolve('page')
/** Still loading? */
const waits = async (p: Promise<unknown>) => (await Promise.race([p, new Promise((r) => setTimeout(r, 5, 'waiting'))])) === 'waiting'

describe('loadPage', () => {
  const reload = vi.fn()
  const kept = new Map<string, string>()
  const storage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  }

  beforeEach(() => {
    reload.mockClear()
    kept.clear()
    vi.stubGlobal('location', { reload })
    vi.stubGlobal('navigator', { onLine: true })
    vi.stubGlobal('sessionStorage', storage)
    return () => vi.unstubAllGlobals()
  })

  it('reloads once when the code of a page is gone, then gives up', async () => {
    expect(await waits(loadPage(gone))).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)
    await expect(loadPage(gone)).rejects.toThrow('Failed to fetch')
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('reloads for the next update too, once a page has loaded', async () => {
    void loadPage(gone)
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    expect(await loadPage(fine)).toBe('page')
    void loadPage(gone)
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(2))
  })

  it("doesn't reload offline, or over and over when storage is blocked", async () => {
    vi.stubGlobal('navigator', { onLine: false })
    await expect(loadPage(gone)).rejects.toThrow('Failed to fetch')
    vi.stubGlobal('navigator', { onLine: true })
    const blocked = () => {
      throw new Error('blocked')
    }
    vi.stubGlobal('sessionStorage', { getItem: blocked, setItem: blocked, removeItem: blocked })
    await expect(loadPage(gone)).rejects.toThrow('Failed to fetch')
    expect(await loadPage(fine)).toBe('page')
    expect(reload).not.toHaveBeenCalled()
  })
})
