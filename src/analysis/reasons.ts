import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js'
import { PIECE_NAME, PIECE_VALUE, parseUci, playUci } from '../lib/chess'
import { exchangeGain, withTurn } from './sacrifice'

/**
 * What the engine's lines say about a move, in facts a player can check on the board.
 * Everything here has to hold in the line itself: a fork counts once the forking piece
 * takes something, and material once the trading has stopped.
 */

/**
 * Material has to change hands within the first few plies, and still be gone at the end of
 * the line. Of 98 claims checked with a deeper search (club games, depth 20 against the
 * review's 16), 77% held with the first test alone and 87% of 78 with both.
 */
const SOON = 6
const END = 14

interface Offer {
  value: number
  square: Square | null
}

/** The most the side to move can win by trading on one square, pawns included. */
function bestCapture(chess: Chess): Offer {
  const side = chess.turn()
  let best: Offer = { value: 0, square: null }
  for (const row of chess.board()) {
    for (const p of row) {
      if (!p || p.color === side || p.type === 'k' || PIECE_VALUE[p.type] <= best.value) continue
      const value = exchangeGain(chess, p.square)
      if (value > best.value) best = { value, square: p.square }
    }
  }
  return best
}

type Counts = Record<PieceSymbol, number>

function countPieces(chess: Chess, color: Color): Counts {
  const out: Counts = { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 }
  for (const row of chess.board()) for (const p of row) if (p?.color === color) out[p.type]++
  return out
}

export interface LineOutcome {
  /** Material the side gains along the line, in pawns. Negative when it loses some. */
  net: number
  /** Pieces each side is down once equal swaps are cancelled, biggest first. */
  lost: PieceSymbol[]
  won: PieceSymbol[]
  /** The side, or its opponent, comes out of the line with a new queen. */
  queens: boolean
  opponentQueens: boolean
  /** Where the opponent took the one piece lost, when that's all that happened. */
  lostOn: Square | null
}

const BIG_TO_SMALL: PieceSymbol[] = ['q', 'r', 'b', 'n', 'p']

/**
 * Material `side` wins or loses along a line, read where the captures have stopped, so a
 * trade that's only half done doesn't count. Null when the line never settles.
 */
export function lineOutcome(fen: string, line: string[], side: Color, maxPlies = SOON): LineOutcome | null {
  const chess = new Chess(fen)
  const enemy: Color = side === 'w' ? 'b' : 'w'
  const start = { mine: countPieces(chess, side), theirs: countPieces(chess, enemy) }
  let end: { mine: Counts; theirs: Counts } | null = null
  const plies = Math.min(maxPlies, line.length)
  const taken: { type: PieceSymbol; square: Square }[] = []
  for (let i = 0; i < plies; i++) {
    try {
      const m = chess.move(parseUci(line[i]))
      if (m.captured && m.color === enemy) taken.push({ type: m.captured, square: m.to })
    } catch {
      break
    }
    if (chess.inCheck()) continue
    const next = line[i + 1]
    if (next) {
      const { to, promotion } = parseUci(next)
      if (promotion || chess.get(to)) continue
    } else if (bestCapture(chess).value > 0) continue
    end = { mine: countPieces(chess, side), theirs: countPieces(chess, enemy) }
  }
  if (!end) return null

  const lost: PieceSymbol[] = []
  const won: PieceSymbol[] = []
  let net = 0
  for (const t of BIG_TO_SMALL) {
    const mine = start.mine[t] - end.mine[t]
    const theirs = start.theirs[t] - end.theirs[t]
    net += (theirs - mine) * PIECE_VALUE[t]
    for (let k = theirs; k < mine; k++) lost.push(t)
    for (let k = mine; k < theirs; k++) won.push(t)
  }
  // A knight for a bishop is an even swap.
  for (const [a, b] of [['n', 'b'], ['b', 'n']] as const) {
    while (lost.includes(a) && won.includes(b)) {
      lost.splice(lost.indexOf(a), 1)
      won.splice(won.indexOf(b), 1)
    }
  }
  const same = lost.length === 1 && !won.length ? taken.filter((t) => t.type === lost[0]) : []
  return { net, lost, won, lostOn: same.length === 1 ? same[0].square : null, queens: end.mine.q > start.mine.q, opponentQueens: end.theirs.q > start.theirs.q }
}

/**
 * The material that explains a bad move, from the engine's lines after it and after the best
 * one: the move loses some the best one keeps, or passes up some the best one wins. Null when
 * the difference is under `enough` pawns, or doesn't last to the end of the lines. `best` is
 * what the best move wins, when it wins something.
 */
export function materialReason(
  fenBefore: string,
  playedLine: string[],
  bestLine: string[],
  side: Color,
  enough: number,
): { kind: 'loses' | 'misses'; outcome: LineOutcome; best: LineOutcome | null } | null {
  const at = (plies: number) => {
    const played = lineOutcome(fenBefore, playedLine, side, plies)
    if (!played) return null
    const best = bestLine.length ? lineOutcome(fenBefore, bestLine, side, plies) : null
    const costs = (best?.net ?? 0) - played.net
    return { played, best, loses: costs >= enough && played.net <= -1, misses: costs >= enough && !!best && best.net >= 1 }
  }
  const soon = at(SOON)
  if (!soon || (!soon.loses && !soon.misses)) return null
  const end = at(END)
  if (soon.loses && end?.loses) return { kind: 'loses', outcome: soon.played, best: end.misses && soon.misses ? soon.best : null }
  if (soon.misses && end?.misses) return { kind: 'misses', outcome: soon.best!, best: soon.best }
  return null
}

function list(pieces: PieceSymbol[]): string | null {
  const kinds = [...new Set(pieces)]
  if (!kinds.length || kinds.length > 2) return null
  const parts = kinds.map((t) => {
    const n = pieces.filter((p) => p === t).length
    if (n > 3) return null
    return n === 1 ? `a ${PIECE_NAME[t]}` : `${n === 2 ? 'two' : 'three'} ${PIECE_NAME[t]}s`
  })
  return parts.includes(null) ? null : parts.join(' and ')
}

/** "a knight", "a rook for a bishop", or "material" when it takes too long to list. */
export function describeSwap(given: PieceSymbol[], got: PieceSymbol[]): string {
  const gave = list(given)
  if (!gave) return 'material'
  if (!got.length) return gave
  const back = list(got)
  return back ? `${gave} for ${back}` : 'material'
}

/**
 * The two most valuable pieces a move forks, when the line goes on to take one of the
 * forked pieces with the forking one. Null when it isn't a fork, or nothing comes of it.
 */
export function forkInLine(fen: string, line: string[]): string | null {
  const played = line.length >= 3 ? playUci(fen, line[0]) : null
  if (!played) return null
  const { chess, move } = played
  const enemy: Color = move.color === 'w' ? 'b' : 'w'
  const value = PIECE_VALUE[(move.promotion ?? move.piece) as PieceSymbol]
  const targets = chess
    .board()
    .flat()
    .filter((p) => p?.color === enemy && chess.attackers(p.square, move.color).includes(move.to))
    .map((p) => p!)
    .filter((p) => p.type === 'k' || (p.type !== 'p' && (PIECE_VALUE[p.type] > value || !chess.attackers(p.square, enemy).length)))
  if (targets.length < 2) return null

  let takes = false
  for (let i = 1; i < Math.min(line.length, 6) && !takes; i++) {
    const { from, to } = parseUci(line[i])
    // Taken, or gone somewhere else first: the fork came to nothing.
    if (i % 2 === 1 && to === move.to) return null
    if (i % 2 === 0 && from === move.to) {
      takes = targets.some((t) => t.square === to && t.type !== 'k') && !!chess.get(to)
      if (!takes) return null
    }
    try {
      chess.move(parseUci(line[i]))
    } catch {
      return null
    }
  }
  if (!takes) return null
  const names = targets
    .sort((a, b) => (PIECE_VALUE[b.type] || 100) - (PIECE_VALUE[a.type] || 100))
    .slice(0, 2)
    .map((t) => PIECE_NAME[t.type])
  return names[0] === names[1] ? `two ${names[0]}s` : `the ${names[0]} and ${names[1]}`
}

/** What the opponent could win on the spot if it were their move, before the mover replies. */
function standingThreat(before: Chess): Offer {
  if (before.inCheck()) return { value: 0, square: null }
  return bestCapture(withTurn(before, before.turn() === 'w' ? 'b' : 'w'))
}

/** The piece the opponent can simply take on `square`, if nothing gets it back. */
export function hangingPiece(after: Chess, square: Square): PieceSymbol | null {
  const p = after.get(square)
  return p && p.color !== after.turn() && exchangeGain(after, square) >= PIECE_VALUE[p.type] ? p.type : null
}

/** Whether the piece on `square` could already be won before the move. */
export function wasHanging(fenBefore: string, square: Square): boolean {
  const before = new Chess(fenBefore)
  if (before.inCheck()) return false
  const enemy: Color = before.turn() === 'w' ? 'b' : 'w'
  return before.get(square)?.color === before.turn() && exchangeGain(withTurn(before, enemy), square) > 0
}

const isMinor = (t: PieceSymbol) => t === 'n' || t === 'b'
const homeRank = (c: Color) => (c === 'w' ? '1' : '8')

/** What a move threatens to win next that it couldn't win before. */
function threatOf(before: Chess, after: Chess): Offer {
  const none: Offer = { value: 0, square: null }
  if (after.inCheck() || after.isGameOver()) return none
  const offer = bestCapture(withTurn(after, before.turn()))
  if (!offer.square) return none
  const had = before.get(offer.square) ? exchangeGain(before, offer.square) : 0
  return offer.value > had ? offer : none
}

/** Whether a move threatens mate next. */
function threatensMate(before: Chess, after: Chess): boolean {
  if (after.inCheck() || after.isGameOver()) return false
  return withTurn(after, before.turn())
    .moves()
    .some((san) => san.endsWith('#'))
}

/**
 * What the engine's move does that the played one doesn't, to follow "Best was Nf3,".
 * Null when nothing simple sets them apart.
 */
export function ideaOf(fenBefore: string, bestUci: string, playedUci: string, bestPv: string[] = [], replyPv: string[] = []): string | null {
  const best = playUci(fenBefore, bestUci)
  const played = playUci(fenBefore, playedUci)
  if (!best || !played) return null
  const before = new Chess(fenBefore)
  const side = before.turn()

  if (threatensMate(before, best.chess) && !threatensMate(before, played.chess)) return 'which threatens mate'

  const danger = standingThreat(before)
  if (danger.square && !best.move.captured && exchangeGain(played.chess, danger.square) > 0 && played.move.from !== danger.square) {
    const name = PIECE_NAME[before.get(danger.square)!.type]
    const left = bestCapture(best.chess).value
    if (left < danger.value) {
      if (best.move.from === danger.square) return `which gets the ${name} out of danger`
      if (exchangeGain(best.chess, danger.square) === 0) return `which protects the ${name} on ${danger.square}`
    }
  }

  const castles = (m: { isKingsideCastle(): boolean; isQueensideCastle(): boolean }) => m.isKingsideCastle() || m.isQueensideCastle()
  if (castles(best.move) && !castles(played.move)) return 'which gets the king safe'

  // A piece about to be taken off threatens nothing.
  const swapped = !!bestPv[1] && parseUci(bestPv[1]).to === best.move.to
  const mine = swapped ? { value: 0, square: null } : threatOf(before, best.chess)
  const theirs = mine.square ? threatOf(before, played.chess) : mine
  if (mine.square && !(theirs.square === mine.square && theirs.value >= mine.value))
    return `which threatens the ${PIECE_NAME[best.chess.get(mine.square)!.type]} on ${mine.square}`

  const queensGone = (line: string[]) => {
    const chess = new Chess(fenBefore)
    for (const uci of line.slice(0, 4)) {
      try {
        chess.move(parseUci(uci))
      } catch {
        break
      }
    }
    return countPieces(chess, 'w').q + countPieces(chess, 'b').q === 0
  }
  const hasQueens = countPieces(before, 'w').q === 1 && countPieces(before, 'b').q === 1
  if (hasQueens && queensGone(bestPv) && !queensGone([playedUci, ...replyPv])) return 'which trades queens'

  const develops = (m: { piece: PieceSymbol; from: Square; to: Square }) =>
    isMinor(m.piece) && m.from[1] === homeRank(side) && m.to[1] !== homeRank(side)
  if (Number(before.fen().split(' ')[5]) <= 15 && develops(best.move) && !develops(played.move))
    return `which develops the ${PIECE_NAME[best.move.piece]}`

  const openFile = (file: string) => {
    for (let r = 1; r <= 8; r++) if (before.get(`${file}${r}` as Square)?.type === 'p') return false
    return true
  }
  const takesFile = (m: { piece: PieceSymbol; from: Square; to: Square }) => m.piece === 'r' && !openFile(m.from[0]) && openFile(m.to[0])
  if (takesFile(best.move) && !takesFile(played.move)) return 'which puts the rook on an open file'
  return null
}

/** How a position stands for a side, from its expected points. A pawn up is "better", three "winning". */
function standing(ep: number): number {
  return ep >= 0.75 ? 4 : ep >= 0.59 ? 3 : ep > 0.41 ? 2 : ep > 0.25 ? 1 : 0
}
const STANDING = ['losing', 'worse', 'about equal', 'better', 'winning']

/** "White goes from winning to only better." Null when the move doesn't change how the game stands. */
export function standingShift(color: Color, epBefore: number, epAfter: number): string | null {
  const from = standing(epBefore)
  const to = standing(epAfter)
  return to < from ? `${color === 'w' ? 'White' : 'Black'} goes from ${STANDING[from]} to ${to === 3 ? 'only ' : ''}${STANDING[to]}.` : null
}
