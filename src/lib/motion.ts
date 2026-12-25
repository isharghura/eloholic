import { useSyncExternalStore } from 'react'

const query = () => window.matchMedia('(prefers-reduced-motion: reduce)')

/** How to scroll to something: at once when the system asks for reduced motion. */
export const scrollBehavior = (): ScrollBehavior => (query().matches ? 'auto' : 'smooth')

/** Whether the system asks for reduced motion. Follows a change while the page is open. */
export function useReducedMotion() {
  return useSyncExternalStore(
    (changed) => {
      const q = query()
      q.addEventListener('change', changed)
      return () => q.removeEventListener('change', changed)
    },
    () => query().matches,
  )
}
