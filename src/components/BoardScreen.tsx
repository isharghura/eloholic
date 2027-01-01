import type { ReactNode, Ref } from 'react'

/**
 * A board with a panel, for the Puzzles page, the puzzles themselves and their analysis: exactly one
 * window tall, so nothing scrolls, and the board keeps its place and size from one to the next. On
 * phones the board is on top with the rest under it; on a wide screen the rest goes in a panel beside it.
 * The analysis board, bot games and reviews use it too, but only on a phone held sideways (`useSideways`).
 */
export function BoardScreen(props: {
  /** Only shown on desktop: phones have a bar at the top. */
  header?: ReactNode
  board: ReactNode
  frame?: 'win' | 'loss'
  children: ReactNode
  actions?: ReactNode
  /** The part of the panel that scrolls. */
  panelRef?: Ref<HTMLDivElement>
}) {
  return (
    // The wider left side has room for the analysis's eval bar, so the board doesn't have to make any.
    <div className="mx-auto flex h-full max-w-[1220px] flex-col gap-2 wide:flex-row wide:justify-center wide:gap-5 wide:p-4 wide:pl-9">
      {/* 17.125rem: what the Puzzles page needs under the board on a phone. The others need less, but would show a bigger board. */}
      <div className="mx-auto w-full max-w-[calc(100dvh-17.125rem)] shrink-0 px-1 wide:mx-0 wide:w-[min(calc(100dvh-var(--bar)-2rem),calc(100%-21rem))] wide:max-w-none wide:px-0">
        {/* Filled too: the board rounds down to whole squares, which would leave a gap inside the frame. */}
        <div className="transition-shadow" style={props.frame && { boxShadow: `0 0 0 4px var(--${props.frame})`, background: `var(--${props.frame})` }}>
          {props.board}
        </div>
      </div>
      {/* min-w-0: a long engine line is cut off, rather than widening the panel and pushing the board aside. */}
      <div className="wide:card flex min-h-0 min-w-0 flex-1 flex-col gap-3 px-3 pb-[calc(0.5rem+env(safe-area-inset-bottom))] wide:max-w-sm wide:p-4">
        {props.header && <div className="hidden lg:block">{props.header}</div>}
        <div ref={props.panelRef} className="no-scrollbar min-h-0 flex-1 space-y-2 overflow-y-auto pt-1 wide:space-y-3 wide:pt-0">{props.children}</div>
        {props.actions && <div className="flex shrink-0 gap-2 [&>*]:min-h-12 [&>button]:px-2 [&>*]:whitespace-nowrap [&>*]:text-base">{props.actions}</div>}
      </div>
    </div>
  )
}
