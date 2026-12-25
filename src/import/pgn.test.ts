import { describe, expect, it } from 'vitest'
import { parseClocks, pgnDate, pgnHeaders, sanTokens, timeClassFromControl } from './pgn'

const PGN = `[Event "Live Chess"]
[White "alice"]
[Black "bob"]
[Result "1-0"]
[TimeControl "180+2"]

1. e4 {[%clk 0:03:01.5]} 1... e5 {[%clk 0:03:00]} 2. Nf3 (2. Bc4 Nf6) 2... Nc6 $1 {[%clk 0:02:58]} 3. Bb5 1-0`

describe('pgn helpers', () => {
  it('extracts SAN tokens without comments or variations', () => {
    expect(sanTokens(PGN)).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'])
  })
  it('reads headers', () => {
    expect(pgnHeaders(PGN)).toMatchObject({ White: 'alice', Black: 'bob', Result: '1-0' })
  })
  it('reads clocks', () => {
    expect(parseClocks(PGN)).toEqual([181.5, 180, 178])
  })
  it('derives time class', () => {
    expect(timeClassFromControl('60+0')).toBe('bullet')
    expect(timeClassFromControl('180+2')).toBe('blitz')
    expect(timeClassFromControl('600+0')).toBe('rapid')
    expect(timeClassFromControl('1800+20')).toBe('classical')
    expect(timeClassFromControl('1/86400')).toBe('daily')
    expect(timeClassFromControl('?')).toBe('unknown')
  })
  it('reads a bare date as that calendar day wherever you are', () => {
    const d = new Date(pgnDate({ Date: '1858.11.02' })!)
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([1858, 10, 2])
  })
  it('uses UTCDate and UTCTime together as an exact moment', () => {
    expect(pgnDate({ UTCDate: '2026.12.19', UTCTime: '23:30:05', Date: '2026.12.20' })).toBe(Date.UTC(2026, 11, 19, 23, 30, 5))
  })
  it('returns nothing for unknown dates', () => {
    expect(pgnDate({ Date: '????.??.??' })).toBeUndefined()
    expect(pgnDate({})).toBeUndefined()
  })
})
