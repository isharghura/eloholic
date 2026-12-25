// Eloholic: adds a "Review on Eloholic" button to chess.com and lichess game pages.
// It only reads the page's address and, on chess.com, the two players' names (so Eloholic
// knows whose archive to look in) or a bot game's moves. Nothing is sent anywhere until you click.
;(() => {
  const APP = 'https://eloholic.pages.dev'

  // lichess pages whose paths look like game ids but aren't games.
  const LICHESS_NOT_GAMES = new Set(['analysis', 'practice', 'insights', 'training', 'tutorial', 'streamer', 'calendar', 'opening', 'coordinate', 'contact', 'download', 'features', 'paste'])

  /** The game on this page, if there is one: { site, id, players, pgn }. */
  function gameOnPage() {
    const path = location.pathname
    if (location.hostname === 'www.chess.com') {
      // Against a bot: /game/computer/123 or /analysis/game/computer/123/…. chess.com's public API
      // leaves these games out, so the moves go along in the link.
      const bot = path.match(/^\/(?:analysis\/)?game\/computer\/(\d+)/)
      if (bot) {
        const pgn = pgnOnBoard()
        return pgn && { site: 'chesscom', id: `computer-${bot[1]}`, players: [], pgn }
      }
      // /game/live/123, /game/daily/123, /game/123, /analysis/game/live/123/…, and the older /live/game/123.
      const m = path.match(/^\/(?:analysis\/)?game\/(?:(?:live|daily)\/)?(\d+)/) || path.match(/^\/(?:live|daily)\/game\/(\d+)/)
      if (!m) return null
      return { site: 'chesscom', id: m[1], players: chesscomPlayers() }
    }
    if (location.hostname === 'lichess.org') {
      const m = path.match(/^\/([a-zA-Z0-9]{8})(?:[a-zA-Z0-9]{4})?(?:\/(?:white|black))?\/?$/)
      if (!m || LICHESS_NOT_GAMES.has(m[1].toLowerCase())) return null
      // Only finished or running games, not other 8-letter pages.
      if (!document.querySelector('cg-board')) return null
      return { site: 'lichess', id: m[1], players: [] }
    }
    return null
  }

  /** The usernames shown next to the board. Best effort: chess.com's markup changes now and then. */
  function chesscomPlayers() {
    const names = new Set()
    const selectors = ['[data-test-element="user-tagline-username"]', '.user-tagline-username', '.cc-user-username-component', '.user-username-component']
    for (const el of document.querySelectorAll(selectors.join(','))) {
      const name = el.textContent.trim()
      if (/^[A-Za-z0-9_-]{3,25}$/.test(name)) names.add(name)
      if (names.size === 2) break
    }
    return [...names]
  }

  /** The finished game on chess.com's board, or null. page.js answers before dispatchEvent returns. */
  function pgnOnBoard() {
    let pgn = null
    const take = (e) => (pgn = e.detail)
    document.addEventListener('eloholic:pgn', take)
    document.dispatchEvent(new Event('eloholic:ask'))
    document.removeEventListener('eloholic:pgn', take)
    return pgn
  }

  function linkFor(game) {
    const q = game.players.length ? `?players=${encodeURIComponent(game.players.join(','))}` : ''
    // Browsers don't send what's after the # to the site.
    const moves = game.pgn ? `#pgn=${encodeURIComponent(game.pgn)}` : ''
    return `${APP}/open/${game.site}/${game.id}${q}${moves}`
  }

  // The button lives in a shadow root so neither site's styles reach it.
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2147483000;display:none'
  const root = host.attachShadow({ mode: 'closed' })
  root.innerHTML = `
    <style>
      .wrap { display: flex; align-items: center; gap: 2px; font: 600 14px/1 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
      a, button { all: unset; cursor: pointer; box-sizing: border-box; }
      a { display: flex; align-items: center; gap: 8px; padding: 10px 14px 10px 10px; border-radius: 10px 0 0 10px;
          background: #131416; color: #f4f4f2; box-shadow: 0 6px 20px rgba(0,0,0,.35); border: 1px solid rgba(244,244,242,.22); border-right: 0; }
      a:hover { background: #1f2124; }
      a:focus-visible, button:focus-visible { outline: 2px solid #f4f4f2; outline-offset: 2px; }
      img { width: 20px; height: 20px; border-radius: 5px; }
      button { padding: 10px 10px; border-radius: 0 10px 10px 0; background: #131416; color: #a9acb1;
               box-shadow: 0 6px 20px rgba(0,0,0,.35); border: 1px solid rgba(244,244,242,.22); border-left: 1px solid rgba(244,244,242,.12); }
      button:hover { color: #f4f4f2; background: #1f2124; }
    </style>
    <div class="wrap">
      <a target="_blank" rel="noopener" title="Free review: every move labelled, no daily limit">
        <img alt="" src="${chrome.runtime.getURL('icons/icon-32.png')}">Review on Eloholic
      </a>
      <button type="button" aria-label="Hide for this game" title="Hide for this game">×</button>
    </div>`
  const link = root.querySelector('a')
  root.querySelector('button').addEventListener('click', () => {
    hiddenFor = current
    host.style.display = 'none'
  })
  // Names can load after the address changes, so build the link when it's used.
  link.addEventListener('mousedown', refreshLink)
  link.addEventListener('focus', refreshLink)
  document.documentElement.appendChild(host)

  let current = null
  let hiddenFor = null
  let game = null
  function refreshLink() {
    game = gameOnPage() ?? game
    if (game) link.href = linkFor(game)
  }

  // Both sites change pages without reloading, so check the address now and then.
  function update() {
    game = gameOnPage()
    const key = game ? `${game.site}:${game.id}` : null
    current = key
    host.style.display = key && key !== hiddenFor ? 'block' : 'none'
    if (game) link.href = linkFor(game)
  }
  update()
  setInterval(update, 1000)
})()
