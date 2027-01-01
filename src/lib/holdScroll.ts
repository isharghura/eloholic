import { useEffect, useLayoutEffect, type RefObject } from 'react'

/** How tall an element must stay for the box around it to keep its scroll position; null when it isn't scrolled. */
export function heldHeight(height: number, box: { scrollTop: number; scrollHeight: number; clientHeight: number }): number | null {
  if (box.scrollTop <= 0 || height <= 0) return null
  // A bounce past the end (iOS) isn't part of the page.
  const below = Math.max(0, box.scrollHeight - box.clientHeight - box.scrollTop)
  return Math.max(0, height - below)
}

/**
 * Keeps the board still on a screen that has been scrolled. On a small phone a long comment runs past
 * the screen; once you've scrolled down to read it, a shorter one for the next move would leave the page
 * too short for where it is, and the browser would pull it back, board and all. So `ref`, the board and
 * what's under it, never gets shorter than the scroll position needs. Scrolling back up lets go of it,
 * and so does a change of `screen`, for a page that shows something else in the same place.
 * Chrome also scrolls by itself to keep the text on screen in place when something above it changes
 * height (scroll anchoring). Here that text is under the board, so it's the board that would move.
 */
export function useHoldScroll(ref: RefObject<HTMLElement | null>, screen: unknown) {
  useLayoutEffect(() => {
    if (ref.current) ref.current.style.minHeight = ''
  }, [ref, screen])
  useEffect(() => {
    ref.current?.style.setProperty('overflow-anchor', 'none')
    // Which box scrolls depends on the page and the window's width, so listen for all of them.
    const onScroll = (e: Event) => {
      const el = ref.current
      const box = e.target === document ? document.scrollingElement : e.target
      if (!el || !(box instanceof Element) || !box.contains(el)) return
      const held = heldHeight(el.offsetHeight, box)
      el.style.minHeight = held === null ? '' : `${held}px`
    }
    document.addEventListener('scroll', onScroll, { capture: true, passive: true })
    return () => document.removeEventListener('scroll', onScroll, { capture: true })
  }, [ref])
}
