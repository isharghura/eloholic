// How often do our move labels and accuracy match chess.com's Game Review? Opt-in
// and slow the first time (it runs Stockfish on every position):
// `npm run bench:classify` (labels), `npm run bench:accuracy` (accuracy),
// `npm run bench:game-rating` (Game Rating) and `npm run bench:rating` (how much
// accuracy says about a player's real rating).
// Evals are cached in .bench-cache/, so later runs only rerun the classifier,
// which makes trying a threshold change take seconds. Like the app's review, it
// searches depth 16 and then gives doubtful moves a deeper second look.
//
// Data:
// - Chessigma's brilliant benchmark: 100 chess.com games, each with the ply that
//   chess.com marked Brilliant (https://www.chessigma.com/benchmarks/brilliant).
//   It carries no license, so it is downloaded into .bench-cache/, not committed.
// - Our own hand-copied reviews in src/analysis/benchmark-labels/*.json:
//   { "pgn": "...", "labels": { "14": "great", ... }, "complete": true }
// - Other people's games in .bench-cache/labels/*.json (never committed), each
//   file an array of the same shape plus a "source" naming the set:
//   - scripts/bench/events-labels.mjs writes the labels chess.com's events viewer
//     shows on broadcast games. It marks only brilliant, great, mistake, miss and
//     blunder, so those games say "covers" instead of "complete".
//   - scripts/bench/public-labels.mjs writes fully labelled reviews that other
//     people have published on GitHub.
//   - scripts/bench/annotated-labels.mjs writes games saved with their review's
//     marks (club-1200, club-1600, club-2000, by average rating; club-otb).
//   BENCH_ONLY=<source>,... (chessigma, own, events-titled, ...) scores those sets alone.
//   BENCH_FEATURES=1 also writes .bench-cache/features.json: what the classifier
//   saw for every move, with raw engine scores, for fitting thresholds offline;
//   BENCH_FEATURES=<name>.json picks the file, so sets can run side by side.
// - For accuracy: recent reviewed games of the players in Chessigma's set, from
//   chess.com's public API, which reports chess.com's accuracy for each side.
// - For Game Rating, which that API leaves out: .bench-cache/game-ratings.json, 51
//   games with the numbers chess.com showed, collected 2026-12-22 from what people
//   published on GitHub (jsantos15/firstmove 34, abokel/chess-coach 5,
//   nitrimandylis/postmortem 5, JahleelFrancis/chess-review-bot 3,
//   JohanBruns/chess-game-review 2, Filiposakkq/Vektra 1) plus one of our own.
//   Mostly unlicensed, so never committed. An array of { source, pgn, white, black
//   (the players' ratings), accuracy: [w, b], gameRating: [w, b] }.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import type { PositionEval } from '../engine/types'
import { parseInfo } from '../engine/uci'
import { fenKey } from '../lib/chess'
import { loadBook } from '../openings/book'
import { gameRating, playedLike } from './accuracy'
import { type LabelledGame, pct, scoreGames } from './benchmark'
import { buildReview, movesToRecheck, parseGame, RECHECK_EXTRA_DEPTH, terminalEval } from './reviewGame'
import { exchangeOffer, offeredMaterial, sacrificeValue } from './sacrifice'
import { CLASS_ORDER, type MoveClass } from './types'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const CACHE = join(ROOT, '.bench-cache')
const LABELS = join(ROOT, 'src/analysis/benchmark-labels')
const CHESSIGMA_URL = 'https://www.chessigma.com/benchmarks/brilliant/data'
// The app's review defaults: the lite engine, depth 16, two lines.
const DEPTH = Number(process.env.BENCH_DEPTH ?? 16)
const MULTI_PV = 2
/** BENCH_RECHECK=0 scores the first, shallow pass alone. */
const RECHECK = process.env.BENCH_RECHECK !== '0'

async function chessigmaGames(): Promise<LabelledGame[]> {
  const file = join(CACHE, 'chessigma-brilliant.json')
  if (!existsSync(file)) {
    const res = await fetch(CHESSIGMA_URL)
    if (!res.ok) throw new Error(`Chessigma dataset: HTTP ${res.status}`)
    writeFileSync(file, await res.text())
  }
  const data = JSON.parse(readFileSync(file, 'utf8')) as { pgn: string; ply: number }[]
  return data.map((d, i) => ({
    name: /\[Link "([^"]+)"\]/.exec(d.pgn)?.[1] ?? `chessigma #${i + 1}`,
    pgn: d.pgn,
    labels: { [d.ply]: 'brilliant' },
    complete: false,
    source: 'chessigma',
  }))
}

function ownGames(): LabelledGame[] {
  if (!existsSync(LABELS)) return []
  return readdirSync(LABELS)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const d = JSON.parse(readFileSync(join(LABELS, f), 'utf8')) as Omit<LabelledGame, 'name'>
      return { ...d, name: f, source: 'own' }
    })
}

/** Label sets collected from elsewhere, kept out of the repo in .bench-cache/labels/. */
function cachedGames(): LabelledGame[] {
  const dir = join(CACHE, 'labels')
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .flatMap((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as LabelledGame[])
}

/** Single-threaded Stockfish engines, one per worker thread, fed from one queue. */
function enginePool(size: number) {
  type Job = { fen: string; depth: number; resolve: (e: PositionEval) => void }
  const queue: Job[] = []
  const idle: Worker[] = []
  const busy = new Map<Worker, Job>()
  const workerFile = join(ROOT, 'scripts/bench/engine-worker.cjs')

  const dispatch = () => {
    while (idle.length && queue.length) {
      const w = idle.pop()!
      const job = queue.shift()!
      busy.set(w, job)
      w.postMessage({ id: 0, fen: job.fen, depth: job.depth, multiPv: MULTI_PV })
    }
  }
  const workers = Array.from({ length: size }, () => {
    const w = new Worker(workerFile)
    w.on('message', ({ lines }: { lines: string[] }) => {
      const job = busy.get(w)!
      busy.delete(w)
      idle.push(w)
      job.resolve(toEval(job.fen, lines))
      dispatch()
    })
    idle.push(w)
    return w
  })
  return {
    search: (fen: string, depth: number) =>
      new Promise<PositionEval>((resolve) => {
        queue.push({ fen, depth, resolve })
        dispatch()
      }),
    close: () => Promise.all(workers.map((w) => w.terminate())),
  }
}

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

/** Starts the engines only if some position isn't cached. */
function lazyPool() {
  let pool: ReturnType<typeof enginePool> | null = null
  return {
    search: (fen: string, depth: number) => (pool ??= enginePool(Math.max(1, availableParallelism() - 1))).search(fen, depth),
    close: async () => {
      await pool?.close()
    },
  }
}

/** Evals of `fens` at `depth`, from .bench-cache/ where possible; new ones are saved there. */
async function evaluate(fens: string[], depth: number, pool: ReturnType<typeof lazyPool>) {
  const file = join(CACHE, `evals-lite-d${depth}-pv${MULTI_PV}.json`)
  const cache: Record<string, PositionEval> = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
  const todo = fens.filter((fen) => !terminalEval(fen) && !cache[fenKey(fen)])
  const started = Date.now()
  let done = 0
  await Promise.all(
    todo.map(async (fen) => {
      cache[fenKey(fen)] = await pool.search(fen, depth)
      if (++done % 500 === 0) {
        writeFileSync(file, JSON.stringify(cache))
        console.log(`depth ${depth}: ${done}/${todo.length} in ${Math.round((Date.now() - started) / 1000)}s`)
      }
    }),
  )
  if (todo.length) writeFileSync(file, JSON.stringify(cache))
  return cache
}

describe.skipIf(!process.env.BENCH)('classification vs chess.com', () => {
  it('scores our labels against chess.com Game Review', { timeout: 3 * 60 * 60_000 }, async () => {
    mkdirSync(CACHE, { recursive: true })
    await loadBook()
    const only = process.env.BENCH_ONLY?.split(',')
    const games = [...(await chessigmaGames()), ...ownGames(), ...cachedGames()].filter((g) => !only || only.includes(g.source ?? ''))
    expect(games.length).toBeGreaterThan(0)

    // Evaluate every position, reusing earlier runs, then give the moves a deeper
    // second look the way the app's review does.
    const pool = lazyPool()
    const parsed = games.map((g) => ({ game: g, parsed: parseGame(g.pgn) }))
    const shallow = await evaluate([...new Set(parsed.flatMap((p) => p.parsed.fens))], DEPTH, pool)
    const recheck = parsed.map(({ parsed: p }) => {
      const evals = p.fens.map((fen) => terminalEval(fen) ?? shallow[fenKey(fen)])
      const moves = buildReview(p, evals).moves
      return RECHECK ? [...new Set(movesToRecheck(evals, moves).flatMap((m) => [m, m + 1]))] : []
    })
    const deep = await evaluate(
      [...new Set(parsed.flatMap(({ parsed: p }, i) => recheck[i].map((ply) => p.fens[ply])))],
      DEPTH + RECHECK_EXTRA_DEPTH,
      pool,
    )
    await pool.close()

    const reviewed = parsed.map(({ game, parsed: p }, i) => {
      const evals = p.fens.map((fen, ply) =>
        terminalEval(fen) ?? (recheck[i].includes(ply) ? deep[fenKey(fen)] : shallow[fenKey(fen)]),
      )
      return { game, parsed: p, evals, moves: buildReview(p, evals).moves }
    })
    const score = scoreGames(reviewed)

    // BENCH_FEATURES=1 also writes what the classifier saw for every move, with
    // raw engine scores, for fitting thresholds outside the test.
    if (process.env.BENCH_FEATURES) {
      const scoreOf = (pe: PositionEval, line: number, color: 'w' | 'b') => {
        const l = pe.lines[line]
        if (!l) return null
        const sign = color === 'w' ? 1 : -1
        return l.mate !== undefined ? { mate: sign * l.mate } : { cp: sign * (l.cp ?? 0) }
      }
      writeFileSync(
        join(CACHE, process.env.BENCH_FEATURES === '1' ? 'features.json' : process.env.BENCH_FEATURES),
        JSON.stringify(
          reviewed.map(({ game, parsed: p, evals, moves }) => ({
            name: game.name,
            source: game.source,
            complete: game.complete,
            covers: game.covers,
            white: Number(p.headers.WhiteElo) || null,
            black: Number(p.headers.BlackElo) || null,
            timeControl: p.headers.TimeControl,
            moves: moves.map((m, i) => ({
              ply: m.ply,
              san: m.san,
              theirs: game.labels[m.ply] ?? null,
              ours: m.cls,
              best: scoreOf(evals[i], 0, m.color),
              second: scoreOf(evals[i], 1, m.color),
              after: scoreOf(evals[i + 1], 0, m.color),
              terminal: evals[i + 1].source === 'terminal',
              playedIsBest: m.bestUci === m.uci,
              capture: !!p.moves[i].captured,
              recapture: !!p.moves[i - 1]?.captured && !!p.moves[i].captured && p.moves[i - 1].to === p.moves[i].to,
              sacrifice: offeredMaterial(m.fenBefore, m.fenAfter, p.moves[i].to),
              exchange: exchangeOffer(m.fenAfter).value,
              hanging: sacrificeValue(m.fenBefore, m.fenAfter),
              captured: p.moves[i].captured ?? null,
              promotion: p.moves[i].promotion ?? null,
              piece: p.moves[i].piece,
              inCheck: new Chess(m.fenBefore).inCheck(),
              legal: new Chess(m.fenBefore).moves().length,
            })),
          })),
        ),
      )
    }

    // Every labelled ply we got wrong, and every covered label we gave an unmarked
    // ply, with what the classifier saw.
    const disagreements = reviewed.flatMap(({ game, parsed: p, moves }) =>
      moves
        .filter((m) => (game.labels[m.ply] ? game.labels[m.ply] !== m.cls : game.complete || game.covers?.includes(m.cls)))
        .map((m) => ({
          game: game.name,
          source: game.source,
          ply: m.ply,
          san: m.san,
          theirs: game.labels[m.ply] ?? null,
          ours: m.cls,
          moverElo: Number(p.headers[m.color === 'w' ? 'WhiteElo' : 'BlackElo']) || null,
          epBefore: +m.epBefore.toFixed(3),
          epAfter: +m.epAfter.toFixed(3),
          engineBest: m.bestUci === m.uci ? null : m.bestSan,
          sacrifice: sacrificeValue(m.fenBefore, m.fenAfter),
        })),
    )
    const ourBrilliants = reviewed.flatMap(({ game, moves }) =>
      moves.filter((m) => m.cls === 'brilliant' && !game.labels[m.ply]).map((m) => `${game.name} ply ${m.ply} ${m.san}`),
    )
    writeFileSync(
      join(CACHE, 'report.json'),
      JSON.stringify({ depth: DEPTH, games: games.length, score, disagreements, ourBrilliants }, null, 2),
    )

    const table = (s: ReturnType<typeof scoreGames>) => [
      'label       chess  match  ours  right  unchecked',
      ...CLASS_ORDER.filter((c) => s.perLabel[c]).map((c) => {
        const l = s.perLabel[c]!
        return [
          c.padEnd(11),
          String(l.theirs).padStart(5),
          pct(l.agree, l.theirs).padStart(6),
          String(l.ours).padStart(5),
          pct(l.oursAgree, l.ours).padStart(6),
          String(l.oursUnchecked).padStart(9),
        ].join(' ')
      }),
    ]
    const confusion = (s: ReturnType<typeof scoreGames>, label: MoveClass) =>
      Object.entries(s.confusion[label] ?? {})
        .sort((a, b) => b[1] - a[1])
        .map(([k, n]) => `${k} ${n}`)
        .join(', ')
    const sources = [...new Set(reviewed.map((r) => r.game.source ?? 'other'))]
    const perSource = sources.flatMap((source) => {
      const part = reviewed.filter((r) => (r.game.source ?? 'other') === source)
      const s = scoreGames(part)
      return [
        '',
        `${source}: ${part.length} games, agreement on labelled moves ${pct(s.agree, s.labelled)} (${s.agree}/${s.labelled})`,
        ...table(s),
        ...(['brilliant', 'great', 'miss', 'blunder', 'mistake'] as const)
          .filter((l) => s.confusion[l])
          .map((l) => `chess.com ${l}, ours: ${confusion(s, l)}`),
      ]
    })
    console.log(
      [
        `${games.length} games, depth ${DEPTH}. Agreement on labelled moves: ${pct(score.agree, score.labelled)} (${score.agree}/${score.labelled})`,
        ...perSource,
        '',
        'chess  = moves chess.com gave this label; match = share we labelled the same',
        'ours   = moves we gave it where chess.com\'s verdict on that label is known; right = share chess.com agreed',
        'unchecked = ours where chess.com\'s label is unknown (Chessigma names one move a game)',
        `Report with every disagreement: ${join(CACHE, 'report.json')}`,
      ].join('\n'),
    )
  })
})

interface ApiGame {
  uuid: string
  pgn: string
  rated: boolean
  rules: string
  time_class: string
  initial_setup?: string
  accuracies?: { white: number; black: number }
  white: { rating: number; username: string }
  black: { rating: number; username: string }
}

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const BANDS = [0, 800, 1200, 1600, 2000, 4000]
const PER_BAND = 60
const band = (r: number) => BANDS.findIndex((b, i) => r >= b && r < BANDS[i + 1])

/**
 * Reviewed games with chess.com's accuracies: the latest month of every player in
 * Chessigma's set, PER_BAND games per rating band. Fetched once into .bench-cache/.
 */
async function accuracyGames(): Promise<ApiGame[]> {
  const file = join(CACHE, 'chesscom-accuracy-games.json')
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'))
  const get = async (url: string) => {
    const res = await fetch(url, { headers: { 'User-Agent': 'eloholic-benchmark' } })
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
    return res.json()
  }
  const players = new Set<string>()
  for (const g of await chessigmaGames())
    for (const side of ['White', 'Black']) {
      const name = new RegExp(`\\[${side} "([^"]+)"\\]`).exec(g.pgn)?.[1]
      if (name) players.add(name.toLowerCase())
    }
  const found = new Map<string, ApiGame>()
  for (const player of players) {
    try {
      const { archives } = (await get(`https://api.chess.com/pub/player/${encodeURIComponent(player)}/games/archives`)) as {
        archives: string[]
      }
      if (!archives.length) continue
      const { games } = (await get(archives[archives.length - 1])) as { games: ApiGame[] }
      for (const g of games)
        if (g.accuracies && g.rated && g.rules === 'chess' && (g.initial_setup ?? START) === START && g.time_class !== 'daily')
          found.set(g.uuid, g)
    } catch (e) {
      console.log(`skipped ${player}: ${(e as Error).message}`)
    }
  }
  const picked: ApiGame[] = []
  const byBand = new Map<number, ApiGame[]>()
  for (const g of [...found.values()].sort((a, b) => a.uuid.localeCompare(b.uuid))) {
    const b = band((g.white.rating + g.black.rating) / 2)
    const list = byBand.get(b) ?? []
    if (list.length < PER_BAND && parseGame(g.pgn).moves.length >= 20) list.push(g)
    byBand.set(b, list)
  }
  for (const list of byBand.values()) picked.push(...list)
  writeFileSync(file, JSON.stringify(picked))
  return picked
}

describe.skipIf(!process.env.BENCH)('accuracy vs chess.com', () => {
  // Tried 2026-12-16: a win% curve whose slope depends on the player's rating
  // (k = 0.00368 * scale * exp(tilt * (rating - 1500) / 1000)) gave no gain over
  // lichess's fixed curve (mean error 7.76 at best vs 7.81), and the error showed
  // no trend by rating. The gap was the accuracy formula: lichess's was far
  // harsher than chess.com's on bad games. Fitting gameAccuracy here took the
  // mean error from 7.81 to 4.26.
  // Refitted 2026-12-22 on the even games, checked on the odd ones: a geometric
  // mean on a gentler curve took the odd games from 4.34 to 3.72. Leaving book
  // moves out made it worse (3.89).
  // Replaced 2026-12-23 by chess.com's own method (see gameAccuracy). Its numbers
  // are fitted to 1,932 sides: these games, 250 titled ones, two events and the
  // Game Rating set. Out of fold these games went from 3.72 to 2.88.
  // Settled from the last move back since 2026-12-24 (see settle in accuracy.ts). Refitting
  // the numbers with and without it, out of fold: these games 2.69 without and 2.55 with,
  // the Game Rating ones 2.96 and 2.75, 500 titled games 1.96 and 1.86. The numbers used are
  // halfway from the old ones to that refit: all the way made the Game Rating games worse
  // than before (2.62), and halfway every set is better than it was.
  it("compares our game accuracy with chess.com's", { timeout: 3 * 60 * 60_000 }, async () => {
    mkdirSync(CACHE, { recursive: true })
    await loadBook()
    const games = (await accuracyGames()).map((g) => ({ api: g, parsed: parseGame(g.pgn) }))
    expect(games.length).toBeGreaterThan(0)
    const pool = lazyPool()
    const evals = await evaluate([...new Set(games.flatMap((g) => g.parsed.fens))], DEPTH, pool)
    await pool.close()

    // These are ordinary rated games, so they also say how often each label is
    // handed out: a rule change that doubles the brilliants shows up here.
    const counts: Partial<Record<MoveClass, number>> = {}
    const brilliants = BANDS.slice(0, -1).map(() => ({ games: 0, found: 0 }))
    const sides = games.flatMap(({ api, parsed }) => {
      const review = buildReview(parsed, parsed.fens.map((fen) => terminalEval(fen) ?? evals[fenKey(fen)]))
      for (const m of review.moves) counts[m.cls] = (counts[m.cls] ?? 0) + 1
      const level = brilliants[band((api.white.rating + api.black.rating) / 2)]
      if (level) {
        level.games++
        level.found += review.moves.filter((m) => m.cls === 'brilliant').length
      }
      const { accuracy } = review.summary
      return (['white', 'black'] as const).map((side) => ({
        rating: api[side].rating,
        ours: accuracy[side] ?? 0,
        theirs: api.accuracies![side],
      }))
    })
    const perGame = (['brilliant', 'great', 'mistake', 'miss', 'blunder'] as const)
      .map((cls) => `${cls} ${((counts[cls] ?? 0) / games.length).toFixed(2)}`)
      .join(', ')
    const brilliantsByRating = brilliants
      .map((b, i) => `${BANDS[i]}+ ${(b.found / Math.max(1, b.games)).toFixed(2)} (${b.games})`)
      .join(', ')
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)
    const bias = (rows: typeof sides) => {
      const b = mean(rows.map((r) => r.ours - r.theirs))
      return `${b >= 0 ? '+' : ''}${b.toFixed(1)} (${rows.length})`
    }
    const byRating = BANDS.slice(0, -1).map((lo, i) => `${lo}+ ${bias(sides.filter((r) => band(r.rating) === i))}`)
    const byLevel = [0, 40, 60, 80].map((lo, i, all) => {
      const hi = all[i + 1] ?? 101
      return `${lo}-${Math.min(hi, 100)} ${bias(sides.filter((r) => r.ours >= lo && r.ours < hi))}`
    })
    writeFileSync(join(CACHE, 'accuracy-report.json'), JSON.stringify(sides, null, 2))
    console.log(
      [
        `${games.length} games (${sides.length} sides), depth ${DEPTH}.`,
        `Mean absolute error vs chess.com accuracy: ${mean(sides.map((r) => Math.abs(r.ours - r.theirs))).toFixed(2)}`,
        `Ours minus chess.com, by player rating: ${byRating.join(', ')}`,
        `Ours minus chess.com, by our accuracy: ${byLevel.join(', ')}`,
        `Our labels per game: ${perGame}`,
        `Our brilliants per game, by the players' rating: ${brilliantsByRating}`,
      ].join('\n'),
    )
  })
})

/** Least-squares weights for rows of features (a leading 1 is added), lightly ridged. */
function fitLinear(xs: number[][], ys: number[]): (x: number[]) => number {
  const rows = xs.map((x) => [1, ...x])
  const n = rows[0].length
  const a = Array.from({ length: n }, (_, i) => Array.from({ length: n + 1 }, (_, j) => (i === j && i > 0 ? 1e-6 : 0)))
  rows.forEach((r, k) => {
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) a[i][j] += r[i] * r[j]
      a[i][n] += r[i] * ys[k]
    }
  })
  for (let i = 0; i < n; i++) {
    let pivot = i
    for (let r = i + 1; r < n; r++) if (Math.abs(a[r][i]) > Math.abs(a[pivot][i])) pivot = r
    ;[a[i], a[pivot]] = [a[pivot], a[i]]
    for (let r = 0; r < n; r++) {
      if (r === i || a[i][i] === 0) continue
      const f = a[r][i] / a[i][i]
      for (let c = i; c <= n; c++) a[r][c] -= f * a[i][c]
    }
  }
  const w = a.map((row, i) => (row[i] === 0 ? 0 : row[n] / row[i]))
  return (x) => [1, ...x].reduce((sum, v, i) => sum + v * w[i], 0)
}

describe.skipIf(!process.env.BENCH)('rating estimate vs chess.com ratings', () => {
  // How close can a rating guessed from one game's play get to the player's real
  // rating? Fits are made on half the games and scored on the other half.
  it('compares rating estimates with the players\' ratings', { timeout: 3 * 60 * 60_000 }, async () => {
    mkdirSync(CACHE, { recursive: true })
    await loadBook()
    const games = (await accuracyGames()).map((g) => ({ api: g, parsed: parseGame(g.pgn) }))
    const pool = lazyPool()
    const evals = await evaluate([...new Set(games.flatMap((g) => g.parsed.fens))], DEPTH, pool)
    await pool.close()

    const sides = games.flatMap(({ api, parsed }, gameIndex) => {
      const { moves, summary } = buildReview(parsed, parsed.fens.map((fen) => terminalEval(fen) ?? evals[fenKey(fen)]))
      return (['white', 'black'] as const).map((side) => {
        const other = side === 'white' ? 'black' : 'white'
        const mine = moves.filter((m) => m.color === side[0] && m.cls !== 'book')
        const share = (...cls: MoveClass[]) => mine.filter((m) => cls.includes(m.cls)).length / Math.max(1, mine.length)
        const accuracy = summary.accuracy[side] ?? 0
        return {
          held: gameIndex % 2 === 1,
          rating: api[side].rating,
          opponent: api[other].rating,
          accuracy,
          theirs: api.accuracies![side],
          rich: [
            accuracy,
            summary.accuracy[other] ?? 0,
            Math.log(moves.length),
            api.time_class === 'bullet' ? 1 : 0,
            api.time_class === 'blitz' ? 1 : 0,
            share('blunder'),
            share('mistake', 'miss'),
            share('inaccuracy'),
            share('best', 'great', 'brilliant'),
            mine.reduce((sum, m) => sum + Math.max(0, m.epBefore - m.epAfter), 0) / Math.max(1, mine.length),
          ],
        }
      })
    })
    const train = sides.filter((s) => !s.held)
    const test = sides.filter((s) => s.held)
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)
    const average = mean(train.map((s) => s.rating))
    const onAccuracy = fitLinear(train.map((s) => [s.accuracy]), train.map((s) => s.rating))
    const onTheirs = fitLinear(train.map((s) => [s.theirs]), train.map((s) => s.rating))
    const onRich = fitLinear(train.map((s) => s.rich), train.map((s) => s.rating))
    // What accuracy is typical at a rating, to shift a known rating by how the game went.
    const typical = fitLinear(train.map((s) => [s.rating]), train.map((s) => s.accuracy))
    const error = (guess: (s: (typeof sides)[number]) => number) => Math.round(mean(test.map((s) => Math.abs(guess(s) - s.rating))))
    const slope = onAccuracy([1]) - onAccuracy([0])
    const range = (accuracy: number) => gameRating(accuracy) as { low: number; high: number }
    const middle = (accuracy: number) => (range(accuracy).low + range(accuracy).high) / 2
    const inRange = test.filter((s) => s.rating >= range(s.accuracy).low && s.rating <= range(s.accuracy).high).length
    const shift = (s: (typeof sides)[number]) => (gameRating(s.accuracy, s.rating) as { rating: number }).rating - s.rating
    const corr = (a: number[], b: number[]) => {
      const [ma, mb] = [mean(a), mean(b)]
      const cov = mean(a.map((x, i) => (x - ma) * (b[i] - mb)))
      return cov / Math.sqrt(mean(a.map((x) => (x - ma) ** 2)) * mean(b.map((x) => (x - mb) ** 2)))
    }
    console.log(
      [
        `${games.length} games: fitted on ${train.length} sides, scored on the other ${test.length}. Mean error in rating points:`,
        `  the middle of the app's range (gameRating): ${error((s) => middle(s.accuracy))}`,
        `  always the average rating (${Math.round(average)}):       ${error(() => average)}`,
        `  a line through our accuracy:             ${error((s) => onAccuracy([s.accuracy]))}`,
        `  a line through chess.com's accuracy:     ${error((s) => onTheirs([s.theirs]))}`,
        `  accuracy, opponent's accuracy, length, time class, label shares, mean loss: ${error((s) => onRich(s.rich))}`,
        `  the opponent's rating (when the PGN has it): ${error((s) => s.opponent)}`,
        `Correlation with rating: our accuracy ${corr(sides.map((s) => s.accuracy), sides.map((s) => s.rating)).toFixed(2)}, chess.com's ${corr(sides.map((s) => s.theirs), sides.map((s) => s.rating)).toFixed(2)}`,
        `Typical accuracy by rating: ${[600, 1000, 1400, 1800, 2200].map((r) => `${r}: ${typical([r]).toFixed(1)}`).join(', ')}`,
        `Line through our accuracy: ${onAccuracy([0]).toFixed(0)} + ${slope.toFixed(1)} a point, so ${onAccuracy([75.5]).toFixed(0)} at 75.5`,
        `The range the app gives without a listed rating holds ${pct(inRange, test.length)} of the players`,
        `With a listed rating the app moves it by ${Math.round(mean(test.map((s) => Math.abs(shift(s)))))} points on average, ${Math.round(Math.max(...test.map((s) => Math.abs(shift(s)))))} at most`,
      ].join('\n'),
    )
  })
})

interface GameRatingGame {
  source: string
  pgn: string
  white: number
  black: number
  accuracy: [number, number]
  gameRating: [number, number]
}

const GAME_RATINGS = join(CACHE, 'game-ratings.json')

describe.skipIf(!process.env.BENCH || !existsSync(GAME_RATINGS))('game rating vs chess.com', () => {
  it("compares our game rating with chess.com's", { timeout: 3 * 60 * 60_000 }, async () => {
    await loadBook()
    const games = (JSON.parse(readFileSync(GAME_RATINGS, 'utf8')) as GameRatingGame[]).map((g) => ({ ...g, parsed: parseGame(g.pgn) }))
    const pool = lazyPool()
    const evals = await evaluate([...new Set(games.flatMap((g) => g.parsed.fens))], DEPTH, pool)
    await pool.close()

    const sides = games.flatMap((g) => {
      const { summary } = buildReview(g.parsed, g.parsed.fens.map((fen) => terminalEval(fen) ?? evals[fenKey(fen)]))
      return (['white', 'black'] as const).map((side, i) => {
        const rating = (r: ReturnType<typeof playedLike>) => (r as { rating: number }).rating
        return {
          source: g.source,
          rating: g[side],
          theirs: g.gameRating[i],
          ours: rating(playedLike(summary, side, g[side])),
          onTheirAccuracy: rating(gameRating(g.accuracy[i], g[side])),
        }
      })
    })
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)
    const gap = (rows: typeof sides, guess: (s: (typeof sides)[number]) => number = (s) => s.ours) =>
      `${Math.round(mean(rows.map((s) => Math.abs(guess(s) - s.theirs))))} (${rows.length})`
    const sources = [...new Set(sides.map((s) => s.source))]
    console.log(
      [
        `${games.length} games. Average gap to chess.com's Game Rating: ${gap(sides)}`,
        `  from chess.com's own accuracy instead of ours: ${gap(sides, (s) => s.onTheirAccuracy)}`,
        `  just repeating the player's rating: ${gap(sides, (s) => s.rating)}`,
        `Within 200 points: ${pct(sides.filter((s) => Math.abs(s.ours - s.theirs) <= 200).length, sides.length)}`,
        `Ours minus chess.com on average: ${Math.round(mean(sides.map((s) => s.ours - s.theirs)))}`,
        `By player rating: ${BANDS.slice(0, -1).map((lo, i) => `${lo}+ ${gap(sides.filter((s) => band(s.rating) === i))}`).join(', ')}`,
        `By source: ${sources.map((src) => `${src} ${gap(sides.filter((s) => s.source === src))}`).join(', ')}`,
      ].join('\n'),
    )
  })
})
