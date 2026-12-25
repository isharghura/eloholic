import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useState } from 'react'
import { Chess } from 'chess.js'
import { db, type GameRecord, type PuzzleRecord } from '../db/db'
import { useGames } from '../db/library'
import { parseUci } from '../lib/chess'
import { accountKey, useSettings } from '../settings'
import { mainRating, ratingLines } from '../stats/compute'

/**
 * Puzzles at your level: a few thousand from lichess's public-domain database that come with
 * the app (see scripts/build-puzzles.mjs), in a file per 100 points of rating. Only the
 * files near your rating are loaded.
 */

/** [id, FEN before the opponent's move, that move and the solution, rating, themes] */
export type RatedRow = [string, string, string, number, string]

export const BANDS = { from: 400, to: 2800, step: 100 }
const LAST_BAND = BANDS.to - BANDS.step
/** How far from your rating a puzzle can be, while there are ones left that close. */
const NEAR = 75

/** Without games to go by: easy enough for a first puzzle, and the first few move the rating a lot. */
const NO_RATING = 1200

const clamp = (r: number, min: number, max: number) => Math.max(min, Math.min(max, r))

/** Where your puzzle rating starts: at the rating you play at. */
export function startingRating(games: GameRecord[]): number {
  const rating = mainRating(ratingLines(games))?.history.at(-1)?.rating
  return clamp(rating ?? NO_RATING, BANDS.from, BANDS.to)
}

/** Your puzzle rating, or where it will start. Undefined while your games are being read. */
export function usePuzzleRating(): number | undefined {
  const accounts = useSettings((s) => s.accounts)
  const played = useSettings((s) => s.puzzleGames)
  const rating = useSettings((s) => s.puzzleRating)
  const games = useGames()
  return useMemo(() => {
    if (played > 0) return rating
    if (!games) return undefined
    const owners = new Set(accounts.map(accountKey))
    return startingRating(games.filter((g) => g.userColor && owners.has(g.owner)))
  }, [accounts, played, rating, games])
}

/** Your rating after a puzzle, by how likely you were to solve it. It moves faster over the first 20. */
export function ratingAfter(rating: number, puzzleRating: number, solved: boolean, played: number): number {
  const expected = 1 / (1 + 10 ** ((puzzleRating - rating) / 400))
  return Math.round(rating + (played < 20 ? 48 : 24) * ((solved ? 1 : 0) - expected))
}

export function toPuzzle([id, before, moves, rating, themes]: RatedRow): PuzzleRecord {
  const [first, ...solution] = moves.split(' ')
  const chess = new Chess(before)
  chess.move(parseUci(first))
  return {
    id: `lichess:${id}`,
    source: 'opening',
    kind: 'lichess',
    prevFen: before,
    lastMove: first,
    fen: chess.fen(),
    solution,
    rating,
    themes: themes ? themes.split(' ') : [],
    gameId: `https://lichess.org/training/${id}`,
    due: Date.now(),
    streak: 0,
    createdAt: Date.now(),
  }
}

/** The files to look in, the nearest to your rating first. */
export function bandsNear(rating: number): number[] {
  const all: number[] = []
  for (let b = BANDS.from; b <= LAST_BAND; b += BANDS.step) all.push(b)
  const off = (b: number) => Math.abs(b + BANDS.step / 2 - rating)
  return all.sort((a, b) => off(a) - off(b))
}

/** One you haven't done, near your rating if there is one, else the nearest. */
export function pickRated(rows: RatedRow[], rating: number, done: Set<string>, random = Math.random): RatedRow | null {
  const fresh = rows.filter((r) => !done.has(`lichess:${r[0]}`))
  const near = fresh.filter((r) => Math.abs(r[3] - rating) <= NEAR)
  if (near.length) return near[Math.floor(random() * near.length)]
  return fresh.sort((a, b) => Math.abs(a[3] - rating) - Math.abs(b[3] - rating))[0] ?? null
}

const loaded = new Map<number, Promise<RatedRow[]>>()
function loadBand(band: number): Promise<RatedRow[]> {
  let rows = loaded.get(band)
  if (!rows) {
    rows = fetch(`/puzzles/${band}.json`).then((res) => {
      if (!res.ok) throw new Error(`puzzles returned ${res.status}`)
      return res.json() as Promise<RatedRow[]>
    })
    loaded.set(band, rows)
    // Try again next time, rather than keep the failure.
    rows.catch(() => loaded.delete(band))
  }
  return rows
}

/** The next puzzle, kept until it's done, so the one the Puzzles page shows is the one you get. */
let upcoming: PuzzleRecord | null = null

export async function nextRated(rating: number): Promise<PuzzleRecord> {
  const done = new Set(await db.puzzleAttempts.orderBy('puzzleId').uniqueKeys()) as Set<string>
  if (upcoming && !done.has(upcoming.id)) return upcoming
  const bands = bandsNear(rating)
  try {
    // The two nearest together: a rating close to the edge of one file is as close to the next.
    let row = pickRated((await Promise.all(bands.slice(0, 2).map(loadBand))).flat(), rating, done)
    for (const band of bands.slice(2)) row ??= pickRated(await loadBand(band), rating, done)
    if (row) return (upcoming = toPuzzle(row))
  } catch {
    throw new Error("Couldn't load new puzzles. Check your connection and try again.")
  }
  throw new Error("You've done every puzzle here. That's all of them.")
}

/** The next puzzle, to show before you start on it. Null when it can't be loaded. */
export function useUpcoming(rating: number | undefined): PuzzleRecord | null | undefined {
  const [puzzle, setPuzzle] = useState<PuzzleRecord | null>()
  // Looked up again once one is done.
  const attempts = useLiveQuery(() => db.puzzleAttempts.count(), [])
  useEffect(() => {
    if (rating === undefined || attempts === undefined) return
    let live = true
    nextRated(rating).then(
      (p) => live && setPuzzle(p),
      () => live && setPuzzle(null),
    )
    return () => {
      live = false
    }
  }, [rating, attempts])
  return puzzle
}
