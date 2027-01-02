import { Chess, type PieceSymbol } from 'chess.js'
import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { parseGame, reviewFraction, reviewGame, secondLook, terminalEval, type ReviewProgress } from '../analysis/reviewGame'
import { useVariationReview } from '../analysis/variationReview'
import { whiteWin } from '../analysis/winChance'
import type { MoveReview } from '../analysis/types'
import { freshNotes, pointArrows } from '../analysis/coach'
import { redoDepth } from '../analysis/fixStaleReview'
import { DRILL_CLASSES, LINE_MOVES, LINE_WAIT_MS, RETRY_STOP_CLASSES, isStop, isBadMoveOfYours, leftGame, mendLine, moveMs, replyToBadMove, retryVerdict, withoutAnswer } from '../analysis/guided'
import { playedLike } from '../analysis/accuracy'
import { GuidedActions, GuidedBody, GuidedPanel, type GuideView } from '../components/GuidedPanel'
import { Board, type Promotion } from '../components/board/Board'
import { BoardScreen } from '../components/BoardScreen'
import { CapturedPieces } from '../components/CapturedPieces'
import { ClassIcon } from '../components/ClassIcon'
import { classBadgeSvg } from '../components/classMeta'
import { EngineLines } from '../components/EngineLines'
import { EvalBar } from '../components/EvalBar'
import { EvalGraph } from '../components/EvalGraph'
import { HumanMoves } from '../components/HumanMoves'
import { MoveList } from '../components/MoveList'
import { MoveStrip } from '../components/MoveStrip'
import { OpeningName } from '../components/OpeningName'
import type { MenuItem } from '../components/MoreMenu'
import { PhoneTopBar } from '../components/PhoneBars'
import { ReviewMenu } from '../components/ReviewMenu'
import { ReviewSummary } from '../components/ReviewSummary'
import { ReviewWait } from '../components/ReviewWait'
import { CoachCard } from '../components/CoachCard'
import { SHOW_BETTER, noteUnderHeadline, type CardReply } from '../components/verdicts'
import { NavButton } from '../components/NavButton'
import { PlayerAvatar } from '../components/PlayerAvatar'
import { PlayerFlag } from '../components/PlayerFlag'
import { playerPlatform, usePlayerProfile } from '../import/useProfile'
import { gamePrompt } from '../share/prompt'
import { ArrowLeft, ArrowUpDown, Bot, ChevronLeft, ChevronRight, List, Play, Redo2, StepForward, Undo2, X } from 'lucide-react'
import { db, saveReviews, type AnalysisRecord, type GameRecord } from '../db/db'
import { useLiveAnalysis } from '../engine/manager'
import { isLite } from '../engine/engine'
import { getFullPool, getPool, releaseFullPool } from '../engine/pool'
import type { PositionEval } from '../engine/types'
import { parseClocks } from '../import/pgn'
import { capturedPieces, colorName, legalDests, materialBalance, moveToUci, parseUci, uciLineToSan } from '../lib/chess'
import { formatEval } from '../lib/format'
import { scrollBehavior } from '../lib/motion'
import { useHoldScroll } from '../lib/holdScroll'
import { scroller } from '../lib/scroll'
import { useSideways } from '../lib/section'
import { useSwipe } from '../lib/swipe'
import { useWakeLock } from '../lib/wakeLock'
import { backTo } from '../lib/backTo'
import { playFromHere } from '../play/bot'
import { track } from '../lib/analytics'
import { useSeen } from '../lib/seen'
import { useBatch } from '../analysis/batch'
import { isFriendGame } from '../import/owner'
import { usePace, useSettings } from '../settings'
import { playSound, soundForSan } from '../theme/sound'
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'

interface VarMove {
  uci: string
  san: string
  fen: string
  from: string
  to: string
}

/** A side line explored from a mainline position. */
interface Variation {
  basePly: number
  moves: VarMove[]
  idx: number // number of variation moves currently applied (0 = at base)
  /**
   * Set while the moves from `from` on are an engine's line and not ones played on the board:
   * they can be swapped for better ones (mendLine), up to `max` moves in all.
   */
  engine?: { from: number; max: number }
}

/** The moves of a line (UCI) played from a position, up to the first that isn't legal there. */
function playOut(fen: string, ucis: readonly string[]): VarMove[] {
  const c = new Chess(fen)
  const moves: VarMove[] = []
  for (const u of ucis) {
    try {
      const mv = c.move(parseUci(u))
      moves.push({ uci: u, san: mv.san, fen: c.fen(), from: mv.from, to: mv.to })
    } catch {
      break
    }
  }
  return moves
}

const NO_REVIEWS: MoveReview[] = []

const PROGRESS_MS = 250

export default function ReviewPage() {
  const { id } = useParams()
  // null = looked up and missing; undefined = still loading.
  const game = useLiveQuery(async () => (id ? ((await db.games.get(decodeURIComponent(id))) ?? null) : null), [id])
  // Same here: the view decides on mount whether to start a review, so it must not
  // mount before this lookup is done, or it re-reviews (and overwrites) a reviewed game.
  const analysis = useLiveQuery(async () => {
    const saved = id ? await db.analyses.get(decodeURIComponent(id)) : undefined
    return saved ? freshNotes(saved) : null
  }, [id])

  if (game === undefined || analysis === undefined) return <div className="p-8 text-muted">Loading…</div>
  if (!game) {
    return (
      <div className="p-8">
        Game not found.{' '}
        <Link className="text-accent underline" to="/games">
          Back to games
        </Link>
      </div>
    )
  }
  return <ReviewView key={game.id} game={game} savedAnalysis={analysis ?? null} />
}

/** The game played before this one: yours if it's yours, the same friend's if it's a friend's. */
async function olderGame(game: GameRecord): Promise<GameRecord | null> {
  const friend = isFriendGame(game)
  const g = await db.games
    .where('date')
    .below(game.date)
    .reverse()
    .filter((x) => (friend ? x.owner === game.owner : !isFriendGame(x)))
    .first()
  return g ?? null
}

/** "vs magnus" for your games, "alice vs bob" otherwise. */
function opponentLabel(g: GameRecord) {
  if (g.userColor) return `vs ${g.userColor === 'white' ? g.black.name : g.white.name}`
  return `${g.white.name} vs ${g.black.name}`
}

/** The plies "Retry mistakes" goes through: your bigger errors, or both sides' when we don't know which was you. */
function mistakesIn(moves: MoveReview[], color: 'w' | 'b' | null): number[] {
  return moves.filter((r) => DRILL_CLASSES.has(r.cls) && (color ? r.color === color : true) && r.bestUci).map((r) => r.ply)
}

function ReviewView({ game, savedAnalysis }: { game: GameRecord; savedAnalysis: AnalysisRecord | null }) {
  const settings = useSettings()
  const pace = usePace()
  const gameMs = moveMs(pace, settings.animationMs)
  const unseenMs = moveMs(pace, settings.animationMs, true)
  const navigate = useNavigate()
  const parsed = useMemo(() => parseGame(game.pgn), [game.pgn])
  const clocks = useMemo(() => parseClocks(game.pgn), [game.pgn])
  const n = parsed.moves.length
  const sans = useMemo(() => parsed.moves.map((m) => m.san), [parsed])
  const startsWithBlack = parsed.startFen.split(' ')[1] === 'b'

  // ---- Next game: work back through your games without a trip to Home ----
  const nextGame = useLiveQuery(() => olderGame(game), [game.id, game.date])
  const nextId = nextGame?.id
  const hasReview = !!savedAnalysis
  useEffect(() => useSeen.getState().mark(game.id), [game.id])
  // Once this game's review is saved, review the next one in the background so it opens at once.
  useEffect(() => {
    if (hasReview && nextId) useBatch.getState().enqueue([nextId], { full: true })
  }, [hasReview, nextId])
  const goNext = () => {
    if (!nextId) return
    track('next_game_clicked')
    navigate(`/review/${encodeURIComponent(nextId)}`)
  }

  const [search] = useSearchParams()
  const [ply, setPly] = useState(() => Math.max(0, Math.min(n, Number(search.get('ply')) || 0)))
  const [variation, setVariation] = useState<Variation | null>(null)
  const [orientation, setOrientation] = useState<'white' | 'black'>(() =>
    search.get('o') === 'b' ? 'black' : search.get('o') === 'w' ? 'white' : (game.userColor ?? 'white'),
  )
  // A game with no review starts one as it opens: say so from the first frame, not after a flash of "Start review".
  const [progress, setProgress] = useState<ReviewProgress | null>(() => (savedAnalysis ? null : { done: 0, total: parsed.fens.length }))
  const [partial, setPartial] = useState<PositionEval[]>([])
  const [error, setError] = useState<string | null>(null)
  const [liveOn, setLiveOn] = useState(true)
  const [humanPick, setHumanPick] = useState<{ fen: string; uci: string } | null>(null)
  const [tab, setTab] = useState<'review' | 'moves'>('review')
  /** Beside the board on a sideways phone there's room for the moves or the engine's lines, not both. */
  const [listed, setListed] = useState<'moves' | 'engine'>('moves')
  /** The guided review: playing the game, or stopped at one of your moves (`stop`), or finished. */
  const [walk, setWalk] = useState<{ playing: boolean; stop: number | null; done: boolean } | null>(null)
  /** "Retry your mistakes": the plies to retry, and which one is up. */
  const [drill, setDrill] = useState<{ queue: number[]; idx: number } | null>(null)
  /** Retrying the move at `ply` (1-based) from the position before it; `shown` once the best line is on the board. */
  const [retry, setRetry] = useState<{ ply: number; shown: boolean; hint?: boolean } | null>(null)
  /** Retry mistakes shows each mistake being played before it's retried: the ply it plays in at. */
  const [mistakeIn, setMistakeIn] = useState<number | null>(null)
  /** Playing the side line on the board a move at a time (a found or best move's line, or why a move was good). */
  const [linePlaying, setLinePlaying] = useState(false)
  // The last move you played into a side line, and the line as it was before it, to take it back to.
  const [lineTry, setLineTry] = useState<{ prev: Variation | null; moves: VarMove[] } | null>(null)
  const abort = useRef<AbortController | null>(null)

  const reviews: MoveReview[] | undefined = savedAnalysis?.moves
  const positions: PositionEval[] = savedAnalysis?.positions ?? partial
  const reviewing = progress !== null && !savedAnalysis
  // A background review (batch depth) or an outdated one opens at once, then gets redone.
  const refining = progress !== null && !!savedAnalysis
  // Going through the moves waits for it: the quick review can call a move a miss that the full
  // one calls an inaccuracy. If it fails, the review on screen will do.
  const finishing = refining ? `Finishing ${Math.min(99, Math.floor(100 * reviewFraction(progress)))}%` : null
  /** A finished refinement, held until saving it won't relabel moves under the user. */
  const refined = useRef<AnalysisRecord | null>(null)
  const myColor = game.userColor ? (game.userColor === 'white' ? 'w' : 'b') : null
  // A review runs for a minute or more; don't let the phone dim and sleep through it.
  useWakeLock(reviewing || refining)

  // ---- Run the review ----
  /** `redoAt`: the depth to redo the saved review at (see redoDepth); without it, a first review. */
  const startReview = useCallback(async (redoAt?: number) => {
    const refine = redoAt !== undefined
    abort.current?.abort()
    const ctrl = new AbortController()
    abort.current = ctrl
    setError(null)
    setPartial([])
    refined.current = null
    setProgress({ done: 0, total: parsed.fens.length })
    try {
      const s = useSettings.getState()
      const depth = redoAt ?? s.analysisDepth
      // Reviews run on a pool: several single-threaded engines, each on its own position, which
      // is far faster than one threaded engine at review depth (and is what the label benchmarks
      // run). The lite pool is shared with background reviews, which this one goes ahead of. The
      // full engine gets a smaller pool of its own, freed when the review ends.
      const lite = isLite(s.engine)
      const pool = lite ? getPool() : getFullPool()
      const engine = lite ? pool.urgentView() : pool
      // Positions finish several times a second, and each update redraws the page (eval graph,
      // eval bar, progress): pass them on a few times a second, so stepping through the moves
      // already evaluated stays smooth while the rest are worked on.
      let pending: { p: ReviewProgress; evals: PositionEval[] } | null = null
      let timer: ReturnType<typeof setTimeout> | undefined
      const flush = () => {
        timer = undefined
        if (!pending || ctrl.signal.aborted) return
        setProgress(pending.p)
        setPartial(pending.evals)
        pending = null
      }
      const result = await reviewGame(
        parsed,
        { engine, depth, concurrency: pool.size },
        (p, evals) => {
          pending = { p, evals: [...evals] }
          timer ??= setTimeout(flush, PROGRESS_MS)
        },
        ctrl.signal,
      ).finally(() => clearTimeout(timer))
      if (ctrl.signal.aborted) return
      const record: AnalysisRecord = { gameId: game.id, engine: engine.flavor, depth, createdAt: Date.now(), ...result }
      track('game_reviewed', { platform: game.platform, engine: engine.flavor, depth, moves: parsed.fens.length - 1, refine })
      if (refine) {
        refined.current = record
      } else {
        await saveReviews([record])
        playSound('notify')
      }
    } catch (e) {
      // A failed refinement leaves the saved review in place: nothing to report.
      if ((e as Error).name !== 'AbortError' && !refine) setError((e as Error).message)
    } finally {
      // Unless a new review has taken over the full pool, give its memory back.
      if (abort.current === ctrl) {
        setProgress(null)
        releaseFullPool()
      }
    }
  }, [game.id, parsed])

  useEffect(() => {
    if (!savedAnalysis) startReview()
    return () => {
      abort.current?.abort()
      // Leaving mid-walk: the refinement finished but wasn't shown yet. Keep it for next time.
      if (refined.current) saveReviews([refined.current])
    }
    // Start once per game; re-running is explicit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.id])

  // Refine once this game's own review has loaded: going from one game to the next, the
  // view can mount while the previous game's review is still the one passed in.
  // Once the refined review is saved it needs no redoing, so this runs once per game.
  const redoAt = savedAnalysis?.gameId === game.id ? redoDepth(savedAnalysis, settings.analysisDepth) : null
  useEffect(() => {
    if (redoAt !== null) startReview(redoAt)
  }, [redoAt, startReview])

  // A review from before notes got a second look, or from a shared link: take that look now.
  // Labels don't change, and the notes only gain what it bears out.
  const lookAt = savedAnalysis?.gameId === game.id && redoAt === null ? savedAnalysis : null
  useEffect(() => {
    if (!lookAt) return
    const ctrl = new AbortController()
    const s = useSettings.getState()
    secondLook(parsed.fens, lookAt.positions, lookAt.moves, {
      engine: getPool().urgentView(),
      depth: s.analysisDepth,
      signal: ctrl.signal,
    })
      .then((moves) => {
        if (!ctrl.signal.aborted && moves.some((m, i) => m !== lookAt.moves[i])) return db.analyses.update(game.id, { moves, notes: lookAt.notes })
      })
      .catch(() => {}) // The page was left: the next visit tries again.
    return () => ctrl.abort()
    // Once per saved review, not every time the page reads it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.id, lookAt?.createdAt, parsed])

  // ---- Current position ----
  const varMove = variation && variation.idx > 0 ? variation.moves[variation.idx - 1] : null
  const fen = varMove ? varMove.fen : parsed.fens[variation ? variation.basePly : ply]
  const mainMove = !variation && ply > 0 ? parsed.moves[ply - 1] : null
  const mainReview = !variation && ply > 0 ? reviews?.[ply - 1] : undefined
  const chess = useMemo(() => new Chess(fen), [fen])
  const turnColor = chess.turn() === 'w' ? 'white' : 'black'

  const retryTarget = retry ? reviews?.[retry.ply - 1] : undefined
  // The move the guide has stopped on, not yet retried: the guided review's stop, or the drill's mistake.
  const stopPly = retry ? null : walk ? (walk.playing ? null : walk.stop) : drill ? drill.queue[drill.idx] : null
  // On the game's own positions the engine would give the answer away before you've looked for
  // it: its arrows and lines wait until a side line has left the game.
  const offGame =
    !!variation &&
    leftGame(
      parsed.moves.map(moveToUci),
      variation.basePly,
      variation.moves.slice(0, variation.idx).map((m) => m.uci),
    )
  // Off at the position being retried (its lines would give the answer away), and while the guided review plays.
  const live = useLiveAnalysis(fen, liveOn && !reviewing && (retry === null || offGame) && !walk?.playing)

  // Moves tried in a side line get rated like the game's own, a retry's tries included.
  const { reviews: varReviews, after: varAfter } = useVariationReview(
    parsed,
    savedAnalysis,
    variation ? { basePly: variation.basePly, ucis: variation.moves.map((m) => m.uci) } : null,
  )
  // The move tried in a retry, and how it was graded once the engine has looked at it.
  const tried = retry && !retry.shown && variation && variation.basePly === retry.ply - 1 ? variation.moves[0] : null
  const triedReview = tried ? varReviews[0] : undefined
  const review = mainReview ?? (variation && variation.idx > 0 ? varReviews[variation.idx - 1] : undefined)
  // Sitting on a move you just played into a side line (off the line shown, or past its end):
  // it gets graded, and if it's an inaccuracy or worse it can be taken back and tried again.
  const onLineTry = !!lineTry && !!variation && variation.moves === lineTry.moves && variation.idx === lineTry.moves.length
  const lineTryReview = onLineTry ? varReviews[variation.idx - 1] : undefined
  const canRetryLineMove = !!lineTryReview && RETRY_STOP_CLASSES.has(lineTryReview.cls)
  const retryLineMove = () => {
    if (!lineTry) return
    setLinePlaying(false)
    setVariation(lineTry.prev)
    setLineTry(null)
  }
  // The move that led to the current position, in the game or in the side line.
  const shownMove = mainMove ?? varMove

  // Eval shown on the bar: live engine if running, else the review's eval of the position, or
  // in a side line the eval its moves were graded with. The engine gives no line once the game
  // is over (mate, stalemate), so that's read off the board.
  const storedEval = !variation ? positions[ply] : undefined
  const lineEval = variation ? (variation.idx === 0 ? positions[variation.basePly] : varAfter[variation.idx - 1]) : undefined
  const barScore = live.lines[0] ?? (storedEval ?? lineEval)?.lines[0] ?? terminalEval(fen)?.lines[0]

  // ---- Navigation ----
  const goto = useCallback(
    (p: number, sound = true) => {
      const target = Math.max(0, Math.min(n, p))
      setLinePlaying(false)
      setMistakeIn(null)
      setVariation(null)
      setPly(target)
      if (sound && target > 0 && target !== ply) playSound(soundForSan(parsed.moves[target - 1].san))
      // Moving through the game yourself pauses the guided review; landing on a stop shows it.
      if (walk) {
        setRetry(null)
        setWalk({ playing: false, stop: reviews && isStop(reviews, target, myColor) ? target : null, done: false })
      }
    },
    [n, ply, parsed.moves, walk, reviews, myColor],
  )

  const step = useCallback(
    (dir: 1 | -1) => {
      setLinePlaying(false)
      if (variation) {
        const idx = variation.idx + dir
        if (idx < 0) return setVariation(null)
        if (idx > variation.moves.length) return
        setVariation({ ...variation, idx })
        if (dir === 1) playSound(soundForSan(variation.moves[idx - 1].san))
        if (walk?.playing) setWalk({ ...walk, playing: false })
        return
      }
      goto(ply + dir)
    },
    [variation, ply, goto, walk],
  )

  // Your own line has undo and redo. Undoing its first move keeps the line, so redo can bring it back.
  const canUndo = !!variation && variation.idx > 0
  const canRedo = !!variation && variation.idx < variation.moves.length
  const undo = () => canUndo && step(-1)
  const redo = () => canRedo && step(1)
  /** Off the line, back to the game where it left. */
  const backToGame = () => {
    setLinePlaying(false)
    setVariation(null)
  }

  /** Play an engine line from the current position as a variation. */
  const playLine = useCallback((pv: string[]) => {
    const base = variation ?? { basePly: ply, moves: [], idx: 0 }
    const moves = [...base.moves.slice(0, base.idx), ...playOut(fen, pv.slice(0, 12))]
    if (moves.length === base.idx) return
    // The move picked is the one to look at, whatever it's worth: only what follows it gets mended.
    setVariation({ basePly: base.basePly, moves, idx: base.idx + 1, engine: { from: base.idx + 1, max: moves.length } })
    playSound(soundForSan(moves[base.idx].san))
  }, [fen, variation, ply])

  // Phones: swipe left for the next move, right for the previous one (as if paging through the game).
  const boardColumn = useRef<HTMLDivElement>(null)
  /** Phones: the review's buttons are in the footer, so bring the board back up when it starts or moves on. */
  const showBoard = () => {
    if (!window.matchMedia('(min-width: 1024px)').matches) scroller().scrollTo({ top: 0, behavior: scrollBehavior() })
  }
  useSwipe(boardColumn, (dir) => step(dir === 'left' ? 1 : -1))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (e.shiftKey) redo()
        else undo()
        return e.preventDefault()
      }
      // Cmd+F and friends belong to the browser.
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'ArrowRight') step(1)
      else if (e.key === 'ArrowLeft') step(-1)
      else if (e.key === 'ArrowUp' || e.key === 'Home') goto(0)
      else if (e.key === 'ArrowDown' || e.key === 'End') goto(n)
      else if (e.key === 'f') setOrientation((o) => (o === 'white' ? 'black' : 'white'))
      else if (e.key === 'n' && nextId) goNext()
      else if (e.key === ' ' && live.lines[0]) {
        e.preventDefault()
        playLine([live.lines[0].pv[0]])
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // ---- User moves on the board ----
  const applyUserMove = (from: string, to: string, promotion?: Promotion) => {
    setMistakeIn(null)
    const c = new Chess(fen)
    let mv
    try {
      mv = c.move({ from, to, promotion: promotion ?? 'q' })
    } catch {
      playSound('error')
      return
    }
    const uci = moveToUci(mv)

    // A retry: the piece stays where it was put, and the move is graded like any side line.
    // Once the line is on the board (shown, or after a solve), moves guess its next parts instead.
    if (retry && retryTarget && !retry.shown && !tried) {
      playSound(soundForSan(mv.san))
      setVariation({ basePly: retryTarget.ply - 1, moves: [{ uci, san: mv.san, fen: c.fen(), from, to }], idx: 1 })
      setRetry({ ply: retry.ply, shown: false })
      return
    }
    if (walk?.playing) setWalk({ ...walk, playing: false })

    // Following the game move just advances the mainline.
    if (!variation && ply < n && moveToUci(parsed.moves[ply]) === uci) {
      goto(ply + 1)
      return
    }
    playSound(soundForSan(mv.san))
    setLinePlaying(false)
    // Playing a line's next move keeps the line. Nothing answers by itself: both sides' moves
    // are yours to play, with the arrow showing the best one.
    if (variation && variation.moves[variation.idx]?.uci === uci) {
      setVariation({ ...variation, idx: variation.idx + 1 })
      return
    }
    const base = variation ?? { basePly: ply, moves: [], idx: 0 }
    const moves = [...base.moves.slice(0, base.idx), { uci, san: mv.san, fen: c.fen(), from, to }]
    setVariation({ basePly: base.basePly, moves, idx: moves.length })
    setLineTry({ prev: variation, moves })
  }

  // ---- Guided review and retries ----
  const retryQueue = useMemo(() => mistakesIn(reviews ?? [], myColor), [reviews, myColor])

  // Play the game a move at a time, pausing on each of your notable moves.
  useEffect(() => {
    if (!walk?.playing || !reviews) return
    const t = setTimeout(() => {
      const next = ply + 1
      if (next > n) return setWalk({ playing: false, stop: null, done: true })
      setVariation(null)
      setPly(next)
      playSound(soundForSan(parsed.moves[next - 1].san))
      if (isStop(reviews, next, myColor)) setWalk({ playing: false, stop: next, done: false })
    }, gameMs)
    return () => clearTimeout(t)
  }, [walk, ply, n, reviews, parsed.moves, myColor, gameMs])

  /** Put a finished full review in place of the quick one, before going through its moves. Returns the moves to go through. */
  const takeRefined = () => {
    const record = refined.current
    if (!record) return reviews
    refined.current = null
    saveReviews([record])
    return record.moves
  }
  const startWalk = () => {
    takeRefined()
    track('guided_review_started')
    setTab('review')
    setDrill(null)
    setRetry(null)
    setVariation(null)
    setPly(0)
    if (game.userColor) setOrientation(game.userColor)
    setWalk({ playing: true, stop: null, done: false })
    showBoard()
  }
  /** Browsing on your own, play the review on from the move you're on (a phone's Review button, or Enter). */
  const reviewFromHere = () => {
    takeRefined()
    track('guided_review_started', { from: 'here' })
    setTab('review')
    setDrill(null)
    setRetry(null)
    setLinePlaying(false)
    if (variation) {
      setPly(variation.basePly)
      setVariation(null)
    }
    setWalk({ playing: true, stop: null, done: false })
    showBoard()
  }
  const exitGuide = () => {
    setLinePlaying(false)
    setWalk(null)
    setDrill(null)
    setRetry(null)
    setVariation(null)
  }
  /** Out of the guide to the summary, at the top of the page. */
  const backToSummary = () => {
    exitGuide()
    setPly(0)
    scroller().scrollTo({ top: 0 })
  }
  /** Retry the move at `p` from the position before it. */
  const retryAt = (p: number) => {
    setLinePlaying(false)
    setMistakeIn(null)
    setVariation(null)
    setPly(p - 1)
    setRetry({ ply: p, shown: false })
    showBoard()
  }
  /** Retry mistakes: the mistake at `p` is played on the board first, for a look before its retry. */
  const mistakeAt = (p: number) => {
    setLinePlaying(false)
    setRetry(null)
    setVariation(null)
    setPly(p - 1)
    setMistakeIn(p)
    showBoard()
  }
  useEffect(() => {
    if (mistakeIn === null) return
    // Stepping or moving in that beat takes over (and clears it).
    if (ply !== mistakeIn - 1 || variation || retry) return
    const t = setTimeout(() => {
      setPly(mistakeIn)
      playSound(soundForSan(parsed.moves[mistakeIn - 1].san))
      setMistakeIn(null)
    }, unseenMs)
    return () => clearTimeout(t)
  }, [mistakeIn, ply, variation, retry, parsed.moves, unseenMs])
  const startDrill = () => {
    const moves = takeRefined() ?? []
    const queue = mistakesIn(moves, myColor)
    if (queue.length === 0) return
    track('retry_mistakes_started')
    setTab('review')
    setWalk(null)
    setDrill({ queue, idx: 0 })
    setOrientation(colorName(moves[queue[0] - 1].color))
    mistakeAt(queue[0])
  }
  /** Put a line on the board from the position before move `p`, showing its first move. */
  const showLineFrom = (basePly: number, ucis: string[]) => {
    const moves = playOut(parsed.fens[basePly], ucis.slice(0, LINE_MOVES))
    if (!moves.length) return
    setLinePlaying(false)
    setPly(basePly)
    setVariation({ basePly, moves, idx: 1, engine: { from: 1, max: LINE_MOVES } })
    playSound(soundForSan(moves[0].san))
    showBoard()
  }
  const showBest = () => {
    const p = retry?.ply ?? stopPly
    const target = p ? reviews?.[p - 1] : undefined
    if (!p || !target?.bestUci) return
    track('retry_best_shown')
    setRetry({ ply: p, shown: true })
    showLineFrom(p - 1, target.bestPv?.length ? target.bestPv : [target.bestUci])
  }
  /** A great or brilliant move: the engine's line after it. */
  const showWhy = () => {
    const p = walk?.stop
    if (!p) return
    const pv = positions[p]?.lines[0]?.pv ?? []
    showLineFrom(p - 1, [moveToUci(parsed.moves[p - 1]), ...pv])
  }
  // An engine's line is rated like any side line, and where the review finds one of its later
  // moves an inaccuracy or worse, the better line it found takes over from there (mendLine).
  // Only ahead of the move on the board: what has been played stays as it was. Before the page
  // is drawn, so the label that set it off is never seen.
  useLayoutEffect(() => {
    if (!variation?.engine) return
    const { from, max } = variation.engine
    const mended = mendLine(variation.moves.map((m) => m.uci), varReviews, Math.max(from, variation.idx), max)
    if (mended) setVariation({ ...variation, moves: playOut(parsed.fens[variation.basePly], mended) })
  }, [variation, varReviews, parsed])
  // The line plays on by itself, and stops at its end or when you step yourself.
  // An engine's line waits a little for its next move to be rated, so a move that gets mended
  // isn't played first.
  const nextRated = !variation?.engine || !savedAnalysis || !!varReviews[variation.idx]
  useEffect(() => {
    if (!linePlaying || !variation || variation.idx >= variation.moves.length) return
    const t = setTimeout(() => {
      setVariation({ ...variation, idx: variation.idx + 1 })
      if (variation.idx + 1 >= variation.moves.length) setLinePlaying(false)
      playSound(soundForSan(variation.moves[variation.idx].san))
    }, nextRated ? unseenMs : LINE_WAIT_MS)
    return () => clearTimeout(t)
  }, [linePlaying, variation, nextRated, unseenMs])
  const lineAtEnd = !!variation && variation.idx >= variation.moves.length
  const lineState = variation && variation.moves.length > 1 ? { playing: linePlaying && !lineAtEnd, atEnd: lineAtEnd } : undefined
  const toggleLine = () => {
    if (lineState?.playing || !variation) return setLinePlaying(false)
    track('line_played')
    // Played already: from the top, the position before the line's first move.
    if (variation.idx >= variation.moves.length) setVariation({ ...variation, idx: 0 })
    setLinePlaying(true)
  }

  const continueGuide = () => {
    if (drill) {
      const idx = drill.idx + 1
      if (idx >= drill.queue.length) return backToSummary()
      setDrill({ ...drill, idx })
      return mistakeAt(drill.queue[idx])
    }
    const from = retry?.ply ?? walk?.stop ?? ply
    setLinePlaying(false)
    setRetry(null)
    setVariation(null)
    setPly(from)
    setWalk({ playing: true, stop: null, done: false })
    showBoard()
  }

  // ---- Board decorations ----
  const lastMove: [string, string] | undefined = varMove
    ? [varMove.from, varMove.to]
    : variation && variation.basePly > 0
      ? [parsed.moves[variation.basePly - 1].from, parsed.moves[variation.basePly - 1].to]
      : mainMove
        ? [mainMove.from, mainMove.to]
        : undefined

  const shapes: DrawShape[] = []
  const highlights = new Map<string, string>()
  const showHuman = settings.humanMoves && retry === null
  // The arrow belongs to the position it was picked in; stepping on drops it.
  const hoverHuman = humanPick?.fen === fen ? humanPick.uci : null
  if (showHuman && hoverHuman) {
    const h = parseUci(hoverHuman)
    shapes.push({ orig: h.from as Key, dest: h.to as Key, brush: 'human' })
  }
  // While retrying, and on a side-line move you could retry, the better move stays hidden too.
  const spoilers = offGame && (!retry || retry.shown) && !canRetryLineMove
  // The card's text follows the arrows: no "Best was Nf3." while they're hidden.
  const cardReview = review && !spoilers ? { ...review, coach: withoutAnswer(review.coach, review.bestSan) } : review
  // A bad move of yours in the game names the reply that shows what was wrong with it and what it
  // cost, as the card for a retry does: no such card says the label alone. It goes by the move the
  // card is about, not the one on the board: "Retry mistakes" opens a move early, and a reply that
  // came with the mistake would push the buttons down as you reach for them.
  const replyFor = (move: MoveReview | undefined): CardReply => {
    const uci = move && replyToBadMove(move, positions[move.ply], myColor)
    if (!uci) return {}
    const [before, after] = [positions[move.ply - 1]?.lines[0], positions[move.ply]?.lines[0]]
    return {
      reply: uciLineToSan(move.fenAfter, [uci])[0],
      evals: before && after ? [formatEval(before), formatEval(after)] : undefined,
    }
  }
  const cardReply = retry ? {} : replyFor(mainReview)
  if (review && shownMove) {
    shapes.push({ orig: shownMove.to as Key, customSvg: { html: classBadgeSvg(review.cls), center: 'orig' } })
    highlights.set(shownMove.from, `cls-${review.cls}`)
    highlights.set(shownMove.to, `cls-${review.cls}`)
    if (spoilers && SHOW_BETTER.has(review.cls) && review.bestUci && review.bestUci !== review.uci && settings.showBestArrow) {
      const b = parseUci(review.bestUci)
      shapes.push({ orig: b.from as Key, dest: b.to as Key, brush: 'good' })
    }
  }
  // A hint marks the piece to move and nothing more; it goes once you've tried a move.
  if (retry?.hint && !variation && retryTarget?.bestUci) highlights.set(parseUci(retryTarget.bestUci).from, 'hint')
  // A try that falls short: the reply that punishes it.
  const triedVerdict = triedReview ? retryVerdict(triedReview.cls) : null
  // Once graded, the line after the try goes on the board too, to step through like "Best move"
  // does: after a solve it shows the idea, after a miss how it gets punished.
  const afterPv = triedVerdict ? varAfter[0]?.lines[0]?.pv : undefined
  useEffect(() => {
    if (triedVerdict === 'solved') playSound('correct')
  }, [triedVerdict])
  useEffect(() => {
    if (!afterPv?.length) return
    setVariation((v) => {
      if (!v || v.moves.length !== 1) return v
      const moves = [...v.moves, ...playOut(v.moves[0].fen, afterPv.slice(0, LINE_MOVES - 1))]
      return { ...v, moves, engine: { from: 1, max: LINE_MOVES } }
    })
  }, [afterPv])
  const replyUci = triedVerdict && triedVerdict !== 'solved' ? varAfter[0]?.lines[0]?.pv[0] : undefined
  // The arrow marks the reply while the try is on the board; stepping on plays it.
  // A bad move of yours in the game gets the same arrow, but not while the review plays on or the
  // drill is still on the position before it. Off the game the best-move arrow shows the reply, if it's on.
  const showsReply = !retry && !(offGame && settings.showBestArrow) && !linePlaying && !walk?.playing && mistakeIn === null
  const badMoveReply = showsReply ? replyToBadMove(review, storedEval ?? lineEval, myColor) : undefined
  const punishing = retry ? (variation?.idx === 1 ? replyUci : undefined) : badMoveReply
  if (settings.showReplyArrow && punishing) {
    const r = parseUci(punishing)
    shapes.push({ orig: r.from as Key, dest: r.to as Key, brush: 'reply' })
  }
  // What the game's own move threatens, protects or looks at. Your bad moves have the reply's arrow
  // instead. Not in a retry, where the opponent's threat would be a hint, and not while the review
  // rushes through the game: an arrow would be gone before it's read.
  const point = useMemo(() => {
    const [before, after] = [positions[ply - 1], positions[ply]]
    return mainReview && before && after ? pointArrows(mainReview, before, after, reviews?.[ply - 2]) : []
  }, [mainReview, positions, reviews, ply])
  const rushing = !!walk?.playing && pace === 'fast'
  if (settings.showPointArrow && !retry && mistakeIn === null && !rushing && !isBadMoveOfYours(mainReview, myColor))
    for (const [from, to] of point) shapes.push({ orig: from, dest: to, brush: 'point' })
  // The live engine draws the best move; before it has one, the eval the line's last move was graded with.
  const arrowSource = live.lines[0]?.pv?.[0] ? live.lines : (lineEval?.lines ?? [])
  // A try being graded waits for its verdict, which has an arrow of its own if it falls short.
  const showBestMove = offGame && !linePlaying && !punishing && !(tried && !triedVerdict)
  if (settings.showBestArrow && showBestMove && arrowSource[0]?.pv?.[0]) {
    const b = parseUci(arrowSource[0].pv[0])
    shapes.push({ orig: b.from as Key, dest: b.to as Key, brush: 'best' })
  }

  // A retry takes one move at a time: "Try again" clears it for the next. Once its line is on
  // the board (the best line, or the line after a graded try), you can play on into it to guess
  // its next moves, but not replace the move being retried.
  const lineOnBoard = !!variation && variation.idx >= 1 && (retry?.shown || (!!triedVerdict && variation.moves.length > 1))
  const canMove = retry ? (!retry.shown && !tried) || lineOnBoard : true
  // Every legal move in the position: worth keeping while the page re-renders around it.
  const dests = useMemo(() => (canMove && !chess.isGameOver() ? legalDests(chess) : undefined), [chess, canMove])

  // ---- Clocks ----
  const clockAt = (color: 'w' | 'b') => {
    if (clocks.length === 0) return null
    const p = variation ? variation.basePly : ply
    const firstIdx = parsed.startFen.split(' ')[1] === color ? 0 : 1
    let last: number | null = null
    for (let i = firstIdx; i < Math.min(p, clocks.length); i += 2) last = clocks[i]
    return last
  }

  // ---- Guided review panel ----
  const summary = savedAnalysis?.summary

  // Swap in the refined review only from the summary, so labels never change under a move being looked at.
  const atSummary = ply === 0 && !variation && retry === null && !walk?.playing
  useEffect(() => {
    if (refining || !atSummary || !refined.current) return
    const record = refined.current
    refined.current = null
    saveReviews([record])
  }, [refining, atSummary])
  let guideView: GuideView | null = null
  if (retry && retryTarget) {
    if (retry.shown) guideView = { kind: 'shown', target: retryTarget }
    else if (!tried) guideView = { kind: 'ask', target: retryTarget, hinted: !!retry.hint }
    else if (!triedReview || !triedVerdict) guideView = { kind: 'grading', san: tried.san }
    else {
      const before = positions[retryTarget.ply - 1]?.lines[0]
      const after = varAfter[0]?.lines[0]
      guideView = {
        kind: 'graded',
        target: retryTarget,
        tried: triedReview,
        verdict: triedVerdict,
        reason: noteUnderHeadline({ ...triedReview, coach: withoutAnswer(triedReview.coach, triedReview.bestSan) }),
        reply: replyUci ? uciLineToSan(triedReview.fenAfter, [replyUci])[0] : undefined,
        evals: before && after ? [formatEval(before), formatEval(after)] : undefined,
      }
    }
  } else if (drill && stopPly) {
    const atStop = reviews?.[stopPly - 1]
    if (atStop) guideView = { kind: 'stop', review: { ...atStop, coach: withoutAnswer(atStop.coach, atStop.bestSan) }, showingWhy: false, ...replyFor(atStop) }
  } else if (walk) {
    const atStop = walk.stop !== null ? reviews?.[walk.stop - 1] : undefined
    if (walk.playing) guideView = { kind: 'playing', review: mainReview && cardReview }
    else if (atStop) {
      const hide = RETRY_STOP_CLASSES.has(atStop.cls)
      guideView = { kind: 'stop', review: hide ? { ...atStop, coach: withoutAnswer(atStop.coach, atStop.bestSan) } : atStop, showingWhy: !!variation, ...replyFor(atStop) }
    }
    else if (walk.done && ply === n) {
      const side = (c: 'w' | 'b') => {
        const p = c === 'w' ? game.white : game.black
        return {
          name: p.name,
          you: game.userColor === colorName(c),
          accuracy: summary?.accuracy[colorName(c)] ?? null,
          playedLike: summary ? playedLike(summary, colorName(c), p.rating) : null,
        }
      }
      guideView = { kind: 'done', players: [side('w'), side('b')] }
    } else guideView = { kind: 'paused', review: cardReview }
  }
  // A move you played off the line takes over the panel until you step away from it.
  if (guideView && onLineTry && variation) {
    const san = variation.moves[variation.idx - 1].san
    guideView = !lineTryReview
      ? { kind: 'grading', san }
      : {
          kind: 'lineMove',
          // A move worth retrying keeps the better move hidden, like a retry does.
          review: canRetryLineMove ? { ...lineTryReview, coach: withoutAnswer(lineTryReview.coach, lineTryReview.bestSan) } : lineTryReview,
          canRetry: canRetryLineMove,
        }
  }
  const guideTitle = drill ? `Retry ${drill.idx + 1} / ${drill.queue.length}` : retry ? 'Retry' : 'Game review'
  const guideProps = guideView && {
    view: guideView,
    title: guideTitle,
    continueLabel: drill ? (drill.idx + 1 >= drill.queue.length ? 'Finish' : 'Next') : undefined,
    onPlay: continueGuide,
    onPause: () => walk && setWalk({ ...walk, playing: false }),
    onRetry: () => stopPly && retryAt(stopPly),
    onBest: showBest,
    onHint: () => {
      if (!retry) return
      track('retry_hint_shown')
      setRetry({ ...retry, hint: true })
    },
    onShowWhy: showWhy,
    line: lineState,
    onPlayLine: toggleLine,
    onTryAgain: () => retry && retryAt(retry.ply),
    onRetryLineMove: retryLineMove,
    onContinue: continueGuide,
    onSummary: backToSummary,
    onRetryMistakes: retryQueue.length > 0 ? startDrill : undefined,
    // Retry mistakes started from the summary, so leaving it goes back there.
    onExit: drill ? backToSummary : exitGuide,
    onNextGame: nextGame ? goNext : undefined,
  }
  const guidePanel = guideProps ? <GuidedPanel {...guideProps} /> : null

  // Enter goes on to the next moment: from a stop or a retry, the summary, or a move of the game.
  // Your own line and the end of the review leave the key alone.
  let nextMoment: (() => void) | null = null
  if (reviews) {
    if (guideView) nextMoment = guideView.kind === 'done' ? null : continueGuide
    else if (!variation && ply < n) nextMoment = refining ? null : ply === 0 ? startWalk : reviewFromHere
  }
  // On its way there already, or still grading a try: nothing to skip.
  const busy = guideView?.kind === 'playing' || guideView?.kind === 'grading'
  // Whether the focus was moved with Tab since the last click.
  const tabbed = useRef(false)
  useEffect(() => {
    const onPointer = () => {
      tabbed.current = false
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') tabbed.current = true
      if (e.key !== 'Enter' || e.metaKey || e.ctrlKey || e.altKey || !nextMoment || !(e.target instanceof Element)) return
      if (e.target.closest('input, textarea, select')) return
      // A button reached with Tab takes the key itself. One clicked with the mouse has the focus too, but doesn't.
      // (:focus-visible can't tell them apart: it matches a clicked button as soon as a key goes down.)
      if (tabbed.current && e.target.closest('button, a')) return
      e.preventDefault()
      if (!e.repeat && !busy) nextMoment()
    }
    window.addEventListener('pointerdown', onPointer)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onPointer)
      window.removeEventListener('keydown', onKey)
    }
  })

  // ---- Phones: a top bar with the way back, and the review's buttons in a footer ----
  /** A phone on its side: everything else goes beside the board, rather than under or over it. */
  const beside = useSideways()
  /** An upright phone's sheet covers the board, so picking a move or line in it closes it. */
  const closeSheet = useCallback(() => {
    if (!beside && !window.matchMedia('(min-width: 1024px)').matches) setTab('review')
  }, [beside])
  const pickMove = useCallback(
    (p: number) => {
      goto(p)
      closeSheet()
    },
    [goto, closeSheet],
  )
  const pickLine = useCallback(
    (pv: string[]) => {
      playLine(pv)
      closeSheet()
    },
    [playLine, closeSheet],
  )
  /** Play the position on the board out against a bot, as the side at the bottom. */
  const playOn = () => {
    track('play_from_here')
    playSound('notify')
    const at = new URLSearchParams({ ply: String(variation ? variation.basePly : ply), o: orientation[0] })
    navigate(playFromHere({ fen, color: orientation, rating: game.userColor && game[game.userColor].rating, back: `/review/${encodeURIComponent(game.id)}?${at}` }))
  }
  /** The game, its review and the position on the board, as text for any AI chat. */
  const aiPrompt = () =>
    gamePrompt({
      game,
      parsed,
      reviews,
      summary: savedAnalysis?.summary,
      positions,
      ply,
      fen,
      variation: variation ? { basePly: variation.basePly, sans: variation.moves.map((m) => m.san), idx: variation.idx } : null,
    })
  const openMoves = () => {
    setListed('moves')
    setTab('moves')
  }
  const menu: MenuItem[] = [
    { label: 'Flip board', icon: ArrowUpDown, onClick: () => setOrientation((o) => (o === 'white' ? 'black' : 'white')) },
    ...(chess.isGameOver() ? [] : [{ label: 'Play from here vs a bot', icon: Bot, onClick: playOn }]),
    ...(nextGame ? [{ label: `Next game: ${opponentLabel(nextGame)}`, icon: StepForward, onClick: goNext }] : []),
    { label: 'Moves and engine lines', icon: List, onClick: openMoves, phoneOnly: true },
  ]
  const reviewMenu = <ReviewMenu items={menu} game={game} analysis={savedAnalysis} ply={variation ? variation.basePly : ply} orientation={orientation} aiPrompt={aiPrompt} />
  const finishingTitle = refining
    ? `${
        savedAnalysis.depth < settings.analysisDepth
          ? `This game was first reviewed quickly in the background (depth ${savedAnalysis.depth}).`
          : 'This review is from an older version, which scored endgames less reliably.'
      } It's being checked again at depth ${redoAt ?? settings.analysisDepth}, which can change some labels.`
    : undefined
  // A running review says so in the same words wherever it shows. Someone new read the old thin
  // bar ("Analysing positions", then a greyed "Finishing 40%" button) as a review that didn't work.
  const waiting = !progress
    ? null
    : reviewing
      ? { title: 'Reviewing your game', note: 'Please wait, this can take a minute.', fraction: reviewFraction(progress) }
      : { title: 'Finishing your review', note: "Please wait, Start review appears when it's done.", fraction: reviewFraction(progress) }
  /** On the summary, the redo of a quick review stands where the buttons that wait for it will be. */
  const startWait = refining && waiting && ply === 0 && !variation ? <ReviewWait {...waiting} compact hint={finishingTitle} className="min-w-0 flex-1" /> : null
  /** While you're on a line of your own: take moves back, put them back, or return to the game. */
  const lineControls = (
    <>
      <button className="btn-ghost h-12 flex-1 text-base lg:w-32 lg:flex-none" onClick={undo} disabled={!canUndo} title="Undo (Ctrl or Cmd+Z)">
        <Undo2 className="h-5 w-5" aria-hidden />
        Undo
      </button>
      <button className="btn-ghost h-12 flex-1 text-base lg:w-32 lg:flex-none" onClick={redo} disabled={!canRedo} title="Redo (Ctrl or Cmd+Shift+Z)">
        <Redo2 className="h-5 w-5" aria-hidden />
        Redo
      </button>
      {/* The guide has its own way on: Try again, Best move or Next. */}
      {!guideProps && (
        <button className="btn-primary h-12 flex-1 whitespace-nowrap lg:flex-none lg:px-4" onClick={backToGame}>
          Back to game
        </button>
      )}
    </>
  )
  const arrows = (
    <div className="flex w-24 shrink-0 gap-1 [&>button]:flex-1">
      <NavButton icon={ChevronLeft} title="Back (←)" onClick={() => step(-1)} repeat />
      <NavButton icon={ChevronRight} title="Forward (→)" onClick={() => step(1)} repeat />
    </div>
  )
  let footer: ReactNode
  if (guideProps) {
    const playing = guideProps.view.kind === 'playing' || guideProps.view.kind === 'paused'
    footer = (
      <>
        {playing && arrows}
        {drill && (
          <button className="btn-ghost shrink-0 px-3" onClick={backToSummary} aria-label="Back to summary" title="Back to summary">
            <ArrowLeft className="h-5 w-5" aria-hidden />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <GuidedActions {...guideProps} compact={!!drill} />
        </div>
      </>
    )
  } else if (reviewing) {
    // What the review is doing is said under the board; the game can be stepped through meanwhile.
    footer = (
      <div className="flex flex-1 justify-center gap-2">
        <NavButton icon={ChevronLeft} title="Back (←)" onClick={() => step(-1)} repeat />
        <NavButton icon={ChevronRight} title="Forward (→)" onClick={() => step(1)} repeat />
      </div>
    )
  } else if (!summary) {
    footer = (
      <>
        {arrows}
        <button className="btn-primary flex-1 py-2.5" onClick={() => startReview()}>
          {error ? 'Try the review again' : 'Start review'}
        </button>
      </>
    )
  } else if (variation) {
    footer = lineControls
  } else if (ply === 0) {
    footer = startWait ?? (
      <>
        <button className="btn-primary flex-1 py-3 text-base font-bold shadow-[0_4px_0_var(--accent-ledge)]" onClick={startWalk}>
          Start review
        </button>
        {retryQueue.length > 0 && (
          <button className="btn-ghost flex-1 whitespace-nowrap py-3" onClick={startDrill}>
            Retry mistakes ({retryQueue.length})
          </button>
        )}
      </>
    )
  } else {
    footer = (
      <>
        {arrows}
        <button className="btn-ghost flex-1 py-2.5" onClick={() => goto(0)}>
          Summary
        </button>
        {ply === n && nextGame ? (
          <button className="btn-primary flex-1 py-2.5" onClick={goNext}>
            Next game
          </button>
        ) : (
          <button className="btn-primary flex-1 py-2.5" onClick={reviewFromHere} disabled={refining} title="Play the review on from this move">
            {!finishing && <Play className="h-4 w-4" aria-hidden />}
            {finishing ?? 'Review'}
          </button>
        )}
      </>
    )
  }

  /** The side line on the board, move by move. */
  const lineMoves = variation && (
    <div className="flex items-center gap-1 font-mono text-[13px] whitespace-nowrap lg:flex-wrap">
      <span className="shrink-0 pr-1 font-sans text-xs text-muted">{retry ? 'Line' : 'Your line'}</span>
      {variation.moves.map((m, i) => (
        <button
          key={i}
          onClick={() => setVariation({ ...variation, idx: i + 1 })}
          className={`flex h-8 shrink-0 items-center gap-1 rounded px-1.5 lg:h-6 ${i + 1 === variation.idx ? 'bg-accent/25 font-semibold' : i >= variation.idx ? 'text-muted' : ''}`}
        >
          {varReviews[i] ? (
            <ClassIcon cls={varReviews[i]!.cls} size={14} />
          ) : (
            savedAnalysis && <span className="h-3.5 w-3.5 animate-pulse rounded-full bg-black/10 dark:bg-white/15" title="Rating this move…" />
          )}
          {m.san}
        </button>
      ))}
    </div>
  )
  // Phones show one thing at a time: the summary, the board, or a sheet with the moves. On its side, a
  // phone keeps the board and shows the summary, what's said about the move, or the moves beside it.
  const phoneSheet = tab !== 'review'
  const phoneSummary = !phoneSheet && !!summary && ply === 0 && !variation && !guideProps
  useHoldScroll(boardColumn, beside ? 'beside' : phoneSummary)
  // There the text scrolls in its panel: what's said about the next move is read from its first line.
  const panel = useRef<HTMLDivElement>(null)
  const guideKind = guideView?.kind
  useLayoutEffect(() => {
    // The engine's lines stay where they are, to follow one from move to move.
    if (panel.current && !phoneSheet) panel.current.scrollTop = 0
  }, [fen, guideKind, phoneSummary, phoneSheet])

  const whiteWins = useMemo(() => positions.map(whiteWin), [positions])
  // The positions up to the shown one, side line included: for the opening it's in and the pieces captured.
  const shownFens = useMemo(
    () => [...parsed.fens.slice(0, (variation ? variation.basePly : ply) + 1), ...(variation ? variation.moves.slice(0, variation.idx).map((m) => m.fen) : [])],
    [parsed.fens, variation, ply],
  )
  const captured = useMemo(() => capturedPieces(shownFens), [shownFens])
  const balance = useMemo(() => materialBalance(chess), [chess])
  const materialOf = (color: 'w' | 'b') => ({ captured: captured[color], lead: color === 'w' ? balance : -balance })
  const topPlayer = orientation === 'white' ? 'b' : 'w'
  const bottomPlayer = orientation === 'white' ? 'w' : 'b'

  // The same pieces under the board on an upright phone and beside it on one held sideways.
  const topBar =
    beside && phoneSheet ? (
      // The switch goes up here, so the moves get the panel's whole height.
      <PhoneTopBar
        title={
          <div className="flex w-fit rounded-md bg-black/5 p-1 dark:bg-white/5">
            {(['moves', 'engine'] as const).map((l) => (
              <button
                key={l}
                onClick={() => setListed(l)}
                aria-pressed={listed === l}
                className={`h-8 rounded px-4 capitalize ${listed === l ? 'bg-white shadow-sm dark:bg-white/15' : 'text-muted'}`}
              >
                {l}
              </button>
            ))}
          </div>
        }
        onBack={() => setTab('review')}
        close
        backLabel="Close"
      >
        {reviewMenu}
      </PhoneTopBar>
    ) : (
      <PhoneTopBar
        title={opponentLabel(game)}
        note={guideProps && guideTitle}
        onBack={guideProps ? guideProps.onExit : () => navigate(backTo())}
        close={!!guideProps}
        backLabel={!guideProps ? undefined : drill ? 'Back to summary' : 'Exit the review'}
      >
        {reviewMenu}
      </PhoneTopBar>
    )
  const board = (
    <Board
      fen={fen}
      orientation={orientation}
      lastMove={lastMove}
      check={chess.inCheck()}
      turnColor={turnColor}
      dests={dests}
      onMove={applyUserMove}
      shapes={shapes}
      highlights={highlights}
    />
  )
  // Retry mistakes on a phone is just the board, the puzzle and the footer.
  // Off the game, your line takes the strip's place; the footer has undo and redo unless the guide needs it.
  const lineShown = !!variation && (!retry || lineOnBoard)
  const phoneMoves = lineShown ? (
    <div className="flex items-center gap-1">
      <div className="no-scrollbar min-w-0 flex-1 overflow-x-auto" data-no-swipe>
        {lineMoves}
      </div>
      {guideProps && (
        <>
          <button className="btn-ghost h-12 w-14 shrink-0 px-0 short:h-11" onClick={undo} disabled={!canUndo} aria-label="Undo" title="Undo">
            <Undo2 className="h-6 w-6" aria-hidden />
          </button>
          <button className="btn-ghost h-12 w-14 shrink-0 px-0 short:h-11" onClick={redo} disabled={!canRedo} aria-label="Redo" title="Redo">
            <Redo2 className="h-6 w-6" aria-hidden />
          </button>
        </>
      )}
    </div>
  ) : (
    !drill && <MoveStrip sans={sans} reviews={reviews} ply={ply} startsWithBlack={startsWithBlack} onSelect={goto} />
  )
  // What the review says about the move; its buttons are in the footer.
  const phoneNote = guideProps ? (
    (guideProps.view.kind !== 'playing' && guideProps.view.kind !== 'paused') || guideProps.view.review ? (
      <div className={['ask', 'grading', 'shown', 'done'].includes(guideProps.view.kind) ? 'rounded-lg bg-black/5 p-3 dark:bg-white/5' : ''}>
        <GuidedBody view={guideProps.view} />
      </div>
    ) : null
  ) : (
    cardReview && <CoachCard review={cardReview} {...(cardReview && review === mainReview ? cardReply : {})} />
  )
  // A first review says that it's running here, where its comments on the moves will be.
  const phoneWait = reviewing && waiting && (
    <div className="rounded-lg bg-black/5 p-3 dark:bg-white/5">
      <ReviewWait {...waiting} />
    </div>
  )
  // Off the game a phone gets the engine's best line; the Moves sheet has them all.
  const phoneEngine = offGame && !drill && tab === 'review' && liveOn && !chess.isGameOver() && (
    <EngineLines compact fen={fen} lines={live.lines} depth={live.depth} running={live.running} onPlayLine={playLine} />
  )
  const errorBox = error && (
    <div className="rounded-md bg-red-500/10 p-3 text-sm text-[var(--ink-blunder)]">
      {error}{' '}
      <button className="underline" onClick={() => startReview()}>
        Retry
      </button>
    </div>
  )
  const summaryCard = summary && (
    <ReviewSummary
      game={game}
      summary={summary}
      moves={savedAnalysis?.moves ?? []}
      positions={positions}
      onKeyMoment={(p) => {
        goto(p)
        showBoard()
      }}
    />
  )

  const evalGraph = <EvalGraph whiteWin={whiteWins} moves={reviews ?? NO_REVIEWS} ply={variation ? variation.basePly : ply} onSelect={pickMove} />
  const moveList = (
    // The key starts the list over, at the current move: a phone has it ready but hidden, where it can't scroll,
    // and beside the board your own line takes some of its height.
    <MoveList
      key={beside && lineShown ? 'line' : tab}
      sans={sans}
      reviews={reviews}
      ply={variation ? variation.basePly : ply}
      startsWithBlack={startsWithBlack}
      onSelect={pickMove}
    />
  )
  const engineBox = (
    <>
      <div className="mb-1 flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-medium">
          <input type="checkbox" checked={liveOn} onChange={(e) => setLiveOn(e.target.checked)} />
          Live engine
        </label>
        {storedEval && !live.lines.length && (
          <span className="text-xs text-muted">
            review eval {formatEval(storedEval.lines[0])} ({storedEval.source})
          </span>
        )}
      </div>
      {liveOn && !reviewing && (retry === null || offGame) && (
        // Phones keep the lines' space: what's under them (the list, scrolled to the current move, or the graph) stays put as they come in.
        <div className="max-lg:min-h-(--lines)" style={{ '--lines': `${1.1375 + settings.liveLines * 1.6375}rem` } as CSSProperties}>
          <EngineLines fen={fen} lines={live.lines} depth={live.depth} running={live.running} onPlayLine={pickLine} />
        </div>
      )}
      {live.error && <div className="text-xs text-[var(--ink-blunder)]">{live.error}</div>}
      {reviewing && <div className="text-xs text-muted">Live engine pauses while the review runs.</div>}
      {tab === 'moves' && (
        <>
          <label className="mt-2 flex items-center gap-2 text-xs font-medium" title="Maia-3 predicts what players of a given rating would play">
            <input type="checkbox" checked={settings.humanMoves} onChange={(e) => settings.set({ humanMoves: e.target.checked })} />
            Human moves (Maia)
          </label>
          {showHuman && (
            <div className="mt-1">
              <HumanMoves
                fen={fen}
                ratings={{ w: game.white.rating, b: game.black.rating }}
                engineBest={(!variation ? positions[ply]?.lines[0]?.move : undefined) || live.lines[0]?.pv[0]}
                nextPlayed={!variation && parsed.moves[ply] ? moveToUci(parsed.moves[ply]) : undefined}
                last={
                  mainMove
                    ? {
                        fenBefore: mainMove.before,
                        uci: moveToUci(mainMove),
                        san: mainMove.san,
                        cls: review?.cls,
                        bestUci: review?.bestUci,
                        bestSan: review?.bestSan,
                      }
                    : undefined
                }
                selected={hoverHuman}
                onHover={(uci) => setHumanPick(uci ? { fen, uci } : null)}
              />
            </div>
          )}
        </>
      )}
    </>
  )

  // The divs match the ones below, so turning the phone keeps the board column and the swipes it listens for.
  if (beside) {
    return (
      <>
        {topBar}
        <div className="h-[calc(100%-var(--bar))]">
          <div ref={boardColumn} className="h-full touch-pan-y touch-pinch-zoom">
            <BoardScreen
              panelRef={panel}
              board={
                <div className="relative">
                  <div className="absolute inset-y-0 right-full mr-[3px]">
                    <EvalBar score={barScore} orientation={orientation} />
                  </div>
                  {board}
                </div>
              }
              actions={
                <div className="min-w-0 flex-1">
                  {/* Less padding, so the longest buttons fit the narrowest panel. */}
                  <div className="flex min-h-12 items-center gap-2 whitespace-normal [&_button.flex-1]:px-1.5">{footer}</div>
                </div>
              }
            >
              {phoneSheet ? (
                <div className="flex h-full flex-col gap-2">
                  {lineShown && phoneMoves}
                  {listed === 'moves' ? (
                    <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto">{moveList}</div>
                  ) : (
                    <>
                      <div>{engineBox}</div>
                      {whiteWins.length > 1 && <div className="mt-auto shrink-0">{evalGraph}</div>}
                    </>
                  )}
                </div>
              ) : phoneSummary ? (
                <div className="space-y-3" data-no-swipe>
                  {errorBox}
                  {summaryCard}
                </div>
              ) : (
                // The comment goes first, as the shortest screens have room for little else. What's under it
                // stays at the bottom, so it doesn't move with the length of each comment.
                <div className="flex min-h-full flex-col gap-2">
                  {phoneNote}
                  {phoneWait}
                  {error && !summary && <div className="text-sm text-[var(--ink-blunder)]">{error}</div>}
                  <div className="mt-auto space-y-1.5">
                    {phoneMoves}
                    {phoneEngine}
                    <PlayerBar narrow game={game} color={topPlayer} {...materialOf(topPlayer)} clock={clockAt(topPlayer)} />
                    <PlayerBar narrow game={game} color={bottomPlayer} {...materialOf(bottomPlayer)} clock={clockAt(bottomPlayer)} />
                  </div>
                </div>
              )}
            </BoardScreen>
          </div>
        </div>
      </>
    )
  }

  return (
    <>
    {topBar}
    <div className="mx-auto grid max-w-[1400px] gap-4 px-1.5 pt-1.5 pb-[calc(4.5rem+env(safe-area-inset-bottom))] sm:px-3 lg:grid-cols-[min(calc(100%-416px),calc(100dvh-190px))_400px] lg:justify-center lg:p-5 lg:pb-3">
      {/* Board column */}
      {/* Phones leave room under the board for the move's comment above the footer; a short screen gets a smaller board.
          On desktop everything fits the window, so only the side panel scrolls. */}
      <div
        ref={boardColumn}
        className={`mx-auto w-full min-w-0 max-w-3xl touch-pan-y touch-pinch-zoom lg:max-w-none ${phoneSummary ? 'max-lg:hidden' : ''}`}
      >
        <PlayerBar game={game} color={topPlayer} {...materialOf(topPlayer)} clock={clockAt(topPlayer)} />
        <div className="mx-auto my-1.5 flex max-w-(--phone-board) gap-[3px] sm:gap-2 lg:max-w-none">
          <div className="flex">
            <EvalBar score={barScore} orientation={orientation} />
          </div>
          <div className="min-w-0 flex-1">{board}</div>
        </div>
        <PlayerBar game={game} color={bottomPlayer} {...materialOf(bottomPlayer)} clock={clockAt(bottomPlayer)} />
        <div className="mt-1 lg:hidden">{phoneMoves}</div>
        {/* Phones have these in the footer, or swipe the board; the rest is in the ⋯ menu. */}
        <div className="mt-3 hidden items-center justify-center gap-2 lg:flex">
          {variation ? (
            lineControls
          ) : (
            <>
              <NavButton icon={ChevronLeft} title="Back (←)" onClick={() => step(-1)} repeat />
              <NavButton icon={ChevronRight} title="Forward (→)" onClick={() => step(1)} repeat />
            </>
          )}
        </div>
        {phoneNote && <div className={`mt-1.5 lg:hidden ${guideProps ? 'short:mt-0.5' : ''}`}>{phoneNote}</div>}
        {phoneWait && <div className="mt-1.5 short:mt-0.5 lg:hidden">{phoneWait}</div>}
        {error && !summary && <div className="mt-2 text-sm text-[var(--ink-blunder)] lg:hidden">{error}</div>}
        {phoneEngine && <div className="mt-2 px-1 lg:hidden">{phoneEngine}</div>}
      </div>

      {/* Side panel */}
      {/* Phones: the summary is a page of its own; the moves open from the ⋯ menu as a sheet over it. */}
      <div
        className={`lg:card flex flex-col overflow-hidden lg:h-[calc(100dvh-110px)] ${
          phoneSheet
            ? 'max-lg:fixed max-lg:inset-x-0 max-lg:top-(--bar) max-lg:bottom-[calc(3.8rem+env(safe-area-inset-bottom))] max-lg:z-20 max-lg:mx-auto max-lg:max-w-3xl max-lg:bg-(--card)'
            : phoneSummary
              ? ''
              : 'max-lg:hidden'
        }`}
      >
        {phoneSheet && (
          <div className="-order-2 flex h-11 shrink-0 items-center justify-between border-b border-black/5 pl-4 pr-1 lg:hidden dark:border-white/5">
            <h2 className="text-base">Moves</h2>
            <button className="flex h-10 w-10 items-center justify-center" onClick={() => setTab('review')} aria-label="Close">
              <X className="h-5 w-5" aria-hidden />
            </button>
          </div>
        )}
        <div className="hidden border-b border-black/5 lg:flex dark:border-white/5">
          {(['review', 'moves'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`flex flex-1 items-center justify-center gap-1.5 py-2.5 text-sm font-semibold capitalize ${tab === t ? 'border-b-2 border-accent' : 'text-muted'}`}
            >
              {t}
            </button>
          ))}
          <div className="flex items-center pr-1">{reviewMenu}</div>
        </div>

        {/* The guided review sits above the scrolling part: the move list scrolls to keep up with
            autoplay, and would otherwise carry the Pause button with it. */}
        {guidePanel && <div className="hidden border-b border-black/5 p-4 pb-3 lg:block dark:border-white/5">{guidePanel}</div>}
        <div className={`no-scrollbar flex-1 space-y-4 lg:overflow-y-auto lg:p-4 ${phoneSheet ? 'overflow-y-auto px-4 py-3' : 'px-2.5 py-1'}`}>
          {reviewing && waiting && <ReviewWait {...waiting} />}
          {/* On the summary this is said where Start review will be; browsing the moves, a phone's Review button shows it. */}
          {refining && progress && !guidePanel && !atSummary && (
            <div className="space-y-1 max-lg:hidden" title={finishingTitle}>
              <div className="text-xs text-muted tabular-nums">{finishing}</div>
              <div className="h-1 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                <div
                  className="h-full origin-left bg-accent/70 transition-transform"
                  style={{ transform: `scaleX(${reviewFraction(progress)})` }}
                />
              </div>
            </div>
          )}
          {errorBox}

          {/* A phone's summary goes without it, to fit one screen; it's in the Moves sheet. */}
          {whiteWins.length > 1 && (
            <div className={phoneSummary ? 'max-lg:hidden' : ''}>
              {evalGraph}
            </div>
          )}

          {guidePanel ? null : (
            <>
              {cardReview && (
                <div className="hidden lg:block">
                  <CoachCard review={cardReview} {...(cardReview && review === mainReview ? cardReply : {})} />
                </div>
              )}
              {tab === 'review' && ply === 0 && !variation && summaryCard}
            </>
          )}

          {variation && <div className="hidden rounded-md bg-black/5 p-2 lg:block dark:bg-white/5">{lineMoves}</div>}

          {(tab === 'moves' || (summary && (ply > 0 || variation))) && <OpeningName fens={shownFens} className="hidden lg:block" />}
          {(tab === 'moves' || (summary && (ply > 0 || variation))) && moveList}
          {tab === 'review' && !summary && !reviewing && !error && (
            <button className="btn-primary hidden w-full lg:flex" onClick={() => startReview()}>
              Start review
            </button>
          )}
        </div>

        {/* Game Review keeps its buttons in reach however far the summary scrolls. */}
        {/* Phones have these in the footer. */}
        {tab === 'review' && summary && !guidePanel && (
          <div className="hidden gap-2 border-t border-black/5 p-3 lg:flex dark:border-white/5">
            {startWait ?? (
              <>
                {ply === 0 && !variation ? (
                  <button className="btn-primary flex-1 py-3 text-base font-bold shadow-[0_4px_0_var(--accent-ledge)]" onClick={startWalk}>
                    Start review
                  </button>
                ) : (
                  <button className="btn-ghost flex-1" onClick={() => goto(0)}>
                    Summary
                  </button>
                )}
                {retryQueue.length > 0 && (
                  <button className="btn-ghost flex-1" onClick={startDrill} disabled={refining} title={finishingTitle}>
                    Retry mistakes ({retryQueue.length})
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {/* Engine lines: on the Moves tab, and in the review once you're off the game. Human moves stay on the Moves tab. */}
        {/* Phones: under the tabs, beside the board, rather than below the whole move list. */}
        {(tab === 'moves' || offGame) && (
        <div className="border-t border-black/5 p-3 max-lg:-order-1 max-lg:max-h-[55%] max-lg:shrink-0 max-lg:overflow-y-auto max-lg:border-t-0 max-lg:border-b dark:border-white/5">
          {engineBox}
        </div>
        )}
      </div>
    </div>
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-black/5 bg-bar px-2 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] lg:hidden dark:border-white/5" data-testid="review-footer">
      <div className="mx-auto flex min-h-11 max-w-3xl items-center gap-2">{footer}</div>
    </div>
    </>
  )
}

function formatClock(s: number) {
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = Math.floor(s % 60)
  const tenths = s < 20 ? `.${Math.floor((s * 10) % 10)}` : ''
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}${tenths}`
}

/** `narrow`: beside the board on a sideways phone, where the captured pieces stay under the name. */
function PlayerBar(props: {
  game: GameRecord
  color: 'w' | 'b'
  /** The pieces this player has taken, and the points they're ahead by. */
  captured: PieceSymbol[]
  lead: number
  clock: number | null
  narrow?: boolean
}) {
  const side = colorName(props.color)
  const p = props.game[side]
  const isUser = props.game.userColor === side
  const profile = usePlayerProfile(playerPlatform(props.game, side), p.name)
  const inline = !props.narrow
  return (
    <div className="flex items-center justify-between gap-2 px-1 text-sm">
      <div className="flex min-w-0 items-center gap-2">
        <PlayerAvatar src={profile.avatar} name={p.name} side={props.color} className="h-7 w-7 rounded-md" />
        {/* On a phone the captured pieces go under the name. The two lines are as tall as the picture, so the bar doesn't grow. */}
        <div className={`min-w-0 ${inline ? 'sm:flex sm:items-center sm:gap-2' : ''}`}>
          <div className={`flex h-4 min-w-0 items-center gap-2 leading-4 ${inline ? 'sm:h-auto sm:leading-normal' : ''}`}>
            <span className={`truncate font-semibold ${isUser ? 'text-accent' : ''}`}>{p.name}</span>
            <PlayerFlag profile={profile} className="h-3.5 w-[21px]" />
            {p.rating && <span className="text-muted">({p.rating})</span>}
          </div>
          <CapturedPieces pieces={props.captured} lead={props.lead} className={`h-3 ${inline ? 'sm:h-4' : ''}`} />
        </div>
      </div>
      {props.clock !== null && (
        <span className="rounded bg-black/5 px-2 py-0.5 font-mono text-sm tabular-nums dark:bg-white/10">{formatClock(props.clock)}</span>
      )}
    </div>
  )
}
