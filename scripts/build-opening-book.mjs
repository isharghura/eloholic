// Builds src/openings/book.json from the lichess chess-openings TSVs (CC0) and the
// positions master games reach (data/openings/master-book.txt, see build-master-book.py).
// Output, by position key (FEN without move counters): `names` maps named lines to
// [eco, name]; `named` lists every position on the way to one; `masters` lists the
// positions common in master games (book moves).
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Chess } from 'chess.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const book = {}
const all = new Set()
let lines = 0
for (const letter of ['a', 'b', 'c', 'd', 'e']) {
  const tsv = readFileSync(join(root, 'data/openings', `${letter}.tsv`), 'utf8')
  for (const row of tsv.split('\n').slice(1)) {
    if (!row.trim()) continue
    const [eco, name, pgn] = row.split('\t')
    const chess = new Chess()
    chess.loadPgn(pgn)
    const replay = new Chess()
    for (const san of chess.history()) {
      replay.move(san)
      all.add(replay.fen().split(' ').slice(0, 4).join(' '))
    }
    const key = chess.fen().split(' ').slice(0, 4).join(' ')
    // Prefer the shortest name for a position reached by several lines.
    if (!book[key] || book[key][1].length > name.length) book[key] = [eco, name]
    lines++
  }
}
const masters = readFileSync(join(root, 'data/openings/master-book.txt'), 'utf8').trim().split('\n')
writeFileSync(join(root, 'src/openings/book.json'), JSON.stringify({ names: book, named: [...all], masters }))
console.log(`opening book: ${lines} lines, ${Object.keys(book).length} named, ${all.size} positions on the way, ${masters.length} from master games`)
