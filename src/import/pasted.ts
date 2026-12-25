import { Chess } from 'chess.js'
import Dexie from 'dexie'
import { db, type GameRecord } from '../db/db'
import { loadBook } from '../openings/book'
import type { Account } from '../settings'
import { gameKey, ownerKey } from './owner'
import { gameFromPgn } from './pgn'

/** chess.com's id of a game against one of its bots, from the link in the game's PGN: a number, or a long id like 8bb611ec-0012-…. */
const botGameId = (url?: string) => /^https?:\/\/(?:www\.)?chess\.com\/(?:analysis\/)?game\/computer\/([\w-]+)/.exec(url ?? '')?.[1]

/** "alice won by checkmate" → "checkmate": the words imported games use, which the stats group by. */
const ending = (termination?: string) => termination?.replace(/^.* (?:won|drawn) (?:by|on|-) (?:game )?/, '').replace('timeout', 'time')

/**
 * Save a pasted game. chess.com's API leaves out games against its bots, so pasting (or the
 * extension's button) is how those get here: one that you played is saved as your account's
 * game, like an imported one.
 * Any other game is kept as a plain PGN that belongs to no account.
 */
export async function savePastedGame(pgn: string, accounts: Account[]): Promise<GameRecord> {
  await loadBook()
  const pasted = gameFromPgn(pgn)
  const botGame = botGameId(pasted.url)
  const mine = new Set(accounts.filter((a) => a.platform === 'chesscom').map((a) => a.username))
  const side = botGame ? (['white', 'black'] as const).find((c) => mine.has(pasted[c].name.toLowerCase())) : undefined
  const copies = () => db.games.where('platform').equals('pgn').filter((g) => botGameId(g.url) === botGame)
  if (!side) {
    // chess.com's pages each word a bot game's PGN differently, so the same text isn't enough to go by.
    const copy = botGame ? await copies().first() : undefined
    if (copy) return copy
    await db.games.put(pasted)
    return pasted
  }

  const owner = ownerKey('chesscom', pasted[side].name)
  // Marked as a bot game: chess.com numbers those apart from live games, so the bare number could be another game's.
  const id = gameKey('chesscom', `computer-${botGame}`, owner)
  const saved = await db.games.get(id)
  if (saved) return saved

  // The PGN can list the wrong rating for you (400 for a 1400 player), so take the one from your
  // newest game. It goes in the PGN too: that's where a review reads the ratings it judges moves by.
  const newest = await db.games
    .where('[owner+date]')
    .between([owner, Dexie.minKey], [owner, Dexie.maxKey])
    .reverse()
    .filter((g) => !!g.userColor && !!g[g.userColor].rating)
    .first()
  const rating = newest?.[newest.userColor!].rating
  const chess = new Chess()
  chess.loadPgn(pasted.pgn)
  const elo = side === 'white' ? 'WhiteElo' : 'BlackElo'
  if (rating) chess.setHeader(elo, String(rating))
  else chess.removeHeader(elo)

  const { result } = pasted
  const game: GameRecord = {
    ...pasted,
    id,
    platform: 'chesscom',
    owner,
    [side]: { ...pasted[side], rating },
    userColor: side,
    userResult: result === '*' ? undefined : result === '1/2-1/2' ? 'draw' : (result === '1-0') === (side === 'white') ? 'win' : 'loss',
    termination: ending(pasted.termination),
    rated: false,
    pgn: chess.pgn(),
  }
  await db.transaction('rw', [db.games, db.analyses, db.digests], async () => {
    await db.games.put(game)
    // Copies of this game pasted before it counted as yours, with their reviews.
    const old = await copies().primaryKeys()
    await Promise.all([db.games.bulkDelete(old), db.analyses.bulkDelete(old), db.digests.bulkDelete(old)])
  })
  return game
}
