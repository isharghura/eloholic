// Offline support. All the files of a version are saved the first time it's opened, and from then
// on the app opens without a connection. Online, the page itself still comes from the site, so an
// update shows at once. API calls (chess.com, lichess) are never saved.

// Filled in by the build, see offlineFiles in vite.config.ts. After a "?" comes a hash of what's in the file.
const BUILD = { version: 'dev', home: '/?', files: [], later: [] }

const CACHE = `eloholic-app-${BUILD.version}`
/** Files saved as they're used: flags, puzzles, and the engine behind human moves. */
const USED = 'eloholic-used'
/** Path → the name it's saved under. */
const SAVED = new Map(BUILD.files.map((name) => [name.split('?')[0], name]))
/** How long the site gets to answer before the saved page opens instead. */
const PATIENCE = 4000

self.addEventListener('install', (e) => {
  self.skipWaiting()
  // No extra downloads for people who asked their browser to save data.
  if (self.navigator.connection?.saveData) return
  e.waitUntil(saveAll())
})

self.addEventListener('activate', (e) => e.waitUntil(tidy().then(() => self.clients.claim())))

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return
  if (e.request.mode === 'navigate') e.respondWith(page(e.request))
  else if (SAVED.has(url.pathname)) e.respondWith(saved(e.request, SAVED.get(url.pathname)))
  else if (BUILD.later.includes(url.pathname) || url.pathname.startsWith('/flags/')) e.respondWith(used(e, url.pathname))
})

/** All or nothing: if a file can't be saved, the version before stays in charge. */
async function saveAll() {
  const tries = await Promise.allSettled([save('/', BUILD.home, isHome), ...Array.from(SAVED, ([path, name]) => save(path, name, isFile))])
  const failed = tries.find((t) => t.status === 'rejected')
  if (!failed) return
  // Don't leave half a copy behind: on a full phone, saved games need the room.
  await caches.delete(CACHE)
  throw failed.reason
}

async function save(path, name, isRight) {
  const cache = await caches.open(CACHE)
  if (await cache.match(name)) return // Saved by a try that was cut off.
  // A file that hasn't changed since an earlier version is here already.
  for (const get of [() => caches.match(name), () => fetch(path, { cache: 'no-cache', priority: 'low' })]) {
    const res = await get()
    if (res && (await isRight(res, name))) return cache.put(name, res)
  }
  throw new Error(`${path} isn't from this version`)
}

/** Asked for a file it no longer has, the site sends the home page. Just after an update it can also send the file of the version before. */
async function isFile(res, name) {
  if (!res.ok || res.headers.get('content-type')?.includes('text/html')) return false
  const hash = name.split('?')[1]
  return !hash || (await sha256(res.clone())).startsWith(hash)
}

/** The site can add scripts of its own to the home page, so this goes by the files it asks for. */
async function isHome(res) {
  const assets = (await res.clone().text()).match(/\/assets\/[\w.-]+/g)
  return res.ok && !!assets?.every((path) => SAVED.has(path))
}

async function sha256(res) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', await res.arrayBuffer()))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

async function page(request) {
  const answer = fetch(request)
  const res = await Promise.race([answer, new Promise((r) => setTimeout(r, PATIENCE))]).catch(() => null)
  if (res && res.status < 500) return res
  return (await caches.match(BUILD.home, { cacheName: CACHE })) ?? answer
}

const saved = async (request, name) => (await caches.match(name, { cacheName: CACHE })) ?? fetch(request)

async function used(e, path) {
  const cache = await caches.open(USED)
  const copy = await cache.match(path)
  if (copy && path.startsWith('/assets/')) return copy // These get a new name when they change.
  const res = await fetch(e.request).catch(() => null)
  if (!res) return copy ?? Response.error()
  // Copied before it's handed over: afterwards it's too late.
  if (await isFile(res, path)) e.waitUntil(cache.put(path, res.clone()).catch(() => {}))
  return res
}

/** Drop the files of earlier versions, but nothing else: the app keeps downloaded Maia models in a cache of its own. */
async function tidy() {
  const old = (await caches.keys()).filter((key) => key.startsWith('eloholic-') && ![CACHE, USED, META].includes(key))
  await Promise.all(old.map((key) => caches.delete(key)))
  const cache = await caches.open(USED)
  for (const { url } of await cache.keys()) {
    const path = new URL(url).pathname
    if (path.startsWith('/assets/') && !BUILD.later.includes(path)) await cache.delete(path)
  }
}

// ---------- Reminders: "N new games to review" (see src/lib/reminders.ts) ----------
// About twice a day an installed app gets a 'periodicsync' event. We read your
// accounts from the app's own database, ask chess.com and lichess for games that
// ended since your last sync, and notify once per batch of new games.

const META = 'eloholic-meta'
const MARK = '/__reminder'

/** Your accounts (not friends') and when each was last synced, from the app's IndexedDB. */
function readAccounts() {
  return new Promise((resolve) => {
    const req = indexedDB.open('chess-analysis')
    // No database yet: don't create one.
    req.onupgradeneeded = () => req.transaction.abort()
    req.onerror = () => resolve([])
    req.onsuccess = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('sync')) {
        db.close()
        return resolve([])
      }
      const all = db.transaction('sync').objectStore('sync').getAll()
      all.onsuccess = () => {
        db.close()
        resolve(all.result.filter((s) => !String(s.key).startsWith('friend:')))
      }
      all.onerror = () => {
        db.close()
        resolve([])
      }
    }
  })
}

async function chesscomJson(url) {
  let res
  try {
    res = await fetch(url)
  } catch {
    // Same fallback as the app: our own proxy when the browser blocks chess.com.
    res = await fetch(url.replace('https://api.chess.com/pub', '/api/chesscom'))
  }
  if (!res.ok) throw new Error(`chess.com ${res.status}`)
  return res.json()
}

/** End times (ms) of an account's games that finished after its last sync. */
async function newGameTimes(s) {
  const since = s.lastSync || 0
  const user = encodeURIComponent(s.username)
  if (s.platform === 'chesscom') {
    const { archives } = await chesscomJson(`https://api.chess.com/pub/player/${user}/games/archives`)
    const times = []
    for (const url of archives.slice(-2)) {
      const { games } = await chesscomJson(url)
      for (const g of games) if (g.rules === 'chess' && g.end_time * 1000 > since) times.push(g.end_time * 1000)
    }
    return times
  }
  if (s.platform === 'lichess') {
    const res = await fetch(`https://lichess.org/api/games/user/${user}?since=${since + 1}&max=30&moves=false`, {
      headers: { Accept: 'application/x-ndjson' },
    })
    if (!res.ok) return []
    const text = await res.text()
    return text
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line).lastMoveAt)
      .filter(Boolean)
  }
  return []
}

async function checkNewGames() {
  const accounts = await readAccounts()
  const times = []
  for (const s of accounts) times.push(...(await newGameTimes(s).catch(() => [])))
  const n = times.length
  if (self.navigator.setAppBadge) {
    if (n) await self.navigator.setAppBadge(n).catch(() => {})
    else await self.navigator.clearAppBadge?.().catch(() => {})
  }
  if (!n) return
  // One notification per batch: only when a game newer than the last one we told you about turns up.
  const cache = await caches.open(META)
  const prev = await cache.match(MARK).then((r) => (r ? r.json() : { newest: 0 }))
  const newest = Math.max(...times)
  if (newest <= prev.newest) return
  await cache.put(MARK, new Response(JSON.stringify({ newest })))
  await self.registration.showNotification(n === 1 ? 'A new game to review' : `${n} new games to review`, {
    body: 'See where they turned while you still remember them.',
    icon: '/icons/icon-192.png',
    tag: 'new-games',
    data: { url: '/' },
  })
}

self.addEventListener('periodicsync', (e) => {
  if (e.tag === 'new-games') e.waitUntil(checkNewGames())
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = e.notification.data?.url || '/'
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      const open = wins.find((w) => new URL(w.url).origin === location.origin)
      return open ? open.focus().then((w) => w.navigate(url)) : self.clients.openWindow(url)
    }),
  )
})
