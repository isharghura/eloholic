// Turns chess.com Game Review labels saved with a game into label sets for the
// classification benchmark: .bench-cache/labels/ (never committed).
//
//   node scripts/bench/annotated-labels.mjs collections <file>
//   node scripts/bench/annotated-labels.mjs pgn <folder>
//
// A game saved after its review keeps the review's marks: brilliant, great,
// inaccuracy, mistake, miss and blunder. Best, excellent, good and book moves are
// left unmarked, so the games are written with covers = those six.
//
// - collections: games in chess.com's public Community Collections
//   (chess.com/analysis/collections), read off the page. One game per line:
//     collection|game id|white-black ratings|result|event and date|SAN moves|marks
//   where marks are ply numbers followed by the icon's name, e.g. "23inaccuracy".
// - pgn: annotated PGN exports people have published, with chess.com's
//   [%c_effect e4;square;e4;type;Mistake;...] comments.
//
// Kept: standard games of 20 plies or more between rated humans, with at least one
// player rated 1200 to 2300 and at least three marks of two kinds (a lone mark is
// usually a hand annotation). Sets are named club-<band> by the average rating.
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Chess } from 'chess.js'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const OUT = join(ROOT, '.bench-cache/labels')
const NAMES = {
  brilliant: 'brilliant',
  great_find: 'great',
  greatfind: 'great',
  inaccuracy: 'inaccuracy',
  mistake: 'mistake',
  incorrect: 'miss',
  miss: 'miss',
  blunder: 'blunder',
}
const COVERS = ['brilliant', 'great', 'inaccuracy', 'mistake', 'miss', 'blunder']
// chess.com's current labels (expected points, with Miss) date from 2023.
const SINCE = '2023.06'

const [kind, path] = process.argv.slice(2)
if (!['collections', 'pgn'].includes(kind) || !path) throw new Error('usage: annotated-labels.mjs collections <file> | pgn <folder>')

const skipped = {}
const skip = (why) => {
  skipped[why] = (skipped[why] ?? 0) + 1
}
const seen = new Set()
const games = []

function add({ name, san, white, black, result, date, marks, otb }) {
  const chess = new Chess()
  try {
    for (const m of san) chess.move(m)
  } catch {
    return skip('moves do not replay')
  }
  const moves = chess.history()
  if (moves.length < 20) return skip('short')
  if (!(white > 0 && black > 0)) return skip('unrated')
  if (![white, black].some((r) => r >= 1200 && r <= 2300)) return skip('ratings')
  if (date && date < SINCE) return skip('old')
  const labels = {}
  for (const [ply, type] of marks) {
    const label = NAMES[type.toLowerCase()]
    if (label) labels[ply] = label
    else skip(`mark ${type}`)
  }
  if (Object.keys(labels).length < 3 || new Set(Object.values(labels)).size < 2) return skip('few marks')
  const key = moves.join(' ')
  if (seen.has(key)) return skip('duplicate')
  seen.add(key)
  const text = moves.map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${m}` : m)).join(' ')
  const res = result === '½-½' ? '1/2-1/2' : result
  const mean = (white + black) / 2
  const band = mean < 1200 ? 'under-1200' : mean < 1600 ? '1200' : mean < 2000 ? '1600' : '2000'
  games.push({
    name,
    pgn: `[Event "?"]\n[Date "${date ?? '?'}"]\n[White "?"]\n[Black "?"]\n[Result "${res}"]\n[WhiteElo "${white}"]\n[BlackElo "${black}"]\n\n${text} ${res}\n`,
    labels,
    complete: false,
    covers: COVERS,
    source: otb ? 'club-otb' : `club-${band}`,
  })
}

if (kind === 'collections') {
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line.trim()) continue
    const [collection, id, ratings, result, event, san, marks] = line.split('|')
    const [white, black] = ratings.split('-').map(Number)
    add({
      name: `https://www.chess.com/analysis/collection/${collection}/${id}`,
      san: san.split(' '),
      white,
      black,
      result,
      date: /\d{4}\.\d\d\.\d\d/.exec(event)?.[0],
      marks: [...marks.matchAll(/(\d+)([A-Za-z_]+)/g)].map((m) => [Number(m[1]), m[2]]),
      otb: !/Chess\.com/i.test(event),
    })
  }
} else {
  for (const file of readdirSync(path)) {
    if (!statSync(join(path, file)).isFile()) continue
    for (const pgn of readFileSync(join(path, file), 'utf8').split(/(?=\[Event ")/)) {
      if (!pgn.includes('c_effect')) continue
      const header = (n) => new RegExp(`\\[${n} "([^"]*)"\\]`).exec(pgn)?.[1]
      if (header('SetUp') === '1' || header('FEN')) {
        skip('set-up position')
        continue
      }
      const chess = new Chess()
      try {
        // A PGN inside a source file has code after its result.
        chess.loadPgn(pgn.replace(/(\s(?:1-0|0-1|1\/2-1\/2))\s*["'`][^]*$/, '$1'))
      } catch {
        skip('unreadable')
        continue
      }
      const plyOf = new Map(chess.history({ verbose: true }).map((m, i) => [m.after, i + 1]))
      const marks = chess.getComments().flatMap(({ fen, comment }) =>
        [...(comment ?? '').matchAll(/c_effect\s+([^\]]*)/g)].flatMap((c) =>
          [...c[1].matchAll(/type;(\w+)/g)]
            .filter((m) => plyOf.has(fen) && NAMES[m[1].toLowerCase()])
            .map((m) => [plyOf.get(fen), m[1]]),
        ),
      )
      add({
        name: header('Link') ?? file,
        san: chess.history(),
        white: Number(header('WhiteElo')),
        black: Number(header('BlackElo')),
        result: header('Result') ?? '*',
        date: header('Date')?.replace(/\?/g, '0'),
        marks,
        otb: header('Site') !== 'Chess.com',
      })
    }
  }
}

mkdirSync(OUT, { recursive: true })
writeFileSync(join(OUT, `annotated-${kind}.json`), JSON.stringify(games))
const tally = {}
const sets = {}
for (const g of games) {
  sets[g.source] = (sets[g.source] ?? 0) + 1
  for (const l of Object.values(g.labels)) tally[l] = (tally[l] ?? 0) + 1
}
console.log(`${games.length} games written`, sets, tally, '\nskipped', skipped)
