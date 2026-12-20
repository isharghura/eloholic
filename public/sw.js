// Offline support: cache-first for static assets (engine, pieces, sounds, built
// files), network-first for pages. API calls (chess.com, lichess) are never cached.
const CACHE = 'eloholic-v4'
const STATIC = /\/(engines|pieces|sounds|assets|icons)\//

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== 'eloholic-meta').map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return
  if (STATIC.test(url.pathname)) {
    e.respondWith(
      caches.match(e.request).then(
        (hit) =>
          hit ||
          fetch(e.request).then((res) => {
            if (res.ok) caches.open(CACHE).then((c) => c.put(e.request, res.clone()))
            return res
          }),
      ),
    )
  } else if (e.request.mode === 'navigate') {
    e.respondWith(
      fetch(e.request)
        .then((res) => {
          caches.open(CACHE).then((c) => c.put('/index.html', res.clone()))
          return res
        })
        .catch(() => caches.match('/index.html')),
    )
  }
})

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
