import { Chessground } from '@lichess-org/chessground'
import type { Api } from '@lichess-org/chessground/api'
import type { Config } from '@lichess-org/chessground/config'
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import { useEffect, useRef, useState } from 'react'
import { useReducedMotion } from '../../lib/motion'
import { useSettings } from '../../settings'
import { setBoard } from './selection'
import { outOfStep, type Size } from './size'

export type Promotion = 'q' | 'r' | 'b' | 'n'

export interface BoardProps {
  fen: string
  orientation: 'white' | 'black'
  lastMove?: [string, string]
  check?: boolean
  /** Legal moves when the user may move, keyed by origin square. */
  dests?: Map<string, string[]>
  turnColor?: 'white' | 'black'
  onMove?: (from: string, to: string, promotion?: Promotion) => void
  shapes?: DrawShape[]
  /** Extra CSS classes per square (e.g. classification tint on the last move). */
  highlights?: Map<string, string>
  /** Only to look at. A swipe over it then scrolls the page, which a board otherwise keeps to itself. */
  viewOnly?: boolean
}

const BRUSHES = {
  best: { key: 'best', color: '#4a9fd8', opacity: 0.8, lineWidth: 12 },
  alt: { key: 'alt', color: '#4a9fd8', opacity: 0.45, lineWidth: 9 },
  good: { key: 'good', color: '#76a03a', opacity: 0.8, lineWidth: 12 },
  human: { key: 'human', color: '#9b6fd6', opacity: 0.85, lineWidth: 11 },
  /** What the move just played threatens or looks at. */
  point: { key: 'point', color: '#f58a07', opacity: 1, lineWidth: 12 },
  /** The reply that punishes a bad move. */
  reply: { key: 'reply', color: '#d64541', opacity: 0.9, lineWidth: 11 },
}

export function Board(props: BoardProps) {
  const el = useRef<HTMLDivElement>(null)
  const api = useRef<Api | null>(null)
  const onMove = useRef(props.onMove)
  onMove.current = props.onMove
  /** What the board was last set to, and whether a drag has moved it on since. */
  const last = useRef<{ deps: unknown[] } | null>(null)
  const dirty = useRef(false)
  const coordinates = useSettings((s) => s.coordinates)
  const chosenMs = useSettings((s) => s.animationMs)
  const animationMs = useReducedMotion() ? 0 : chosenMs
  const [promo, setPromo] = useState<{ from: string; to: string; color: 'white' | 'black' } | null>(null)
  /** chessground last measured the board while it was hidden, so the size it holds is 0. */
  const hidden = useRef(false)
  /** The board's box as the browser last reported it. */
  const box = useRef<Size | null>(null)
  /** A box at which a rebuild didn't help, so it isn't tried again and again. */
  const stuck = useRef<string | null>(null)
  const check = useRef(0)

  /*
   * chessground places the pieces in pixels, from a board size it measured earlier and keeps. Measured
   * while hidden (a phone's summary page hides the board) that size is 0 wide, and it is only measured
   * again when the browser reports a new one. Left to that, a review on an iPhone came back with a
   * full-size board and every piece on the a-file. So compare the size it holds with the board's box,
   * and rebuild the board when they differ.
   */
  const resync = (around: Size | null) => {
    const a = api.current
    if (!a || !around) return
    const off = outOfStep(a.state.dom.bounds(), around, window.devicePixelRatio)
    if (off === null) return
    hidden.current = false
    const at = `${around.width}x${around.height}`
    if (!off || stuck.current === at) return
    a.redrawAll()
    stuck.current = outOfStep(a.state.dom.bounds(), around, window.devicePixelRatio) ? at : null
  }
  /** Next frame: outside the browser's size report, and after chessground has drawn. */
  const checkSoon = () => {
    cancelAnimationFrame(check.current)
    check.current = requestAnimationFrame(() => resync(box.current))
  }

  const config = (): Config => ({
    fen: props.fen,
    viewOnly: props.viewOnly ?? false,
    orientation: props.orientation,
    lastMove: props.lastMove as Key[] | undefined,
    check: props.check,
    turnColor: props.turnColor,
    coordinates,
    ranksPosition: 'left',
    animation: { enabled: animationMs > 0, duration: animationMs },
    highlight: { lastMove: true, check: true, custom: props.highlights as Map<Key, string> | undefined },
    movable: {
      free: false,
      color: props.dests ? props.turnColor : undefined,
      dests: props.dests as Map<Key, Key[]> | undefined,
      showDests: true,
    },
    premovable: { enabled: false },
    drawable: { enabled: true, autoShapes: props.shapes ?? [] },
  })

  useEffect(() => {
    if (!el.current) return
    api.current = Chessground(el.current, {
      ...config(),
      drawable: { enabled: true, brushes: { ...BRUSHES } as never, autoShapes: props.shapes ?? [] },
      movable: {
        ...config().movable,
        events: {
          after: (from, to) => {
            dirty.current = true
            const piece = api.current?.state.pieces.get(to)
            const lastRank = to[1] === '8' || to[1] === '1'
            if (piece?.role === 'pawn' && lastRank) setPromo({ from, to, color: piece.color })
            else onMove.current?.(from, to)
          },
        },
      },
    })
    last.current = null
    // chessground has just measured the board, so this reads the size it kept.
    const kept = api.current.state.dom.bounds()
    hidden.current = !kept.width || !kept.height
    box.current = null
    stuck.current = null
    const sizes =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(([entry]) => {
            const { width, height } = entry.contentRect
            box.current = { width, height }
            stuck.current = null
            if (!width || !height) hidden.current = true
            else checkSoon()
          })
    sizes?.observe(el.current)
    return () => {
      sizes?.disconnect()
      cancelAnimationFrame(check.current)
      api.current?.destroy()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coordinates])

  // The page re-renders far more often than the board changes (engine updates,
  // panel state), and each set() makes chessground redraw. Only pass a config on
  // when something in it changed, or when a drag left the board out of step with it.
  const shapesKey = JSON.stringify(props.shapes ?? [])
  const highlightsKey = props.highlights ? [...props.highlights].join(';') : ''
  useEffect(() => {
    // Back on the page after being hidden: put the board right before the browser paints it.
    // Asking whether it is shown is cheap; measuring it lays the page out, so only then.
    if (hidden.current && el.current && (el.current.checkVisibility?.() ?? true)) resync(el.current.getBoundingClientRect())
    const deps = [props.fen, props.orientation, props.lastMove?.join(), props.check, props.turnColor, props.dests, shapesKey, highlightsKey, animationMs]
    if (!dirty.current && last.current && deps.every((d, i) => Object.is(d, last.current!.deps[i]))) return
    const moved = last.current?.deps[0] !== props.fen
    last.current = { deps }
    dirty.current = false
    if (api.current) setBoard(api.current, config(), moved)
    checkSoon()
  })

  const choose = (p: Promotion | null) => {
    if (promo && p) onMove.current?.(promo.from, promo.to, p)
    else api.current?.set(config()) // cancelled: snap back
    setPromo(null)
  }

  return (
    <div className="board-shell select-none">
      <div ref={el} className="cg-wrap" />
      {promo && <PromotionPicker color={promo.color} file={promo.to} orientation={props.orientation} onPick={choose} />}
    </div>
  )
}

function PromotionPicker(props: {
  color: 'white' | 'black'
  file: string
  orientation: 'white' | 'black'
  onPick: (p: Promotion | null) => void
}) {
  const fileIdx = props.file.charCodeAt(0) - 97
  const col = props.orientation === 'white' ? fileIdx : 7 - fileIdx
  const top = props.color === props.orientation
  const c = props.color === 'white' ? 'w' : 'b'
  const pieceSet = useSettings((s) => s.pieceSet)
  return (
    <div className="promotion-choice" onClick={() => props.onPick(null)}>
      <div
        className="absolute flex w-[12.5%] flex-col bg-white shadow-xl dark:bg-stone-200"
        style={{ left: `${col * 12.5}%`, ...(top ? { top: 0 } : { bottom: 0, flexDirection: 'column-reverse' }) }}
      >
        {(['q', 'n', 'r', 'b'] as Promotion[]).map((p) => (
          <button
            key={p}
            className="aspect-square w-full hover:bg-accent/40"
            onClick={(e) => {
              e.stopPropagation()
              props.onPick(p)
            }}
          >
            <img src={`/pieces/${pieceSet}/${c}${p.toUpperCase()}.svg`} alt={p} className="h-full w-full" />
          </button>
        ))}
      </div>
    </div>
  )
}
