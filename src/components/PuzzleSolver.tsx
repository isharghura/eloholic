import { Chess } from 'chess.js'
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import { Check, Redo2, Undo2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { PuzzleRecord } from '../db/db'
import { useLiveAnalysis } from '../engine/manager'
import { legalDests, moveToUci, parseUci } from '../lib/chess'
import { isCorrect } from '../puzzles/generate'
import { useSettings } from '../settings'
import { playSound, soundForSan } from '../theme/sound'
import { Board, type Promotion } from './board/Board'
import { resultBadgeSvg } from './classMeta'
import { EngineLines } from './EngineLines'
import { EvalBar } from './EvalBar'
import { NavButton } from './NavButton'

type Status = 'intro' | 'play' | 'wrong' | 'solved' | 'shown'

/** One move of a line: the position after it, and how it got there. */
interface LineMove {
  fen: string
  san: string
  uci: string
  from: string
  to: string
}

/** Play `ucis` from `fen`, stopping at the first illegal move. */
function playLine(fen: string, ucis: string[]): LineMove[] {
  const c = new Chess(fen)
  const out: LineMove[] = []
  for (const u of ucis) {
    try {
      const mv = c.move(parseUci(u))
      out.push({ fen: c.fen(), san: mv.san, uci: moveToUci(mv), from: mv.from, to: mv.to })
    } catch {
      break
    }
  }
  return out
}

/** "14… Qd5 15. Nc3": a line in text, numbered from the position it starts in. */
function lineText(fen: string, moves: LineMove[]): string {
  const start = Number(fen.split(' ')[5] || 1)
  const offset = fen.split(' ')[1] === 'b' ? 1 : 0
  return moves
    .map((m, i) => {
      const half = i + offset
      const no = start + Math.floor(half / 2)
      return half % 2 === 0 ? `${no}. ${m.san}` : i === 0 ? `${no}… ${m.san}` : m.san
    })
    .join(' ')
}

/** Enter or Space presses the main button, unless a control has the focus and will take the key itself. */
function useMainKey(action: (() => void) | null) {
  const ref = useRef(action)
  useEffect(() => {
    ref.current = action
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== 'Enter' && e.key !== ' ') || e.repeat || !ref.current) return
      if (e.target instanceof Element && e.target.closest('button, a, input, textarea, select')) return
      e.preventDefault()
      ref.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

/**
 * The puzzle screen: exactly one window tall, so nothing scrolls. On phones the board is on top, with
 * what happened and the buttons under it; on a wide screen those go in a panel beside the board.
 */
function Screen(props: { header: ReactNode; board: ReactNode; frame?: 'win' | 'loss'; children: ReactNode; actions: ReactNode }) {
  return (
    <div className="mx-auto flex h-full max-w-[1200px] flex-col gap-2 wide:flex-row wide:justify-center wide:gap-5 wide:p-4">
      <div className="mx-auto w-full max-w-[calc(100dvh-15rem)] shrink-0 px-1 wide:mx-0 wide:px-0 wide:w-[min(calc(100dvh-var(--bar)-2rem),calc(100%-21rem))] wide:max-w-none">
        {/* Filled too: the board rounds down to whole squares, which would leave a gap inside the frame. */}
        <div className="transition-shadow" style={props.frame && { boxShadow: `0 0 0 4px var(--${props.frame})`, background: `var(--${props.frame})` }}>
          {props.board}
        </div>
      </div>
      {/* min-w-0: a long engine line is cut off, rather than widening the panel and pushing the board aside. */}
      <div className="wide:card flex min-h-0 min-w-0 flex-1 flex-col gap-3 px-3 pb-[calc(0.5rem+env(safe-area-inset-bottom))] wide:max-w-sm wide:p-4">
        <div className="hidden lg:block">{props.header}</div>
        <div className="no-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto pt-1 wide:pt-0">{props.children}</div>
        <div className="flex shrink-0 gap-2 [&>*]:min-h-12 [&>button]:px-2 [&>*]:whitespace-nowrap [&>*]:text-base">{props.actions}</div>
      </div>
    </div>
  )
}

/** What just happened, in one glance: a mark, a big word and one line about it. */
function Result(props: { tone: 'win' | 'loss' | 'plain'; mark: ReactNode; title: string; children?: ReactNode }) {
  const style =
    props.tone === 'plain' ? undefined : { background: `var(--chip-${props.tone}-bg)`, color: `var(--chip-${props.tone}-ink)` }
  return (
    <div role="status" className={`flex min-h-[4.5rem] items-center gap-3 rounded-lg ${props.tone === 'plain' ? '' : 'px-3 py-2'}`} style={style}>
      {props.mark}
      <div className="min-w-0">
        <div className="font-display text-xl leading-tight">{props.title}</div>
        {props.children && <div className="text-sm">{props.children}</div>}
      </div>
    </div>
  )
}

const Mark = ({ tone, children }: { tone: 'win' | 'loss'; children: ReactNode }) => (
  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white" style={{ background: `var(--${tone}-solid)` }} aria-hidden>
    {children}
  </span>
)

/**
 * Solve one puzzle. `onResult` fires once, on the first mistake (false) or on
 * solving it cleanly (true). It never moves on by itself: the solved position
 * stays up to look at or analyse.
 */
export function PuzzleSolver(props: {
  puzzle: PuzzleRecord
  header: ReactNode
  onResult: (success: boolean) => void
  onNext: () => void
  nextLabel: string
  /** Looking back at a puzzle you've done: play the solution straight away. */
  showAnswer?: boolean
}) {
  const { puzzle, showAnswer } = props
  const solverColor = new Chess(puzzle.fen).turn() === 'w' ? 'white' : 'black'
  const [fen, setFen] = useState(showAnswer ? puzzle.fen : (puzzle.prevFen ?? puzzle.fen))
  const [lastMove, setLastMove] = useState<[string, string] | undefined>()
  const [step, setStep] = useState(0)
  const [status, setStatus] = useState<Status>(showAnswer ? 'shown' : puzzle.prevFen ? 'intro' : 'play')
  const [hint, setHint] = useState(false)
  const [analyzing, setAnalyzing] = useState(false)
  /** The wrong move on the board, and the position to go back to for another try. */
  const [wrong, setWrong] = useState<{ san: string; fen: string; lastMove?: [string, string] } | null>(null)
  /** Whether the first try missed: a later solve is still a find, but not a clean one. */
  const [missed, setMissed] = useState(false)
  const reported = useRef(false)
  const timers = useRef<number[]>([])
  /** The moves of the puzzle played so far (yours and the replies), for the analysis board. */
  const [played, setPlayed] = useState<LineMove[]>([])

  const report = (ok: boolean) => {
    if (reported.current) return
    reported.current = true
    props.onResult(ok)
  }

  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms))
  }
  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  // Animate the opponent's last move into the puzzle position.
  useEffect(() => {
    if (showAnswer || !puzzle.prevFen || !puzzle.lastMove) return
    later(() => {
      const m = parseUci(puzzle.lastMove!)
      setFen(puzzle.fen)
      setLastMove([m.from, m.to])
      setStatus('play')
      const c = new Chess(puzzle.prevFen)
      try {
        playSound(soundForSan(c.move(m).san))
      } catch {
        /* ignore */
      }
    }, 600)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const chess = useMemo(() => new Chess(fen), [fen])

  const playReply = (afterFen: string, nextStep: number) => {
    const reply = puzzle.solution[nextStep]
    if (!reply) return
    later(() => {
      const [mv] = playLine(afterFen, [reply])
      if (!mv) return
      setPlayed((p) => [...p, mv])
      setFen(mv.fen)
      setLastMove([mv.from, mv.to])
      setStep(nextStep + 1)
      playSound(soundForSan(mv.san))
    }, 450)
  }

  const onMove = (from: string, to: string, promotion?: Promotion) => {
    if (status !== 'play') return
    const c = new Chess(fen)
    let mv
    try {
      mv = c.move({ from, to, promotion: promotion ?? 'q' })
    } catch {
      return
    }
    const uci = moveToUci(mv)
    const expected = puzzle.solution[step]
    setHint(false)
    if (isCorrect(fen, uci, expected, step === 0 ? puzzle.accept : [])) {
      setPlayed((p) => [...p, { fen: c.fen(), san: mv.san, uci, from: mv.from, to: mv.to }])
      playSound(soundForSan(mv.san))
      const done = step + 1 >= puzzle.solution.length || c.isCheckmate() || uci !== expected
      if (done) {
        setStatus('solved')
        later(() => playSound('correct'), 150)
        report(true)
      } else {
        playReply(c.fen(), step + 1)
      }
    } else {
      // The move stays on the board, marked, until you choose what to do about it. It sounds like any other move.
      playSound(soundForSan(mv.san))
      setWrong({ san: mv.san, fen, lastMove })
      setMissed(true)
      setStatus('wrong')
      report(false)
    }
    setFen(c.fen())
    setLastMove([mv.from, mv.to])
  }

  const tryAgain = () => {
    if (!wrong) return
    setFen(wrong.fen)
    setLastMove(wrong.lastMove)
    setWrong(null)
    setStatus('play')
  }

  const showSolution = () => {
    report(false)
    // A reply still on its way would land on top of the solution.
    timers.current.forEach(clearTimeout)
    timers.current = []
    const from = played.at(-1)?.fen ?? puzzle.fen
    setFen(from)
    setLastMove(undefined)
    setWrong(null)
    setHint(false)
    setMissed(true)
    setStatus('shown')
    const rest = playLine(from, puzzle.solution.slice(played.length))
    setPlayed([...played, ...rest])
    rest.forEach((mv, i) => {
      later(() => {
        setFen(mv.fen)
        setLastMove([mv.from, mv.to])
        playSound(soundForSan(mv.san))
      }, 500 * (i + 1))
    })
  }

  useEffect(() => {
    if (showAnswer) showSolution()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** From the answer back to the puzzle, to find it yourself. */
  const startOver = () => {
    timers.current.forEach(clearTimeout)
    timers.current = []
    const m = puzzle.lastMove ? parseUci(puzzle.lastMove) : null
    setFen(puzzle.fen)
    setLastMove(m ? [m.from, m.to] : undefined)
    setPlayed([])
    setStep(0)
    setMissed(false)
    setStatus('play')
  }

  const analyze = () => {
    timers.current.forEach(clearTimeout)
    timers.current = []
    // Leave the puzzle board on the final position, in case the solution was still animating.
    const last = played.at(-1)
    if (last) {
      setFen(last.fen)
      setLastMove([last.from, last.to])
    }
    setAnalyzing(true)
  }

  const finished = status === 'solved' || status === 'shown'
  useMainKey(analyzing || finished ? props.onNext : status === 'wrong' ? tryAgain : null)

  if (analyzing) {
    return (
      <PuzzleAnalysis
        puzzle={puzzle}
        line={played}
        orientation={solverColor}
        header={props.header}
        onBack={() => setAnalyzing(false)}
        onNext={props.onNext}
        nextLabel={props.nextLabel}
      />
    )
  }

  const expected = puzzle.solution[step]
  const highlights = new Map<string, string>()
  if (hint && expected) highlights.set(parseUci(expected).from, 'hint')
  const shapes: DrawShape[] = []
  if (lastMove && (status === 'wrong' || status === 'solved')) {
    shapes.push({ orig: lastMove[1] as Key, customSvg: { html: resultBadgeSvg(status === 'solved'), center: 'orig' } })
    for (const sq of lastMove) highlights.set(sq, status === 'solved' ? 'cls-best' : 'cls-blunder')
  }

  const turnColor = chess.turn() === 'w' ? 'white' : 'black'
  const colour = solverColor === 'white' ? 'White' : 'Black'
  const next = (
    <button className={`${status === 'wrong' ? 'btn-ghost' : 'btn-primary'} flex-1`} onClick={props.onNext}>
      {props.nextLabel}
    </button>
  )

  return (
    <Screen
      header={props.header}
      frame={status === 'solved' ? 'win' : status === 'wrong' ? 'loss' : undefined}
      board={
        <Board
          fen={fen}
          orientation={solverColor}
          lastMove={lastMove}
          check={chess.inCheck()}
          turnColor={turnColor}
          dests={status === 'play' && turnColor === solverColor ? legalDests(chess) : undefined}
          onMove={onMove}
          highlights={highlights}
          shapes={shapes}
        />
      }
      actions={
        finished ? (
          <>
            {showAnswer && status === 'shown' && (
              <button className="btn-ghost flex-1" onClick={startOver}>
                Try it
              </button>
            )}
            <button className="btn-ghost flex-1" onClick={analyze}>
              Analyze
            </button>
            {next}
          </>
        ) : status === 'wrong' ? (
          <>
            <button className="btn-primary flex-1" onClick={tryAgain}>
              Try again
            </button>
            <button className="btn-ghost flex-1" onClick={showSolution}>
              Solution
            </button>
            {next}
          </>
        ) : (
          <>
            <button className="btn-ghost flex-1" onClick={() => setHint(true)} disabled={hint || status === 'intro'}>
              Hint
            </button>
            <button className="btn-ghost flex-1" onClick={showSolution} disabled={status === 'intro'}>
              Solution
            </button>
          </>
        )
      }
    >
      {status === 'solved' ? (
        <Result
          tone="win"
          title={missed ? 'Found it' : 'Solved'}
          mark={
            <Mark tone="win">
              <Check size={24} strokeWidth={3} />
            </Mark>
          }
        >
          {lineText(puzzle.fen, played)}
        </Result>
      ) : status === 'wrong' && wrong ? (
        <Result
          tone="loss"
          title="Not the move"
          mark={
            <Mark tone="loss">
              <X size={24} strokeWidth={3} />
            </Mark>
          }
        >
          {step === 0 && wrong.san === puzzle.playedSan ? `${wrong.san} is what you played in the game.` : `There's better than ${wrong.san}.`}
        </Result>
      ) : (
        <Result
          tone="plain"
          title={status === 'shown' ? 'Solution' : `${colour} to play`}
          mark={
            <span
              className={`h-10 w-10 shrink-0 rounded-md ring-1 ${solverColor === 'white' ? 'bg-white ring-black/25' : 'bg-black ring-white/40'}`}
              aria-hidden
            />
          }
        >
          <span className="text-muted">
            {status === 'shown'
              ? `${lineText(puzzle.fen, played)}${showAnswer && puzzle.playedSan ? `. You played ${puzzle.playedSan} in the game.` : ''}`
              : puzzle.playedSan
                ? `You played ${puzzle.playedSan} here. Find something better.`
                : 'Find the best move.'}
          </span>
        </Result>
      )}
      {finished && <SourceLink puzzle={puzzle} />}
    </Screen>
  )
}

/** Where the puzzle came from. Only once it's over: the game would give the answer away. */
function SourceLink({ puzzle }: { puzzle: PuzzleRecord }) {
  if (!puzzle.gameId) return null
  const cls = 'text-sm text-muted underline'
  return puzzle.gameId.startsWith('http') ? (
    <a href={puzzle.gameId} target="_blank" rel="noreferrer" className={cls}>
      View on lichess{puzzle.rating ? ` (rated ${puzzle.rating})` : ''}
    </a>
  ) : (
    <Link to={`/review/${encodeURIComponent(puzzle.gameId)}?ply=${Number(puzzle.id.split(':').pop()) - 1}`} className={cls}>
      Open the game it came from
    </Link>
  )
}

/**
 * A free board after the puzzle: start from the puzzle position with the
 * solution already played, step through it, try your own moves for either
 * side, and check them with the live engine.
 */
function PuzzleAnalysis(props: {
  puzzle: PuzzleRecord
  line: LineMove[]
  orientation: 'white' | 'black'
  header: ReactNode
  onBack: () => void
  onNext: () => void
  nextLabel: string
}) {
  const { puzzle, orientation } = props
  const showBestArrow = useSettings((s) => s.showBestArrow)
  const [line, setLine] = useState<LineMove[]>(props.line)
  const [idx, setIdx] = useState(props.line.length)

  const fen = idx === 0 ? puzzle.fen : line[idx - 1].fen
  const chess = useMemo(() => new Chess(fen), [fen])
  const live = useLiveAnalysis(fen, !chess.isGameOver())
  const startMove = idx === 0 && puzzle.lastMove ? parseUci(puzzle.lastMove) : null
  const lastMove: [string, string] | undefined = idx > 0 ? [line[idx - 1].from, line[idx - 1].to] : startMove ? [startMove.from, startMove.to] : undefined
  const turnColor = chess.turn() === 'w' ? 'white' : 'black'

  const go = (i: number) => {
    const to = Math.max(0, Math.min(line.length, i))
    if (to > 0 && to !== idx) playSound(soundForSan(line[to - 1].san))
    setIdx(to)
  }

  /**
   * Play moves from the current position and step one move in. If they follow
   * the line already there it is kept, otherwise they replace what came after.
   */
  const extend = (moves: LineMove[]) => {
    if (!moves.length) return
    if (!moves.every((m, i) => line[idx + i]?.uci === m.uci)) setLine([...line.slice(0, idx), ...moves])
    setIdx(idx + 1)
    playSound(soundForSan(moves[0].san))
  }

  const onMove = (from: string, to: string, promotion?: Promotion) => {
    const c = new Chess(fen)
    try {
      const mv = c.move({ from, to, promotion: promotion ?? 'q' })
      extend([{ fen: c.fen(), san: mv.san, uci: moveToUci(mv), from: mv.from, to: mv.to }])
    } catch {
      /* illegal: the board snaps back */
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.key === 'ArrowRight') go(idx + 1)
      else if (e.key === 'ArrowLeft') go(idx - 1)
      else if (e.key === 'ArrowUp' || e.key === 'Home') go(0)
      else if (e.key === 'ArrowDown' || e.key === 'End') go(line.length)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Keep the move you're on in sight: on a phone the line is one row that slides sideways.
  const current = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    // Braces matter: newer browsers return a promise here, which React would take for a cleanup function.
    current.current?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [idx])

  const shapes: DrawShape[] = []
  if (showBestArrow && live.lines[0]?.pv[0]) {
    const b = parseUci(live.lines[0].pv[0])
    shapes.push({ orig: b.from as Key, dest: b.to as Key, brush: 'best' })
  }

  const startNo = Number(puzzle.fen.split(' ')[5] || 1)
  const blackFirst = puzzle.fen.split(' ')[1] === 'b'
  const moveCls = (on: boolean) => `shrink-0 rounded px-1.5 py-1 font-medium ${on ? 'bg-accent text-accent-ink' : 'hover:bg-black/5 dark:hover:bg-white/5'}`

  return (
    <Screen
      header={props.header}
      board={
        <div className="flex gap-[3px]">
          <div className="flex">
            <EvalBar score={live.lines[0]} orientation={orientation} />
          </div>
          <div className="min-w-0 flex-1">
            <Board
              fen={fen}
              orientation={orientation}
              lastMove={lastMove}
              check={chess.inCheck()}
              turnColor={turnColor}
              dests={chess.isGameOver() ? undefined : legalDests(chess)}
              onMove={onMove}
              shapes={shapes}
            />
          </div>
        </div>
      }
      actions={
        <>
          <div className="flex flex-none gap-2 [&>button]:h-12 [&>button]:w-16 [&>button]:flex-none">
            <NavButton icon={Undo2} title="Undo (←)" onClick={() => go(idx - 1)} repeat />
            <NavButton icon={Redo2} title="Redo (→)" onClick={() => go(idx + 1)} repeat />
          </div>
          <button className="btn-primary flex-1" onClick={props.onNext}>
            {props.nextLabel}
          </button>
        </>
      }
    >
      <div className="flex items-center justify-between gap-3">
        <div className="font-display text-lg">Analysis</div>
        <button className="text-sm underline" onClick={props.onBack}>
          Back to puzzle
        </button>
      </div>
      <div className="no-scrollbar flex items-center gap-x-0.5 overflow-x-auto text-sm wide:flex-wrap">
        <button ref={idx === 0 ? current : undefined} className={moveCls(idx === 0)} onClick={() => go(0)}>
          Start
        </button>
        {line.map((m, i) => {
          const white = blackFirst ? i % 2 === 1 : i % 2 === 0
          const no = startNo + Math.floor((i + (blackFirst ? 1 : 0)) / 2)
          return (
            <span key={i} className="flex shrink-0 items-center">
              {(white || i === 0) && <span className="ml-1 text-muted">{`${no}${white ? '.' : '…'}`}</span>}
              <button ref={idx === i + 1 ? current : undefined} className={moveCls(idx === i + 1)} onClick={() => go(i + 1)}>
                {m.san}
              </button>
            </span>
          )
        })}
      </div>
      {chess.isGameOver() ? (
        <div className="text-sm text-muted">{chess.isCheckmate() ? 'Checkmate.' : 'Draw.'}</div>
      ) : (
        // A phone has room for the best line; a wide screen shows them all.
        <div className="max-wide:[&_button:nth-of-type(n+2)]:hidden">
          <EngineLines fen={fen} lines={live.lines} depth={live.depth} running={live.running} onPlayLine={(pv) => extend(playLine(fen, pv.slice(0, 12)))} />
        </div>
      )}
      {live.error && <div className="text-xs text-[var(--ink-blunder)]">{live.error}</div>}
    </Screen>
  )
}
