import { useSyncExternalStore } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

/** Pages that open on a short list below desktop, each entry a screen of its own, kept in the address. */
const SECTIONS: Record<string, { param: string; ids: readonly string[] }> = {
  '/stats': { param: 'tab', ids: ['openings', 'mistakes', 'habits', 'week', 'work'] },
  '/settings': { param: 'section', ids: ['accounts', 'review', 'look', 'reminders', 'data', 'advanced'] },
}

/** The section an address opens, if it names one its page has. */
export function sectionIn(pathname: string, search: string, hash = ''): string | null {
  const page = SECTIONS[pathname]
  if (!page) return null
  const id = new URLSearchParams(search).get(page.param) ?? hash.slice(1)
  return page.ids.includes(id) ? id : null
}

export const sectionLink = (pathname: string, id: string) => `${pathname}?${SECTIONS[pathname].param}=${id}`

const query = () => window.matchMedia('(min-width: 1024px)')

/** Whether there's room for the desktop layout (Tailwind's `lg`). */
export function useDesktop() {
  return useSyncExternalStore(
    (changed) => {
      const q = query()
      q.addEventListener('change', changed)
      return () => q.removeEventListener('change', changed)
    },
    () => query().matches,
  )
}

/** Below desktop: the open section, or null on the list. Always null on desktop, which shows them together. */
export function useSection() {
  const { pathname, search, hash } = useLocation()
  const desktop = useDesktop()
  return desktop ? null : sectionIn(pathname, search, hash)
}

/** Back to the list: undoes the tap that opened the section, or replaces it if something else linked straight to it. */
export function useSectionBack() {
  const { pathname, state } = useLocation()
  const navigate = useNavigate()
  return () => ((state as { listed?: boolean } | null)?.listed ? navigate(-1) : navigate(pathname, { replace: true }))
}
