import { db, type GameRecord, type LateLookups } from '../db/db'
import { loadBook } from '../openings/book'
import { openingFromSans, pgnDate, pgnHeaders, sanTokens } from './pgn'
import type { ImportProgress } from './types'
import { gameKey, ownerKey } from './owner'

const API = 'https://api.chess.com/pub'
const PROXY = '/api/chesscom'
let useProxy = false

interface ChesscomPlayer {
  username: string
  rating?: number
  result: string
}

export interface ChesscomGame {
  url: string
  pgn?: string
  uuid?: string
  time_control: string
  time_class: 'bullet' | 'blitz' | 'rapid' | 'daily'
  end_time: number
  rated: boolean
  rules: string
  initial_setup?: string
  accuracies?: { white?: number; black?: number }
  white: ChesscomPlayer
  black: ChesscomPlayer
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Fetch from chess.com directly, falling back to our same-origin proxy if the browser blocks it. */
export async function fetchChesscom(url: string, signal?: AbortSignal): Promise<Response> {
  const proxied = () => fetch(url.replace(API, PROXY), { signal })
  if (useProxy) return proxied()
  try {
    return await fetch(url, { signal })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    useProxy = true
    return proxied()
  }
}

async function get(url: string, signal?: AbortSignal): Promise<Response> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetchChesscom(url, signal)
    if (res.status === 429) {
      await sleep(1000 * 2 ** attempt)
      continue
    }
    if (res.status === 404) throw new Error('Player not found on chess.com')
    if (!res.ok) throw new Error(`chess.com returned ${res.status}`)
    return res
  }
  throw new Error('chess.com is rate-limiting requests; try again in a minute')
}

const getJson = async <T>(url: string, signal?: AbortSignal) => (await get(url, signal)).json() as Promise<T>

const DRAW_RESULTS = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'])

function termination(g: ChesscomGame): string {
  const loser = g.white.result === 'win' ? g.black.result : g.black.result === 'win' ? g.white.result : g.white.result
  const map: Record<string, string> = {
    checkmated: 'checkmate',
    resigned: 'resignation',
    timeout: 'time',
    abandoned: 'abandoned',
    agreed: 'agreement',
    repetition: 'repetition',
    stalemate: 'stalemate',
    insufficient: 'insufficient material',
    '50move': '50-move rule',
    timevsinsufficient: 'time vs insufficient material',
  }
  return map[loser] ?? loser
}

export function convertChesscomGame(g: ChesscomGame, username: string, friend = false): GameRecord | null {
  if (g.rules !== 'chess' || !g.pgn) return null
  const user = username.toLowerCase()
  const userColor = g.white.username.toLowerCase() === user ? 'white' : g.black.username.toLowerCase() === user ? 'black' : undefined
  const result: GameRecord['result'] =
    g.white.result === 'win' ? '1-0' : g.black.result === 'win' ? '0-1' : DRAW_RESULTS.has(g.white.result) ? '1/2-1/2' : '*'
  const userResult =
    userColor === undefined || result === '*'
      ? undefined
      : result === '1/2-1/2'
        ? 'draw'
        : (result === '1-0') === (userColor === 'white')
          ? 'win'
          : 'loss'
  const headers = pgnHeaders(g.pgn)
  const sans = sanTokens(g.pgn)
  const opening = openingFromSans(sans, headers.FEN)
  return {
    id: gameKey('chesscom', g.url.split('/').pop()!, ownerKey('chesscom', user, friend)),
    platform: 'chesscom',
    owner: ownerKey('chesscom', user, friend),
    url: g.url,
    white: { name: g.white.username, rating: g.white.rating },
    black: { name: g.black.username, rating: g.black.rating },
    result,
    userColor,
    userResult,
    termination: termination(g),
    timeClass: g.time_class,
    timeControl: g.time_control,
    rated: g.rated,
    date: g.end_time * 1000,
    eco: opening?.eco ?? headers.ECO,
    opening: opening?.name,
    pgn: g.pgn,
    plies: sans.length,
    platformAccuracy: g.accuracies,
  }
}

// ---------- Late games ----------
// chess.com builds a player's game list when it is asked for, then gives that same answer for
// about half an hour, so a game that ended since is missing from it. Their stats, the month's
// PGN file and the opponent's own list are held the same way, each on its own clock: one that
// nobody has asked for lately is built on the spot and has the game. So a sync asks for as few
// of them as it can and notes when, to keep the others fresh for the game after this one.

/** The longest we expect a game list to lag behind. A gap older than this is something else. */
const LIST_LAG = 2 * 86_400_000
/**
 * How long chess.com can go on giving an answer once it has built it. Measured 2026-12-26: a list
 * and stats built at 02:59 UTC lacked a game that ended at 03:21, until 03:31 and 03:30. That fits
 * half an hour at chess.com plus the five minutes its CDN keeps a copy.
 */
const HELD = 35 * 60_000
/** Opponents' lists to fetch per sync. Games found are saved, so the next sync carries on from there. */
const MAX_OPPONENTS = 10

const playerUrl = (user: string) => `${API}/player/${encodeURIComponent(user.toLowerCase())}`

/** "2026/12", as in archive URLs, for a time in ms. */
const monthOf = (ms: number) => new Date(ms).toISOString().slice(0, 7).replace('-', '/')

/** Whether a month ended long enough ago that its list can't be missing games any more. */
export function monthSettled(archiveUrl: string, now = Date.now()): boolean {
  const [year, month] = archiveUrl.split('/').slice(-2).map(Number)
  return now > Date.UTC(year, month, 1) + LIST_LAG
}

/** When the player's last rated game of standard chess ended (ms), from their stats; 0 if they have none. */
async function lastRatedGame(user: string, signal?: AbortSignal): Promise<number> {
  const stats = await getJson<Record<string, { last?: { date?: number } } | undefined>>(`${playerUrl(user)}/stats`, signal)
  return Math.max(0, ...Object.entries(stats).map(([key, s]) => (key.startsWith('chess_') ? (s?.last?.date ?? 0) * 1000 : 0)))
}

/**
 * Games that ended after the newest one in the player's own list. `have` holds the end
 * times of later games already saved here, and `before` what the last sync left behind.
 * `behind` is true if we know of a game that is still out of reach.
 */
export async function findLateGames(
  user: string,
  newestListed: number,
  have: Set<number>,
  before: LateLookups = {},
  signal?: AbortSignal,
): Promise<{ games: ChesscomGame[]; behind: boolean; lookups: LateLookups }> {
  /** Extra lookups must never fail the import itself. */
  const orNull = <T>(p: Promise<T>) =>
    p.catch((e) => {
      if ((e as Error).name === 'AbortError') throw e
      return null
    })
  const now = Date.now()
  /** Asked for so lately that chess.com would only repeat itself. */
  const held = (asked?: number) => asked !== undefined && Math.abs(now - asked) < HELD
  const lacking = (ended: number) => ended > newestListed && !have.has(ended)
  /** A game we've only been told the end time of: is it one a slow list would explain? */
  const lost = (ended: number) => lacking(ended) && now - ended <= LIST_LAG

  const lookups: LateLookups = { ...before, listNewest: newestListed }
  /** End times of games we know of and lack. */
  const known = before.missing !== undefined && lost(before.missing) ? [before.missing] : []
  const done = (games: ChesscomGame[] = []) => {
    const got = new Set(games.map((g) => g.end_time * 1000))
    const left = known.filter((ended) => !got.has(ended))
    lookups.missing = left.length ? Math.max(...left) : undefined
    return { games, behind: left.length > 0, lookups }
  }

  // A list that has moved on since the last sync was built a moment ago. Asking for more now would
  // only make it stale along with the list, when the next game ends.
  if (before.listNewest !== undefined && newestListed > before.listNewest) return done()

  // Stats are small, so they go first. Asked for again too soon they'd say what they said before, which settles nothing.
  const last = held(before.statsAsked) ? null : await orNull(lastRatedGame(user, signal))
  if (last !== null) {
    lookups.statsAsked = now
    if (lost(last)) known.push(last)
    else if (known.length === 0) return done()
  }
  if (held(before.pgnAsked)) return done()

  const found: { id: string; ended: number; opponent: string }[] = []
  // Two months when the gap runs over the end of one.
  for (const month of new Set([Math.max(newestListed, now - LIST_LAG), last !== null && lost(last) ? last : now].map(monthOf))) {
    const pgn = await orNull(get(`${playerUrl(user)}/games/${month}/pgn`, signal).then((r) => r.text()))
    if (pgn !== null) lookups.pgnAsked = now
    for (const text of pgn?.split(/\n(?=\[Event )/) ?? []) {
      const h = pgnHeaders(text)
      const ended = pgnDate({ UTCDate: h.EndDate, UTCTime: h.EndTime }) ?? 0
      if (!lacking(ended) || h.Variant || !h.Link || !h.White || !h.Black) continue
      const opponent = (h.White.toLowerCase() === user.toLowerCase() ? h.Black : h.White).toLowerCase()
      found.push({ id: h.Link.split('/').pop()!, ended, opponent })
      known.push(ended)
    }
  }
  found.sort((a, b) => b.ended - a.ended)

  // The PGN file lacks the game's usual id, which would save it twice once the list catches up. The opponent's list has it.
  const games: ChesscomGame[] = []
  for (const opponent of [...new Set(found.map((m) => m.opponent))].slice(0, MAX_OPPONENTS)) {
    const wanted = found.filter((m) => m.opponent === opponent)
    for (const month of new Set(wanted.map((m) => monthOf(m.ended)))) {
      const list = await orNull(getJson<{ games: ChesscomGame[] }>(`${playerUrl(opponent)}/games/${month}`, signal))
      games.push(...(list?.games ?? []).filter((g) => wanted.some((m) => m.id === g.uuid || m.id === g.url.split('/').pop())))
      await sleep(150)
    }
  }
  return done(games)
}

/** Import (or incrementally sync) a chess.com player's games. */
export async function importChesscom(
  username: string,
  opts: { maxGames?: number; friend?: boolean; signal?: AbortSignal; onProgress?: (p: ImportProgress) => void } = {},
): Promise<number> {
  await loadBook()
  const user = username.trim().toLowerCase()
  const owner = ownerKey('chesscom', user, opts.friend)
  const state = await db.sync.get(owner)
  const done = new Set(state?.doneArchives ?? [])
  const { archives } = await getJson<{ archives: string[] }>(`${API}/player/${encodeURIComponent(user)}/games/archives`, opts.signal)
  // Newest first; skip months already fully imported (the current month is always refetched).
  const todo = archives.slice().reverse().filter((a, i) => i === 0 || !done.has(a))
  const max = opts.maxGames ?? Infinity
  let imported = 0
  let newestListed = 0
  for (const [i, url] of todo.entries()) {
    if (imported >= max) break
    opts.onProgress?.({ phase: `Fetching ${url.split('/').slice(-2).join('-')}`, games: imported, step: i + 1, steps: todo.length })
    const { games } = await getJson<{ games: ChesscomGame[] }>(url, opts.signal)
    for (const g of games) newestListed = Math.max(newestListed, g.end_time * 1000)
    const records = games
      .map((g) => convertChesscomGame(g, user, opts.friend))
      .filter((g): g is GameRecord => g !== null)
      .sort((a, b) => b.date - a.date)
      .slice(0, max - imported)
    await db.games.bulkPut(records)
    imported += records.length
    // Mark past months as complete only if we took every game in them, and no late ones can still turn up.
    if (i > 0 && monthSettled(url) && records.length === games.filter((g) => g.rules === 'chess' && g.pgn).length) done.add(url)
    await sleep(150) // stay well under chess.com's rate limit
  }
  const later = await db.games.where('owner').equals(owner).filter((g) => g.date > newestListed).toArray()
  const late = await findLateGames(user, newestListed, new Set(later.map((g) => g.date)), state?.late, opts.signal)
  const lateRecords = late.games.map((g) => convertChesscomGame(g, user, opts.friend)).filter((g): g is GameRecord => g !== null)
  await db.games.bulkPut(lateRecords)
  imported += lateRecords.length
  await db.sync.put({
    key: owner,
    platform: 'chesscom',
    username: user,
    doneArchives: [...done],
    behind: late.behind,
    late: late.lookups,
    lastSync: Date.now(),
  })
  return imported
}

/** One game by its chess.com id, from a player's archives for this month and last; null if it isn't there. */
export async function fetchChesscomGame(id: string, username: string, signal?: AbortSignal): Promise<ChesscomGame | null> {
  const { archives } = await getJson<{ archives: string[] }>(`${API}/player/${encodeURIComponent(username.toLowerCase())}/games/archives`, signal)
  for (const url of archives.slice(-2).reverse()) {
    const { games } = await getJson<{ games: ChesscomGame[] }>(url, signal)
    const game = games.find((g) => g.url.split('/').pop() === id)
    if (game) return game
  }
  return null
}
