import { expect, it } from 'vitest'
import { sectionIn, sectionLink } from './section'

it('reads the open section from the address', () => {
  expect(sectionIn('/stats', '?tab=week')).toBe('week')
  expect(sectionIn('/settings', '?section=data')).toBe('data')
  expect(sectionIn('/puzzles', '?view=past')).toBe('past')
  expect(sectionIn('/puzzles', '?train=daily')).toBeNull()
  expect(sectionIn('/settings', '', '#advanced')).toBe('advanced')
})

it('is on the list for anything it does not know', () => {
  expect(sectionIn('/stats', '')).toBeNull()
  expect(sectionIn('/stats', '?tab=overview')).toBeNull()
  expect(sectionIn('/stats', '?section=data')).toBeNull()
  expect(sectionIn('/games', '?tab=week')).toBeNull()
})

it('links to a section it can read back', () => {
  const [path, search] = sectionLink('/settings', 'look').split('?')
  expect(sectionIn(path, `?${search}`)).toBe('look')
})
