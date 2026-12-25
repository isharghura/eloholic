// chess.com keeps the game on its board element, where only the page's own scripts can reach it.
// So this file runs as one of them: when content.js asks, it answers with the finished game's PGN.
document.addEventListener('eloholic:ask', () => {
  const pgn = document.querySelector('wc-chess-board')?.game?.getPGN?.()
  if (/^\[Result "(1-0|0-1|1\/2-1\/2)"\]$/m.test(pgn)) document.dispatchEvent(new CustomEvent('eloholic:pgn', { detail: pgn }))
})
