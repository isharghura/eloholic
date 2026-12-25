import { Chess } from 'chess.js'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type PuzzleAttempt, type PuzzleRecord } from '../db/db'
import { moveToUci, standardCastling } from '../lib/chess'
import { askLichess } from './lichessPuzzles'

/**
 * One puzzle a day: a missed tactic from your own games when you have some, else
 * lichess's puzzle of the day. The pick is kept for the whole day (in localStorage),
 * so new puzzles found during the day don't swap it. The streak counts days you did
 * a puzzle, solved or not: showing up is the habit worth keeping.
 */

const KEY = 'eloholic-daily'
const KEEP_DAYS = 60

export interface DailyEntry {
  id: string
  /** lichess's puzzle isn't in the database, so it's kept here whole. */
  puzzle?: PuzzleRecord
  done?: boolean
  solved?: boolean
}
export type DailyLog = Record<string, DailyEntry>

/** Local calendar day, "2026-12-19". */
export function dayKey(t = Date.now()): string {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function loadLog(): DailyLog {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as DailyLog
  } catch {
    return {}
  }
}

function saveLog(log: DailyLog) {
  const days = Object.keys(log).sort().slice(-KEEP_DAYS)
  localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(days.map((d) => [d, log[d]]))))
}

/** Days in a row you've done a puzzle, the daily one or any other, up to today; today not done yet doesn't break it. */
export function puzzleStreak(log: DailyLog, attempts: Pick<PuzzleAttempt, 'at'>[], now = Date.now()): number {
  const days = new Set(attempts.map((a) => dayKey(a.at)))
  for (const [day, entry] of Object.entries(log)) if (entry.done) days.add(day)
  const day = new Date(now)
  day.setHours(12, 0, 0, 0)
  if (!days.has(dayKey(day.getTime()))) day.setDate(day.getDate() - 1)
  let n = 0
  while (days.has(dayKey(day.getTime()))) {
    n++
    day.setDate(day.getDate() - 1)
  }
  return n
}

/** The streak, kept up to date as puzzles are done. Undefined until it's read. */
export function usePuzzleStreak(): number | undefined {
  return useLiveQuery(async () => puzzleStreak(loadLog(), await db.puzzleAttempts.toArray()), [])
}

/** A small, stable hash of the day, to pick the same puzzle all day. */
function seed(s: string): number {
  let h = 2166136261
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return h >>> 0
}

/** From your missed tactics: ones you haven't tried in a week first, then any. */
export function pickMine(puzzles: PuzzleRecord[], day: string, now = Date.now()): PuzzleRecord | null {
  const tactics = puzzles.filter((p) => p.source === 'mine' && p.kind === 'tactic').sort((a, b) => (a.id < b.id ? -1 : 1))
  const fresh = tactics.filter((p) => !p.lastAttempt || now - p.lastAttempt > 7 * 86400_000)
  const pool = fresh.length ? fresh : tactics
  return pool.length ? pool[seed(day) % pool.length] : null
}

async function lichessDaily(): Promise<PuzzleRecord> {
  const res = await askLichess('https://lichess.org/api/puzzle/daily')
  if (!res.ok) throw new Error(`lichess returned ${res.status}`)
  const data = (await res.json()) as { game: { pgn: string }; puzzle: { id: string; rating: number; solution: string[]; themes: string[] } }
  const chess = new Chess()
  let last = null
  for (const san of data.game.pgn.split(' ').filter(Boolean)) last = chess.move(san)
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
    gameId: `https://lichess.org/training/${data.puzzle.id}`,
    due: Date.now(),
    streak: 0,
    createdAt: Date.now(),
  }
}

/** Today's puzzle, picking it the first time it's asked for. */
export async function dailyPuzzle(now = Date.now()): Promise<PuzzleRecord> {
  const day = dayKey(now)
  const log = loadLog()
  const entry = log[day]
  if (entry?.puzzle) return entry.puzzle
  if (entry) {
    const p = await db.puzzles.get(entry.id)
    if (p) return p
  }
  const mine = pickMine(await db.puzzles.toArray(), day, now)
  const puzzle = mine ?? (await lichessDaily())
  log[day] = mine ? { id: mine.id } : { id: puzzle.id, puzzle }
  saveLog(log)
  return puzzle
}

/** Today's entry, without picking one. */
export const todayEntry = (now = Date.now()): DailyEntry | undefined => loadLog()[dayKey(now)]

export function markDailyDone(puzzleId: string, solved: boolean, now = Date.now()) {
  const day = dayKey(now)
  const log = loadLog()
  const entry = log[day]
  // Only the first try counts, and only on the daily puzzle itself.
  if (!entry || entry.id !== puzzleId || entry.done) return
  log[day] = { ...entry, done: true, solved }
  saveLog(log)
  window.dispatchEvent(new Event('eloholic-daily'))
}
