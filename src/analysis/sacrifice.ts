import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js'
import { fenKey, PIECE_VALUE } from '../lib/chess'

/** The position with `by` to move, so its legal captures can be listed. */
export function withTurn(chess: Chess, by: Color): Chess {
  if (chess.turn() === by) return chess
  const parts = chess.fen().split(' ')
  parts[1] = by
  parts[3] = '-'
  return new Chess(parts.join(' '), { skipValidation: true })
}

/**
 * Value of the cheapest piece `by` can legally capture with, per square. Legal
 * moves leave out a pinned attacker and a king taking a defended piece, which a
 * plain attack map would count and then call the piece hanging.
 */
function cheapestCaptures(chess: Chess, by: Color): Map<Square, number> {
  const out = new Map<Square, number>()
  for (const m of withTurn(chess, by).moves({ verbose: true })) {
    if (!m.captured || m.isEnPassant()) continue
    const value = PIECE_VALUE[m.piece] || 100
    if (value < (out.get(m.to) ?? Infinity)) out.set(m.to, value)
  }
  return out
}

/**
 * Material `side` stands to lose to an immediate capture: for each piece the
 * enemy can legally take, its value if undefended, or value minus the cheapest
 * capturer if the capturer is cheaper. Returns the worst single loss (one
 * capture per move).
 */
export function hangingValue(chess: Chess, side: Color): { value: number; square: Square | null } {
  const enemy: Color = side === 'w' ? 'b' : 'w'
  const captures = cheapestCaptures(chess, enemy)
  let best = { value: 0, square: null as Square | null }
  for (const [square, attacker] of captures) {
    const p = chess.get(square)
    if (!p || p.color !== side || p.type === 'k') continue
    const value = PIECE_VALUE[p.type]
    const defended = chess.attackers(square, side).length > 0
    const loss = defended ? Math.max(0, value - attacker) : value
    if (loss > best.value) best = { value: loss, square }
  }
  return best
}

/**
 * What the side to move wins by trading on `square`: it takes with its cheapest
 * legal capturer, the other side takes back the same way, and either may stop
 * when going on would lose material.
 */
export function exchangeGain(chess: Chess, square: Square): number {
  const side = chess.turn()
  const target = chess.get(square)
  if (!target || target.color === side) return 0
  const lastRank = square[1] === '1' || square[1] === '8'
  const attackers = chess
    .attackers(square, side)
    .map((from) => ({ from, type: chess.get(from)!.type }))
    .sort((a, b) => (PIECE_VALUE[a.type] || 100) - (PIECE_VALUE[b.type] || 100))
  for (const { from, type } of attackers) {
    // Trying the capture is far quicker than listing the piece's legal moves to look for it.
    try {
      chess.move({ from, to: square, promotion: type === 'p' && lastRank ? 'n' : undefined })
    } catch {
      continue // pinned, or a king taking a defended piece
    }
    const gain = PIECE_VALUE[target.type] - exchangeGain(chess, square)
    chess.undo()
    return Math.max(0, gain)
  }
  return 0
}

/**
 * What a capture wins once the opponent has taken back as well as it can on that
 * square: `captured` in full when nothing can, 0 or less for an even or losing trade.
 */
export function captureGain(fenAfter: string, to: Square, captured: PieceSymbol): number {
  return PIECE_VALUE[captured] - exchangeGain(new Chess(fenAfter), to)
}

/**
 * The most the side to move can win by trading on one square where the other
 * side has a piece (not a pawn), and that square. A defended knight attacked by a
 * pawn is 2; a queen that takes a defended rook and can be taken back is 4.
 */
export function exchangeOffer(fen: string, pawnsToo = false): { value: number; square: Square | null } {
  const chess = new Chess(fen)
  const enemy = chess.turn()
  let best = { value: 0, square: null as Square | null }
  const squares = new Set(
    chess
      .moves({ verbose: true })
      .filter((m) => m.captured && (pawnsToo || m.captured !== 'p') && !m.isEnPassant())
      .map((m) => m.to),
  )
  for (const square of squares) {
    const p = chess.get(square)
    if (!p || p.color === enemy) continue
    const value = exchangeGain(chess, square)
    if (value > best.value) best = { value, square }
  }
  return best
}

/** The most the side to move gains by queening a pawn now, after the best recapture of the new queen. */
function queeningGain(chess: Chess): number {
  let best = 0
  for (const m of chess.moves({ verbose: true })) {
    if (m.promotion !== 'q') continue
    chess.move(m)
    const taken = m.captured ? PIECE_VALUE[m.captured] : 0
    best = Math.max(best, PIECE_VALUE.q - PIECE_VALUE.p + taken - exchangeGain(chess, m.to))
    chess.undo()
  }
  return best
}

/** Total material `side` has on the board (king excluded). */
function material(chess: Chess, side: Color): number {
  let total = 0
  for (const row of chess.board()) for (const p of row) if (p && p.color === side) total += PIECE_VALUE[p.type]
  return total
}

/**
 * Material a move leaves for the taking, net of what it won itself: anything it
 * captured, and the gain from promoting (h8=Q is +8 even if the new queen can be
 * traded for a rook).
 */
function netOffered(before: Chess, after: Chess, side: Color): number {
  const enemy: Color = side === 'w' ? 'b' : 'w'
  const captured = material(before, enemy) - material(after, enemy)
  const promoted = material(after, side) - material(before, side)
  return hangingValue(after, side).value - captured - promoted
}

/**
 * How much material does the move offer? Mostly what it newly leaves for the
 * taking, net of what it won. A piece that was already en prise counts too when
 * the move takes away one of its guards and another move would have saved it
 * (12...Qd7-f5 leaving the d8 rook to Bxd8, where 12...f6 blocked the bishop),
 * but not a threat that was simply standing before and after a move elsewhere,
 * nor material lost whatever the mover did (a fork).
 */
export function sacrificeValue(fenBefore: string, fenAfter: string): number {
  const before = new Chess(fenBefore)
  const after = new Chess(fenAfter)
  const side = before.turn()
  const offered = netOffered(before, after, side)
  // Nothing offered: no need to look further.
  if (offered <= 0) return offered
  const fresh = offered - hangingValue(before, side).value

  const hanging = hangingValue(after, side).square
  const key = fenKey(fenAfter)
  const legal = before.moves({ verbose: true })
  const move = legal.find((m) => fenKey(m.after) === key)
  const leftItsPost = !!move && !!hanging && hanging !== move.to && before.attackers(hanging, side).includes(move.from)
  if (!leftItsPost) return fresh
  let least = offered
  for (const m of legal) {
    least = Math.min(least, netOffered(before, new Chess(m.after), side))
    if (least <= 0) break
  }
  return Math.max(fresh, offered - Math.max(0, least))
}

/**
 * Whether a move offers at least `min`: sacrificeValue(...) >= min, much faster over many games.
 * Listing legal captures is slow, so first look at plain attacks. They include every legal
 * capture, so when they leave less than `min` for the taking, so do the captures.
 */
export function offersAtLeast(min: number, fenBefore: string, fenAfter: string): boolean {
  const after = new Chess(fenAfter)
  const enemy = after.turn()
  const side: Color = enemy === 'w' ? 'b' : 'w'
  const exposed = after.board().some((row) =>
    row.some((p) => {
      if (!p || p.color !== side || p.type === 'k' || PIECE_VALUE[p.type] < min) return false
      const attackers = after.attackers(p.square, enemy)
      if (attackers.length === 0) return false
      if (after.attackers(p.square, side).length === 0) return true
      return attackers.some((from) => PIECE_VALUE[p.type] - (PIECE_VALUE[after.get(from)!.type] || 100) >= min)
    }),
  )
  return exposed && sacrificeValue(fenBefore, fenAfter) >= min
}

/**
 * Material a move offers, the way chess.com's Brilliant counts it (fitted to its
 * labels, npm run bench:classify): the most the opponent can win by trading on
 * one square that holds one of the mover's pieces (not a pawn), when that is more
 * than the move itself won. Every chess.com brilliant in the benchmark leaves
 * such an offer on the board. 0 when
 * - the mover was in check: getting out of it with a piece hanging is no sacrifice,
 * - the move won at least as much as it offers (by capturing or promoting), or
 * - the piece on offer is not the one that moved, and once it is taken the mover
 *   can win as much straight back: a trade, or a threat simply left standing, or
 * - the same, the move took nothing, and once the piece is taken a pawn queens at a
 *   profit: pushing a passed pawn, say, while a piece hangs. chess.com called none of
 *   22 such moves brilliant. When the move is a capture it can be (3 of 5).
 */
export function offeredMaterial(fenBefore: string, fenAfter: string, to: string): number {
  const before = new Chess(fenBefore)
  if (before.inCheck()) return 0
  const offer = exchangeOffer(fenAfter)
  if (!offer.square) return 0
  const after = new Chess(fenAfter)
  const side = before.turn()
  const enemy: Color = side === 'w' ? 'b' : 'w'
  const won = material(before, enemy) - material(after, enemy) + material(after, side) - material(before, side)
  if (won >= offer.value) return 0
  if (offer.square !== to) {
    // The opponent takes with its cheapest piece: what can the mover win back at once?
    const capture = after
      .moves({ verbose: true })
      .filter((m) => m.to === offer.square && m.captured)
      .sort((a, b) => (PIECE_VALUE[a.piece] || 100) - (PIECE_VALUE[b.piece] || 100))[0]
    after.move(capture)
    if (!after.isCheckmate() && exchangeOffer(after.fen(), true).value >= offer.value) return 0
    if (won === 0 && queeningGain(after) > 0) return 0
  }
  return offer.value
}

/**
 * Whether a move does nothing but take an attacked piece to safety: the piece could be
 * taken by a cheaper one, or had no defender, and the move isn't a capture or a check and
 * makes no new threat (on a dearer piece, or one without a defender). Getting out of check
 * and king moves don't count.
 */
export function plainRetreat(fenBefore: string, fenAfter: string, from: Square, to: Square): boolean {
  const before = new Chess(fenBefore)
  const piece = before.get(from)
  if (!piece || piece.type === 'k' || before.inCheck()) return false
  const side = piece.color
  const enemy: Color = side === 'w' ? 'b' : 'w'
  const value = PIECE_VALUE[piece.type]
  // A king only ever takes a piece without a defender.
  const attackers = before.attackers(from, enemy)
  const attacked =
    attackers.length > 0 &&
    (before.attackers(from, side).length === 0 || attackers.some((sq) => (PIECE_VALUE[before.get(sq)!.type] || 100) < value))
  if (!attacked) return false

  const after = new Chess(fenAfter)
  if (after.inCheck() || material(after, enemy) < material(before, enemy)) return false
  return !after.board().some((row) =>
    row.some(
      (p) =>
        p &&
        p.color === enemy &&
        p.type !== 'k' &&
        after.attackers(p.square, side).includes(to) &&
        !before.attackers(p.square, side).includes(from) &&
        (PIECE_VALUE[p.type] > value || after.attackers(p.square, enemy).length === 0),
    ),
  )
}
