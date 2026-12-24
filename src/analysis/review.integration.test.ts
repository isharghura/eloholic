// End-to-end: real Stockfish (lite, single-threaded, in Node) on Morphy's Opera Game.
import { createRequire } from 'node:module'
import { afterAll, describe, expect, it } from 'vitest'
import type { PositionEval } from '../engine/types'
import { parseInfo } from '../engine/uci'
import { loadBook } from '../openings/book'
import { OPERA } from './fixtures'
import { buildReview, movesToRecheck, parseGame, terminalEval } from './reviewGame'

const require = createRequire(import.meta.url)

function nodeEngine() {
  let onLine: (l: string) => void = () => {}
  const sf = require('stockfish')('lite-single', (line: string) => onLine(line))
  return {
    search(fen: string, depth: number, multiPv: number): Promise<PositionEval> {
      return new Promise((resolve) => {
        const lines = new Map<number, ReturnType<typeof parseInfo>>()
        onLine = (line) => {
          const info = parseInfo(line)
          if (info) lines.set(info.multipv, info)
          if (line.startsWith('bestmove')) {
            const sign = fen.split(' ')[1] === 'w' ? 1 : -1
            const ls = [...lines.values()].filter(Boolean).sort((a, b) => a!.multipv - b!.multipv)
            resolve({
              depth,
              source: 'engine',
              lines: ls.map((l) => ({
                move: l!.pv[0],
                pv: l!.pv,
                cp: l!.score.cp === undefined ? undefined : sign * l!.score.cp,
                mate: l!.score.mate === undefined ? undefined : sign * l!.score.mate,
              })),
            })
          }
        }
        sf.processCommand(`setoption name MultiPV value ${multiPv}`)
        sf.processCommand(`position fen ${fen}`)
        sf.processCommand(`go depth ${depth}`)
      })
    },
    /** Forget earlier games (clears the hash), so each test searches the same way. */
    newGame: () => sf.processCommand('ucinewgame'),
    quit: () => sf.terminate?.(),
  }
}

// The stockfish package loads its wasm once per file: share one engine.
const engine = nodeEngine()
afterAll(() => engine.quit())

/** Stockfish's scores for the Opera Game, searched once for the tests that use them. */
let operaScores: Promise<PositionEval[]> | null = null
const operaEvals = () =>
  (operaScores ??= (async () => {
    engine.newGame()
    const evals: PositionEval[] = []
    for (const fen of parseGame(OPERA).fens) evals.push(terminalEval(fen) ?? (await engine.search(fen, 14, 2)))
    return evals
  })())

describe('review of the Opera Game', () => {
  it('finds the brilliant queen sacrifice and the mate', { timeout: 120_000, tags: ['slow'] }, async () => {
    await loadBook()
    const game = parseGame(OPERA)
    const evals = await operaEvals()
    const { moves, summary } = buildReview(game, evals)
    const bySan = (ply: number) => moves[ply - 1]
    expect(bySan(1).cls).toBe('book')
    expect(bySan(31).san).toBe('Qb8+')
    expect(bySan(31).cls).toBe('brilliant')
    expect(bySan(33).san).toBe('Rd8#')
    expect(['best', 'great']).toContain(bySan(33).cls)
    expect(summary.accuracy.white!).toBeGreaterThan(summary.accuracy.black!)
    expect(summary.opening?.name).toMatch(/Philidor/)
    console.log(
      moves.map((m) => `${m.ply}. ${m.san} ${m.cls}`).join('\n'),
      '\naccuracy',
      summary.accuracy,
    )
  })

  // analysis.test.ts checks this rule at length with made-up scores. Here it meets real ones: long
  // lines, mates and book moves.
  it('re-labels only the moves next to a position whose score changes', { timeout: 120_000, tags: ['slow'] }, async () => {
    await loadBook()
    const evals = await operaEvals()
    // Labels are judged on each player's rating curve. A score that rises for the side to move
    // reaches the furthest: it can turn the reply after into a miss, or stop it being one.
    for (const [whiteElo, blackElo, swing] of [[2700, 600, 600], [600, 2700, -250]]) {
      const rated = parseGame(`[WhiteElo "${whiteElo}"]\n[BlackElo "${blackElo}"]\n\n${OPERA}`)
      const full = buildReview(rated, evals)
      for (let k = 1; k < rated.moves.length; k++) {
        if (evals[k].source === 'terminal') continue
        // Move the position's score for the side to move, with the second line ranked first.
        const sign = rated.fens[k].split(' ')[1] === 'w' ? 1 : -1
        const [a, b = a] = evals[k].lines
        const shifted = (l: PositionEval['lines'][number]) => ({ ...l, cp: l.cp === undefined ? undefined : l.cp + sign * swing })
        const next = [...evals]
        next[k] = { ...evals[k], lines: [shifted(b), shifted(a)] }
        const partial = buildReview(rated, next, { moves: full.moves, redo: new Set([k - 1, k, k + 1]) })
        expect(partial, `position ${k}, swing ${swing}`).toEqual(buildReview(rated, next))
      }
    }
  })
})

describe('a sacrifice a shallow search misses', () => {
  it('becomes brilliant once its moves are searched deeper', async () => {
    await loadBook()
    // chess.com game 4544474758, 23.hxg6!! (chess.com: brilliant): White, rated 1791,
    // leaves the e3 bishop to the f4 pawn. The deep evals are Stockfish's own; the shallow
    // ones are too, three pawns higher to pass the limit for a sacrifice nobody needed.
    const game = parseGame(
      '[SetUp "1"]\n[FEN "2r3k1/pb1r2bp/1p1q2p1/n2Pp1NP/2P2p2/1P1BB2Q/P4P2/2R1K1R1 w - - 0 23"]\n[WhiteElo "1791"]\n\n23. hxg6',
    )
    // Depth 8 prefers 23.Ne4 and thinks it wins by nearly nine pawns: no need for a sacrifice.
    const evals: PositionEval[] = [
      {
        depth: 8,
        source: 'engine',
        lines: [
          { move: 'g5e4', pv: ['g5e4', 'd6e7', 'e3d2'], cp: 894 },
          { move: 'e3d2', pv: ['e3d2', 'b7d5', 'c4d5'], cp: 826 },
        ],
      },
      { depth: 8, source: 'engine', lines: [{ move: 'h7h6', pv: ['h7h6', 'g5e4', 'd6a3'], cp: 786 }] },
    ]
    const shallow = buildReview(game, evals)
    expect(shallow.moves[0].cls).toBe('excellent')
    expect(shallow.moves[0].bestSan).toBe('Ne4')

    // The review's second look searches it deeper, where hxg6 is the best move by a pawn and a half.
    expect(movesToRecheck(evals, shallow.moves)).toEqual([0])
    const lines = [
      { cp: 567, pv: ['h5g6', 'h7h6', 'g5f7'], depth: 16 },
      { cp: 421, pv: ['g5e4', 'd6e7', 'e3d2'], depth: 16 },
    ]
    const deeper: PositionEval[] = [
      { depth: 16, source: 'engine', lines: lines.map((l) => ({ move: l.pv[0], pv: l.pv, cp: l.cp })) },
      { depth: 16, source: 'engine', lines: [{ move: 'h7h6', pv: ['h7h6', 'g5f7', 'd6e7'], cp: 588 }] },
    ]
    expect(buildReview(game, deeper).moves[0].cls).toBe('brilliant')
  })
})
