// What a deeper review costs, and how many labels it changes: `npm run bench:depth`.
// Reviews GAMES games (default 8) from the accuracy set in .bench-cache/ (see
// classify.benchmark.test.ts) at each of DEPTHS, the way the app does: the lite
// engine, POOL single-threaded engines (default 6, the app's most) taking positions
// in game order, each with its hash cleared for every position. Prints the time per game
// and how many labels differ from the deepest run. Whether a depth matches chess.com
// better is a separate question: `BENCH_DEPTH=<d> npm run bench:classify`.
//
// Results, 2026-12-19 (M-series Mac, 8 games), when each engine still kept its hash from
// one position to the next. Compared with depth 16, depth 17 took 1.2-1.5x as long, 18
// took 2.5-3x, 20 took 4-5x and 22 took 9x. Depth 16 labelled
// 23% of moves differently from 22, but the same depth-22 search run with another
// hash state (positions in a different order) also differed on 19%: most of the gap
// is moves on the edge between two labels, not depth. Against chess.com, depth 18 did
// no better than 16 (PogChamps set: 63% vs 64%). Searching a game backwards in slices,
// so each engine's hash carries over, was slower.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import { describe, expect, it } from 'vitest'
import type { PositionEval } from '../engine/types'
import { parseInfo } from '../engine/uci'
import { loadBook } from '../openings/book'
import { buildReview, parseGame, terminalEval } from './reviewGame'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const POOL = Number(process.env.POOL ?? 6)
const GAMES = Number(process.env.GAMES ?? 8)
const DEPTHS = (process.env.DEPTHS ?? '16,18,20,22').split(',').map(Number)

/** The last full set of lines of a search, scored from White's point of view. */
function toEval(fen: string, raw: string[]): PositionEval {
  const byPv = new Map<number, NonNullable<ReturnType<typeof parseInfo>>>()
  for (const line of raw) {
    const info = parseInfo(line)
    if (info) byPv.set(info.multipv, info)
  }
  const sign = fen.split(' ')[1] === 'w' ? 1 : -1
  const lines = [...byPv.values()].sort((a, b) => a.multipv - b.multipv)
  return {
    depth: Math.min(...lines.map((l) => l.depth)),
    source: 'engine',
    lines: lines.map((l) => ({
      move: l.pv[0],
      pv: l.pv,
      cp: l.score.cp === undefined ? undefined : sign * l.score.cp,
      mate: l.score.mate === undefined ? undefined : sign * l.score.mate,
    })),
  }
}

function engine() {
  const w = new Worker(join(ROOT, 'scripts/bench/depth-worker.cjs'))
  return {
    search: (fen: string, depth: number, clear = false) =>
      new Promise<PositionEval>((resolve) => {
        w.once('message', ({ lines }: { lines: string[] }) => resolve(toEval(fen, lines)))
        w.postMessage({ fen, depth, clear })
      }),
    close: () => w.terminate(),
  }
}

describe.skipIf(!process.env.BENCH)('review depth', () => {
  it('times a review at each depth', { timeout: 6 * 60 * 60_000 }, async () => {
    await loadBook()
    const all = JSON.parse(readFileSync(join(ROOT, '.bench-cache/chesscom-accuracy-games.json'), 'utf8')) as { pgn: string }[]
    // Ordinary-length games, spread over the set's rating bands.
    const games = all
      .map((g) => parseGame(g.pgn))
      .filter((p) => p.moves.length >= 50 && p.moves.length <= 110)
      .filter((_, i) => i % 7 === 0)
      .slice(0, GAMES)
    expect(games.length).toBeGreaterThan(0)
    const engines = Array.from({ length: POOL }, engine)
    const runs = new Map<number, { secs: number[]; evals: PositionEval[][] }>()
    for (const depth of DEPTHS) {
      const run = { secs: [] as number[], evals: [] as PositionEval[][] }
      for (const g of games) {
        const evals = g.fens.map((fen) => terminalEval(fen)) as PositionEval[]
        const queue = g.fens.flatMap((_, i) => (evals[i] ? [] : [i]))
        // Every engine starts the game with an empty hash, as after a page load.
        await Promise.all(engines.map((e) => e.search('7k/8/8/8/8/8/8/K7 w - - 0 1', 1, true)))
        const started = Date.now()
        await Promise.all(
          engines.map(async (e) => {
            for (let i = queue.shift(); i !== undefined; i = queue.shift()) evals[i] = await e.search(g.fens[i], depth, true)
          }),
        )
        run.secs.push((Date.now() - started) / 1000)
        run.evals.push(evals)
      }
      runs.set(depth, run)
    }
    await Promise.all(engines.map((e) => e.close()))

    const deepest = Math.max(...DEPTHS)
    const ref = runs.get(deepest)!.evals.map((evals, i) => buildReview(games[i], evals).moves)
    const base = runs.get(DEPTHS[0])!.secs.reduce((a, b) => a + b, 0)
    const report = DEPTHS.map((depth) => {
      const { secs, evals } = runs.get(depth)!
      const total = secs.reduce((a, b) => a + b, 0)
      let differ = 0
      let moves = 0
      evals.forEach((ev, i) =>
        buildReview(games[i], ev).moves.forEach((m, k) => {
          moves++
          if (m.cls !== ref[i][k].cls) differ++
        }),
      )
      return `depth ${depth}: ${(total / games.length).toFixed(1)}s a game (${(total / base).toFixed(1)}x), labels unlike depth ${deepest}: ${((100 * differ) / moves).toFixed(1)}% (${differ}/${moves})`
    })
    console.log(`${games.length} games, ${POOL} engines.\n${report.join('\n')}`)
  })
})
