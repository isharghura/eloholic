import { useSyncExternalStore } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

/** Pages that open on a short list below desktop, each entry a screen of its own, kept in the address. */
const SECTIONS: Record<string, { param: string; ids: readonly string[] }> = {
  '/stats': { param: 'tab', ids: ['losses', 'openings', 'mistakes', 'habits', 'week'] },
  '/puzzles': { param: 'view', ids: ['past', 'openings'] },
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

const media = (query: string) => {
  const subscribe = (changed: () => void) => {
    const q = window.matchMedia(query)
    q.addEventListener('change', changed)
    return () => q.removeEventListener('change', changed)
  }
  return () => useSyncExternalStore(subscribe, () => window.matchMedia(query).matches)
}

/** Whether there's room for the desktop layout (Tailwind's `lg`). */
export const useDesktop = media('(min-width: 1024px)')

/** The same windows as the `wide` variant in index.css, desktop aside. */
const useLandscape = media('(orientation: landscape) and (min-width: 40rem), (orientation: landscape) and (min-width: 30rem) and (max-height: 24rem)')

/** Below desktop, a phone held sideways: too short for anything under the board, so it goes beside it. */
export function useSideways() {
  const desktop = useDesktop()
  return useLandscape() && !desktop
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

/** Something opened from the Openings section: one opening, the whole list, the repeated slips, or the moves you play. */
export interface OpeningsView {
  kind: 'opening' | 'all' | 'slips' | 'moves'
  color: 'white' | 'black'
  /** The opening; without one, `moves` is all of them. */
  name?: string
}

/** Below desktop, a screen opened from the Openings section. In the history rather than the address, so going back closes it. */
export function useOpeningsView() {
  const { state } = useLocation()
  const section = useSection()
  return section === 'openings' ? ((state as { view?: OpeningsView } | null)?.view ?? null) : null
}

export function useOpenOpeningsView() {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  return (view: OpeningsView) => navigate({ pathname, search }, { state: { listed: true, view } })
}
