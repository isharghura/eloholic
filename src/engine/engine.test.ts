// The app's engine class on real Stockfish, with a stand-in for the browser's Worker.
import { createRequire } from 'node:module'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { parseGame } from '../analysis/reviewGame'
import { OPERA } from '../analysis/fixtures'

const stockfish = createRequire(import.meta.url)('stockfish')

class FakeWorker {
  onmessage: (e: { data: string }) => void = () => {}
  private sf = stockfish('lite-single', (line: string) => this.onmessage({ data: line }))
  postMessage(cmd: string) {
    this.sf.processCommand(cmd)
  }
  terminate() {
    this.sf.terminate?.()
  }
}
vi.stubGlobal('Worker', FakeWorker)
afterAll(() => vi.unstubAllGlobals())

describe('a repeatable engine', () => {
  it('scores a position the same whatever it searched before', { timeout: 60_000 }, async () => {
    const { Engine } = await import('./engine')
    const engine = new Engine('lite-single', { hash: 16, repeatable: true })
    const fens = parseGame(OPERA).fens.slice(8, 28)
    const review = async (order: string[]) => {
      const scores: Record<string, unknown> = {}
      for (const fen of order) scores[fen] = await engine.search({ fen, depth: 10, multiPv: 2 })
      return scores
    }
    const first = await review(fens)
    expect(await review([...fens].reverse())).toEqual(first)
    engine.terminate()
  })
})
