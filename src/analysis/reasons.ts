import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js'
import { PIECE_NAME, PIECE_VALUE, parseUci, playUci } from '../lib/chess'
import { captureGain, exchangeGain, exchangeOffer, withTurn } from './sacrifice'

/**
 * What the engine's lines say about a move, in facts a player can check on the board.
 * Everything here has to hold in the line itself: a fork counts once the forking piece
 * takes something, and material once the trading has stopped.
 */

/**
 * Material has to change hands within the first few plies, and stay gone at every checkpoint
 * to the end of the line: a pawn that's back four plies later was never lost.
 */
const AT_ONCE = 4
const SOON = 6
const END = 14
const CHECKPOINTS = [8, 10, 12, END]

interface Offer {
  value: number
  square: Square | null
}

/** Drawn on the board from one square to another. */
export type Arrow = [from: Square, to: Square]

/** What a move does, to follow its name ("threatens the knight on f6"), and the arrows that show it. */
export interface Idea {
  says: string
  arrows: Arrow[]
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
  const later = CHECKPOINTS.map(at)
  const lasts = (kind: 'loses' | 'misses') => soon[kind] && later.every((l) => l?.[kind])
  // "Best was Nd2, which wins a pawn" is only an aside: say it when it happens at once.
  if (lasts('loses')) return { kind: 'loses', outcome: soon.played, best: lasts('misses') && at(AT_ONCE)?.misses ? soon.best : null }
  if (lasts('misses')) return { kind: 'misses', outcome: soon.best!, best: soon.best }
  return null
}

/** Whether a side comes out of a line at least a pawn (or `least`) up, and stays so to the end of it. */
export function winsInLine(fen: string, line: string[], side: Color, least = 1): boolean {
  return [SOON, ...CHECKPOINTS].every((plies) => (lineOutcome(fen, line, side, plies)?.net ?? 0) >= least)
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

/** The two pieces a move forks, named: "the king and rook". Null when it isn't a fork that comes to something. */
export const forkInLine = (fen: string, line: string[]): string | null => forkIdea(fen, line)?.says ?? null

/**
 * The two most valuable pieces a move forks, when the line goes on to take one of the
 * forked pieces with the forking one. Null when it isn't a fork, or nothing comes of it.
 */
export function forkIdea(fen: string, line: string[]): Idea | null {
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
  const two = targets.sort((a, b) => (PIECE_VALUE[b.type] || 100) - (PIECE_VALUE[a.type] || 100)).slice(0, 2)
  const names = two.map((t) => PIECE_NAME[t.type])
  return { says: names[0] === names[1] ? `two ${names[0]}s` : `the ${names[0]} and ${names[1]}`, arrows: two.map((t) => [move.to, t.square]) }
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

/** Squares the king of the side to move could step to, counting to `max`. */
function kingSquares(chess: Chess, max: number): number {
  const side = chess.turn()
  const [king] = chess.findPiece({ type: 'k', color: side })
  let free = 0
  for (const file of [-1, 0, 1]) {
    for (const rank of [-1, 0, 1]) {
      const f = String.fromCharCode(king.charCodeAt(0) + file)
      const r = Number(king[1]) + rank
      if ((!file && !rank) || f < 'a' || f > 'h' || r < 1 || r > 8) continue
      const to = `${f}${r}` as Square
      if (chess.get(to)?.color !== side && !chess.isAttacked(to, side === 'w' ? 'b' : 'w') && ++free > max) return free
    }
  }
  return free
}

/**
 * The mate a move threatens to give next. Trying every move for mate is slow, so it only looks
 * when the king is short of squares, which misses the odd mate but never invents one.
 */
function mateNext(before: Chess, after: Chess): Arrow | null {
  if (after.inCheck() || after.isGameOver() || kingSquares(after, 2) > 2) return null
  const chess = withTurn(after, before.turn())
  const mate = chess.moves().find((san) => san.endsWith('#'))
  if (!mate) return null
  const { from, to } = chess.move(mate)
  return [from, to]
}

const threatensMate = (before: Chess, after: Chess) => mateNext(before, after) !== null

/** The piece of `by` that would take on `square`: the one on `first` if it can, else the cheapest that can. */
function takerOf(after: Chess, by: Color, square: Square, first: Square): Square | null {
  const chess = withTurn(after, by)
  const worth = (from: Square) => (from === first ? 0 : PIECE_VALUE[chess.get(from)!.type] || 100)
  const from = chess.attackers(square, by).sort((a, b) => worth(a) - worth(b))
  // A pinned piece takes nothing. Queening as it takes changes nothing here.
  return from.find((f) => playUci(chess.fen(), f + square) ?? playUci(chess.fen(), `${f}${square}q`)) ?? null
}

/**
 * Whether the engine's line shows a threat to be empty: its reply leaves the piece there to be
 * taken, and the move after that isn't the capture. `line` starts with the reply. On 399 threats
 * from club games, each tried out by letting the mover take at once, 88% won something without
 * this and 92% with it (2027-01-02).
 */
function emptyThreat(after: Chess, line: string[], target: Square): boolean {
  const reply = line[0] ? playUci(after.fen(), line[0]) : null
  if (!reply || !line[1] || reply.chess.inCheck()) return false
  return reply.chess.get(target)?.color === after.turn() && exchangeGain(reply.chess, target) > 0 && parseUci(line[1]).to !== target
}

/** The squares in a line from `from`, up to and including the first piece in the way. */
function along(chess: Chess, from: Square, file: number, rank: number): Square[] {
  const out: Square[] = []
  for (let f = fileOf(from) + file, r = Number(from[1]) + rank; f >= 97 && f <= 104 && r >= 1 && r <= 8; f += file, r += rank) {
    const square = `${String.fromCharCode(f)}${r}` as Square
    out.push(square)
    if (chess.get(square)) break
  }
  return out
}

/** The corner each fianchettoed bishop looks at. */
const LONG_DIAGONAL: Partial<Record<Square, Square>> = { b2: 'h8', g2: 'a8', b7: 'h1', g7: 'a1' }

/**
 * What a bishop or knight coming out looks at: a fianchettoed bishop the corner at the end of
 * its diagonal, another bishop the best enemy piece in its way, a knight a square in the centre.
 */
function developsTo(after: Chess, m: Move): Arrow[] {
  const ahead = m.color === 'w' ? 1 : -1
  if (m.piece === 'b') {
    const corner = m.to[1] === (m.color === 'w' ? '2' : '7') && LONG_DIAGONAL[m.to]
    if (corner) return [[m.to, corner]]
    const hit = [-1, 1]
      .map((file) => along(after, m.to, file, ahead).at(-1))
      .filter((s): s is Square => !!s && after.get(s)?.color === enemyOf(m.color))
      .sort((a, b) => (PIECE_VALUE[after.get(b)!.type] || 100) - (PIECE_VALUE[after.get(a)!.type] || 100))
    return hit.length ? [[m.to, hit[0]]] : []
  }
  // The far half of the centre first, then a square with something of theirs on it.
  const worth = (s: Square) => (s[1] === (m.color === 'w' ? '5' : '4') ? 2 : 0) + (after.get(s) ? 1 : 0)
  const centre = CENTRE.filter((s) => after.attackers(s, m.color).includes(m.to) && after.get(s)?.color !== m.color).sort((a, b) => worth(b) - worth(a))
  return centre.length ? [[m.to, centre[0]]] : []
}

/**
 * The opponent's reply to a bad move, when it threatens something it couldn't have
 * threatened after the best move: "mate", or the piece it hits.
 */
export function newThreat(fenBefore: string, playedUci: string, reply: string[], bestUci: string): { what: string; value: number } | null {
  const played = playUci(fenBefore, playedUci)
  const best = playUci(fenBefore, bestUci)
  const answer = played && reply.length ? playUci(played.chess.fen(), reply[0]) : null
  if (!played || !best || !answer || goneFirst(played.chess.fen(), reply)) return null
  const same = playUci(best.chess.fen(), reply[0])
  if (threatensMate(played.chess, answer.chess)) return same && threatensMate(best.chess, same.chess) ? null : { what: 'mate', value: 100 }
  const threat = threatOf(played.chess, answer.chess)
  if (!threat.square) return null
  const either = same ? threatOf(best.chess, same.chess) : null
  if (either && either.square === threat.square && either.value >= threat.value) return null
  return { what: `the ${PIECE_NAME[answer.chess.get(threat.square)!.type]} on ${threat.square}`, value: threat.value }
}

/** What a capture does on its own square: wins the piece, or trades it off. Null for other moves. */
export function captureDoes(fenBefore: string, line: string[], takesBack: boolean): string | null {
  const played = playUci(fenBefore, line[0])
  if (!played?.move.captured || played.move.promotion) return null
  const { move } = played
  const captured = PIECE_NAME[move.captured!]
  if (takesBack) return `takes back the ${captured}`
  const outcome = lineOutcome(fenBefore, line, move.color)
  if (outcome && winsInLine(fenBefore, line, move.color) && captureGain(played.chess.fen(), move.to, move.captured!) >= 1)
    return `wins ${describeSwap(outcome.won, outcome.lost)}`
  if (!takenBack(line)) return null
  if (move.piece === move.captured) return `trades ${captured}s`
  return PIECE_VALUE[move.piece] === PIECE_VALUE[move.captured!] ? `trades a ${PIECE_NAME[move.piece]} for a ${captured}` : null
}

/** Whether the piece that makes the line's first move is taken at once. */
const takenBack = (line: string[]) => !!line[1] && parseUci(line[1]).to === parseUci(line[0]).to

/**
 * Whether that piece can't carry out a threat, because it's taken first. A pawn taken and
 * replaced by another (d5, exd5 exd5) still hits what the first one did.
 */
function goneFirst(fen: string, line: string[]): boolean {
  const played = playUci(fen, line[0])
  if (!played) return true
  const { to } = played.move
  if (!takenBack(line)) return exchangeGain(played.chess, to) > 0
  if (played.move.piece !== 'p' || !line[2] || parseUci(line[2]).to !== to) return true
  const taken = playUci(played.chess.fen(), line[1])
  return !taken || playUci(taken.chess.fen(), line[2])?.move.piece !== 'p'
}

/**
 * What the engine's move does that the played one doesn't, to follow "Best was Nf3, which".
 * With no played move, what the move does compared with passing. Null when nothing simple
 * stands out.
 */
export function ideaOf(fenBefore: string, bestUci: string, playedUci: string | null, bestPv: string[] = [], replyPv: string[] = []): Idea | null {
  const best = playUci(fenBefore, bestUci)
  const played = playedUci ? playUci(fenBefore, playedUci) : null
  if (!best || (playedUci && !played)) return null
  const before = new Chess(fenBefore)
  const side = before.turn()

  const to = best.move.to
  const mate = mateNext(before, best.chess)
  if (mate && !(played && threatensMate(before, played.chess))) return { says: 'threatens mate', arrows: [mate] }

  const danger = standingThreat(before)
  if (danger.square && !best.move.captured && !(played && (exchangeGain(played.chess, danger.square) === 0 || played.move.from === danger.square))) {
    const name = PIECE_NAME[before.get(danger.square)!.type]
    const left = bestCapture(best.chess).value
    if (left < danger.value) {
      if (best.move.from === danger.square) return { says: `gets the ${name} out of danger`, arrows: [] }
      // By guarding it, or by standing in the way.
      const guards = best.chess.attackers(danger.square, side).includes(to)
      if (exchangeGain(best.chess, danger.square) === 0) return { says: `protects the ${name} on ${danger.square}`, arrows: guards ? [[to, danger.square]] : [] }
    }
  }

  const castles = (m: { isKingsideCastle(): boolean; isQueensideCastle(): boolean }) => m.isKingsideCastle() || m.isQueensideCastle()
  if (castles(best.move) && !(played && castles(played.move))) return { says: 'gets the king safe', arrows: [] }

  // A piece about to be taken off threatens nothing.
  const mine = goneFirst(fenBefore, bestPv.length ? bestPv : [bestUci]) ? { value: 0, square: null } : threatOf(before, best.chess)
  const theirs = mine.square && played ? threatOf(before, played.chess) : null
  if (mine.square && !(theirs && theirs.square === mine.square && theirs.value >= mine.value)) {
    const taker = takerOf(best.chess, side, mine.square, to)
    return { says: `threatens the ${PIECE_NAME[best.chess.get(mine.square)!.type]} on ${mine.square}`, arrows: taker && !emptyThreat(best.chess, bestPv.slice(1), mine.square) ? [[taker, mine.square]] : [] }
  }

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
  if (hasQueens && queensGone(bestPv) && !(playedUci && queensGone([playedUci, ...replyPv]))) return { says: 'trades queens', arrows: [] }

  const develops = (m: { piece: PieceSymbol; from: Square; to: Square }) =>
    isMinor(m.piece) && m.from[1] === homeRank(side) && m.to[1] !== homeRank(side)
  if (Number(before.fen().split(' ')[5]) <= 15 && develops(best.move) && !(played && develops(played.move)))
    return { says: `develops the ${PIECE_NAME[best.move.piece]}`, arrows: developsTo(best.chess, best.move) }

  const openFile = (file: string) => {
    for (let r = 1; r <= 8; r++) if (before.get(`${file}${r}` as Square)?.type === 'p') return false
    return true
  }
  const takesFile = (m: { piece: PieceSymbol; from: Square; to: Square }) => m.piece === 'r' && !openFile(m.from[0]) && openFile(m.to[0])
  if (takesFile(best.move) && !(played && takesFile(played.move))) {
    const end = along(best.chess, to, 0, side === 'w' ? 1 : -1).at(-1)
    return { says: 'puts the rook on an open file', arrows: end ? [[to, end]] : [] }
  }
  return null
}

/** How far a quiet reason has to hold in the engine's lines, and the shortest line worth reading. */
const QUIET_END = 10
const QUIET_MIN = 6
/** Reasons about the opening stop counting after this move. */
const OPENING_MOVES = 15
const CENTRE: Square[] = ['d4', 'e4', 'd5', 'e5']

const enemyOf = (c: Color): Color => (c === 'w' ? 'b' : 'w')
const fileOf = (square: Square) => square.charCodeAt(0)

/** The first moves of a line, as far as they can be played. */
function playLine(fen: string, line: string[]): Move[] {
  const chess = new Chess(fen)
  const out: Move[] = []
  for (const uci of line.slice(0, QUIET_END)) {
    try {
      out.push(chess.move(parseUci(uci)))
    } catch {
      break
    }
  }
  return out
}

/** Whether all that's gone from one position to another is a bishop of `side`, one of two, for a knight. */
function pairBroken(before: Chess, after: Chess, side: Color): boolean {
  const gone = (color: Color) => {
    const [then, now] = [countPieces(before, color), countPieces(after, color)]
    return { n: then.n - now.n, b: then.b - now.b }
  }
  const [mine, theirs] = [gone(side), gone(enemyOf(side))]
  return countPieces(before, side).b === 2 && mine.b === 1 && mine.n === 0 && theirs.n === 1 && theirs.b === 0
}

/** Where `side` settles a knight in the other half with its next two moves: guarded by a pawn, and where no pawn can chase it. */
function outpost(line: Move[], side: Color): Square | null {
  for (const i of [1, 3]) {
    const m = line[i]
    if (m?.piece !== 'n' || m.captured || !(side === 'w' ? '56' : '43').includes(m.to[1])) continue
    const chess = new Chess(m.after)
    const guarded = chess.attackers(m.to, side).some((from) => chess.get(from)!.type === 'p')
    const ahead = (square: Square) => (side === 'w' ? square[1] > m.to[1] : square[1] < m.to[1])
    const chased = chess.board().flat().some((p) => p?.type === 'p' && p.color !== side && Math.abs(fileOf(p.square) - fileOf(m.to)) === 1 && ahead(p.square))
    if (guarded && !chased && !line.slice(i + 1).some((next) => next.to === m.to || next.from === m.to)) return m.to
  }
  return null
}

/** Pushing the pawn right in front of the mover's own castled king, with the enemy queen there to use it. */
function weakensKing(before: Chess, m: Move): boolean {
  const [king] = before.findPiece({ type: 'k', color: m.color })
  const front = 'gh'.includes(king[0]) ? 'g' : 'ab'.includes(king[0]) ? 'b' : null
  return m.piece === 'p' && !m.captured && m.from[0] === front && king[1] === homeRank(m.color) && countPieces(before, enemyOf(m.color)).q > 0
}

/** Whether a side's king is still in the middle at the end of a line, with queens on and the d- or e-file open. */
function kingInCentre(end: Chess, side: Color): boolean {
  const pieces = end.board().flat()
  const open = (file: string) => !pieces.some((p) => p?.type === 'p' && p.square[0] === file)
  return 'de'.includes(end.findPiece({ type: 'k', color: side })[0][0]) && countPieces(end, enemyOf(side)).q > 0 && (open('d') || open('e'))
}

/** A knight or bishop leaving its first square. */
const developsPiece = (m: Move) => isMinor(m.piece) && m.from[1] === homeRank(m.color) && m.to[1] !== homeRank(m.color)

/**
 * What an inaccuracy gives away when no material or threat explains it, from the engine's lines
 * after it and after the best move. Each reason is something to see on the board that holds to the
 * end of the lines, and that turned up 2 to 7 times as often in inaccuracies as in good moves
 * (106 club games, 2026-12-30). Pushing any other pawn near the king, a piece chased about, open
 * files, trades, and a reply the best move would have stopped didn't. A bishop shut in by its own
 * side did a little, but was beside the point half the time.
 */
export function quietReason(fenBefore: string, playedLine: string[], bestLine: string[]): string | null {
  const played = playLine(fenBefore, playedLine)
  const best = playLine(fenBefore, bestLine)
  if (played.length < QUIET_MIN || best.length < QUIET_MIN) return null
  const before = new Chess(fenBefore)
  const side = before.turn()
  const enemy = enemyOf(side)
  const enemyName = enemy === 'w' ? 'White' : 'Black'
  const [move, reply] = played
  const [afterPlayed, afterBest] = [played, best].map((line) => new Chess(line.at(-1)!.after))

  const takesBishop = (m: Move | undefined) => m?.piece === 'n' && m.captured === 'b'
  if (pairBroken(before, afterPlayed, side) && countPieces(afterBest, side).b === 2) {
    if (move.piece === 'b' && move.captured === 'n') return `${move.san} gives up the bishop pair.`
    if (takesBishop(reply)) return `${move.san} lets ${enemyName} break up the bishop pair with ${reply.san}.`
  }
  if (pairBroken(before, afterBest, enemy) && countPieces(afterPlayed, enemy).b === 2 && (takesBishop(best[0]) || (takesBishop(best[2]) && best[2].from === best[0].to)))
    return `${move.san} passes up a chance to break up ${enemyName}'s bishop pair.`

  const post = outpost(played, enemy)
  if (post && !best.some((m) => m.to === post)) return `${move.san} lets a knight settle on ${post}.`

  if (weakensKing(before, move) && !weakensKing(before, best[0])) return `${move.san} weakens the pawns in front of the king.`

  const toEdge = (m: Move) => m.piece === 'n' && 'ah'.includes(m.to[0])
  if (toEdge(move) && !move.captured && !move.san.includes('+') && !toEdge(best[0]) && !played.slice(1, 5).some((m) => m.from === move.to || m.to === move.to))
    return `${move.san} puts the knight on the edge of the board.`

  const castles = (line: Move[]) => line.some((m) => m.color === side && (m.isKingsideCastle() || m.isQueensideCastle()))
  if (castles(best.slice(0, 3)) && !castles(played) && kingInCentre(afterPlayed, side)) return `${move.san} leaves the king in the centre.`

  if (Number(fenBefore.split(' ')[5]) > OPENING_MOVES) return null
  // A pawn push the played line never gets round to.
  const push = best[0].piece === 'p' && !best[0].captured && CENTRE.includes(best[0].to)
  if (push && !played.some((m) => m.color === side && m.to === best[0].to)) return `${move.san} passes up a chance to take more of the centre.`
  const again = 'nbq'.includes(move.piece) && move.from[1] !== homeRank(side) && !move.captured && !/[+#]/.test(move.san)
  // A piece that was attacked had to move.
  if (again && developsPiece(best[0]) && !best[0].captured && !before.isAttacked(move.from, enemy)) return `${move.san} moves the same piece again instead of developing another.`
  return null
}

/** How a position stands for a side, from its expected points. A pawn up is "better", three "winning". */
function standing(ep: number): number {
  return ep >= 0.75 ? 4 : ep >= 0.59 ? 3 : ep > 0.41 ? 2 : ep > 0.25 ? 1 : 0
}
const STANDING = ['losing', 'worse', 'about equal', 'better', 'winning']

/** The piece a sacrifice leaves to be taken: "the knight on f7". */
export function sacrificed(fenAfter: string): string | null {
  const { square } = exchangeOffer(fenAfter)
  return square ? `the ${PIECE_NAME[new Chess(fenAfter).get(square)!.type]} on ${square}` : null
}

/** Checks to look through before giving up on a mate: most sacrifices need a handful. */
const MATE_TRIES = 400

/** The first move of a mate in at most `moves`, giving check all the way. Exact, but blind to quiet moves. */
function mateByChecks(chess: Chess, moves: number, tries = { left: MATE_TRIES }): string | null {
  const checks = chess.moves().filter((san) => /[+#]$/.test(san))
  const mate = checks.find((san) => san.endsWith('#'))
  if (mate || moves <= 1) return mate ?? null
  for (const san of checks) {
    if (--tries.left < 0) return null
    chess.move(san)
    const mates = chess.moves().every((answer) => {
      chess.move(answer)
      const next = mateByChecks(chess, moves - 1, tries)
      chess.undo()
      return next
    })
    chess.undo()
    if (mates) return san
  }
  return null
}

/**
 * Why the piece a move gives up can't simply be taken: "If Kxh2, Rh8+ forces mate in 4."
 * `line` starts with the move. When the engine's reply takes the piece, the line says what
 * follows; when it doesn't, only a mate that can be proved on the board counts. Null when
 * there's nothing definite to say.
 */
export function sacrificePoint(fenBefore: string, line: string[], epAfter?: number, mateAfter?: number): string | null {
  const played = playUci(fenBefore, line[0])
  const square = played && exchangeOffer(played.chess.fen()).square
  if (!played || !square) return null
  const fen = played.chess.fen()
  const side = played.move.color

  if (!line[1] || parseUci(line[1]).to !== square) {
    // Every way of taking has to go wrong, or the reader finds the one that doesn't.
    const won = played.move.captured ? PIECE_VALUE[played.move.captured] : 0
    const given = PIECE_VALUE[played.chess.get(square)!.type]
    let mated: string | null = null
    let costly: string | null = null
    let [allMated, allCostly] = [true, true]
    for (const take of new Chess(fen).moves({ verbose: true })) {
      if (take.to !== square) continue
      const after = new Chess(take.after)
      const mate = mateByChecks(after, 3)
      if (mate) mated ??= `If ${take.san}, ${mate} ${mate.endsWith('#') ? 'is' : 'forces'} mate.`
      else allMated = false
      const back = bestCapture(after)
      if (mate || !back.square || won - given + back.value < 1) {
        allCostly &&= !!mate
        continue
      }
      const target = PIECE_NAME[after.get(back.square)!.type]
      const cheapest = after.moves({ verbose: true }).filter((m) => m.to === back.square).sort((x, y) => (PIECE_VALUE[x.piece] || 100) - (PIECE_VALUE[y.piece] || 100))[0]
      costly ??= `If ${take.san}, ${cheapest.san} wins the ${target}.`
    }
    if (mated && allMated) return mated
    if (costly && allCostly) return costly
    return line[1] ? `${side === 'w' ? 'Black' : 'White'} does best to leave it alone.` : null
  }

  const taken = playUci(fen, line[1])
  const next = taken && line[2] ? playUci(taken.chess.fen(), line[2]) : null
  if (!taken || !next) return null
  const say = (what: string) => `If ${taken.move.san}, ${next.move.san} ${what}.`
  if (next.chess.isCheckmate()) return say('is mate')
  if (mateAfter && mateAfter > 0) return say(`forces mate in ${mateAfter}`)
  const soon = lineOutcome(fenBefore, line, side, SOON + 2)
  const end = lineOutcome(fenBefore, line, side, END)
  if (soon && soon.net >= 1 && winsInLine(fenBefore, line, side)) return say(`wins ${describeSwap(soon.won, soon.lost)}`)
  const stands = epAfter === undefined ? 0 : standing(epAfter)
  const ahead = stands >= 3 ? `and ${side === 'w' ? 'White' : 'Black'} is ${STANDING[stands]}` : null
  if (soon && end && soon.net === 0 && end.net >= 0) {
    // Two rooks for a queen count as even, but the queen is the point.
    const queen = [soon, end].every((o) => o.won.includes('q') && !o.lost.includes('q'))
    return say(ahead ? (queen ? `wins the queen, ${ahead}` : ahead) : 'wins the material back')
  }
  if (threatensMate(taken.chess, next.chess)) return say('threatens mate')
  return ahead ? say(ahead) : null
}

/** Expected points between two moves that make one of them clearly worse, about a pawn in a level game. */
const CLEARLY_WORSE = 0.1

/** How the game would stand after the second-best move, when that's clearly worse than after the one played. */
export function otherwise(color: Color, epAfter: number, epSecond: number): string | null {
  const to = standing(epSecond)
  return to < standing(epAfter) && epAfter - epSecond >= CLEARLY_WORSE ? `Anything else leaves ${color === 'w' ? 'White' : 'Black'} ${STANDING[to]}${to === 3 ? ', but not winning' : ''}.` : null
}

/** "White goes from winning to only better." Null when the move doesn't clearly change how the game stands. */
export function standingShift(color: Color, epBefore: number, epAfter: number): string | null {
  const from = standing(epBefore)
  const to = standing(epAfter)
  return to < from && epBefore - epAfter >= CLEARLY_WORSE ? `${color === 'w' ? 'White' : 'Black'} goes from ${STANDING[from]} to ${to === 3 ? 'only ' : ''}${STANDING[to]}.` : null
}
