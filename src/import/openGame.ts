import { db, type GameRecord } from '../db/db'
import { loadBook } from '../openings/book'
import type { Account } from '../settings'
import { convertChesscomGame, fetchChesscomGame } from './chesscom'
import { convertLichessGame, fetchLichessGame, lichessPlayers } from './lichess'
import { savePastedGame } from './pasted'

/**
 * Open one chess.com or lichess game by its id, as the browser extension's
 * "Review on Eloholic" button asks: from this browser if it's already here,
 * otherwise from the site. chess.com's API leaves out games against its bots
 * (`computer-<id>`), so for those the button sends the PGN from the page. The game
 * is yours (counts in your stats) only when one of its players is one of your
 * accounts; anyone else's game is kept like a pasted PGN.
 */
export type OpenSite = 'chesscom' | 'lichess'

/** Not one of your accounts' games: no owner, no side. */
function asOthers(g: GameRecord): GameRecord {
  return { ...g, id: `${g.platform}:${g.url?.split('/').pop()}`, owner: '', userColor: undefined, userResult: undefined }
}

const lower = (s: string) => s.trim().toLowerCase()

export async function openGame(
  site: OpenSite,
  id: string,
  opts: { players?: string[]; pgn?: string; accounts: Account[]; lichessToken?: string; signal?: AbortSignal },
): Promise<{ game: GameRecord; from: 'here' | 'site' | 'page' }> {
  const here = await db.games.get(`${site}:${id}`)
  if (here) return { game: here, from: 'here' }

  if (id.startsWith('computer-')) {
    if (!opts.pgn) throw new Error("chess.com doesn't share games against its bots. Paste the game's PGN on the Games page instead.")
    // The PGN has no link, or one with another id, depending on the page it came from. It also
    // ends with a note to chess.com's own board on how to show the winner.
    const link = `[Link "https://www.chess.com/game/computer/${id.slice('computer-'.length)}"]\n`
    const pgn = link + opts.pgn.replace(/^\[Link .*\n/m, '').replace(/\{\[%c_effect[^}]*\}/, '')
    return { game: await savePastedGame(pgn, opts.accounts), from: 'page' }
  }

  await loadBook()
  const mine = new Set(opts.accounts.filter((a) => a.platform === site).map((a) => lower(a.username)))
  let game: GameRecord | null = null

  if (site === 'lichess') {
    const g = await fetchLichessGame(id, opts.lichessToken, opts.signal)
    if (!g) throw new Error('lichess has no game with that id.')
    const me = lichessPlayers(g).find((p) => mine.has(p))
    const converted = convertLichessGame(g, me ?? lichessPlayers(g)[0] ?? '')
    if (!converted) throw new Error('Only standard chess games can be reviewed.')
    game = me ? converted : asOthers(converted)
  } else {
    // A finished chess.com game is in both players' archives: try yours first, then the players named on the page.
    const players = (opts.players ?? []).map(lower).filter(Boolean)
    const order = [...new Set([...players.filter((p) => mine.has(p)), ...players, ...mine])]
    if (order.length === 0) throw new Error('Add your chess.com account on Eloholic first, so it knows whose games to look in.')
    for (const user of order) {
      let g
      try {
        g = await fetchChesscomGame(id, user, opts.signal)
      } catch (e) {
        if ((e as Error).message === 'Player not found on chess.com') continue
        throw e
      }
      if (!g) continue
      // Yours if either player is one of your accounts, whichever archive it turned up in.
      const me = [g.white.username, g.black.username].map(lower).find((p) => mine.has(p))
      const converted = convertChesscomGame(g, me ?? user)
      if (!converted) throw new Error('Only standard chess games can be reviewed.')
      game = me ? converted : asOthers(converted)
      break
    }
    if (!game) throw new Error("This game isn't in chess.com's archive yet. If it just finished, try again in a minute.")
  }
  await db.games.put(game)
  return { game, from: 'site' }
}
