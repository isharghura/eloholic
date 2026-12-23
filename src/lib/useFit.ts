import { useLayoutEffect, useState, type RefObject } from 'react'

/** Rows that fitted last time, so coming back doesn't resize the list. */
const last = new Map<string, number>()

/**
 * How many rows of `list` fit on a phone's screen without scrolling, between `min` and `max`.
 * `page` is what's in the scrolling area, the list included; a bar above it and its parent's padding are counted too.
 * It's the element rather than a ref, so that a list that goes and comes back is measured again. On desktop it's always `max`.
 */
export function useFit(name: string, page: HTMLElement | null, list: RefObject<HTMLElement | null>, min: number, max: number) {
  const [rows, setRows] = useState(() => last.get(name) ?? max)
  useLayoutEffect(() => {
    const box = document.getElementById('content')
    if (!page || !box) return
    const fit = () => {
      const l = list.current
      if (!page.isConnected) return
      const row = l?.firstElementChild?.getBoundingClientRect().height
      let n = max
      if (l && row && !window.matchMedia('(min-width: 1024px)').matches) {
        const above = page.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop
        const below = parseFloat(getComputedStyle(page.parentElement!).paddingBottom) || 0
        n = Math.max(min, Math.min(max, Math.floor((box.clientHeight - above - below - (page.offsetHeight - l.offsetHeight)) / row)))
      }
      last.set(name, n)
      setRows(n)
    }
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(page)
    watch.observe(box)
    return () => watch.disconnect()
  }, [name, page, list, min, max])
  return rows
}
