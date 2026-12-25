// Picks the puzzles in public/puzzles/ from lichess's puzzle database (CC0). They're in the repo, so
// this only needs running to change the pick. Get the file from https://database.lichess.org/#puzzles, then:
//   zstd -dc path/to/lichess_db_puzzle.csv.zst | node scripts/build-puzzles.mjs
// (Node can't unpack it: lichess packs it in parts, which its zstd doesn't read.)
// One file per 100 points of rating, each a list of [id, FEN, moves, rating, themes]. The FEN is
// from before the opponent's move, which comes first in the moves. Read by src/puzzles/rated.ts.
import { createHash } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { Chess } from 'chess.js'

const FOLDER = join(dirname(fileURLToPath(import.meta.url)), '..', 'public/puzzles')
const [FROM, TO, STEP] = [400, 2800, 100]
const PER_BAND = 250
/** At most this many of one kind in a file, so it isn't all forks. */
const PER_KIND = 25
/** Your moves in the longest solution. */
const MAX_MOVES = 5

/** What a puzzle is about, the most telling theme first. */
const KINDS = [
  'smotheredMate', 'backRankMate', 'doubleCheck', 'enPassant', 'underPromotion', 'interference', 'xRayAttack', 'clearance', 'zugzwang',
  'intermezzo', 'capturingDefender', 'trappedPiece', 'skewer', 'deflection', 'attraction', 'discoveredAttack', 'pin', 'fork', 'promotion',
  'quietMove', 'defensiveMove', 'hangingPiece', 'sacrifice', 'mateIn1', 'mateIn2', 'mateIn3', 'mateIn4', 'equality', 'endgame', 'middlegame', 'opening',
]
/** The themes the app has something to say about. */
const KEPT = new Set(KINDS.filter((k) => !/^(mateIn|endgame|middlegame|opening)/.test(k)))

if (process.stdin.isTTY) throw new Error('Usage: zstd -dc lichess_db_puzzle.csv.zst | node scripts/build-puzzles.mjs')

/** The same order every run, and not the database's own. */
const order = (id) => createHash('sha256').update(id).digest('hex')

const bands = new Map()
for (let r = FROM; r < TO; r += STEP) bands.set(r, [])
let total = 0
let good = 0
const lines = createInterface({ input: process.stdin, crlfDelay: Infinity })
for await (const line of lines) {
  const [id, fen, moves, rating, deviation, popularity, plays, themes] = line.split(',')
  if (id === 'PuzzleId') continue
  total++
  // Liked, and tried often enough for its rating to have settled.
  if (Number(popularity) < 90 || Number(plays) < 500 || Number(deviation) > 85) continue
  if (moves.split(' ').length / 2 > MAX_MOVES) continue
  const band = bands.get(Math.floor(Number(rating) / STEP) * STEP)
  if (!band) continue
  good++
  band.push({ id, fen, moves, rating: Number(rating), themes: themes.split(' ') })
}

function legal({ fen, moves }) {
  try {
    const chess = new Chess(fen)
    for (const u of moves.split(' ')) chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] })
    return true
  } catch {
    return false
  }
}

// Don't replace the puzzles with next to nothing because the file didn't unpack.
if (good < 10_000) throw new Error(`Only ${good} good puzzles in ${total} lines. Is that the whole file?`)

rmSync(FOLDER, { recursive: true, force: true })
mkdirSync(FOLDER, { recursive: true })
let written = 0
let bytes = 0
for (const [from, all] of bands) {
  const sorted = all.map((p) => ({ ...p, key: order(p.id) })).sort((a, b) => (a.key < b.key ? -1 : 1))
  const kinds = {}
  const picked = []
  const spare = []
  for (const p of sorted) {
    if (picked.length === PER_BAND) break
    const kind = KINDS.find((k) => p.themes.includes(k)) ?? 'other'
    if ((kinds[kind] ?? 0) >= PER_KIND) spare.push(p)
    else if (legal(p)) {
      kinds[kind] = (kinds[kind] ?? 0) + 1
      picked.push(p)
    }
  }
  while (picked.length < PER_BAND && spare.length) {
    const p = spare.shift()
    if (legal(p)) picked.push(p)
  }
  const rows = picked.map((p) => JSON.stringify([p.id, p.fen, p.moves, p.rating, p.themes.filter((t) => KEPT.has(t)).join(' ')]))
  const json = `[\n${rows.join(',\n')}\n]\n`
  writeFileSync(join(FOLDER, `${from}.json`), json)
  written += picked.length
  bytes += json.length
  console.log(`${from}: ${picked.length} of ${all.length}, ${(json.length / 1024).toFixed(0)} KB, ${Object.keys(kinds).length} kinds`)
}
console.log(`${total} in the database, ${good} good enough, ${written} written, ${(bytes / 1024).toFixed(0)} KB`)
