import { Chess } from 'chess.js'
import { ArrowUpDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { gameAccuracy } from '../analysis/accuracy'
import { useTreeReview } from '../analysis/lineReview'
import { terminalEval } from '../analysis/reviewGame'
import { addLine, deleteMove, lineThrough, newTree, onMainLine, parentOf, parseTree, pathTo, promote, ROOT, serializeTree, type MoveTree } from '../analysis/moveTree'
import { whiteWin } from '../analysis/winChance'
import type { MoveReview } from '../analysis/types'
import type { PositionEval } from '../engine/types'
import { Board, type Promotion } from '../components/board/Board'
import { CoachCard } from '../components/CoachCard'
import { SHOW_BETTER } from '../components/verdicts'
import { classBadgeSvg } from '../components/classMeta'
import { EngineLines } from '../components/EngineLines'
import { EvalBar } from '../components/EvalBar'
import { EvalGraph } from '../components/EvalGraph'
import { MoveStrip } from '../components/MoveStrip'
import { OpeningName } from '../components/OpeningName'
import { MoveTreeView } from '../components/MoveTreeView'
import { NavButton } from '../components/NavButton'
import { useLiveAnalysis } from '../engine/manager'
import { legalDests, moveToUci, parseUci, START_FEN } from '../lib/chess'
import { formatEval, pct } from '../lib/format'
import { useSwipe } from '../lib/swipe'
import { useSettings } from '../settings'
import { playSound, soundForSan } from '../theme/sound'
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'

function validFen(fen: string): boolean {
  try {
    new Chess(fen)
    return true
  } catch {
    return false
  }
}

/** A pasted FEN or PGN, as a start position and moves; null if it is neither. */
function parsePasted(text: string): { fen: string; ucis: string[] } | null {
  const t = text.trim()
  if (!t) return null
  if (validFen(t)) return { fen: t, ucis: [] }
  try {
    const c = new Chess()
    c.loadPgn(t, { strict: false })
    const moves = c.history({ verbose: true })
    if (moves.length === 0) return null
    return { fen: moves[0].before, ucis: moves.map(moveToUci) }
  } catch {
    return null
  }
}

/**
 * A free board: set up any position, play moves for both sides, and each move is
 * graded the way a reviewed game's moves are. A move played where another already
 * follows starts a side branch. The position and moves live in the URL, so a
 * refresh keeps them and the link can be shared.
 */
export default function AnalysisPage() {
  const [search, setSearch] = useSearchParams()
  const [tree, setTree] = useState<MoveTree>(() => {
    const f = search.get('fen')
    return parseTree(f && validFen(f) ? f : START_FEN, search.get('moves') ?? '')
  })
  const startFen = tree.startFen
  // The node on the board; it starts at the end of the main line.
  const [current, setCurrent] = useState(() => lineThrough(tree, ROOT).at(-1) ?? ROOT)
  const [orientation, setOrientation] = useState<'white' | 'black'>(() =>
    search.get('o') === 'b' ? 'black' : search.get('o') === 'w' ? 'white' : startFen.split(' ')[1] === 'b' ? 'black' : 'white',
  )
  const [liveOn, setLiveOn] = useState(true)
  const [paste, setPaste] = useState('')
  const [pasteError, setPasteError] = useState(false)
  const showBestArrow = useSettings((s) => s.showBestArrow)

  // Keep the URL in step, without adding a history entry per move.
  useEffect(() => {
    const next = new URLSearchParams()
    if (startFen !== START_FEN) next.set('fen', startFen)
    const moves = serializeTree(tree)
    if (moves) next.set('moves', moves)
    if (orientation === 'black') next.set('o', 'b')
    if (next.toString() !== search.toString()) setSearch(next, { replace: true })
  }, [tree, startFen, orientation, search, setSearch])

  const { reviews, evalOf } = useTreeReview(tree)

  const node = tree.nodes.get(current)!
  const fen = node.fen
  const shownMove = current === ROOT ? null : node
  const review = reviews.get(current)
  const chess = useMemo(() => new Chess(fen), [fen])
  const live = useLiveAnalysis(fen, liveOn)
  const storedEval = evalOf(fen)
  // The engine gives no line once the game is over (mate, stalemate), so that's read off the board.
  const barScore = live.lines[0] ?? storedEval?.lines[0] ?? terminalEval(fen)?.lines[0]

  // The line through the current move, as the strip, graph and accuracy show it.
  const line = useMemo(() => lineThrough(tree, current), [tree, current])
  const ply = pathTo(current).length
  const openingFens = useMemo(() => [startFen, ...pathTo(current).map((id) => tree.nodes.get(id)!.fen)], [tree, current, startFen])

  // ---- Navigation ----
  const select = useCallback(
    (id: string) => {
      const n = tree.nodes.get(id)
      if (!n) return
      // Stepping forward one move plays its sound.
      if (id !== ROOT && parentOf(id) === current) playSound(soundForSan(n.san))
      setCurrent(id)
    },
    [tree, current],
  )
  const goto = useCallback((p: number) => select(p <= 0 ? ROOT : line[Math.min(p, line.length) - 1]), [select, line])
  const step = useCallback(
    (dir: 1 | -1) => {
      if (dir === -1) return current !== ROOT && setCurrent(parentOf(current))
      const next = node.children[0]
      if (next) select(next)
    },
    [current, node, select],
  )

  /** Play moves from the current position. A move already there is followed; a new one starts a branch. */
  const extend = useCallback(
    (ucis: string[]) => {
      const { tree: next, ids } = addLine(tree, current, ucis)
      if (ids.length === 0) return
      setTree(next)
      setCurrent(ids[0])
      playSound(soundForSan(next.nodes.get(ids[0])!.san))
    },
    [tree, current],
  )

  const onMove = (from: string, to: string, promotion?: Promotion) => {
    const c = new Chess(fen)
    try {
      extend([moveToUci(c.move({ from, to, promotion: promotion ?? 'q' }))])
    } catch {
      playSound('error')
    }
  }

  const boardColumn = useRef<HTMLDivElement>(null)
  useSwipe(boardColumn, (dir) => step(dir === 'left' ? 1 : -1))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.key === 'ArrowRight') step(1)
      else if (e.key === 'ArrowLeft') step(-1)
      else if (e.key === 'ArrowUp' || e.key === 'Home') goto(0)
      else if (e.key === 'ArrowDown' || e.key === 'End') goto(line.length)
      else if (e.key === 'f') setOrientation((o) => (o === 'white' ? 'black' : 'white'))
      else if (e.key === ' ' && live.lines[0]) extend([live.lines[0].pv[0]])
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const load = () => {
    const got = parsePasted(paste)
    if (!got) return setPasteError(true)
    setPasteError(false)
    setPaste('')
    const t = addLine(newTree(got.fen), ROOT, got.ucis)
    setTree(t.tree)
    setCurrent(t.ids.at(-1) ?? ROOT)
    setOrientation(got.fen.split(' ')[1] === 'b' && t.ids.length === 0 ? 'black' : 'white')
  }
  const reset = () => {
    setTree(newTree(START_FEN))
    setCurrent(ROOT)
    setOrientation('white')
  }
  const remove = () => {
    setTree(deleteMove(tree, current))
    setCurrent(parentOf(current))
  }

  // ---- Board decorations ----
  const shapes: DrawShape[] = []
  const highlights = new Map<string, string>()
  if (review && shownMove) {
    shapes.push({ orig: shownMove.to as Key, customSvg: { html: classBadgeSvg(review.cls), center: 'orig' } })
    highlights.set(shownMove.from, `cls-${review.cls}`)
    highlights.set(shownMove.to, `cls-${review.cls}`)
    if (SHOW_BETTER.has(review.cls) && review.bestUci && review.bestUci !== review.uci && showBestArrow) {
      const b = parseUci(review.bestUci)
      shapes.push({ orig: b.from as Key, dest: b.to as Key, brush: 'good' })
    }
  }
  const arrow = live.lines[0]?.pv?.[0] ?? storedEval?.lines[0]?.move
  if (showBestArrow && arrow) {
    const b = parseUci(arrow)
    shapes.push({ orig: b.from as Key, dest: b.to as Key, brush: 'best' })
  }
  const dests = useMemo(() => (chess.isGameOver() ? undefined : legalDests(chess)), [chess])

  // ---- Grades, along the current line ----
  const sans = useMemo(() => line.map((id) => tree.nodes.get(id)!.san), [tree, line])
  const lineReviews = useMemo(() => line.map((id) => reviews.get(id)), [line, reviews])
  const startsWithBlack = startFen.split(' ')[1] === 'b'
  // The eval graph runs as far as the positions evaluated so far.
  const lineEvals = useMemo(() => {
    const out: PositionEval[] = []
    for (const f of [startFen, ...line.map((id) => tree.nodes.get(id)!.fen)]) {
      const e = evalOf(f)
      if (!e) break
      out.push(e)
    }
    return out
  }, [startFen, line, tree, evalOf])
  const whiteWins = useMemo(() => lineEvals.map(whiteWin), [lineEvals])
  const allGraded = line.length > 0 && lineReviews.every(Boolean)
  const accuracy = allGraded && lineEvals.length === line.length + 1 ? gameAccuracy(lineEvals, lineReviews as MoveReview[]) : null
  const pending = shownMove && !review
  const hasMoves = node.children.length > 0 || current !== ROOT

  return (
    <div className="mx-auto grid max-w-[1400px] gap-4 px-1.5 py-3 sm:p-3 lg:grid-cols-[min(calc(100%-416px),calc(100dvh-170px))_400px] lg:justify-center lg:p-5">
      {/* Board column */}
      <div ref={boardColumn} className="mx-auto w-full min-w-0 touch-pan-y touch-pinch-zoom" style={{ maxWidth: 'min(100%, calc(100dvh - 170px))' }}>
        <SideBar color={orientation === 'white' ? 'black' : 'white'} accuracy={accuracy} />
        <div className="my-1.5 flex gap-[3px] sm:gap-2">
          <div className="flex">
            <EvalBar score={barScore} orientation={orientation} />
          </div>
          <div className="min-w-0 flex-1">
            <Board
              fen={fen}
              orientation={orientation}
              lastMove={shownMove ? [shownMove.from, shownMove.to] : undefined}
              check={chess.inCheck()}
              turnColor={chess.turn() === 'w' ? 'white' : 'black'}
              dests={dests}
              onMove={onMove}
              shapes={shapes}
              highlights={highlights}
            />
          </div>
        </div>
        <SideBar color={orientation} accuracy={accuracy} />
        {hasMoves && (
          <div className="mt-1.5 lg:hidden">
            <OpeningName fens={openingFens} className="mb-1 px-1" />
            <MoveStrip sans={sans} reviews={lineReviews} ply={ply} startsWithBlack={startsWithBlack} onSelect={goto} />
          </div>
        )}
        <div className="mt-2 flex items-center justify-center gap-1 lg:mt-3">
          <NavButton icon={ChevronsLeft} title="Start (↑)" onClick={() => goto(0)} />
          <NavButton icon={ChevronLeft} title="Back (←)" onClick={() => step(-1)} repeat />
          <NavButton icon={ChevronRight} title="Forward (→)" onClick={() => step(1)} repeat />
          <NavButton icon={ChevronsRight} title="End (↓)" onClick={() => goto(line.length)} />
          <NavButton icon={ArrowUpDown} title="Flip board (f)" onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))} />
        </div>
        <div className="mt-3 lg:hidden">
          <Verdict review={review} pending={!!pending} />
        </div>
      </div>

      {/* Side panel */}
      <div className="card flex flex-col overflow-hidden lg:max-h-[calc(100dvh-110px)] lg:min-h-[min(500px,calc(100dvh-110px))]">
        <div className="flex items-center border-b border-black/5 px-4 py-2.5 max-lg:order-2 max-lg:border-t dark:border-white/5">
          <h1 className="mr-auto font-display text-lg font-semibold">Analysis board</h1>
          <button className="text-sm font-semibold text-muted hover:text-stone-900 dark:hover:text-stone-100" onClick={reset}>
            New board
          </button>
        </div>

        <div className="no-scrollbar flex-1 space-y-4 p-4 max-lg:order-3 lg:overflow-y-auto">
          {!hasMoves && (
            <p className="text-sm text-muted">
              Play moves for either side and each one gets graded. Go back and play another to branch off.
            </p>
          )}
          {whiteWins.length > 1 && <EvalGraph whiteWin={whiteWins} moves={lineReviews.filter(Boolean) as MoveReview[]} ply={ply} onSelect={goto} />}
          <div className="hidden lg:block">
            <Verdict review={review} pending={!!pending} />
          </div>
          {hasMoves && <OpeningName fens={openingFens} className="hidden lg:block" />}
          {hasMoves && <MoveTreeView tree={tree} current={current} reviews={reviews} onSelect={select} />}
          {current !== ROOT && (
            <div className="flex gap-2">
              {!onMainLine(tree, current) && (
                <button className="btn-ghost flex-1" onClick={() => setTree(promote(tree, current))}>
                  Make main line
                </button>
              )}
              <button className="btn-ghost flex-1" onClick={remove}>
                Delete from here
              </button>
            </div>
          )}

          <details>
            <summary className="cursor-pointer text-sm underline">Paste a position or a game</summary>
            <div className="mt-3 space-y-2">
              <textarea
                className="input h-20 w-full resize-none font-mono text-xs"
                placeholder="Paste a FEN or PGN"
                value={paste}
                onChange={(e) => {
                  setPaste(e.target.value)
                  setPasteError(false)
                }}
              />
              <div className="flex items-center gap-2">
                <button className="btn-ghost" onClick={load} disabled={!paste.trim()}>
                  Load
                </button>
                {pasteError && <span className="text-xs text-[var(--ink-blunder)]">That isn't a FEN or a PGN this board can read.</span>}
              </div>
            </div>
          </details>
        </div>

        {/* Engine panel: straight under the board on a phone. */}
        <div className="border-t border-black/5 p-3 max-lg:order-1 max-lg:border-t-0 dark:border-white/5">
          <div className="mb-1 flex items-center justify-between">
            <label className="flex items-center gap-2 text-xs font-medium">
              <input type="checkbox" checked={liveOn} onChange={(e) => setLiveOn(e.target.checked)} />
              Live engine
            </label>
            {storedEval && !live.lines.length && <span className="text-xs text-muted">eval {formatEval(storedEval.lines[0])}</span>}
          </div>
          {liveOn && <EngineLines fen={fen} lines={live.lines} depth={live.depth} running={live.running} onPlayLine={(pv) => extend(pv.slice(0, 12))} />}
          {live.error && <div className="text-xs text-[var(--ink-blunder)]">{live.error}</div>}
        </div>
      </div>
    </div>
  )
}

function SideBar(props: { color: 'white' | 'black'; accuracy: { white: number | null; black: number | null } | null }) {
  const acc = props.accuracy?.[props.color]
  return (
    <div className="flex items-center gap-2 px-1 text-sm">
      <span className={`h-4 w-4 shrink-0 rounded-sm ring-1 ring-black/20 ${props.color === 'white' ? 'bg-white' : 'bg-stone-800'}`} />
      <span className="font-semibold capitalize">{props.color}</span>
      {acc != null && <span className="chip bg-black/5 dark:bg-white/10">{pct(acc)}%</span>}
    </div>
  )
}

function Verdict(props: { review?: MoveReview; pending: boolean }) {
  if (props.review) return <CoachCard review={props.review} />
  if (!props.pending) return null
  return (
    <div className="flex items-center gap-3 rounded-lg bg-black/5 p-3 text-sm text-muted dark:bg-white/5">
      <span className="h-7 w-7 shrink-0 animate-pulse rounded-full bg-black/10 dark:bg-white/15" />
      Grading this move…
    </div>
  )
}
