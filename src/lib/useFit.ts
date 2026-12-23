import { useLayoutEffect, useState, type RefObject } from 'react'

/** Rows that fitted last time, so coming back doesn't resize the list. */
const last = new Map<string, number>()

/**
 * How many rows of `list` fit on a phone's screen without scrolling, between `min` and `max`.
 * `page` is everything in the scrolling area, the list included. On desktop it's always `max`.
 */
export function useFit(name: string, page: RefObject<HTMLElement | null>, list: RefObject<HTMLElement | null>, min: number, max: number) {
  const [rows, setRows] = useState(() => last.get(name) ?? max)
  useLayoutEffect(() => {
    const el = page.current
    const box = document.getElementById('content')
    if (!el || !box) return
    const fit = () => {
      const l = list.current
      const row = l?.firstElementChild?.getBoundingClientRect().height
      let n = max
      if (l && row && !window.matchMedia('(min-width: 1024px)').matches)
        n = Math.max(min, Math.min(max, Math.floor((box.clientHeight - (el.offsetHeight - l.offsetHeight)) / row)))
      last.set(name, n)
      setRows(n)
    }
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(el)
    watch.observe(box)
    return () => watch.disconnect()
  }, [name, page, list, min, max])
  return rows
}
