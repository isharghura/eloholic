import { Chess } from 'chess.js'
import type { GameRecord } from '../db/db'
import { openingFromSans, timeClassFromControl } from '../import/pgn'
import type { HumanMove } from '../maia/encode'

// A bot that plays like a human of a given rating: it samples its move from
// Maia's prediction of what players at that rating play.

/**
 * Pick a move from Maia's probabilities. Moves under 2% are dropped (they are
 * mostly noise), and `temperature` < 1 sharpens the choice toward the most
 * likely human move, > 1 makes the bot more erratic.
 */
export function pickMove(moves: HumanMove[], rand: () => number = Math.random, temperature = 1): HumanMove | null {
  if (moves.length === 0) return null
  const sorted = [...moves].sort((a, b) => b.p - a.p)
  const kept = sorted.filter((m, i) => i === 0 || m.p >= 0.02)
  const weights = kept.map((m) => Math.pow(Math.max(m.p, 1e-9), 1 / Math.max(0.05, temperature)))
  const sum = weights.reduce((s, w) => s + w, 0)
  let r = rand() * sum
  for (let i = 0; i < kept.length; i++) {
    r -= weights[i]
    if (r <= 0) return kept[i]
  }
  return kept[kept.length - 1]
}

/** How long the bot "thinks", in ms: quicker in easy positions and when short of time. */
export function thinkTime(opts: { topP: number; clockMs: number | null; rand?: () => number }): number {
  const rand = opts.rand ?? Math.random
  // An obvious move (one choice most humans make) comes fast.
  const base = opts.topP > 0.7 ? 350 : opts.topP > 0.4 ? 800 : 1400
  const ms = base + rand() * base
  return opts.clockMs === null ? ms : Math.min(ms, opts.clockMs / 30)
}

export interface Outcome {
  result: '1-0' | '0-1' | '1/2-1/2'
  termination: string
}

/** What counts as the same position for a draw by repetition: all of a FEN but its move counters. */
const samePosition = (fen: string) => fen.split(' ').slice(0, 4).join(' ')

/** The game's result, or null if it goes on. `fens`: every position so far, this one last, to see repetitions. */
export function outcomeOf(chess: Chess, fens: string[] = []): Outcome | null {
  if (chess.isCheckmate()) return { result: chess.turn() === 'w' ? '0-1' : '1-0', termination: 'checkmate' }
  if (chess.isStalemate()) return { result: '1/2-1/2', termination: 'stalemate' }
  if (chess.isInsufficientMaterial()) return { result: '1/2-1/2', termination: 'insufficient material' }
  const now = samePosition(chess.fen())
  if (fens.filter((f) => samePosition(f) === now).length >= 3) return { result: '1/2-1/2', termination: 'repetition' }
  if (chess.isDrawByFiftyMoves()) return { result: '1/2-1/2', termination: '50-move rule' }
  return null
}

/** A game played on from a position in a review. */
export interface FromReview {
  fen: string
  color: 'white' | 'black'
  /** Your rating in the reviewed game, when it's known: the bot plays at that level. */
  rating?: number
  /** The review to go back to, at the move it left from. */
  back: string
}

/** The address of a bot game from a position in a review. Holding it all, it survives a reload. */
export function playFromHere(o: FromReview): string {
  const q = new URLSearchParams({ fen: o.fen, color: o.color, back: o.back })
  if (o.rating) q.set('rating', String(o.rating))
  return `/play?${q}`
}

/** Reads such an address. Null when it isn't one, or the game is already over in that position. */
export function readFromHere(q: URLSearchParams): FromReview | null {
  const fen = q.get('fen')
  if (!fen) return null
  try {
    if (outcomeOf(new Chess(fen))) return null
  } catch {
    return null
  }
  const back = q.get('back') ?? ''
  return { fen, color: q.get('color') === 'black' ? 'black' : 'white', rating: Number(q.get('rating')) || undefined, back: back.startsWith('/review/') ? back : '/' }
}

/** The bot's rating nearest to a player's: Maia knows 600–2600. */
export const botRatingFor = (rating: number) => Math.max(600, Math.min(2600, Math.round(rating / 50) * 50))

export const TIME_CONTROLS = [
  { id: '-', label: 'No clock' },
  { id: '60+0', label: '1 min' },
  { id: '180+2', label: '3 | 2' },
  { id: '300+0', label: '5 min' },
  { id: '600+0', label: '10 min' },
  { id: '900+10', label: '15 | 10' },
] as const

export function clockOf(tc: string): { base: number; inc: number } | null {
  if (tc === '-') return null
  const [base, inc] = tc.split('+').map(Number)
  return { base: base * 1000, inc: (inc || 0) * 1000 }
}

const clk = (ms: number) => {
  const s = Math.max(0, ms / 1000)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return `${h}:${String(m).padStart(2, '0')}:${(s % 60).toFixed(1).padStart(4, '0')}`
}

/** Build the saved game: a PGN (with clock comments when timed) and its record. */
export function botGameRecord(opts: {
  /** The position it started from, when that isn't the usual one. */
  startFen?: string
  sans: string[]
  /** Clock after each move, in ms, when the game was timed. */
  clocks: number[] | null
  userColor: 'white' | 'black'
  userName: string
  userRating?: number
  botRating: number
  timeControl: string
  outcome: Outcome
  date: number
}): GameRecord {
  const c = new Chess(opts.startFen)
  const botName = `Maia bot ${opts.botRating}`
  const white = opts.userColor === 'white' ? { name: opts.userName, rating: opts.userRating } : { name: botName, rating: opts.botRating }
  const black = opts.userColor === 'black' ? { name: opts.userName, rating: opts.userRating } : { name: botName, rating: opts.botRating }
  const d = new Date(opts.date)
  const headers: Record<string, string> = {
    Event: 'Eloholic vs Maia',
    Site: 'Eloholic',
    Date: `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`,
    White: white.name,
    Black: black.name,
    Result: opts.outcome.result,
    TimeControl: opts.timeControl,
    Termination: opts.outcome.termination,
  }
  if (white.rating) headers.WhiteElo = String(white.rating)
  if (black.rating) headers.BlackElo = String(black.rating)
  for (const [k, v] of Object.entries(headers)) c.setHeader(k, v)
  opts.sans.forEach((san, i) => {
    c.move(san)
    if (opts.clocks?.[i] !== undefined) c.setComment(`[%clk ${clk(opts.clocks[i])}]`)
  })
  const opening = openingFromSans(opts.sans, opts.startFen)
  const won = (opts.outcome.result === '1-0') === (opts.userColor === 'white')
  return {
    id: `pgn:bot-${opts.date.toString(36)}`,
    platform: 'pgn',
    owner: '',
    white,
    black,
    result: opts.outcome.result,
    userColor: opts.userColor,
    userResult: opts.outcome.result === '1/2-1/2' ? 'draw' : won ? 'win' : 'loss',
    termination: opts.outcome.termination,
    timeClass: timeClassFromControl(opts.timeControl),
    timeControl: opts.timeControl,
    rated: false,
    date: opts.date,
    eco: opening?.eco,
    opening: opening?.name,
    pgn: c.pgn(),
    plies: opts.sans.length,
  }
}
