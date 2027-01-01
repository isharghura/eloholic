/** What scrolls the page: the content between the bars on phones, the window on desktop. */
export function scroller(content: HTMLElement | null = document.getElementById('content')): Element {
  const own = content && getComputedStyle(content).overflowY === 'auto'
  return own ? content : (document.scrollingElement ?? document.documentElement)
}

/**
 * Bring `el` into view inside its nearest scrolling ancestor only.
 * `scrollIntoView` also scrolls the page, which on a phone yanks the board off screen
 * every time the move list follows the current move.
 */
export function scrollWithin(el: HTMLElement | null, block: 'nearest' | 'end' = 'nearest') {
  // A hidden list (a phone showing the board) has no place on the screen: it reads as 0, and the board would get scrolled instead.
  if (!el?.getClientRects().length) return
  let box = el.parentElement
  while (box && box !== document.body && box.id !== 'content') {
    const { overflowY } = getComputedStyle(box)
    if ((overflowY === 'auto' || overflowY === 'scroll') && box.scrollHeight > box.clientHeight) break
    box = box.parentElement
  }
  if (!box || box === document.body || box.id === 'content') return
  const e = el.getBoundingClientRect()
  const b = box.getBoundingClientRect()
  if (block === 'end') box.scrollTop += e.bottom - b.bottom
  else if (e.top < b.top) box.scrollTop -= b.top - e.top
  else if (e.bottom > b.bottom) box.scrollTop += e.bottom - b.bottom
}
