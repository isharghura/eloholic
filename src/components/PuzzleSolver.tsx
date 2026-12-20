import { Chess } from 'chess.js'
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { PuzzleRecord } from '../db/db'
import { useLiveAnalysis } from '../engine/manager'
import { legalDests, moveToUci, parseUci } from '../lib/chess'
import { isCorrect } from '../puzzles/generate'
import { useSettings } from '../settings'
import { playSound, soundForSan } from '../theme/sound'
import { Board, type Promotion } from './board/Board'
import { EngineLines } from './EngineLines'
import { EvalBar } from './EvalBar'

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

/**
 * Solve one puzzle. `onResult` fires once, on the first mistake (false) or on
 * solving it cleanly (true).
 */
export function PuzzleSolver(props: {
  puzzle: PuzzleRecord
  onResult: (success: boolean) => void
  onNext: () => void
  context?: React.ReactNode
}) {
  const { puzzle } = props
  const solverColor = new Chess(puzzle.fen).turn() === 'w' ? 'white' : 'black'
  const [fen, setFen] = useState(puzzle.prevFen ?? puzzle.fen)
  const [lastMove, setLastMove] = useState<[string, string] | undefined>()
  const [step, setStep] = useState(0)
  const [status, setStatus] = useState<Status>(puzzle.prevFen ? 'intro' : 'play')
  const [hint, setHint] = useState(false)
  const [analyzing, setAnalyzing] = useState(false)
  const reported = useRef(false)
  const timers = useRef<number[]>([])
  /** The moves of the puzzle played so far (yours and the replies), for the analysis board. */
  const played = useRef<LineMove[]>([])
  const playedFen = () => played.current.at(-1)?.fen ?? puzzle.fen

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
    if (!puzzle.prevFen || !puzzle.lastMove) return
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
      played.current.push(mv)
      setFen(mv.fen)
      setLastMove([mv.from, mv.to])
      setStep(nextStep + 1)
      playSound(soundForSan(mv.san))
    }, 450)
  }

  const onMove = (from: string, to: string, promotion?: Promotion) => {
    if (status !== 'play' && status !== 'wrong') return
    const c = new Chess(fen)
    let mv
    try {
      mv = c.move({ from, to, promotion: promotion ?? 'q' })
    } catch {
      return
    }
    const uci = moveToUci(mv)
    const expected = puzzle.solution[step]
    if (isCorrect(fen, uci, expected, step === 0 ? puzzle.accept : [])) {
      setFen(c.fen())
      setLastMove([mv.from, mv.to])
      setHint(false)
      played.current.push({ fen: c.fen(), san: mv.san, uci, from: mv.from, to: mv.to })
      playSound(soundForSan(mv.san))
      const done = step + 1 >= puzzle.solution.length || c.isCheckmate() || uci !== expected
      if (done) {
        setStatus('solved')
        later(() => playSound('correct'), 150)
        report(true)
      } else {
        setStatus('play')
        playReply(c.fen(), step + 1)
      }
    } else {
      playSound('error')
      setStatus('wrong')
      report(false)
      // Show the wrong move briefly, then take it back.
      setFen(c.fen())
      setLastMove([mv.from, mv.to])
      later(() => {
        setFen(fen)
        setLastMove(undefined)
      }, 500)
    }
  }

  const showSolution = () => {
    report(false)
    setStatus('shown')
    const rest = playLine(playedFen(), puzzle.solution.slice(played.current.length))
    played.current.push(...rest)
    rest.forEach((mv, i) => {
      later(() => {
        setFen(mv.fen)
        setLastMove([mv.from, mv.to])
        playSound(soundForSan(mv.san))
      }, 500 * (i + 1))
    })
  }

  const analyze = () => {
    timers.current.forEach(clearTimeout)
    timers.current = []
    // Leave the puzzle board on the final position, in case the solution was still animating.
    const last = played.current.at(-1)
    if (last) {
      setFen(last.fen)
      setLastMove([last.from, last.to])
    }
    setAnalyzing(true)
  }

  if (analyzing) {
    return <PuzzleAnalysis puzzle={puzzle} line={played.current} orientation={solverColor} onBack={() => setAnalyzing(false)} onNext={props.onNext} />
  }

  const expected = puzzle.solution[step]
  const highlights = new Map<string, string>()
  if (hint && expected) highlights.set(parseUci(expected).from, 'hint')
  const shapes: DrawShape[] = []
  if (status === 'wrong' && lastMove) shapes.push({ orig: lastMove[1] as Key, brush: 'red' })

  const canMove = status === 'play' || status === 'wrong'
  const turnColor = chess.turn() === 'w' ? 'white' : 'black'

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="mx-auto w-full" style={{ maxWidth: 'min(100%, calc(100dvh - 140px))' }}>
        <Board
          fen={fen}
          orientation={solverColor}
          lastMove={lastMove}
          check={chess.inCheck()}
          turnColor={turnColor}
          dests={canMove && turnColor === solverColor ? legalDests(chess) : undefined}
          onMove={onMove}
          highlights={highlights}
          shapes={shapes}
        />
      </div>
      <div className="card flex flex-col gap-4 p-4">
        <div className="flex items-center gap-3">
          <span className={`h-8 w-8 rounded-md ring-1 ring-black/20 ${solverColor === 'white' ? 'bg-white' : 'bg-stone-800'}`} />
          <div>
            <div className="font-semibold">
              {status === 'solved' ? 'Solved!' : status === 'shown' ? 'Solution' : `Find the best move for ${solverColor}`}
            </div>
            <div className="text-xs text-stone-500">
              {puzzle.rating ? `Rating ${puzzle.rating} · ` : ''}
              {puzzle.themes?.slice(0, 3).join(', ')}
            </div>
          </div>
        </div>
        {props.context}
        {status === 'wrong' && <div className="rounded-md bg-[var(--chip-loss-bg)] p-2 text-sm text-[var(--chip-loss-ink)]">That's not it. Try again.</div>}
        {status === 'solved' && (
          <div className="rounded-md bg-[var(--chip-win-bg)] p-2 text-sm font-medium text-[var(--chip-win-ink)]">
            {reported.current ? 'Nice work.' : 'Correct.'}
          </div>
        )}
        <div className="mt-auto flex flex-wrap gap-2">
          {(status === 'play' || status === 'wrong') && (
            <>
              <button className="btn-ghost flex-1" onClick={() => setHint(true)} disabled={hint}>
                Hint
              </button>
              <button className="btn-ghost flex-1" onClick={showSolution}>
                Show solution
              </button>
            </>
          )}
          {(status === 'solved' || status === 'shown') && (
            <>
              <button className="btn-ghost flex-1" onClick={analyze}>
                Analyze
              </button>
              <button className="btn-primary flex-1" onClick={props.onNext}>
                Next puzzle →
              </button>
            </>
          )}
          {status === 'intro' && <div className="text-sm text-stone-500">Get ready…</div>}
        </div>
        {puzzle.gameId &&
          (puzzle.gameId.startsWith('http') ? (
            <a href={puzzle.gameId} target="_blank" rel="noreferrer" className="text-xs text-stone-500 underline">
              View on lichess
            </a>
          ) : (
            <Link
              to={`/review/${encodeURIComponent(puzzle.gameId)}?ply=${Number(puzzle.id.split(':').pop()) - 1}`}
              className="text-xs text-stone-500 underline"
            >
              Open the game this came from
            </Link>
          ))}
      </div>
    </div>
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
  onBack: () => void
  onNext: () => void
}) {
  const { puzzle } = props
  const showBestArrow = useSettings((s) => s.showBestArrow)
  const [line, setLine] = useState<LineMove[]>(props.line)
  const [idx, setIdx] = useState(props.line.length)
  const [orientation, setOrientation] = useState(props.orientation)
  const [liveOn, setLiveOn] = useState(true)

  const fen = idx === 0 ? puzzle.fen : line[idx - 1].fen
  const chess = useMemo(() => new Chess(fen), [fen])
  const live = useLiveAnalysis(fen, liveOn && !chess.isGameOver())
  const startMove = idx === 0 && puzzle.lastMove ? parseUci(puzzle.lastMove) : null
  const lastMove: [string, string] | undefined = idx > 0 ? [line[idx - 1].from, line[idx - 1].to] : startMove ? [startMove.from, startMove.to] : undefined
  const turnColor = chess.turn() === 'w' ? 'white' : 'black'

  const go = (i: number) => setIdx(Math.max(0, Math.min(line.length, i)))

  /**
   * Play moves from the current position and step one move in. If they follow
   * the line already there it is kept, otherwise they replace what came after.
   */
  const extend = (moves: LineMove[]) => {
    if (!moves.length) return
    if (!moves.every((m, i) => line[idx + i]?.uci === m.uci)) setLine([...line.slice(0, idx), ...moves])
    setIdx(idx + 1)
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
      else if (e.key === 'f') setOrientation((o) => (o === 'white' ? 'black' : 'white'))
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const shapes: DrawShape[] = []
  if (liveOn && showBestArrow && live.lines[0]?.pv[0]) {
    const b = parseUci(live.lines[0].pv[0])
    shapes.push({ orig: b.from as Key, dest: b.to as Key, brush: 'best' })
  }

  const startNo = Number(puzzle.fen.split(' ')[5] || 1)
  const blackFirst = puzzle.fen.split(' ')[1] === 'b'
  const navBtn = 'btn-ghost flex flex-1 justify-center py-1.5 disabled:opacity-40'

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="mx-auto flex w-full gap-[3px] sm:gap-2" style={{ maxWidth: 'min(100%, calc(100dvh - 140px))' }}>
        {liveOn && (
          <div className="flex">
            <EvalBar score={live.lines[0]} orientation={orientation} />
          </div>
        )}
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
      <div className="card flex flex-col gap-3 p-4">
        <div>
          <div className="font-semibold">Analysis</div>
          <div className="text-xs text-stone-500">Move either side, or click an engine line to play it out.</div>
        </div>
        <div className="flex flex-wrap gap-x-1 gap-y-0.5 text-sm">
          <button className={`rounded px-1 ${idx === 0 ? 'bg-accent text-accent-ink' : 'hover:bg-black/5 dark:hover:bg-white/5'}`} onClick={() => go(0)}>
            Start
          </button>
          {line.map((m, i) => {
            const white = blackFirst ? i % 2 === 1 : i % 2 === 0
            const no = startNo + Math.floor((i + (blackFirst ? 1 : 0)) / 2)
            return (
              <span key={i} className="flex items-center">
                {white && <span className="mr-0.5 text-stone-500">{no}.</span>}
                {i === 0 && !white && <span className="mr-0.5 text-stone-500">{no}…</span>}
                <button
                  className={`rounded px-1 font-medium ${idx === i + 1 ? 'bg-accent text-accent-ink' : 'hover:bg-black/5 dark:hover:bg-white/5'}`}
                  onClick={() => go(i + 1)}
                >
                  {m.san}
                </button>
              </span>
            )
          })}
        </div>
        <div className="flex gap-1">
          <button className={navBtn} onClick={() => go(0)} disabled={idx === 0} aria-label="Start">
            <ChevronsLeft size={18} />
          </button>
          <button className={navBtn} onClick={() => go(idx - 1)} disabled={idx === 0} aria-label="Back">
            <ChevronLeft size={18} />
          </button>
          <button className={navBtn} onClick={() => go(idx + 1)} disabled={idx === line.length} aria-label="Forward">
            <ChevronRight size={18} />
          </button>
          <button className={navBtn} onClick={() => go(line.length)} disabled={idx === line.length} aria-label="End">
            <ChevronsRight size={18} />
          </button>
        </div>
        <label className="flex items-center gap-2 text-xs font-medium">
          <input type="checkbox" checked={liveOn} onChange={(e) => setLiveOn(e.target.checked)} />
          Live engine
        </label>
        {chess.isGameOver() ? (
          <div className="text-sm text-stone-500">{chess.isCheckmate() ? 'Checkmate.' : 'Draw.'}</div>
        ) : (
          liveOn && <EngineLines fen={fen} lines={live.lines} depth={live.depth} running={live.running} onPlayLine={(pv) => extend(playLine(fen, pv.slice(0, 12)))} />
        )}
        {live.error && <div className="text-xs text-red-500">{live.error}</div>}
        <div className="mt-auto flex flex-wrap gap-2">
          <button className="btn-ghost flex-1" onClick={props.onBack}>
            Back to puzzle
          </button>
          <button className="btn-primary flex-1" onClick={props.onNext}>
            Next puzzle →
          </button>
        </div>
      </div>
    </div>
  )
}
