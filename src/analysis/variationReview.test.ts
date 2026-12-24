import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import type { PositionEval } from '../engine/types'

describe('reviewVariation', () => {
  it('rates a side line as if it had been played in the game', { timeout: 60_000 }, async () => {
    const { loadBook } = await import('../openings/book')
    const { buildReview, parseGame } = await import('./reviewGame')
    const { reviewVariation } = await import('./variationReview')
    await loadBook()

    // A middlegame game of 12 plies, and a 6-move side line that leaves it after ply 4.
    const start = 'r1bq1rk1/pp2bppp/2n1pn2/2pp4/3P4/2PBPN2/PP1N1PPP/R1BQ1RK1 w - - 0 8'
    const play = (picks: number[], from = new Chess(start)) => {
      for (const p of picks) from.move(from.moves()[p % from.moves().length])
      return from
    }
    const pgn = (c: Chess) => {
      c.setHeader('WhiteElo', '1500')
      c.setHeader('BlackElo', '1300')
      return c.pgn()
    }
    const game = parseGame(pgn(play([0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2])))
    const basePly = 4
    const branch = new Chess(game.fens[basePly])
    play([5, 3, 7, 2, 4, 6], branch)
    const ucis = branch.history({ verbose: true }).map((m) => m.lan)
    // The same line as a game of its own: what the side line's verdicts must match.
    const asGame = parseGame(pgn(play([0, 1, 2, 0, 5, 3, 7, 2, 4, 6])))
    expect(asGame.moves.slice(basePly).map((m) => m.lan)).toEqual(ucis)

    let seed = 7
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const randomEval = (fen: string, played?: string): PositionEval => {
      const legal = new Chess(fen).moves({ verbose: true }).map((m) => m.lan)
      const first = played && rnd() < 0.5 ? played : legal[Math.floor(rnd() * legal.length)]
      const second = legal.find((u) => u !== first) ?? first
      const cp = Math.round((rnd() - 0.5) * 1200)
      return {
        depth: 16,
        source: 'engine',
        lines: [
          { move: first, pv: [first], cp },
          { move: second, pv: [second], cp: cp - Math.round(rnd() * 300) },
        ],
      }
    }

    for (let trial = 0; trial < 20; trial++) {
      const evals = asGame.fens.map((fen, i) => randomEval(fen, asGame.moves[i]?.lan))
      // The saved review of the real game shares the positions up to the branch point.
      const gameEvals = game.fens.map((fen, i) => (i <= basePly ? evals[i] : randomEval(fen, game.moves[i]?.lan)))
      const saved = { positions: gameEvals, moves: buildReview(game, gameEvals).moves }
      const after = evals.slice(basePly + 1)
      const expected = buildReview(asGame, evals).moves.slice(basePly)
      expect(reviewVariation(game, saved, basePly, ucis, after), `trial ${trial}`).toEqual(expected)

      // Moves whose position isn't evaluated yet aren't rated, nor any after them.
      const gap = [...after]
      gap[3] = undefined
      expect(reviewVariation(game, saved, basePly, ucis, gap)).toEqual(expected.slice(0, 3))
    }
  })

  it('gives a move retried from a quick review the label the review gave it', { timeout: 60_000 }, async () => {
    const { loadBook } = await import('../openings/book')
    const { buildReview, parseGame } = await import('./reviewGame')
    const { lineEvals, reviewVariation } = await import('./variationReview')
    await loadBook()

    // 11...e5 (best was d4), with Stockfish's own scores: the quick background review searched to
    // depth 12. Depth 16 puts the position after e5 at -234 instead of -131.
    const game = parseGame(
      '[WhiteElo "1365"]\n[BlackElo "1341"]\n\n1. e4 c5 2. Nf3 g6 3. Nc3 Bg7 4. d4 cxd4 5. Nxd4 Nc6 6. Nxc6 bxc6 7. Bd3 Bb7 8. O-O d5 9. exd5 cxd5 10. Bb5+ Kf8 11. Bf4 e5 12. Bg3',
    )
    const quick = (cp: number, move: string, depth = 12): PositionEval => ({ depth, source: 'engine', lines: [{ move, pv: [move], cp }] })
    const positions = game.fens.map((_, i) => quick(-5, game.moves[i]?.lan ?? 'd5d4'))
    positions[21] = quick(-268, 'd5d4')
    positions[22] = quick(-131, 'f4d2')
    positions[23] = quick(-176, 'd5d4')
    const saved = { positions, moves: buildReview(game, positions).moves }
    expect(saved.moves[21]).toMatchObject({ san: 'e5', cls: 'miss' })

    // Even with a deeper score at hand, the retry is judged on the review's own.
    const deeper = quick(-234, 'f4g3', 16)
    const after = lineEvals(game, positions, 21, ['e7e5'], [deeper])
    expect(after).toEqual([positions[22]])
    expect(reviewVariation(game, saved, 21, ['e7e5'], after)).toEqual([saved.moves[21]])

    // Past the game's own moves, and for any other try, the searched scores are used.
    expect(lineEvals(game, positions, 21, ['e7e5', 'f4d2'], [undefined, deeper])).toEqual([positions[22], deeper])
    expect(lineEvals(game, positions, 21, ['d5d4'], [undefined])).toEqual([undefined])
  })
})
