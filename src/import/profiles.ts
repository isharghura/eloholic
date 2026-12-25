import type { Platform } from '../db/db'
import { fetchChesscom } from './chesscom'

/** What a player bar shows beyond the name: a profile picture and a country flag. */
export interface PlayerProfile {
  avatar?: string
  /** File name (without .svg) in public/flags. */
  flag?: string
  /** The flag's country or region, for its tooltip. */
  country?: string
}

const TTL = 7 * 24 * 3600 * 1000
const KEY = 'eloholic.profile.v1:'
const USERNAME = /^[A-Za-z0-9_-]{1,40}$/

/** Codes that aren't ISO countries, mapped to the flag files that have them. Others get no flag. */
const CHESSCOM_REGIONS: Record<string, string> = { XE: 'GB-ENG', XS: 'GB-SCT', XW: 'GB-WLS', XC: 'ES-CT', XK: 'XK' }
const REGION_NAMES: Record<string, string> = {
  'GB-ENG': 'England',
  'GB-SCT': 'Scotland',
  'GB-WLS': 'Wales',
  'GB-NIR': 'Northern Ireland',
  'ES-CT': 'Catalonia',
  XK: 'Kosovo',
  EU: 'European Union',
}
const LICHESS_REGIONS = new Set(['GB-ENG', 'GB-SCT', 'GB-WLS', 'GB-NIR', 'ES-CT', 'EU'])

let regionNames: Intl.DisplayNames | undefined
function countryName(flag: string): string {
  if (REGION_NAMES[flag]) return REGION_NAMES[flag]
  try {
    regionNames ??= new Intl.DisplayNames(['en'], { type: 'region' })
    return regionNames.of(flag) ?? flag
  } catch {
    return flag
  }
}

/** A flag file for a chess.com country code or a lichess flag, if there is one. */
export function flagFile(platform: 'chesscom' | 'lichess', code: string | undefined): string | undefined {
  if (!code) return undefined
  const c = code.toUpperCase()
  if (platform === 'chesscom' && c.startsWith('X')) return CHESSCOM_REGIONS[c]
  if (/^[A-Z]{2}$/.test(c) && !c.startsWith('X')) return c
  return platform === 'lichess' && LICHESS_REGIONS.has(c) ? c : undefined
}

function withCountry(avatar: string | undefined, flag: string | undefined): PlayerProfile {
  return { avatar, flag, country: flag ? countryName(flag) : undefined }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** chess.com takes one player per request and refuses too many at once: this many run together. */
const AT_ONCE = 3
const waiting: (() => Promise<void>)[] = []
let running = 0
/** No chess.com lookups before this time, after it refused one. */
let holdUntil = 0

function next() {
  // Newest first: what you're looking at now goes ahead of rows you've scrolled past.
  while (running < AT_ONCE && waiting.length) {
    running++
    waiting.pop()!().finally(() => {
      running--
      next()
    })
  }
}

async function chesscomProfile(name: string): Promise<PlayerProfile | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    while (Date.now() < holdUntil) await sleep(holdUntil - Date.now())
    const res = await fetchChesscom(`https://api.chess.com/pub/player/${encodeURIComponent(name.toLowerCase())}`)
    if (res.status === 429) {
      holdUntil = Date.now() + 2000 * 2 ** attempt
      continue
    }
    if (res.status === 404 || res.status === 410) return {}
    if (!res.ok) return null
    const p = (await res.json()) as { avatar?: string; country?: string }
    return withCountry(p.avatar, flagFile('chesscom', p.country?.split('/').pop()))
  }
  return null
}

/** Lichess looks up to 300 players up in one request, so names asked for together go together. */
const LICHESS_MAX = 300
const LICHESS_WAIT = 50
let batch: { name: string; done: (p: PlayerProfile | null) => void }[] = []
/** Lichess asks for a minute's pause after refusing a request. */
let lichessHold = 0

async function sendLichess() {
  const asked = batch.splice(0, LICHESS_MAX)
  if (batch.length) setTimeout(sendLichess, LICHESS_WAIT)
  let found: Map<string, PlayerProfile> | null = null
  try {
    if (Date.now() >= lichessHold) {
      const res = await fetch('https://lichess.org/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: asked.map((a) => a.name).join(','),
      })
      if (res.status === 429) lichessHold = Date.now() + 60_000
      if (res.ok) {
        const users = (await res.json()) as { id: string; profile?: { flag?: string } }[]
        // Lichess has no profile pictures, only a flag.
        found = new Map(users.map((u) => [u.id, withCountry(undefined, flagFile('lichess', u.profile?.flag))]))
      }
    }
  } catch {
    // Offline or blocked: asked again next time.
  }
  for (const a of asked) a.done(found && (found.get(a.name.toLowerCase()) ?? {}))
}

function fetchProfile(platform: 'chesscom' | 'lichess', name: string): Promise<PlayerProfile | null> {
  if (platform === 'lichess')
    return new Promise((done) => {
      if (batch.push({ name, done }) === 1) setTimeout(sendLichess, LICHESS_WAIT)
    })
  return new Promise((done, fail) => {
    waiting.push(() => chesscomProfile(name).then(done, fail))
    // After this tick, so a page of rows is queued before the newest is picked.
    queueMicrotask(next)
  })
}

const keyOf = (platform: Platform, name: string) => `${KEY}${platform}:${name.toLowerCase()}`
const canLookUp = (platform: Platform, name: string) =>
  platform !== 'pgn' && USERNAME.test(name) && !(platform === 'lichess' && name === 'Anonymous')

/** A profile looked up in the last week, if there is one. */
export function savedProfile(platform: Platform, name: string): PlayerProfile | undefined {
  if (!canLookUp(platform, name)) return undefined
  try {
    const saved = JSON.parse(localStorage.getItem(keyOf(platform, name)) ?? 'null') as { at: number; profile: PlayerProfile } | null
    if (saved && Date.now() - saved.at < TTL) return saved.profile
  } catch {
    // Unreadable entry: look it up again.
  }
}

let cleared = false
/** Drop profiles past their week, once a visit: a long games list saves one for every opponent. */
function clearOld() {
  if (cleared) return
  cleared = true
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(KEY)) continue
    try {
      if (Date.now() - JSON.parse(localStorage.getItem(key)!).at < TTL) continue
    } catch {
      // Unreadable: drop it too.
    }
    localStorage.removeItem(key)
  }
}

const inFlight = new Map<string, Promise<PlayerProfile>>()

/** A player's profile, kept for a week. Empty when the platform has none or can't be reached. */
export function playerProfile(platform: Platform, name: string): Promise<PlayerProfile> {
  if (platform === 'pgn' || !canLookUp(platform, name)) return Promise.resolve({})
  const saved = savedProfile(platform, name)
  if (saved) return Promise.resolve(saved)
  const key = keyOf(platform, name)
  let p = inFlight.get(key)
  if (!p) {
    p = fetchProfile(platform, name)
      .then((profile) => {
        if (!profile) return {}
        try {
          clearOld()
          localStorage.setItem(key, JSON.stringify({ at: Date.now(), profile }))
        } catch {
          // Storage full or blocked: just don't keep it.
        }
        return profile
      })
      .catch(() => ({}))
      .finally(() => inFlight.delete(key))
    inFlight.set(key, p)
  }
  return p
}
