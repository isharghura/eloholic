import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js'

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

/** Position identity without the halfmove/fullmove counters. */
export const fenKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ')

export const PIECE_VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
export const PIECE_NAME: Record<PieceSymbol, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
}

export function parseUci(uci: string) {
  return {
    from: uci.slice(0, 2) as Square,
    to: uci.slice(2, 4) as Square,
    promotion: (uci[4] as PieceSymbol | undefined) ?? undefined,
  }
}

export const moveToUci = (m: Pick<Move, 'from' | 'to' | 'promotion'>) => m.from + m.to + (m.promotion ?? '')

/** Play a UCI move on a copy of `fen`. Returns null if illegal. */
export function playUci(fen: string, uci: string): { move: Move; chess: Chess } | null {
  const chess = new Chess(fen)
  try {
    const move = chess.move(parseUci(uci))
    return { move, chess }
  } catch {
    return null
  }
}

const KING_TAKES_ROOK: Record<string, string> = { e1h1: 'e1g1', e1a1: 'e1c1', e8h8: 'e8g8', e8a8: 'e8c8' }

/**
 * lichess writes castling as the king taking its own rook (e1h1). Rewrite it the way
 * the rest of the app has it (e1g1). Returns `line` itself when nothing changes.
 */
export function standardCastling(fen: string, line: string[]): string[] {
  if (!line.some((uci) => uci in KING_TAKES_ROOK)) return line
  const chess = new Chess(fen)
  const out = [...line]
  let changed = false
  for (let i = 0; i < line.length; i++) {
    // A rook or queen can really go from e1 to h1, so look at what's moving.
    if (line[i] in KING_TAKES_ROOK && chess.get(line[i].slice(0, 2) as Square)?.type === 'k') {
      out[i] = KING_TAKES_ROOK[line[i]]
      changed = true
    }
    try {
      chess.move(parseUci(out[i]))
    } catch {
      break
    }
  }
  return changed ? out : line
}

/** Convert a UCI line to SAN, stopping at the first illegal move. */
export function uciLineToSan(fen: string, line: string[], max = line.length): string[] {
  const chess = new Chess(fen)
  const out: string[] = []
  for (const uci of line.slice(0, max)) {
    try {
      out.push(chess.move(parseUci(uci)).san)
    } catch {
      break
    }
  }
  return out
}

/** Points of material White is ahead by on the board (behind, when negative). */
export function materialBalance(chess: Chess): number {
  let total = 0
  for (const row of chess.board())
    for (const sq of row) if (sq) total += (sq.color === 'w' ? 1 : -1) * PIECE_VALUE[sq.type]
  return total
}

/** The order captured pieces are shown in. */
const CAPTURED_ORDER: PieceSymbol[] = ['p', 'n', 'b', 'r', 'q']

/**
 * The pieces each side has captured over a run of positions, one move apart, cheapest first.
 * Read off the moves rather than the last position, where a promoted pawn would look captured.
 */
export function capturedPieces(fens: readonly string[]): Record<'w' | 'b', PieceSymbol[]> {
  const taken: Record<'w' | 'b', PieceSymbol[]> = { w: [], b: [] }
  const count = (fen: string, letter: string) => fen.split(' ', 1)[0].split(letter).length - 1
  for (let i = 1; i < fens.length; i++) {
    const mover = fens[i - 1].split(' ')[1] as 'w' | 'b'
    // A move only ever takes a piece of the other side's off the board.
    const lost = CAPTURED_ORDER.find((t) => {
      const letter = mover === 'w' ? t : t.toUpperCase()
      return count(fens[i], letter) < count(fens[i - 1], letter)
    })
    if (lost) taken[mover].push(lost)
  }
  for (const side of [taken.w, taken.b]) side.sort((a, b) => CAPTURED_ORDER.indexOf(a) - CAPTURED_ORDER.indexOf(b))
  return taken
}

/** Legal destinations in chessground's format. */
export function legalDests(chess: Chess): Map<string, string[]> {
  const dests = new Map<string, string[]>()
  for (const m of chess.moves({ verbose: true })) {
    const list = dests.get(m.from) ?? []
    list.push(m.to)
    dests.set(m.from, list)
  }
  return dests
}

export const colorName = (c: 'w' | 'b') => (c === 'w' ? 'white' : 'black')

export type Phase = 'opening' | 'middlegame' | 'endgame'
export const PHASES: Phase[] = ['opening', 'middlegame', 'endgame']

/** Knights, bishops, rooks and queens on the board (both sides). */
export const officerCount = (fen: string) => fen.split(' ')[0].replace(/[^nbrqNBRQ]/g, '').length

/** Game phase of the move played at `ply` (1-based) from `fen`. */
export function phaseOf(ply: number, fen: string): Phase {
  if (ply <= 24) return 'opening'
  return officerCount(fen) <= 6 ? 'endgame' : 'middlegame'
}
