import { expect, it } from 'vitest'
import { backTo, notePage } from './backTo'

it('goes back to the last page that is not a review or the analysis board', () => {
  notePage('/games')
  for (const p of ['/review/x', '/analysis', '/analysis?moves=e2e4', '/s', '/open/lichess/abc', '/play?fen=x&back=/review/x']) notePage(p)
  expect(backTo()).toBe('/games')
  notePage('/stats?tab=mistakes')
  expect(backTo()).toBe('/stats?tab=mistakes')
  notePage('/play')
  expect(backTo()).toBe('/play')
  notePage('/settings')
  expect(backTo()).toBe('/settings')
})
