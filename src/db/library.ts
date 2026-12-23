import Dexie from 'dexie'
import { useSyncExternalStore } from 'react'
import { DIGEST_VERSION, digestOf, type ReviewDigest } from '../stats/digest'
import { db, type GameRecord } from './db'

/**
 * Your games, and what the statistics need from their reviews, held in memory once read.
 * Pages used to read the database each time you switched to them; now they find it here,
 * and it's read again when something in it changes.
 */
interface Held<T> {
  get: () => T | undefined
  subscribe: (fn: () => void, quiet?: boolean) => () => void
  load: () => void
}

/** Changes arrive in bursts (an import, background reviews): read again at most this often. */
const REREAD_MS = 400

function held<T>(table: string, read: () => Promise<T>): Held<T> {
  let value: T | undefined
  let stale = true
  let reading = false
  let timer: ReturnType<typeof setTimeout> | undefined
  /** When the next read may start. A big library takes longer to read, so it's read less often. */
  let notBefore = 0
  const listeners = new Set<() => void>()

  const load = async () => {
    if (!stale || reading) return
    reading = true
    stale = false
    const start = performance.now()
    let failed = false
    try {
      value = await read()
      listeners.forEach((fn) => fn())
    } catch (e) {
      failed = true
      stale = true
      console.error(`Couldn't read ${table}`, e)
    }
    reading = false
    const end = performance.now()
    notBefore = end + Math.max(REREAD_MS, (end - start) * 4)
    if (stale && !failed) soon()
  }
  const soon = () => {
    if (timer !== undefined || reading) return
    timer = setTimeout(() => {
      timer = undefined
      load()
    }, Math.max(0, notBefore - performance.now()))
  }
  // Fires for writes from other tabs too.
  Dexie.on('storagemutated', (parts) => {
    if (!Object.keys(parts).some((k) => k.startsWith(`idb://${db.name}/${table}/`))) return
    stale = true
    if (value !== undefined || listeners.size) soon()
  })
  return {
    get: () => value,
    subscribe: (fn, quiet) => {
      listeners.add(fn)
      if (!quiet) load()
      return () => listeners.delete(fn)
    },
    load,
  }
}

const games = held<GameRecord[]>('games', () => db.games.orderBy('date').reverse().toArray())
/** What stats need from each reviewed game, straight from the database. */
export async function readDigests(): Promise<Map<string, ReviewDigest>> {
  await fillDigests()
  return new Map((await db.digests.toArray()).map((d) => [d.gameId, d]))
}
const digests = held('digests', readDigests)

const gamesLoading = (fn: () => void) => games.subscribe(fn)
const digestsLoading = (fn: () => void) => digests.subscribe(fn)
/** Every game, newest first; undefined until first read. */
export const useGames = () => useSyncExternalStore(gamesLoading, games.get)
/** What stats need from each reviewed game, by game id; undefined until first read. */
export const useDigests = () => useSyncExternalStore(digestsLoading, digests.get)

const quietly = <T>(h: Held<T>) => (fn: () => void) => h.subscribe(fn, true)
const gamesQuietly = quietly(games)
const digestsQuietly = quietly(digests)
/** The same, without asking for them: Home shows its few games before the whole library is read. */
export const useHeldGames = () => useSyncExternalStore(gamesQuietly, games.get)
export const useHeldDigests = () => useSyncExternalStore(digestsQuietly, digests.get)

/** Read both ahead of time, so the first tab you open doesn't wait. */
export function warmLibrary() {
  games.load()
  digests.load()
}

/** Small steps, so a slow phone still answers taps in between. */
const FILL_AT_ONCE = 2
let filled = false
/** Reviews saved before digests existed, or under older rules, get theirs here, a few at a time. */
export async function fillDigests() {
  if (filled) return
  const [reviewed, done] = await Promise.all([db.analyses.toCollection().primaryKeys(), db.digests.where('v').equals(DIGEST_VERSION).primaryKeys()])
  const have = new Set(done)
  const missing = reviewed.filter((id) => !have.has(id))
  for (let i = 0; i < missing.length; i += FILL_AT_ONCE) {
    const ids = missing.slice(i, i + FILL_AT_ONCE)
    // In one transaction, so a review saved meanwhile isn't overwritten with its older digest.
    await db.transaction('rw', [db.analyses, db.digests], async () => {
      const rows = await db.analyses.bulkGet(ids)
      await db.digests.bulkPut(rows.flatMap((a) => (a ? [digestOf(a)] : [])))
    })
    // Let taps and drawing through between batches.
    await new Promise((r) => setTimeout(r))
  }
  filled = true
}
