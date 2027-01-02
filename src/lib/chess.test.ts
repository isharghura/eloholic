import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import { capturedPieces, materialBalance } from './chess'

/** Every position of a line, from `fen` or the start. */
function play(moves: string, fen?: string): string[] {
  const chess = new Chess(fen)
  return [chess.fen(), ...moves.split(' ').map((san) => (chess.move(san), chess.fen()))]
}
const lead = (fens: string[]) => materialBalance(new Chess(fens.at(-1)!))

describe('captured pieces', () => {
  it('lists what each side took, cheapest first', () => {
    const fens = play('e4 d5 exd5 Qxd5 Nc3 Qxg2 Bxg2 Nc6 Bxc6+ bxc6')
    expect(capturedPieces(fens)).toEqual({ w: ['p', 'n', 'q'], b: ['p', 'p', 'b'] })
    expect(lead(fens)).toBe(8)
  })

  it('has nothing before the first capture', () => {
    expect(capturedPieces(play('e4 e5'))).toEqual({ w: [], b: [] })
    expect(capturedPieces([])).toEqual({ w: [], b: [] })
  })

  it('counts a pawn taken en passant', () => {
    expect(capturedPieces(play('e4 a6 e5 d5 exd6'))).toEqual({ w: ['p'], b: [] })
  })

  it("doesn't count a promoted pawn as captured", () => {
    const fens = play('bxa8=Q Kd7 Qa7+', 'r3k3/1P6/8/8/8/8/8/4K3 w - - 0 1')
    expect(capturedPieces(fens)).toEqual({ w: ['r'], b: [] })
    expect(lead(fens)).toBe(9)
  })

  it('counts a promoted queen as a queen once taken', () => {
    expect(capturedPieces(play('b8=Q+ Rxb8', '3rk3/1P6/8/8/8/8/8/4K3 w - - 0 1'))).toEqual({ w: [], b: ['q'] })
  })
})
