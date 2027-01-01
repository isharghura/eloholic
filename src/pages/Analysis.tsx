import { Chess } from 'chess.js'
import { ArrowUpDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, ClipboardPaste, CornerLeftUp, List, RotateCcw, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { gameAccuracy } from '../analysis/accuracy'
import { useTreeReview } from '../analysis/lineReview'
import { terminalEval } from '../analysis/reviewGame'
import { addLine, deleteMove, keepMove, lineThrough, mendTree, newTree, onMainLine, parentOf, parseTree, pathTo, promote, ROOT, serializeTree, type MoveTree } from '../analysis/moveTree'
import { whiteWin } from '../analysis/winChance'
import type { MoveReview } from '../analysis/types'
import type { PositionEval } from '../engine/types'
import { Board, type Promotion } from '../components/board/Board'
import { BoardScreen } from '../components/BoardScreen'
import { CoachCard } from '../components/CoachCard'
import { SHOW_BETTER } from '../components/verdicts'
import { classBadgeSvg } from '../components/classMeta'
import { EngineLines } from '../components/EngineLines'
import { EvalBar } from '../components/EvalBar'
import { EvalGraph } from '../components/EvalGraph'
import { MoveStrip } from '../components/MoveStrip'
import { OpeningName } from '../components/OpeningName'
import { MoreMenu, type MenuItem } from '../components/MoreMenu'
import { MoveTreeView } from '../components/MoveTreeView'
import { NavButton } from '../components/NavButton'
import { PhoneFooter, PhoneTopBar } from '../components/PhoneBars'
import { useLiveAnalysis } from '../engine/manager'
import { backTo } from '../lib/backTo'
import { legalDests, moveToUci, parseUci, START_FEN } from '../lib/chess'
import { formatEval, pct } from '../lib/format'
import { useHoldScroll } from '../lib/holdScroll'
import { useSideways } from '../lib/section'
import { useSwipe } from '../lib/swipe'
import { useSettings } from '../settings'
import { playSound, soundForSan } from '../theme/sound'
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'

/** How many moves of a picked engine line go on the board. */
const LINE_MOVES = 12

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
  /** Phones show one thing at a time: the board, the moves with the engine's lines, or the paste box. */
  const [view, setView] = useState<'board' | 'moves' | 'paste'>('board')
  const navigate = useNavigate()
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
  // Each move of a picked engine line is searched afresh to rate it, and where that finds one an
  // inaccuracy or worse, the better line it found takes over. Only moves nobody has stepped onto.
  // Before the page is drawn, so the label that set it off is never seen.
  useLayoutEffect(() => {
    const mended = mendTree(tree, reviews)
    if (mended !== tree) setTree(mended)
  }, [tree, reviews])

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
      // As in a review: the move you land on makes its sound, whichever way you got there.
      if (id !== ROOT && id !== current) playSound(soundForSan(n.san))
      setTree(keepMove(tree, id))
      setCurrent(id)
    },
    [tree, current],
  )
  const goto = useCallback((p: number) => select(p <= 0 ? ROOT : line[Math.min(p, line.length) - 1]), [select, line])
  const step = useCallback(
    (dir: 1 | -1) => {
      if (dir === -1) return current !== ROOT && select(parentOf(current))
      const next = node.children[0]
      if (next) select(next)
    },
    [current, node, select],
  )

  /** Play a move from the current position, or an engine's line. A move already there is followed; a new one starts a branch. */
  const extend = useCallback(
    (ucis: string[]) => {
      const { tree: next, ids } = addLine(tree, current, ucis, tree.nodes.get(current)!.ply + ucis.length)
      if (ids.length === 0) return
      // The first move is on the board now; the rest are the engine's guess.
      setTree(keepMove(next, ids[0]))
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
  /** A phone on its side: the board goes beside what's under it otherwise. */
  const beside = useSideways() && view === 'board'
  useHoldScroll(boardColumn, beside ? 'beside' : view)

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

  const load = (text: string) => {
    const got = parsePasted(text)
    if (!got) return false
    const t = addLine(newTree(got.fen), ROOT, got.ucis)
    setTree(t.tree)
    setCurrent(t.ids.at(-1) ?? ROOT)
    setOrientation(got.fen.split(' ')[1] === 'b' && t.ids.length === 0 ? 'black' : 'white')
    setView('board')
    return true
  }
  const reset = () => {
    setTree(newTree(START_FEN))
    setCurrent(ROOT)
    setOrientation('white')
    setView('board')
  }
  const flip = () => setOrientation((o) => (o === 'white' ? 'black' : 'white'))
  /** From the list of moves, a phone goes back to the board to show it. */
  const pick = (id: string) => {
    select(id)
    setView('board')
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
  const menu: MenuItem[][] = [
    [
      { label: 'Moves and engine lines', icon: List, onClick: () => setView('moves') },
      { label: 'Flip board', icon: ArrowUpDown, onClick: flip },
    ],
    current === ROOT
      ? []
      : [
          ...(onMainLine(tree, current) ? [] : [{ label: 'Make main line', icon: CornerLeftUp, onClick: () => setTree(promote(tree, current)) }]),
          { label: 'Delete from here', icon: Trash2, onClick: remove },
        ],
    [
      { label: 'Paste a position or a game', icon: ClipboardPaste, onClick: () => setView('paste') },
      { label: 'New board', icon: RotateCcw, onClick: reset },
    ],
  ]

  const board = (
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
  )
  const phoneNotes = (
    <>
      {liveOn && !chess.isGameOver() && (
        <EngineLines compact fen={fen} lines={live.lines} depth={live.depth} running={live.running} onPlayLine={(pv) => extend(pv.slice(0, LINE_MOVES))} />
      )}
      {live.error && <div className="text-xs text-[var(--ink-blunder)]">{live.error}</div>}
      {hasMoves ? (
        <MoveStrip sans={sans} reviews={lineReviews} ply={ply} startsWithBlack={startsWithBlack} onSelect={goto} />
      ) : (
        <p className="mt-3 px-1 text-sm text-muted">Play moves for either side and each one gets graded.</p>
      )}
    </>
  )
  const phoneOpening = hasMoves && <OpeningName fens={openingFens} className="px-1" />
  const phoneSteps = (
    <>
      <NavButton icon={ChevronLeft} title="Back (←)" onClick={() => step(-1)} repeat />
      <NavButton icon={ChevronRight} title="Forward (→)" onClick={() => step(1)} repeat />
    </>
  )

  const topBar = (
    <PhoneTopBar
      title={view === 'board' ? 'Analysis' : view === 'moves' ? 'Moves' : 'Paste a position or a game'}
      note={view === 'board' && accuracy && accuracy.white != null && accuracy.black != null && `White ${pct(accuracy.white)}%, Black ${pct(accuracy.black)}%`}
      onBack={() => (view === 'board' ? navigate(backTo()) : setView('board'))}
      close={view !== 'board'}
      backLabel={view === 'board' ? undefined : 'Back to the board'}
    >
      <MoreMenu groups={menu} />
    </PhoneTopBar>
  )

  // The divs match the ones below, so turning the phone keeps the board column and the swipes it listens for.
  if (beside) {
    return (
      <div className="flex h-full flex-col">
        {topBar}
        <div className="min-h-0 flex-1">
          <div ref={boardColumn} className="h-full touch-pan-y touch-pinch-zoom">
            <BoardScreen
              board={
                <div className="relative">
                  <div className="absolute inset-y-0 right-full mr-[3px]">
                    <EvalBar score={barScore} orientation={orientation} />
                  </div>
                  {board}
                </div>
              }
              actions={<div className="flex flex-1 gap-2 [&>button]:h-12 [&>button]:flex-1">{phoneSteps}</div>}
            >
              <div>{phoneNotes}</div>
              {/* Ahead of the opening's name: the shortest screens have room for one of them. */}
              <Verdict review={review} pending={!!pending} />
              {phoneOpening}
            </BoardScreen>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="max-lg:flex max-lg:h-full max-lg:flex-col">
    {topBar}
    <div className="mx-auto grid w-full max-w-[1400px] gap-4 px-1.5 max-lg:min-h-0 max-lg:flex-1 max-lg:content-start max-lg:overflow-y-auto max-lg:pt-1.5 sm:px-3 lg:grid-cols-[min(calc(100%-416px),calc(100dvh-170px))_400px] lg:justify-center lg:p-5">
      {/* Board column */}
      <div ref={boardColumn} className={`mx-auto w-full min-w-0 max-w-3xl touch-pan-y touch-pinch-zoom lg:max-w-[calc(100dvh-170px)] ${view === 'board' ? '' : 'max-lg:hidden'}`}>
        <div className="max-lg:hidden">
          <SideBar color={orientation === 'white' ? 'black' : 'white'} accuracy={accuracy} />
        </div>
        <div className="mx-auto my-1.5 flex max-w-(--phone-board) [--phone-board:min(100%,max(15rem,100dvh-18.5rem))] gap-[3px] max-lg:mt-0 sm:gap-2 lg:max-w-none">
          <div className="flex">
            <EvalBar score={barScore} orientation={orientation} />
          </div>
          <div className="min-w-0 flex-1">{board}</div>
        </div>
        <div className="max-lg:hidden">
          <SideBar color={orientation} accuracy={accuracy} />
        </div>
        <div className="lg:hidden">
          {phoneNotes}
          {phoneOpening}
        </div>
        <div className="mt-3 hidden items-center justify-center gap-1 lg:flex">
          <NavButton icon={ChevronsLeft} title="Start (↑)" onClick={() => goto(0)} />
          <NavButton icon={ChevronLeft} title="Back (←)" onClick={() => step(-1)} repeat />
          <NavButton icon={ChevronRight} title="Forward (→)" onClick={() => step(1)} repeat />
          <NavButton icon={ChevronsRight} title="End (↓)" onClick={() => goto(line.length)} />
          <NavButton icon={ArrowUpDown} title="Flip board (f)" onClick={flip} />
        </div>
        <div className="mt-1.5 lg:hidden">
          <Verdict review={review} pending={!!pending} />
        </div>
      </div>

      {view === 'paste' && (
        <div className="p-2.5 lg:hidden">
          <PasteForm onLoad={load} />
        </div>
      )}

      {/* Side panel; on a phone, the Moves screen. */}
      <div className={`flex flex-col overflow-hidden lg:card ${view === 'moves' ? '' : 'max-lg:hidden'} lg:max-h-[calc(100dvh-110px)] lg:min-h-[min(500px,calc(100dvh-110px))]`}>
        <div className="flex items-center border-b border-black/5 px-4 py-2.5 max-lg:hidden dark:border-white/5">
          <h1 className="mr-auto font-display text-lg font-semibold">Analysis board</h1>
          <button className="text-sm font-semibold text-muted hover:text-stone-900 dark:hover:text-stone-100" onClick={reset}>
            New board
          </button>
        </div>

        <div className="no-scrollbar flex-1 space-y-4 p-2.5 lg:overflow-y-auto lg:p-4">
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
          {hasMoves && <MoveTreeView tree={tree} current={current} reviews={reviews} onSelect={pick} />}
          {current !== ROOT && (
            <div className="flex gap-2 max-lg:hidden">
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

          <details className="max-lg:hidden">
            <summary className="cursor-pointer text-sm underline">Paste a position or a game</summary>
            <div className="mt-3">
              <PasteForm onLoad={load} />
            </div>
          </details>
        </div>

        <div className="border-black/5 p-3 max-lg:order-first max-lg:px-2.5 lg:border-t dark:border-white/5">
          <div className="mb-1 flex items-center justify-between">
            <label className="flex items-center gap-2 text-xs font-medium">
              <input type="checkbox" checked={liveOn} onChange={(e) => setLiveOn(e.target.checked)} />
              Live engine
            </label>
            {storedEval && !live.lines.length && <span className="text-xs text-muted">eval {formatEval(storedEval.lines[0])}</span>}
          </div>
          {liveOn && <EngineLines fen={fen} lines={live.lines} depth={live.depth} running={live.running} onPlayLine={(pv) => extend(pv.slice(0, LINE_MOVES))} />}
          {live.error && <div className="text-xs text-[var(--ink-blunder)]">{live.error}</div>}
        </div>
      </div>
    </div>
    <PhoneFooter>
      {view === 'board' ? (
        phoneSteps
      ) : (
        <button className="btn-ghost h-11 flex-1" onClick={() => setView('board')}>
          Back to the board
        </button>
      )}
    </PhoneFooter>
    </div>
  )
}

/** A box for a FEN or a PGN. `onLoad` says whether it could be read. */
function PasteForm({ onLoad }: { onLoad: (text: string) => boolean }) {
  const [text, setText] = useState('')
  const [failed, setFailed] = useState(false)
  return (
    <div className="space-y-2">
      <textarea
        className="input h-32 w-full resize-none font-mono text-xs lg:h-20"
        placeholder="Paste a FEN or PGN"
        aria-label="FEN or PGN"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setFailed(false)
        }}
      />
      <div className="flex items-center gap-2">
        <button className="btn-ghost" onClick={() => (onLoad(text) ? setText('') : setFailed(true))} disabled={!text.trim()}>
          Load
        </button>
        {failed && <span className="text-xs text-[var(--ink-blunder)]">That isn't a FEN or a PGN this board can read.</span>}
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
      {/* Keeps its place while a move is being graded: the bar would get shorter without it, and the board would jump. */}
      <span className={`chip bg-black/5 dark:bg-white/10 ${acc == null ? 'invisible' : ''}`}>{pct(acc ?? 0)}%</span>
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
