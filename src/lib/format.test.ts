import { describe, expect, it } from 'vitest'
import { niceTicks } from './format'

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
