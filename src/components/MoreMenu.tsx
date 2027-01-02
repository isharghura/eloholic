import { Ellipsis, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'

export interface MenuItem {
  label: string
  icon: LucideIcon
  onClick: () => void
  /** Only below desktop, where there are no tabs for it. */
  phoneOnly?: boolean
}

export const MENU_SHEET = 'absolute right-0 top-full z-50 mt-1 rounded-lg bg-white shadow-lg ring-1 ring-black/10 dark:bg-[#2a2c30] dark:ring-white/10'

/** A ⋯ button with the less used actions, in groups. `status` takes the button's place for a moment ("Link copied"). */
export function MoreMenu(props: { groups: MenuItem[][]; status?: ReactNode; onOpen?: () => void; onDismiss?: () => void; children?: ReactNode }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const shown = open || !!props.children
  const onDismiss = useRef(props.onDismiss)
  useEffect(() => {
    onDismiss.current = props.onDismiss
  })
  useEffect(() => {
    if (!shown) return
    const dismiss = () => {
      setOpen(false)
      onDismiss.current?.()
    }
    const onPointer = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) dismiss()
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && dismiss()
    window.addEventListener('pointerdown', onPointer)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onPointer)
      window.removeEventListener('keydown', onKey)
    }
  }, [shown])
  return (
    <div ref={box} className="relative">
      <button
        className="flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-md px-2 text-sm font-medium text-muted hover:text-stone-900 dark:hover:text-stone-100"
        aria-label={props.status ? undefined : 'More'}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-live="polite"
        onClick={() => {
          props.onOpen?.()
          setOpen((o) => !o)
        }}
      >
        {props.status ?? <Ellipsis className="h-5 w-5" aria-hidden />}
      </button>
      {open && (
        // A phone held sideways can be shorter than the menu: then it scrolls by itself, and not the page with the board.
        <div role="menu" className={`${MENU_SHEET} w-64 overflow-x-hidden overflow-y-auto overscroll-contain py-1 max-lg:max-h-[calc(100dvh-var(--bar)-0.75rem)]`}>
          {props.groups
            .filter((g) => g.length > 0)
            .map((group, i) => (
              <div key={i} className={i > 0 ? 'mt-1 border-t border-black/10 pt-1 dark:border-white/10' : ''}>
                {group.map((item) => (
                  <button
                    key={item.label}
                    role="menuitem"
                    className={`flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-black/5 dark:hover:bg-white/5 ${item.phoneOnly ? 'lg:hidden' : ''}`}
                    onClick={() => {
                      setOpen(false)
                      item.onClick()
                    }}
                  >
                    <item.icon className="h-4 w-4 shrink-0 text-muted" aria-hidden />
                    <span className="truncate">{item.label}</span>
                  </button>
                ))}
              </div>
            ))}
        </div>
      )}
      {props.children}
    </div>
  )
}
