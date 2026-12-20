import { db, type GameRecord } from '../db/db'
import { loadBook } from '../openings/book'
import { openingFromSans, pgnHeaders, sanTokens } from './pgn'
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

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetchChesscom(url, signal)
    if (res.status === 429) {
      await sleep(1000 * 2 ** attempt)
      continue
    }
    if (res.status === 404) throw new Error('Player not found on chess.com')
    if (!res.ok) throw new Error(`chess.com returned ${res.status}`)
    return res.json() as Promise<T>
  }
  throw new Error('chess.com is rate-limiting requests; try again in a minute')
}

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
    userColor === undefined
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
  for (const [i, url] of todo.entries()) {
    if (imported >= max) break
    opts.onProgress?.({ phase: `Fetching ${url.split('/').slice(-2).join('-')}`, games: imported, step: i + 1, steps: todo.length })
    const { games } = await getJson<{ games: ChesscomGame[] }>(url, opts.signal)
    const records = games
      .map((g) => convertChesscomGame(g, user, opts.friend))
      .filter((g): g is GameRecord => g !== null)
      .sort((a, b) => b.date - a.date)
      .slice(0, max - imported)
    await db.games.bulkPut(records)
    imported += records.length
    // Mark past months as complete only if we took every game in them.
    if (i > 0 && records.length === games.filter((g) => g.rules === 'chess' && g.pgn).length) done.add(url)
    await sleep(150) // stay well under chess.com's rate limit
  }
  await db.sync.put({ key: owner, platform: 'chesscom', username: user, doneArchives: [...done], lastSync: Date.now() })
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
