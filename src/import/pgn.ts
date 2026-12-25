import { Chess } from 'chess.js'
import type { GameRecord, TimeClass } from '../db/db'
import { identifyOpening } from '../openings/book'

/** SAN tokens from a PGN's movetext (comments, variations and NAGs stripped). */
export function sanTokens(pgn: string): string[] {
  const body = pgn.replace(/^\s*\[[^\]]*\]\s*$/gm, '')
  let text = body.replace(/\{[^}]*\}/g, ' ').replace(/;[^\n]*/g, ' ')
  // Remove nested variations.
  let prev = ''
  while (prev !== text) {
    prev = text
    text = text.replace(/\([^()]*\)/g, ' ')
  }
  return text
    .replace(/\$\d+/g, ' ')
    .replace(/\d+\.(\.\.)?/g, ' ')
    .split(/\s+/)
    .filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t))
}

/** Headers of a PGN as a plain object. */
export function pgnHeaders(pgn: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of pgn.matchAll(/^\s*\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/gm)) out[m[1]] = m[2]
  return out
}

/** Identify the opening by replaying the first moves against the lichess book (book must be loaded). */
export function openingFromSans(sans: string[], startFen?: string): { eco: string; name: string } | null {
  const chess = new Chess(startFen)
  const fens: string[] = []
  for (const san of sans.slice(0, 30)) {
    try {
      chess.move(san)
    } catch {
      break
    }
    fens.push(chess.fen())
  }
  return identifyOpening(fens)
}

/** Clock times (seconds remaining) per ply from `[%clk h:mm:ss]` comments. */
export function parseClocks(pgn: string): number[] {
  const out: number[] = []
  for (const m of pgn.matchAll(/\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/g))
    out.push(Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]))
  return out
}

export function timeClassFromControl(tc?: string): TimeClass {
  if (!tc || tc === '-') return 'unknown'
  if (tc.includes('/')) return 'daily'
  const [base, inc] = tc.split('+').map(Number)
  if (Number.isNaN(base)) return 'unknown' // "?", as in chess.com's bot games
  const est = base + 40 * (inc || 0)
  if (est < 180) return 'bullet'
  if (est < 480) return 'blitz'
  if (est < 1500) return 'rapid'
  return 'classical'
}

function hash(s: string): string {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

/** Build a game record from a pasted PGN. Throws if the PGN doesn't parse. */
/**
 * When the game was played, in ms. With a UTC time it's that exact moment; a bare date
 * becomes local midnight, so "1858.11.02" shows as Nov 2 in every time zone (parsing it
 * as UTC midnight showed Nov 1 west of Greenwich).
 */
export function pgnDate(h: Record<string, string | undefined>): number | undefined {
  const utc = /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(h.UTCDate ?? '')
  const time = /^(\d{2}):(\d{2}):(\d{2})$/.exec(h.UTCTime ?? '')
  if (utc && time) return Date.UTC(+utc[1], +utc[2] - 1, +utc[3], +time[1], +time[2], +time[3])
  const d = utc ?? /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(h.Date ?? '')
  return d ? new Date(+d[1], +d[2] - 1, +d[3]).getTime() : undefined
}

export function gameFromPgn(pgn: string): GameRecord {
  const chess = new Chess()
  chess.loadPgn(pgn.trim(), { strict: false })
  const h = chess.getHeaders()
  const sans = chess.history()
  if (sans.length === 0) throw new Error('No moves found in that PGN')
  const result = (['1-0', '0-1', '1/2-1/2'].includes(h.Result) ? h.Result : '*') as GameRecord['result']
  // Never later than now: chess.com can date a bot game by the UTC day alone, which may be tomorrow here.
  const date = Math.min(pgnDate(h) ?? Infinity, Date.now())
  const opening = openingFromSans(sans, h.FEN)
  return {
    id: `pgn:${hash(pgn)}`,
    platform: 'pgn',
    owner: '',
    url: h.Link || h.Site?.startsWith('http') ? h.Link || h.Site : undefined,
    white: { name: h.White || 'White', rating: Number(h.WhiteElo) || undefined },
    black: { name: h.Black || 'Black', rating: Number(h.BlackElo) || undefined },
    result,
    termination: h.Termination,
    timeClass: timeClassFromControl(h.TimeControl),
    timeControl: h.TimeControl,
    date,
    eco: opening?.eco ?? h.ECO,
    opening: opening?.name ?? h.Opening,
    pgn: chess.pgn(),
    plies: sans.length,
  }
}
