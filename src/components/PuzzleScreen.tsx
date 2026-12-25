import type { ReactNode } from 'react'

/**
 * A board with a panel, for the Puzzles page and the puzzles themselves: exactly one window tall, so
 * nothing scrolls, and the board stays put from one to the other. On phones the board is on top with
 * the rest under it; on a wide screen the rest goes in a panel beside it.
 */
export function PuzzleScreen(props: {
  header: ReactNode
  board: ReactNode
  frame?: 'win' | 'loss'
  children: ReactNode
  actions?: ReactNode
  /** On a phone, the height to leave for everything that isn't the board. */
  below?: string
  /** The app's tab bar is showing, so a phone on its side has less height for the board. */
  tabBar?: boolean
}) {
  return (
    <div className="mx-auto flex h-full max-w-[1200px] flex-col gap-2 wide:flex-row wide:justify-center wide:gap-5 wide:p-4">
      <div
        className={`mx-auto w-full max-w-[calc(100dvh-var(--below))] shrink-0 px-1 wide:mx-0 wide:px-0 wide:w-[min(calc(100dvh-var(--bar)-2rem),calc(100%-21rem))] wide:max-w-none ${
          props.tabBar ? 'max-lg:wide:w-[min(calc(100dvh-var(--bar)-6rem-env(safe-area-inset-bottom)),calc(100%-21rem))]' : ''
        }`}
        style={{ '--below': props.below ?? '15rem' } as React.CSSProperties}
      >
        {/* Filled too: the board rounds down to whole squares, which would leave a gap inside the frame. */}
        <div className="transition-shadow" style={props.frame && { boxShadow: `0 0 0 4px var(--${props.frame})`, background: `var(--${props.frame})` }}>
          {props.board}
        </div>
      </div>
      {/* min-w-0: a long engine line is cut off, rather than widening the panel and pushing the board aside. */}
      <div className="wide:card flex min-h-0 min-w-0 flex-1 flex-col gap-3 px-3 pb-[calc(0.5rem+env(safe-area-inset-bottom))] wide:max-w-sm wide:p-4">
        <div className="hidden lg:block">{props.header}</div>
        <div className="no-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto pt-1 wide:pt-0">{props.children}</div>
        {props.actions && <div className="flex shrink-0 gap-2 [&>*]:min-h-12 [&>button]:px-2 [&>*]:whitespace-nowrap [&>*]:text-base">{props.actions}</div>}
      </div>
    </div>
  )
}
