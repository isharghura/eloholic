import { describe, expect, it } from 'vitest'
import { heldHeight } from './holdScroll'

describe('heldHeight', () => {
  it('holds nothing at the top of the page', () => {
    expect(heldHeight(500, { scrollTop: 0, scrollHeight: 600, clientHeight: 550 })).toBeNull()
  })

  it('holds the whole height when scrolled to the end', () => {
    expect(heldHeight(500, { scrollTop: 50, scrollHeight: 600, clientHeight: 550 })).toBe(500)
  })

  it('leaves out what is still below the screen', () => {
    expect(heldHeight(500, { scrollTop: 20, scrollHeight: 600, clientHeight: 550 })).toBe(470)
  })

  it('does not grow the page when it bounces past its end', () => {
    expect(heldHeight(500, { scrollTop: 90, scrollHeight: 600, clientHeight: 550 })).toBe(500)
  })

  it('holds nothing while the board is hidden', () => {
    expect(heldHeight(0, { scrollTop: 40, scrollHeight: 900, clientHeight: 550 })).toBeNull()
  })
})
