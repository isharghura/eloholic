import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'

const source = readFileSync('public/sw.js', 'utf8')
const sha = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 8)
const page = (script: string) => new Response(`<script src="${script}"></script>`, { headers: { 'content-type': 'text/html' } })

/** The browser's Cache Storage, in memory. */
function storage() {
  const all = new Map<string, Map<string, Response>>()
  const open = async (key: string) => {
    if (!all.has(key)) all.set(key, new Map())
    const kept = all.get(key)!
    return {
      match: async (name: string) => kept.get(name)?.clone(),
      put: async (name: string, res: Response) => void kept.set(name, new Response(await res.arrayBuffer(), res)),
      delete: async (name: string) => kept.delete(name),
      keys: async () => [...kept.keys()].map((name) => ({ url: `https://app.test${name}` })),
    }
  }
  return {
    open,
    keys: async () => [...all.keys()],
    delete: async (key: string) => all.delete(key),
    match: async (name: string, opts?: { cacheName: string }) => {
      for (const [key, kept] of all) if (!opts || opts.cacheName === key) if (kept.has(name)) return kept.get(name)!.clone()
    },
  }
}

type Site = Record<string, () => Response>

/** A version of the site: a script with its own name, and a sound that keeps its name. */
function release(n: number, sound = 'knock') {
  const script = `/assets/index-${n}.js`
  const site: Site = { '/': () => page(script), [script]: () => new Response(`version ${n}`), '/sounds/move.mp3': () => new Response(sound), '/assets/large.wasm': () => new Response('large') }
  return { site, build: { version: `v${n}`, home: `/?${n}`, files: [script, `/sounds/move.mp3?${sha(sound)}`], later: ['/assets/large.wasm'] } }
}

/** public/sw.js, as the build fills it in for a version, on a site that sends the home page for files it doesn't have. */
function worker({ build, site }: ReturnType<typeof release>, caches = storage()) {
  const on: Record<string, (e: unknown) => void> = {}
  const asked: string[] = []
  const net = { site: site as Site | null }
  const fetch = async (what: string | { url: string }) => {
    const { pathname } = new URL(typeof what === 'string' ? what : what.url, 'https://app.test')
    if (!net.site) throw new TypeError('Failed to fetch')
    asked.push(pathname)
    return (net.site[pathname] ?? net.site['/'])()
  }
  const self = { addEventListener: (type: string, f: (e: unknown) => void) => (on[type] = f), skipWaiting() {}, clients: { claim: async () => {} }, navigator: {} }
  const code = source.replace(/^const BUILD = .*$/m, `const BUILD = ${JSON.stringify(build)}`)
  new Function('self', 'caches', 'fetch', 'location', code)(self, caches, fetch, { origin: 'https://app.test' })

  const send = async (type: string, more = {}) => {
    const waits: Promise<unknown>[] = []
    let answer: Promise<Response> | undefined
    on[type]({ ...more, waitUntil: (p: Promise<unknown>) => waits.push(p), respondWith: (p: Promise<Response>) => (answer = p) })
    const text = await (await answer)?.text()
    await Promise.all(waits)
    return text
  }
  const get = (path: string, mode = 'no-cors') => send('fetch', { request: { method: 'GET', url: `https://app.test${path}`, mode } })
  return { caches, asked, net, get, install: () => send('install'), open: (path: string) => get(path, 'navigate'), start: async () => (await send('install'), await send('activate')) }
}

describe('the service worker', () => {
  afterEach(() => void vi.useRealTimers())

  it('opens the app without a connection after one visit', async () => {
    const w = worker(release(1))
    await w.start()
    w.net.site = null
    expect(await w.open('/games')).toContain('/assets/index-1.js')
    expect(await w.get('/assets/index-1.js')).toBe('version 1')
    expect(await w.get('/sounds/move.mp3')).toBe('knock')
  })

  it('saves an update, downloading only what changed, and leaves other saved data alone', async () => {
    const first = worker(release(1))
    await first.start()
    for (const key of ['eloholic-v4', 'eloholic-meta', 'maia-models-v1']) await first.caches.open(key)
    const next = worker(release(2), first.caches)
    await next.start()
    expect(next.asked.sort()).toEqual(['/', '/assets/index-2.js'])
    expect((await next.caches.keys()).sort()).toEqual(['eloholic-app-v2', 'eloholic-meta', 'eloholic-used', 'maia-models-v1'])
    next.net.site = null
    expect(await next.open('/')).toContain('/assets/index-2.js')
  })

  it.each([
    ['a file is missing', { '/assets/index-2.js': () => page('/assets/index-2.js') }],
    ['a file is from the version before', { '/sounds/move.mp3': () => new Response('knock') }],
    ['the home page is from the version before', { '/': () => page('/assets/index-1.js') }],
  ])('keeps the version before when %s', async (_, wrong) => {
    const first = worker(release(1))
    await first.start()
    const update = release(2, 'marimba')
    const next = worker({ ...update, site: { ...update.site, ...wrong } as Site }, first.caches)
    await expect(next.install()).rejects.toThrow("isn't from this version")
    expect(await first.caches.keys()).not.toContain('eloholic-app-v2')
    first.net.site = null
    expect(await first.open('/')).toContain('/assets/index-1.js')
  })

  it('saves large files when they are used', async () => {
    const w = worker(release(1))
    await w.start()
    expect(w.asked).not.toContain('/assets/large.wasm')
    expect(await w.get('/assets/large.wasm')).toBe('large')
    w.net.site = null
    expect(await w.get('/assets/large.wasm')).toBe('large')
  })

  it("opens the saved app when the site is down or doesn't answer", async () => {
    const w = worker(release(1))
    await w.start()
    w.net.site = { '/': () => new Response('Bad gateway', { status: 502 }) }
    expect(await w.open('/')).toContain('/assets/index-1.js')
    vi.useFakeTimers()
    w.net.site = { '/': () => new Promise(() => {}) as never }
    const opened = w.open('/')
    await vi.advanceTimersByTimeAsync(5000)
    expect(await opened).toContain('/assets/index-1.js')
  })
})
