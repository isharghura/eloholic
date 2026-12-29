import { start } from '@lichess-org/chessground/api'
import type { Config } from '@lichess-org/chessground/config'
import { defaults, type State } from '@lichess-org/chessground/state'
import type { Key } from '@lichess-org/chessground/types'
import { Chess } from 'chess.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { legalDests } from '../../lib/chess'
import { setBoard } from './selection'

/** A chessground board with no page under it. */
function board() {
  const state = { ...defaults(), dom: { redraw() {}, redrawNow() {} } } as unknown as State
  return start(state, () => {})
}

/** The config a page gives the board after `sans`, for the side to move. */
function position(sans: string[], movable = true): Config {
  const chess = new Chess()
  for (const san of sans) chess.move(san)
  const turnColor = chess.turn() === 'w' ? 'white' : 'black'
  return {
    fen: chess.fen(),
    turnColor,
    animation: { enabled: false },
    movable: {
      free: false,
      color: movable ? turnColor : undefined,
      dests: movable ? (legalDests(chess) as Map<Key, Key[]>) : undefined,
    },
  }
}

describe('setBoard', () => {
  // chessground asks the window whether this is a touch screen.
  beforeEach(() => vi.stubGlobal('window', {}))
  afterEach(() => vi.unstubAllGlobals())

  it('lets go of a clicked piece when the game moves on', () => {
    const api = board()
    setBoard(api, position([]), true)
    api.selectSquare('g1')
    expect(api.state.selected).toBe('g1')

    // Two moves later it is White's turn again, with the knight still on g1.
    setBoard(api, position(['e4', 'e5']), true)
    expect(api.state.selected).toBeUndefined()
  })

  it('keeps it while the page only redraws the same position', () => {
    const api = board()
    setBoard(api, position([]), true)
    api.selectSquare('g1')

    // An engine arrow arriving, say.
    setBoard(api, { ...position([]), drawable: { autoShapes: [{ orig: 'e2', dest: 'e4', brush: 'best' }] } }, false)
    expect(api.state.selected).toBe('g1')
  })

  it('lets go when the position stays but no move may be made', () => {
    const api = board()
    setBoard(api, position([]), true)
    api.selectSquare('g1')

    setBoard(api, position([], false), false)
    expect(api.state.selected).toBeUndefined()
  })
})
