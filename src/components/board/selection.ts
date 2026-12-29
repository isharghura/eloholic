import type { Api } from '@lichess-org/chessground/api'
import type { Config } from '@lichess-org/chessground/config'

/**
 * Sets the board to `config`, first letting go of a piece the user has picked up when it no longer
 * belongs there: the position is a new one (`moved`), or nothing may be moved any more.
 *
 * chessground keeps the picked-up square through set(). Left alone, a piece clicked in a review stayed
 * marked while the game went on, and the dots for its moves came back on every later position where
 * the side to move had a piece on that square.
 */
export function setBoard(api: Api, config: Config, moved: boolean) {
  const held = api.state.selected || api.state.draggable.current
  if (held && (moved || !config.movable?.dests)) api.cancelMove()
  api.set(config)
}
