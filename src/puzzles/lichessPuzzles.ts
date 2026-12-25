import { Chess } from 'chess.js'
import { moveToUci, standardCastling } from '../lib/chess'
import type { PuzzleRecord } from '../db/db'

/** lichess opening key: "Queen's Pawn Game" → "Queens_Pawn_Game". */
export const openingKey = (family: string) =>
  family
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['’,:.]/g, '')
    .trim()
    .replace(/\s+/g, '_')

interface LichessPuzzleResponse {
  game: { id: string; pgn: string }
  puzzle: { id: string; rating: number; solution: string[]; themes: string[]; initialPly: number }
}

/** Fetch from lichess. Without a connection, people read this instead of the browser's "Failed to fetch". */
export const askLichess = (url: string) =>
  fetch(url).catch(() => {
    throw new Error("Couldn't reach lichess. Check your connection and try again.")
  })

/**
 * Fetch one puzzle from the given opening (lichess's puzzle database is public
 * domain; this endpoint serves one random puzzle per request).
 */
export async function fetchOpeningPuzzle(family: string, color: 'white' | 'black'): Promise<PuzzleRecord> {
  const params = new URLSearchParams({ angle: openingKey(family), color })
  const res = await askLichess(`https://lichess.org/api/puzzle/next?${params}`)
  if (res.status === 404) throw new Error(`lichess has no puzzles tagged "${family}"`)
  if (res.status === 429) throw new Error('lichess is rate-limiting puzzle requests; wait a minute')
  if (!res.ok) throw new Error(`lichess returned ${res.status}`)
  const data = (await res.json()) as LichessPuzzleResponse
  const chess = new Chess()
  const sans = data.game.pgn.split(' ').filter(Boolean)
  let last = null
  for (const san of sans) last = chess.move(san)
  return {
    id: `lichess:${data.puzzle.id}`,
    source: 'opening',
    kind: 'lichess',
    prevFen: last?.before,
    lastMove: last ? moveToUci(last) : undefined,
    fen: chess.fen(),
    solution: standardCastling(chess.fen(), data.puzzle.solution),
    rating: data.puzzle.rating,
    themes: data.puzzle.themes,
    opening: family,
    gameId: `https://lichess.org/training/${data.puzzle.id}`,
    due: Date.now(),
    streak: 0,
    createdAt: Date.now(),
  }
}
