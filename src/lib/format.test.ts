import { describe, expect, it } from 'vitest'
import { formatTimeControl, formatTinyDate, niceTicks } from './format'

describe('niceTicks', () => {
  it('gives round ticks that cover the range, at most five', () => {
    expect(niceTicks(1418, 1515)).toEqual([1400, 1450, 1500, 1550])
    expect(niceTicks(80.2, 88.9)).toEqual([80, 85, 90])
    for (const [min, max] of [[100, 2900], [1500, 1500], [61, 99], [812, 1377]]) {
      const ticks = niceTicks(min, max)
      expect(ticks.length).toBeLessThanOrEqual(5)
      expect(ticks[0]).toBeLessThanOrEqual(min)
      expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(max)
    }
  })
})

describe('formatTimeControl', () => {
  it.each([
    ['600', '10 min'],
    ['600+0', '10 min'],
    ['30', '30 sec'],
    ['90', '1.5 min'],
    ['180+2', '3 | 2'],
    ['20+1', '20s | 1'],
    ['0+1', '0 | 1'],
    ['1/86400', '1 day'],
    ['1/259200', '3 days'],
  ])('%s is %s', (tc, words) => expect(formatTimeControl(tc)).toBe(words))
  it.each(['?', '-', '', '40/7200:3600', undefined])('says nothing for %s', (tc) => expect(formatTimeControl(tc)).toBeUndefined())
})

describe('formatTinyDate', () => {
  it('leaves this year out and shortens older ones', () => {
    const now = new Date(2026, 11, 24).getTime()
    expect(formatTinyDate(new Date(2026, 11, 21).getTime(), now)).not.toMatch(/26/)
    expect(formatTinyDate(new Date(2025, 11, 21).getTime(), now)).toMatch(/25/)
  })
})
