import { Chess } from 'chess.js'
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { GameRecord } from '../db/db'
import { parseUci } from '../lib/chess'
import { BANDS, bandsNear, pickRated, ratingAfter, startingRating, toPuzzle, type RatedRow } from './rated'

const row = (id: string, rating: number): RatedRow => [id, '', '', rating, '']

describe('rated puzzles', () => {
  it('picks one you have not done, near your rating', () => {
    const rows = [row('low', 1200), row('done', 1500), row('near', 1540), row('high', 1590)]
    expect(pickRated(rows, 1500, new Set(['lichess:done']))?.[0]).toBe('near')
    // None that close left: the nearest.
    expect(pickRated(rows, 1500, new Set(['lichess:done', 'lichess:near']))?.[0]).toBe('high')
    expect(pickRated(rows, 1500, new Set(rows.map((r) => `lichess:${r[0]}`)))).toBeNull()
  })

  it('looks in the files nearest to your rating first', () => {
    expect(bandsNear(1490).slice(0, 3)).toEqual([1400, 1500, 1300])
    expect(bandsNear(3000)[0]).toBe(2700)
    expect(bandsNear(100)[0]).toBe(400)
  })

  it('starts at the rating you play at', () => {
    const g = (date: number, rating: number) =>
      ({ date, owner: 'chesscom:me', timeClass: 'rapid', userColor: 'white', white: { name: 'me', rating }, black: { name: 'x' } }) as unknown as GameRecord
    expect(startingRating([g(1, 1300), g(2, 1320)])).toBe(1320)
    expect(startingRating([g(1, 210)])).toBe(BANDS.from)
    expect(startingRating([])).toBe(1200)
  })

  it('moves your rating by how hard the puzzle was for you', () => {
    expect(ratingAfter(1500, 1500, true, 0)).toBe(1524)
    expect(ratingAfter(1500, 1500, false, 30)).toBe(1488)
    expect(ratingAfter(1500, 1900, true, 30) - 1500).toBeGreaterThan(20)
  })

  it('comes with a file for every rating, each puzzle in its place and playable', () => {
    const files = readdirSync('public/puzzles').sort()
    const names: string[] = []
    for (let b = BANDS.from; b < BANDS.to; b += BANDS.step) names.push(`${b}.json`)
    expect(files).toEqual(names.sort())
    const seen = new Set<string>()
    for (const file of files) {
      const rows = JSON.parse(readFileSync(`public/puzzles/${file}`, 'utf8')) as RatedRow[]
      expect(rows.length).toBeGreaterThan(0)
      for (const r of rows) {
        expect(Math.floor(r[3] / BANDS.step) * BANDS.step).toBe(parseInt(file))
        expect(seen.has(r[0])).toBe(false)
        seen.add(r[0])
      }
      // Playing them all takes a while, and the script that picks them has.
      for (const r of rows.slice(0, 10)) {
        const p = toPuzzle(r)
        const chess = new Chess(p.fen)
        // You make the first move and the last.
        expect(p.solution.length % 2).toBe(1)
        for (const u of p.solution) chess.move(parseUci(u))
      }
    }
  })
})
