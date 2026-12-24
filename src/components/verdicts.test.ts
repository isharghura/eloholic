import { describe, expect, it } from 'vitest'
import type { MoveClass } from '../analysis/types'
import { noteUnderHeadline } from './verdicts'

describe('the note under the headline', () => {
  const note = (san: string, cls: MoveClass, coach: string) => noteUnderHeadline({ san, cls, coach })

  it("doesn't name the move or its label again", () => {
    expect(note('Bxf6', 'mistake', 'Bxf6 allows Bxf6, which threatens the queen on d4.')).toBe('Allows Bxf6, which threatens the queen on d4.')
    expect(note('Bc4', 'inaccuracy', 'Bc4 is an inaccuracy. Best was d4.')).toBe('Best was d4.')
    expect(note('Qxb6', 'great', 'Qxb6! The only good move here.')).toBe('The only good move here.')
    expect(note('Qh7+', 'best', 'Qh7+ is best: mate in 3.')).toBe('Mate in 3.')
    expect(note('Rxh2+', 'brilliant', 'Rxh2+ gives up the rook on h2. If Kxh2, Rh8+ forces mate in 4.')).toBe('Gives up the rook on h2. If Kxh2, Rh8+ forces mate in 4.')
  })

  it('is empty when there is nothing to add', () => {
    expect(note('Nf3', 'best', 'Nf3 is the best move.')).toBe('')
    expect(note('Nf3', 'book', 'Nf3 is a book move.')).toBe('')
    expect(note('Qd7', 'brilliant', 'Qd7 is a brilliant sacrifice.')).toBe('')
  })

  it('leaves other sentences alone', () => {
    expect(note('h3', 'mistake', 'White goes from better to about equal. Best was O-O.')).toBe('White goes from better to about equal. Best was O-O.')
    expect(note('Kh1', 'forced', 'Kh1 was the only legal move.')).toBe('Kh1 was the only legal move.')
    expect(note('Bc4', 'good', 'Bc4 is good, but there was mate in 2.')).toBe('Bc4 is good, but there was mate in 2.')
  })
})
