/** The game an extension link asks for. */
export interface OpenLink {
  site: string
  id: string
  /** chess.com usernames from the game page, so we know whose archive to look in. */
  players: string[]
  /** A chess.com bot game's moves: its API doesn't have those games. */
  pgn?: string
}

/** Recognize a whole pasted game URL without treating PGN text as a link. */
export function readGameUrl(text: string): { site: 'lichess' | 'chesscom'; id: string } | null {
  let url: URL
  try { url = new URL(text.trim()) } catch { return null }
  // A plain web address: nothing before the site's name, and no port after it.
  if (!/^https?:$/.test(url.protocol) || !url.href.startsWith(`${url.protocol}//${url.hostname}/`)) return null
  const host = url.hostname.toLowerCase().replace(/^www\./, '')
  if (host === 'lichess.org') {
    // The link a player sees for their own game has 4 more characters, for their side; the game is the first 8.
    const match = url.pathname.match(/^\/(?:game\/)?([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?(?:\/(?:white|black))?\/?$/)
    return match ? { site: 'lichess', id: match[1] } : null
  }
  if (host === 'chess.com') {
    const match = url.pathname.match(/^\/(?:analysis\/)?game\/(?:live|daily)\/(\d+)\/?$/)
    return match ? { site: 'chesscom', id: match[1] } : null
  }
  return null
}

/**
 * Reads a link from the browser extension's Review on Eloholic button.
 *
 * Since extension 0.2.0 everything is after the `#`, which browsers don't send to any server:
 * `/open#site=chesscom&id=123&players=a,b`. Older ones put the site and id in the path and the
 * players in the query: `/open/chesscom/123?players=a,b`, with a bot game's moves in `#pgn=`.
 */
export function readOpenLink(parts: { site?: string; id?: string; search: string; hash: string }): OpenLink | null {
  const hash = new URLSearchParams(parts.hash.replace(/^#/, ''))
  const search = new URLSearchParams(parts.search)
  const site = parts.site ?? hash.get('site')
  const id = parts.id ?? hash.get('id')
  if (!site || !id) return null
  const players = (search.get('players') ?? hash.get('players') ?? '').split(',').filter(Boolean)
  return { site, id, players, pgn: hash.get('pgn') ?? undefined }
}
