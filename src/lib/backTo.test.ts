import { expect, it } from 'vitest'
import { backTo, notePage } from './backTo'

it('goes back to the last page that is not a review or the analysis board', () => {
  notePage('/games')
  for (const p of ['/review/x', '/analysis', '/analysis?moves=e2e4', '/s', '/open/lichess/abc']) notePage(p)
  expect(backTo()).toBe('/games')
  notePage('/stats?tab=mistakes')
  expect(backTo()).toBe('/stats?tab=mistakes')
  notePage('/settings')
  expect(backTo()).toBe('/settings')
})
