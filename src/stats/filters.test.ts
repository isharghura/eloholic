import { describe, expect, it } from 'vitest'
import { openingRange, rangeStart } from './filters'

describe('the range Stats opens on', () => {
  const today = 20_000
  const daysAgo = (n: number) => (today - n) * 86400_000

  it('is the last 30 days when you have played in them', () => {
    expect(openingRange(daysAgo(0), today)).toBe('30')
    expect(openingRange(daysAgo(29), today)).toBe('30')
  })

  it('is the shortest range with a game in it when you have not', () => {
    expect(openingRange(daysAgo(30), today)).toBe('90')
    expect(openingRange(daysAgo(200), today)).toBe('365')
    expect(openingRange(daysAgo(900), today)).toBe('all')
  })

  it('is 30 days with no games at all', () => {
    expect(openingRange(undefined, today)).toBe('30')
  })

  it('starts all time at the beginning', () => {
    expect(rangeStart('all', today)).toBe(0)
  })
})
