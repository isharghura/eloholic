import { db, type GameRecord, type TimeClass } from '../db/db'
import { loadBook } from '../openings/book'
import { openingFromSans, sanTokens } from './pgn'
import type { ImportProgress } from './types'
import { gameKey, ownerKey } from './owner'

interface LichessPlayer {
  user?: { name: string; id: string }
  aiLevel?: number
  rating?: number
  analysis?: { accuracy?: number }
}

export interface LichessGame {
  id: string
  rated: boolean
  variant: string
  speed: string
  createdAt: number
  lastMoveAt: number
  status: string
  players: { white: LichessPlayer; black: LichessPlayer }
  winner?: 'white' | 'black'
  opening?: { eco: string; name: string }
  moves: string
  pgn?: string
  clock?: { initial: number; increment: number }
  daysPerTurn?: number
}

const SPEED: Record<string, TimeClass> = {
  ultraBullet: 'bullet',
  bullet: 'bullet',
  blitz: 'blitz',
  rapid: 'rapid',
  classical: 'classical',
  correspondence: 'daily',
}

const TERMINATION: Record<string, string> = {
  mate: 'checkmate',
  resign: 'resignation',
  outoftime: 'time',
  timeout: 'abandoned',
  draw: 'agreement',
  stalemate: 'stalemate',
}

const name = (p: LichessPlayer) => p.user?.name ?? (p.aiLevel ? `Stockfish level ${p.aiLevel}` : 'Anonymous')

export function convertLichessGame(g: LichessGame, username: string, friend = false): GameRecord | null {
  if (g.variant !== 'standard' || !g.pgn || !g.moves) return null
  if (g.status === 'aborted' || g.status === 'noStart') return null
  const user = username.toLowerCase()
  const userColor =
    g.players.white.user?.id === user ? 'white' : g.players.black.user?.id === user ? 'black' : undefined
  const result: GameRecord['result'] = g.winner === 'white' ? '1-0' : g.winner === 'black' ? '0-1' : '1/2-1/2'
  const userResult =
    userColor === undefined ? undefined : !g.winner ? 'draw' : g.winner === userColor ? 'win' : 'loss'
  const sans = sanTokens(g.moves)
  const opening = openingFromSans(sans)
  const wa = g.players.white.analysis?.accuracy
  const ba = g.players.black.analysis?.accuracy
  return {
    id: gameKey('lichess', g.id, ownerKey('lichess', user, friend)),
    platform: 'lichess',
    owner: ownerKey('lichess', user, friend),
    url: `https://lichess.org/${g.id}`,
    white: { name: name(g.players.white), rating: g.players.white.rating },
    black: { name: name(g.players.black), rating: g.players.black.rating },
    result,
    userColor,
    userResult,
    termination: TERMINATION[g.status] ?? g.status,
    timeClass: SPEED[g.speed] ?? 'unknown',
    timeControl: g.clock ? `${g.clock.initial}+${g.clock.increment}` : g.daysPerTurn ? `1/${g.daysPerTurn * 86400}` : undefined,
    rated: g.rated,
    date: g.lastMoveAt || g.createdAt,
    eco: opening?.eco ?? g.opening?.eco,
    opening: opening?.name ?? g.opening?.name,
    pgn: g.pgn,
    plies: sans.length,
    platformAccuracy: wa !== undefined || ba !== undefined ? { white: wa, black: ba } : undefined,
  }
}

/** Import (or incrementally sync) a lichess player's games via the streaming NDJSON export. */
export async function importLichess(
  username: string,
  opts: { maxGames?: number; token?: string; friend?: boolean; signal?: AbortSignal; onProgress?: (p: ImportProgress) => void } = {},
): Promise<number> {
  await loadBook()
  const user = username.trim().toLowerCase()
  const owner = ownerKey('lichess', user, opts.friend)
  const auth: Record<string, string> = opts.token ? { Authorization: `Bearer ${opts.token}` } : {}
  const state = await db.sync.get(owner)
  const params = new URLSearchParams({
    pgnInJson: 'true',
    opening: 'true',
    clocks: 'true',
    accuracy: 'true',
    perfType: 'ultraBullet,bullet,blitz,rapid,classical,correspondence',
  })
  if (opts.maxGames && Number.isFinite(opts.maxGames)) params.set('max', String(opts.maxGames))
  if (state?.lastTimestamp) params.set('since', String(state.lastTimestamp + 1))
  const res = await fetch(`https://lichess.org/api/games/user/${encodeURIComponent(user)}?${params}`, {
    headers: { Accept: 'application/x-ndjson', ...auth },
    signal: opts.signal,
  })
  if (res.status === 404) {
    // Distinguish a missing player from the export endpoint being unavailable.
    const profile = await fetch(`https://lichess.org/api/user/${encodeURIComponent(user)}`, { signal: opts.signal })
    if (profile.status === 404) throw new Error('Player not found on lichess')
    throw new Error(
      opts.token
        ? "lichess's game export returned 404 even with your token. It may be temporarily down; try again later."
        : "lichess's game export is refusing anonymous requests right now (404). Add a lichess API token in Settings → Advanced and try again, or try later.",
    )
  }
  if (res.status === 401) throw new Error('lichess rejected the API token in Settings')
  if (res.status === 429) throw new Error('lichess is rate-limiting requests; try again in a minute')
  if (!res.ok || !res.body) throw new Error(`lichess returned ${res.status}`)

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  let batch: GameRecord[] = []
  let imported = 0
  let newest = state?.lastTimestamp ?? 0
  const flush = async () => {
    if (batch.length === 0) return
    await db.games.bulkPut(batch)
    imported += batch.length
    batch = []
    opts.onProgress?.({ phase: 'Downloading games from lichess', games: imported })
  }
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += value
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      if (!line.trim()) continue
      const g = JSON.parse(line) as LichessGame
      newest = Math.max(newest, g.lastMoveAt || g.createdAt)
      const rec = convertLichessGame(g, user, opts.friend)
      if (rec) batch.push(rec)
    }
    if (batch.length >= 50) await flush()
  }
  if (buffer.trim()) {
    const g = JSON.parse(buffer) as LichessGame
    newest = Math.max(newest, g.lastMoveAt || g.createdAt)
    const rec = convertLichessGame(g, user, opts.friend)
    if (rec) batch.push(rec)
  }
  await flush()
  await db.sync.put({ key: owner, platform: 'lichess', username: user, lastTimestamp: newest, lastSync: Date.now() })
  return imported
}

/** One game by its lichess id (the first 8 characters of the game URL); null if lichess doesn't have it. */
export async function fetchLichessGame(id: string, token?: string, signal?: AbortSignal): Promise<LichessGame | null> {
  const params = new URLSearchParams({ pgnInJson: 'true', opening: 'true', clocks: 'true', accuracy: 'true' })
  const res = await fetch(`https://lichess.org/game/export/${encodeURIComponent(id)}?${params}`, {
    headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    signal,
  })
  if (res.status === 404) return null
  if (res.status === 429) throw new Error('lichess is rate-limiting requests; try again in a minute')
  if (!res.ok) throw new Error(`lichess returned ${res.status}`)
  return (await res.json()) as LichessGame
}

/** The lichess user ids of a game's two players. */
export const lichessPlayers = (g: LichessGame) => [g.players.white.user?.id, g.players.black.user?.id].filter((x): x is string => !!x)
