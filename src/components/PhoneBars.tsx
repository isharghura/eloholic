import { ArrowLeft, X } from 'lucide-react'
import type { ReactNode } from 'react'

/** Below desktop: the top bar of a screen of its own (a review, a puzzle, the analysis board, a bot game). */
export function PhoneTopBar(props: {
  title: ReactNode
  /** A second, quieter line. */
  note?: ReactNode
  onBack: () => void
  /** Closes something on this screen rather than leaving it. */
  close?: boolean
  backLabel?: string
  /** On the right, usually the ⋯ menu. */
  children?: ReactNode
}) {
  const label = props.backLabel ?? 'Back'
  const Icon = props.close ? X : ArrowLeft
  return (
    <div className="sticky top-0 z-30 shrink-0 border-b border-black/5 bg-bar pt-[env(safe-area-inset-top)] lg:hidden dark:border-white/5">
      <div className="mx-auto flex h-12 max-w-3xl items-center gap-1 px-1.5">
        <button className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md" onClick={props.onBack} aria-label={label} title={label}>
          <Icon className="h-5 w-5" aria-hidden />
        </button>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-sm font-semibold">{props.title}</div>
          {props.note && <div className="truncate text-xs text-muted">{props.note}</div>}
        </div>
        {props.children}
      </div>
    </div>
  )
}

/** Below desktop: the row of buttons at the bottom of such a screen, within thumb reach. */
export function PhoneFooter({ children }: { children: ReactNode }) {
  return (
    <div className="shrink-0 border-t border-black/5 bg-bar px-2 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] lg:hidden dark:border-white/5">
      <div className="mx-auto flex min-h-11 max-w-3xl items-center gap-2">{children}</div>
    </div>
  )
}
