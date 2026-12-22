import { Chess } from 'chess.js'
import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { parseGame, reviewGame, terminalEval, type ReviewProgress } from '../analysis/reviewGame'
import { useVariationReview } from '../analysis/variationReview'
import { whiteWin } from '../analysis/winChance'
import type { MoveReview } from '../analysis/types'
import { AUTOPLAY_MS, DRILL_CLASSES, RETRY_STOP_CLASSES, isStop, leftGame, retryVerdict, showsBestInLine, withoutAnswer } from '../analysis/guided'
import { formatGameRating, gameRating } from '../analysis/accuracy'
import { GuidedActions, GuidedBody, GuidedPanel, type GuideView } from '../components/GuidedPanel'
import { Board, type Promotion } from '../components/board/Board'
import { ClassIcon } from '../components/ClassIcon'
import { classBadgeSvg } from '../components/classMeta'
import { EngineLines } from '../components/EngineLines'
import { EvalBar } from '../components/EvalBar'
import { EvalGraph } from '../components/EvalGraph'
import { HumanMoves } from '../components/HumanMoves'
import { MoveList } from '../components/MoveList'
import { MoveStrip } from '../components/MoveStrip'
import { OpeningName } from '../components/OpeningName'
import { ReviewSummary } from '../components/ReviewSummary'
import { LoadingQuip } from '../components/LoadingQuip'
import { CoachCard, SHOW_BETTER, VERDICT } from '../components/CoachCard'
import { NavButton } from '../components/NavButton'
import { PlayerAvatar } from '../components/PlayerAvatar'
import { profilePlatform, usePlayerProfile } from '../import/useProfile'
import { CoachPanel } from '../components/CoachPanel'
import { boardContext, useBoardCoach, type CoachBoard } from '../coach/useBoardCoach'
import { gamePrompt } from '../coach/prompt'
import { ArrowLeft, ArrowUpDown, Check, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, ClipboardCopy, Download, Ellipsis, Link2, List, MessageCircle, Microscope, Play, RotateCcw, Share2, StepForward, X, type LucideIcon } from 'lucide-react'
import { db, type AnalysisRecord, type GameRecord } from '../db/db'
import { useLiveAnalysis } from '../engine/manager'
import { getFullPool, getPool, releaseFullPool } from '../engine/pool'
import type { PositionEval } from '../engine/types'
import { parseClocks } from '../import/pgn'
import { colorName, legalDests, moveToUci, parseUci, uciLineToSan } from '../lib/chess'
import { formatEval, pct } from '../lib/format'
import { useSwipe } from '../lib/swipe'
import { useWakeLock } from '../lib/wakeLock'
import { backTo } from '../lib/backTo'
import { track } from '../lib/analytics'
import { useSeen } from '../lib/seen'
import { useBatch } from '../analysis/batch'
import { isFriendGame } from '../import/owner'
import { encodeShare, shareUrl } from '../share/share'
import { useSettings } from '../settings'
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
  /** Where your own moves start: moves from here on were played on the board, off any line shown. */
  own?: number
}

const NO_REVIEWS: MoveReview[] = []

/** Where the review was when the analysis board was opened from it, to pick up from on the way back. */
interface Resume {
  gameId: string
  ply: number
  variation: Variation | null
  orientation: 'white' | 'black'
  tab: 'review' | 'moves' | 'coach'
  walk: { playing: boolean; stop: number | null; done: boolean } | null
  drill: { queue: number[]; idx: number } | null
  retry: { ply: number; shown: boolean } | null
}

const PROGRESS_MS = 250

export default function ReviewPage() {
  const { id } = useParams()
  // null = looked up and missing; undefined = still loading.
  const game = useLiveQuery(async () => (id ? ((await db.games.get(decodeURIComponent(id))) ?? null) : null), [id])
  // Same here: the view decides on mount whether to start a review, so it must not
  // mount before this lookup is done, or it re-reviews (and overwrites) a reviewed game.
  const analysis = useLiveQuery(async () => (id ? ((await db.analyses.get(decodeURIComponent(id))) ?? null) : null), [id])

  if (game === undefined || analysis === undefined) return <div className="p-8 text-stone-500">Loading…</div>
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

function ReviewView({ game, savedAnalysis }: { game: GameRecord; savedAnalysis: AnalysisRecord | null }) {
  const settings = useSettings()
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
    if (hasReview && nextId) useBatch.getState().enqueue([nextId])
  }, [hasReview, nextId])
  const goNext = () => {
    if (!nextId) return
    track('next_game_clicked')
    navigate(`/review/${encodeURIComponent(nextId)}`)
  }

  const [search] = useSearchParams()
  const location = useLocation()
  // Back from the analysis board (its button or the browser's): pick up where the review was.
  // It's kept in this review's history entry, so it can't turn up anywhere else.
  const [resume] = useState(() => {
    const r = (location.state as { resume?: Resume } | null)?.resume
    return r?.gameId === game.id ? r : null
  })
  // Used once: a refresh later starts from the URL as usual.
  useEffect(() => {
    if (resume) navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [ply, setPly] = useState(() => Math.max(0, Math.min(n, resume?.ply ?? (Number(search.get('ply')) || 0))))
  const [variation, setVariation] = useState<Variation | null>(resume?.variation ?? null)
  const [orientation, setOrientation] = useState<'white' | 'black'>(() =>
    resume?.orientation ?? (search.get('o') === 'b' ? 'black' : search.get('o') === 'w' ? 'white' : (game.userColor ?? 'white')),
  )
  const [progress, setProgress] = useState<ReviewProgress | null>(null)
  const [partial, setPartial] = useState<PositionEval[]>([])
  const [error, setError] = useState<string | null>(null)
  const [liveOn, setLiveOn] = useState(true)
  const [humanPick, setHumanPick] = useState<{ fen: string; uci: string } | null>(null)
  const [tab, setTab] = useState<'review' | 'moves' | 'coach'>(resume?.tab ?? 'review')
  /** The guided review: playing the game, or stopped at one of your moves (`stop`), or finished. */
  const [walk, setWalk] = useState<{ playing: boolean; stop: number | null; done: boolean } | null>(resume?.walk ?? null)
  /** "Retry your mistakes": the plies to retry, and which one is up. */
  const [drill, setDrill] = useState<{ queue: number[]; idx: number } | null>(resume?.drill ?? null)
  /** Retrying the move at `ply` (1-based) from the position before it; `shown` once the best line is on the board. */
  const [retry, setRetry] = useState<{ ply: number; shown: boolean } | null>(resume?.retry ?? null)
  /** Retry mistakes shows each mistake being played before it's retried: the ply it plays in at. */
  const [mistakeIn, setMistakeIn] = useState<number | null>(null)
  /** Playing the side line on the board a move at a time (a found or best move's line, or why a move was good). */
  const [linePlaying, setLinePlaying] = useState(false)
  /** The line just after a move of it was guessed on the board: its reply plays next, unless the board moves on first. */
  const [guessReply, setGuessReply] = useState<Variation | null>(null)
  // The last move you played into a side line, and the line as it was before it, to take it back to.
  const [lineTry, setLineTry] = useState<{ prev: Variation | null; moves: VarMove[] } | null>(null)
  const abort = useRef<AbortController | null>(null)

  const reviews: MoveReview[] | undefined = savedAnalysis?.moves
  const positions: PositionEval[] = savedAnalysis?.positions ?? partial
  const reviewing = progress !== null && !savedAnalysis
  // A background review (batch depth) opens at once, then gets redone at full strength.
  const refining = progress !== null && !!savedAnalysis
  /** A finished refinement, held until saving it won't relabel moves under the user. */
  const refined = useRef<AnalysisRecord | null>(null)
  const myColor = game.userColor ? (game.userColor === 'white' ? 'w' : 'b') : null
  // A review runs for a minute or more; don't let the phone dim and sleep through it.
  useWakeLock(reviewing)

  // ---- Run the review ----
  const startReview = useCallback(async (refine = false) => {
    abort.current?.abort()
    const ctrl = new AbortController()
    abort.current = ctrl
    setError(null)
    setPartial([])
    refined.current = null
    setProgress({ done: 0, total: parsed.fens.length })
    try {
      const s = useSettings.getState()
      // Reviews run on a pool: several single-threaded engines, each on its own position, which
      // is far faster than one threaded engine at review depth (and is what the label benchmarks
      // run). The lite pool is shared with background reviews, which this one goes ahead of. The
      // full engine gets a smaller pool of its own, freed when the review ends.
      const lite = s.engine === 'lite' || s.engine === 'lite-single'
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
        { engine, depth: s.analysisDepth, useCloud: s.useCloud, useTablebase: s.useTablebase, concurrency: pool.size },
        (p, evals) => {
          pending = { p, evals: [...evals] }
          timer ??= setTimeout(flush, PROGRESS_MS)
        },
        ctrl.signal,
      ).finally(() => clearTimeout(timer))
      if (ctrl.signal.aborted) return
      const record: AnalysisRecord = { gameId: game.id, engine: engine.flavor, depth: s.analysisDepth, createdAt: Date.now(), ...result }
      track('game_reviewed', { platform: game.platform, engine: engine.flavor, depth: s.analysisDepth, moves: parsed.fens.length - 1, refine })
      if (refine) {
        refined.current = record
      } else {
        await db.analyses.put(record)
        playSound('notify')
      }
    } catch (e) {
      // A failed refinement leaves the background review in place: nothing to report.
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
      if (refined.current) db.analyses.put(refined.current)
    }
    // Start once per game; re-running is explicit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.id])

  // Refine once this game's own review has loaded: going from one game to the next, the
  // view can mount while the previous game's review is still the one passed in.
  // Once the refined review is saved it's no longer shallow, so this runs once per game.
  const shallow =
    !!savedAnalysis &&
    savedAnalysis.gameId === game.id &&
    // A shared review stays as its sender saw it.
    savedAnalysis.engine !== 'shared' &&
    savedAnalysis.depth < settings.analysisDepth
  useEffect(() => {
    if (shallow) startReview(true)
  }, [shallow, startReview])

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
  // Off the line shown, on your own moves: the engine's arrows are back, there's nothing to give away.
  const ownRoute = !!variation && variation.own !== undefined && variation.idx > variation.own
  // Off while retrying (its lines would give the answer away), unless you're on your own route,
  // and while the guided review plays.
  const live = useLiveAnalysis(fen, liveOn && !reviewing && (retry === null || ownRoute) && !walk?.playing)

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

  /** Play an engine line from the current position as a variation. */
  const playLine = useCallback((pv: string[]) => {
    const c = new Chess(fen)
    const base = variation ?? { basePly: ply, moves: [], idx: 0 }
    const moves = base.moves.slice(0, base.idx)
    for (const u of pv.slice(0, 12)) {
      try {
        const mv = c.move(parseUci(u))
        moves.push({ uci: u, san: mv.san, fen: c.fen(), from: mv.from, to: mv.to })
      } catch {
        break
      }
    }
    if (moves.length === base.idx) return
    const own = base.own !== undefined && base.own < base.idx ? base.own : undefined
    setVariation({ basePly: base.basePly, moves, idx: base.idx + 1, own })
    playSound(soundForSan(moves[base.idx].san))
  }, [fen, variation, ply])

  // Phones: swipe left for the next move, right for the previous one (as if paging through the game).
  const boardColumn = useRef<HTMLDivElement>(null)
  const sideCard = useRef<HTMLDivElement>(null)
  /** Phones: the review's buttons are in the footer, so bring the board back up when it starts or moves on. */
  const showBoard = () => {
    if (window.scrollY > 0 && !window.matchMedia('(min-width: 1024px)').matches) window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  useSwipe(boardColumn, (dir) => step(dir === 'left' ? 1 : -1))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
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
    // Guessing a line's next move keeps the line. A guess for the side the line is for (the
    // side of its first move) plays the opponent's reply by itself, so the next guess is
    // yours again; playing the opponent's move yourself leaves your own move to guess.
    if (variation && variation.moves[variation.idx]?.uci === uci) {
      const next = { ...variation, idx: variation.idx + 1 }
      setVariation(next)
      if (next.idx < next.moves.length && variation.idx % 2 === 0) setGuessReply(next)
      return
    }
    const base = variation ?? { basePly: ply, moves: [], idx: 0 }
    const moves = [...base.moves.slice(0, base.idx), { uci, san: mv.san, fen: c.fen(), from, to }]
    // Your route starts at your first move off the line, and keeps going as you play on.
    const own = base.own !== undefined && base.own < base.idx ? base.own : base.idx
    setVariation({ basePly: base.basePly, moves, idx: moves.length, own })
    setLineTry({ prev: variation, moves })
  }

  // ---- Coach ----
  const thread = `game:${game.id}`
  const coachBoard = useRef<CoachBoard | null>(null)
  useEffect(() => {
    coachBoard.current = {
      game,
      parsed,
      reviews,
      summary: savedAnalysis?.summary,
      progress,
      positions,
      ply,
      fen,
      variation: variation ? { basePly: variation.basePly, sans: variation.moves.map((m) => m.san), idx: variation.idx } : null,
      liveLines: live.lines,
      goto: (p) => goto(p),
      showLine: (basePly, uci) => {
        const c = new Chess(parsed.fens[basePly])
        const moves: VarMove[] = []
        for (const u of uci) {
          const mv = c.move(parseUci(u))
          moves.push({ uci: u, san: mv.san, fen: c.fen(), from: mv.from, to: mv.to })
        }
        setPly(basePly)
        setVariation({ basePly, moves, idx: moves.length })
        playSound(soundForSan(moves[moves.length - 1].san))
      },
    }
  })
  const coachShapes = useBoardCoach(coachBoard, thread, game.id, { ply, fen, onVariation: !!variation, reviewed: !!reviews })
  const coachContext = () => (coachBoard.current ? boardContext(coachBoard.current) : '')
  const coachPrompt = () => (coachBoard.current ? gamePrompt(coachBoard.current) : '')
  const where = variation ? 'in this side line' : ply === 0 ? 'at the start' : `after ${Math.ceil(ply / 2)}${ply % 2 ? '.' : '...'} ${parsed.moves[ply - 1].san}`

  // ---- Guided review and retries ----
  const retryQueue = useMemo(
    () =>
      (reviews ?? [])
        .filter((r) => DRILL_CLASSES.has(r.cls) && (myColor ? r.color === myColor : true) && r.bestUci)
        .map((r) => r.ply),
    [reviews, myColor],
  )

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
    }, AUTOPLAY_MS)
    return () => clearTimeout(t)
  }, [walk, ply, n, reviews, parsed.moves, myColor])

  const startWalk = () => {
    track('guided_review_started')
    setDrill(null)
    setRetry(null)
    setVariation(null)
    setPly(0)
    if (game.userColor) setOrientation(game.userColor)
    setWalk({ playing: true, stop: null, done: false })
    showBoard()
  }
  /** Phones: browsing on your own, play the review on from the move you're on. */
  const reviewFromHere = () => {
    track('guided_review_started', { from: 'here' })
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
    window.scrollTo({ top: 0 })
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
    }, AUTOPLAY_MS)
    return () => clearTimeout(t)
  }, [mistakeIn, ply, variation, retry, parsed.moves])
  const startDrill = () => {
    if (retryQueue.length === 0) return
    track('retry_mistakes_started')
    setWalk(null)
    setDrill({ queue: retryQueue, idx: 0 })
    setOrientation(colorName(reviews![retryQueue[0] - 1].color))
    mistakeAt(retryQueue[0])
  }
  /** Put a line on the board from the position before move `p`, showing its first move. */
  const showLineFrom = (basePly: number, ucis: string[]) => {
    const c = new Chess(parsed.fens[basePly])
    const moves: VarMove[] = []
    for (const u of ucis.slice(0, 10)) {
      try {
        const mv = c.move(parseUci(u))
        moves.push({ uci: u, san: mv.san, fen: c.fen(), from: mv.from, to: mv.to })
      } catch {
        break
      }
    }
    if (!moves.length) return
    setLinePlaying(false)
    setPly(basePly)
    setVariation({ basePly, moves, idx: 1 })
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
  // The line plays on at the guided review's pace, and stops at its end or when you step yourself.
  useEffect(() => {
    if (!linePlaying || !variation || variation.idx >= variation.moves.length) return
    const t = setTimeout(() => {
      setVariation({ ...variation, idx: variation.idx + 1 })
      if (variation.idx + 1 >= variation.moves.length) setLinePlaying(false)
      playSound(soundForSan(variation.moves[variation.idx].san))
    }, AUTOPLAY_MS)
    return () => clearTimeout(t)
  }, [linePlaying, variation])
  useEffect(() => {
    // Any other step makes a new variation object, so the reply is dropped.
    if (!guessReply || guessReply !== variation) return
    const t = setTimeout(() => {
      setVariation({ ...guessReply, idx: guessReply.idx + 1 })
      playSound(soundForSan(guessReply.moves[guessReply.idx].san))
    }, AUTOPLAY_MS)
    return () => clearTimeout(t)
  }, [guessReply, variation])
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

  /** The position on the analysis board, remembering where the review was for the way back. */
  const openAnalysis = () => {
    const at: Resume = {
      gameId: game.id,
      ply,
      variation,
      orientation,
      tab,
      // Back paused on the same move, not playing on by itself.
      walk: walk && { ...walk, playing: false },
      drill,
      retry,
    }
    // BrowserRouter writes history at once, so the review's entry holds this before the page changes.
    navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: { resume: at } })
    navigate(`/analysis?${new URLSearchParams({ fen, ...(orientation === 'black' ? { o: 'b' } : {}) })}`, { state: { fromReview: true } })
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
  // On the game's own positions the engine's arrows would give the answer away before you've
  // looked for it: they wait until a side line has left the game.
  const offGame =
    !!variation &&
    leftGame(
      parsed.moves.map(moveToUci),
      variation.basePly,
      variation.moves.slice(0, variation.idx).map((m) => m.uci),
    )
  // While retrying, and on a side-line move you could retry, the better move stays hidden too.
  const spoilers = offGame && (!retry || retry.shown) && !canRetryLineMove
  // The card's text follows the arrows: no "Best was Nf3." while they're hidden.
  const cardReview = review && !spoilers ? { ...review, coach: withoutAnswer(review.coach, review.bestSan) } : review
  if (review && shownMove) {
    shapes.push({ orig: shownMove.to as Key, customSvg: { html: classBadgeSvg(review.cls), center: 'orig' } })
    highlights.set(shownMove.from, `cls-${review.cls}`)
    highlights.set(shownMove.to, `cls-${review.cls}`)
    if (spoilers && SHOW_BETTER.has(review.cls) && review.bestUci && review.bestUci !== review.uci && settings.showBestArrow) {
      const b = parseUci(review.bestUci)
      shapes.push({ orig: b.from as Key, dest: b.to as Key, brush: 'good' })
    }
  }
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
      const c = new Chess(v.moves[0].fen)
      const moves = [...v.moves]
      for (const u of afterPv.slice(0, 9)) {
        try {
          const mv = c.move(parseUci(u))
          moves.push({ uci: u, san: mv.san, fen: c.fen(), from: mv.from, to: mv.to })
        } catch {
          break
        }
      }
      return { ...v, moves }
    })
  }, [afterPv])
  const replyUci = triedVerdict && triedVerdict !== 'solved' ? varAfter[0]?.lines[0]?.pv[0] : undefined
  // The arrow marks the reply while the try is on the board; stepping on plays it.
  const punishing = variation?.idx === 1 ? replyUci : undefined
  if (punishing) {
    const r = parseUci(punishing)
    shapes.push({ orig: r.from as Key, dest: r.to as Key, brush: 'coach-red' })
  }
  // The live engine draws the best move; before it has one, the eval the line's last move was graded with.
  const arrowSource = live.lines[0]?.pv?.[0] ? live.lines : (lineEval?.lines ?? [])
  // A retry's line keeps your own next moves for you to guess, but not the replies to them.
  const showBestMove = offGame && !linePlaying && (!retry || ownRoute || (!punishing && showsBestInLine(variation.idx, variation.moves.length)))
  // The coach's drawings replace the engine arrow while they are up.
  if (coachShapes.length && !retry) shapes.push(...coachShapes)
  else if (settings.showBestArrow && showBestMove && arrowSource[0]?.pv?.[0]) {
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
    db.analyses.put(record)
  }, [refining, atSummary])
  let guideView: GuideView | null = null
  if (retry && retryTarget) {
    if (retry.shown) guideView = { kind: 'shown', target: retryTarget }
    else if (!tried) guideView = { kind: 'ask', target: retryTarget }
    else if (!triedReview || !triedVerdict) guideView = { kind: 'grading', san: tried.san }
    else {
      const before = positions[retryTarget.ply - 1]?.lines[0]
      const after = varAfter[0]?.lines[0]
      guideView = {
        kind: 'graded',
        target: retryTarget,
        tried: triedReview,
        verdict: triedVerdict,
        // The plain "d3 is an inaccuracy." only repeats the headline.
        reason: ((r) => (r === `${triedReview.san} is ${VERDICT[triedReview.cls]}.` ? '' : r))(withoutAnswer(triedReview.coach, triedReview.bestSan)),
        reply: replyUci ? uciLineToSan(triedReview.fenAfter, [replyUci])[0] : undefined,
        evals: before && after ? [formatEval(before), formatEval(after)] : undefined,
      }
    }
  } else if (drill && stopPly) {
    const atStop = reviews?.[stopPly - 1]
    if (atStop) guideView = { kind: 'stop', review: { ...atStop, coach: withoutAnswer(atStop.coach, atStop.bestSan) }, showingWhy: false }
  } else if (walk) {
    const atStop = walk.stop !== null ? reviews?.[walk.stop - 1] : undefined
    if (walk.playing) guideView = { kind: 'playing', review: mainReview && cardReview }
    else if (atStop) {
      const hide = RETRY_STOP_CLASSES.has(atStop.cls)
      guideView = { kind: 'stop', review: hide ? { ...atStop, coach: withoutAnswer(atStop.coach, atStop.bestSan) } : atStop, showingWhy: !!variation }
    }
    else if (walk.done && ply === n) {
      const side = (c: 'w' | 'b') => {
        const p = c === 'w' ? game.white : game.black
        return { name: p.name, you: game.userColor === colorName(c), accuracy: summary?.accuracy[colorName(c)] ?? null, rating: p.rating }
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
    onShowWhy: showWhy,
    line: lineState,
    onPlayLine: toggleLine,
    onTryAgain: () => retry && retryAt(retry.ply),
    onRetryLineMove: retryLineMove,
    onContinue: continueGuide,
    onSummary: backToSummary,
    // Retry mistakes started from the summary, so leaving it goes back there.
    onExit: drill ? backToSummary : exitGuide,
    onNextGame: nextGame ? goNext : undefined,
  }
  const guidePanel = guideProps ? <GuidedPanel {...guideProps} /> : null
  const retryLineButton = canRetryLineMove ? (
    <button className="btn-ghost flex w-full items-center justify-center gap-1.5" onClick={retryLineMove}>
      <RotateCcw className="h-4 w-4" aria-hidden />
      Retry this move
    </button>
  ) : null

  // ---- Phones: a top bar with the way back, and the review's buttons in a footer ----
  const openTab = (t: 'moves' | 'coach') => {
    if (t === 'coach' && tab !== 'coach') track('coach_opened')
    setTab(t)
    requestAnimationFrame(() => sideCard.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }
  const menu: MenuItem[] = [
    { label: 'Flip board', icon: ArrowUpDown, onClick: () => setOrientation((o) => (o === 'white' ? 'black' : 'white')) },
    { label: 'Open on the analysis board', icon: Microscope, onClick: openAnalysis },
    ...(nextGame ? [{ label: `Next game: ${opponentLabel(nextGame)}`, icon: StepForward, onClick: goNext }] : []),
    { label: 'Moves and engine lines', icon: List, onClick: () => openTab('moves') },
    { label: 'Ask the coach', icon: MessageCircle, onClick: () => openTab('coach') },
  ]
  const arrows = (
    <div className="flex w-24 shrink-0 gap-1">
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
  } else if (reviewing && progress) {
    footer = (
      <>
        {arrows}
        <div className="min-w-0 flex-1 space-y-1 text-xs text-stone-500">
          <div className="flex justify-between">
            <span>Analysing positions…</span>
            <span className="tabular-nums">
              {progress.done}/{progress.total}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
            <div className="h-full origin-left bg-accent transition-transform" style={{ transform: `scaleX(${progress.done / progress.total})` }} />
          </div>
        </div>
      </>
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
  } else if (ply === 0 && !variation) {
    footer = (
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
        <button className="btn-primary flex-1 py-2.5" onClick={reviewFromHere} title="Play the review on from this move">
          <Play className="h-4 w-4" aria-hidden />
          Review
        </button>
      </>
    )
  }

  const whiteWins = useMemo(() => positions.map(whiteWin), [positions])
  // The opening the shown position is in, side line included.
  const openingFens = useMemo(
    () => [...parsed.fens.slice(0, (variation ? variation.basePly : ply) + 1), ...(variation ? variation.moves.slice(0, variation.idx).map((m) => m.fen) : [])],
    [parsed.fens, variation, ply],
  )
  const topPlayer = orientation === 'white' ? 'b' : 'w'
  const bottomPlayer = orientation === 'white' ? 'w' : 'b'

  return (
    <>
    <div className="sticky top-0 z-30 border-b border-black/5 bg-stone-100/90 pt-[env(safe-area-inset-top)] backdrop-blur lg:hidden dark:border-white/5 dark:bg-[#1f1e1c]/90">
      <div className="mx-auto flex h-12 max-w-3xl items-center gap-1 px-1.5">
        {guideProps ? (
          <button
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md"
            onClick={guideProps.onExit}
            aria-label={drill ? 'Back to summary' : 'Exit the review'}
            title={drill ? 'Back to summary' : 'Exit the review'}
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        ) : (
          <button className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md" onClick={() => navigate(backTo())} aria-label="Back" title="Back">
            <ArrowLeft className="h-5 w-5" aria-hidden />
          </button>
        )}
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-sm font-semibold">{opponentLabel(game)}</div>
          {guideProps && <div className="truncate text-xs text-stone-500">{guideTitle}</div>}
        </div>
        <ShareMenu game={game} analysis={savedAnalysis} ply={variation ? variation.basePly : ply} orientation={orientation} />
        <MoreMenu items={menu} />
      </div>
    </div>
    <div className="mx-auto grid max-w-[1400px] gap-4 px-1.5 pt-3 pb-[calc(5rem+env(safe-area-inset-bottom))] sm:px-3 lg:grid-cols-[minmax(0,1fr)_400px] lg:p-5">
      {/* Board column */}
      {/* Phones leave room under the board for the move's comment above the footer; a short screen gets a smaller board. */}
      <div
        ref={boardColumn}
        className="mx-auto w-full min-w-0 max-w-[min(100%,calc(100dvh-340px))] touch-pan-y touch-pinch-zoom lg:max-w-[min(100%,calc(100dvh-170px))]"
      >
        <PlayerBar game={game} color={topPlayer} clock={clockAt(topPlayer)} accuracy={summary?.accuracy[colorName(topPlayer)]} />
        <div className="my-1.5 flex gap-[3px] sm:gap-2">
          <div className="flex">
            <EvalBar score={barScore} orientation={orientation} />
          </div>
          <div className="min-w-0 flex-1">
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
          </div>
        </div>
        <PlayerBar game={game} color={bottomPlayer} clock={clockAt(bottomPlayer)} accuracy={summary?.accuracy[colorName(bottomPlayer)]} />
        {/* Retry mistakes on a phone is just the board, the puzzle and the footer. */}
        <div className={`mt-1.5 lg:hidden ${drill ? 'hidden' : ''}`}>
          <OpeningName fens={openingFens} className="mb-1 px-1" reserve />
          <MoveStrip
            sans={sans}
            reviews={reviews}
            ply={variation ? variation.basePly : ply}
            startsWithBlack={startsWithBlack}
            onSelect={goto}
          />
        </div>
        {/* Phones step with the footer's arrows or a swipe; the rest is in the ⋯ menu. */}
        <div className="mt-3 hidden items-center justify-center gap-1 lg:flex">
          <NavButton icon={ChevronsLeft} title="Start (↑)" onClick={() => goto(0)} />
          <NavButton icon={ChevronLeft} title="Back (←)" onClick={() => step(-1)} repeat />
          <NavButton icon={ChevronRight} title="Forward (→)" onClick={() => step(1)} repeat />
          <NavButton icon={ChevronsRight} title="End (↓)" onClick={() => goto(n)} />
          <NavButton icon={ArrowUpDown} title="Flip board (f)" onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))} />
          <NavButton
            icon={Microscope}
            title="Open this position on the analysis board"
            onClick={openAnalysis}
          />
          {nextGame && (
            <button
              className="btn-ghost flex h-11 shrink-0 items-center gap-0.5 px-3 text-sm font-medium text-accent sm:h-10"
              onClick={goNext}
              title={`Next game: ${opponentLabel(nextGame)} (n)`}
            >
              Next<span className="hidden sm:inline">&nbsp;game</span>
              <ChevronRight className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>
        {/* Phones: what the review says about the move sits under the board; its buttons are in the footer. */}
        {guideProps ? (
          (guideProps.view.kind !== 'playing' && guideProps.view.kind !== 'paused') || guideProps.view.review ? (
            <div
              className={`mt-3 lg:hidden ${['ask', 'grading', 'shown', 'done'].includes(guideProps.view.kind) ? 'rounded-lg bg-black/5 p-3 dark:bg-white/5' : ''}`}
            >
              <GuidedBody view={guideProps.view} />
            </div>
          ) : null
        ) : (
          cardReview && (
            <div className="mt-3 space-y-2 lg:hidden">
              <CoachCard review={cardReview} />
              {retryLineButton}
            </div>
          )
        )}
      </div>

      {/* Side panel */}
      {/* Phones scroll the page, not the card: one scroller, with the board at its top. */}
      <div ref={sideCard} className={`card flex scroll-mt-14 flex-col overflow-hidden ${drill ? 'max-lg:hidden' : ''} lg:max-h-[calc(100dvh-110px)] lg:min-h-[500px]`}>
        <div className="flex border-b border-black/5 max-lg:-order-2 dark:border-white/5">
          {(['review', 'moves', 'coach'] as const).map((t) => (
            <button
              key={t}
              onClick={() => {
                if (t === 'coach' && tab !== 'coach') track('coach_opened')
                setTab(t)
              }}
              className={`flex flex-1 items-center justify-center gap-1.5 py-2.5 text-sm font-semibold capitalize ${tab === t ? 'border-b-2 border-accent' : 'text-stone-500'}`}
            >
              {t === 'review' ? (
                <>
                  <span className="sm:hidden">Review</span>
                  <span className="hidden whitespace-nowrap sm:inline">Game Review</span>
                </>
              ) : t === 'moves' ? (
                'Moves'
              ) : (
                'Coach'
              )}
            </button>
          ))}
          {/* Phones have it in the top bar. */}
          <div className="hidden items-center pr-1.5 lg:flex">
            <ShareMenu game={game} analysis={savedAnalysis} ply={variation ? variation.basePly : ply} orientation={orientation} />
          </div>
        </div>

        {tab === 'coach' ? (
          <CoachPanel thread={thread} context={coachContext} where={where} prompt={coachPrompt} />
        ) : (
        <>
        {/* The guided review sits above the scrolling part: the move list scrolls to keep up with
            autoplay, and would otherwise carry the Pause button with it. */}
        {guidePanel && <div className="hidden border-b border-black/5 p-4 pb-3 lg:block dark:border-white/5">{guidePanel}</div>}
        <div className="no-scrollbar flex-1 space-y-4 p-4 lg:overflow-y-auto">
          {reviewing && progress && (
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span className="font-medium">Analysing positions…</span>
                <span className="text-stone-500">
                  {progress.done}/{progress.total}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                <div
                  className="h-full origin-left bg-accent transition-transform"
                  style={{ transform: `scaleX(${progress.done / progress.total})` }}
                />
              </div>
              <LoadingQuip />
              <div className="text-xs text-stone-500">
                {settings.engine} · depth {settings.analysisDepth} · {settings.useCloud ? 'cloud evals on' : 'local only'}
              </div>
            </div>
          )}
          {/* Not during the guided review: the bar leaving mid-autoplay would shift the panel and its Pause button. */}
          {refining && progress && !guidePanel && (
            <div
              className="space-y-1"
              title={`This game was first reviewed quickly in the background (depth ${savedAnalysis?.depth}). It's being checked again at depth ${settings.analysisDepth}; the labels update when you're back on the summary.`}
            >
              <div className="flex justify-between text-xs text-stone-500">
                <span>Refining review…</span>
                <span className="tabular-nums">
                  {progress.done}/{progress.total}
                </span>
              </div>
              <div className="h-1 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                <div
                  className="h-full origin-left bg-accent/70 transition-transform"
                  style={{ transform: `scaleX(${progress.done / progress.total})` }}
                />
              </div>
            </div>
          )}
          {error && (
            <div className="rounded-md bg-red-500/10 p-3 text-sm text-red-600 dark:text-red-400">
              {error}{' '}
              <button className="underline" onClick={() => startReview()}>
                Retry
              </button>
            </div>
          )}

          {whiteWins.length > 1 && (
            <EvalGraph whiteWin={whiteWins} moves={reviews ?? NO_REVIEWS} ply={variation ? variation.basePly : ply} onSelect={goto} />
          )}

          {guidePanel ? null : (
            <>
              {cardReview && (
                <div className="hidden space-y-2 lg:block">
                  <CoachCard review={cardReview} />
                  {retryLineButton}
                </div>
              )}
              {tab === 'review' && summary && ply === 0 && !variation && (
                <ReviewSummary
                  game={game}
                  summary={summary}
                  moves={savedAnalysis?.moves ?? []}
                  onKeyMoment={(p) => {
                    goto(p)
                    showBoard()
                  }}
                />
              )}
            </>
          )}

          {variation && (
            <div className="rounded-md bg-black/5 p-2 text-sm dark:bg-white/5">
              <div className="mb-1 flex items-center justify-between text-xs text-stone-500">
                <span>Exploring a variation</span>
                <button className="underline" onClick={() => setVariation(null)}>
                  Back to game
                </button>
              </div>
              <div className="flex flex-wrap gap-1 font-mono text-[13px]">
                {variation.moves.map((m, i) => (
                  <button
                    key={i}
                    onClick={() => setVariation({ ...variation, idx: i + 1 })}
                    className={`flex items-center gap-1 rounded px-1 ${i + 1 === variation.idx ? 'bg-accent/30' : ''}`}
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
            </div>
          )}

          {(tab === 'moves' || (summary && (ply > 0 || variation))) && <OpeningName fens={openingFens} className="hidden lg:block" />}
          {(tab === 'moves' || (summary && (ply > 0 || variation))) && (
            <MoveList
              sans={sans}
              reviews={reviews}
              ply={variation ? variation.basePly : ply}
              startsWithBlack={startsWithBlack}
              onSelect={goto}
            />
          )}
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
              <button className="btn-ghost flex-1" onClick={startDrill}>
                Retry mistakes ({retryQueue.length})
              </button>
            )}
          </div>
        )}

        {/* Engine lines and human moves: for free analysis on the Moves tab, not in the way of the review. */}
        {/* Phones: under the tabs, beside the board, rather than below the whole move list. */}
        {tab === 'moves' && (
        <div className="border-t border-black/5 p-3 max-lg:-order-1 max-lg:border-t-0 max-lg:border-b dark:border-white/5">
          <div className="mb-1 flex items-center justify-between">
            <label className="flex items-center gap-2 text-xs font-medium">
              <input type="checkbox" checked={liveOn} onChange={(e) => setLiveOn(e.target.checked)} />
              Live engine
            </label>
            {storedEval && !live.lines.length && (
              <span className="text-xs text-stone-500">
                review eval {formatEval(storedEval.lines[0])} ({storedEval.source})
              </span>
            )}
          </div>
          {liveOn && !reviewing && (retry === null || ownRoute) && (
            <EngineLines fen={fen} lines={live.lines} depth={live.depth} running={live.running} onPlayLine={playLine} />
          )}
          {live.error && <div className="text-xs text-red-500">{live.error}</div>}
          {reviewing && <div className="text-xs text-stone-500">Live engine pauses while the review runs.</div>}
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
        </div>
        )}
        </>
        )}
      </div>
    </div>
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-black/5 bg-stone-100/95 px-2 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] backdrop-blur lg:hidden dark:border-white/5 dark:bg-[#1f1e1c]/95" data-testid="review-footer">
      <div className="mx-auto flex min-h-11 max-w-3xl items-center gap-2">{footer}</div>
    </div>
    </>
  )
}

interface MenuItem {
  label: string
  icon: LucideIcon
  onClick: () => void
}

/** Phones: the review's less used actions, behind ⋯ in the top bar. */
function MoreMenu({ items }: { items: MenuItem[] }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [open])
  return (
    <div ref={box} className="relative">
      <button
        className="flex h-10 w-10 items-center justify-center rounded-md text-stone-500"
        aria-label="More"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Ellipsis className="h-5 w-5" aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-40 mt-1 w-64 overflow-hidden rounded-lg bg-white py-1 shadow-lg ring-1 ring-black/10 dark:bg-[#2b2926] dark:ring-white/10">
          {items.map((item) => (
            <button
              key={item.label}
              role="menuitem"
              className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-black/5 dark:hover:bg-white/5"
              onClick={() => {
                setOpen(false)
                item.onClick()
              }}
            >
              <item.icon className="h-4 w-4 shrink-0 text-stone-500" aria-hidden />
              <span className="truncate">{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function formatClock(s: number) {
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = Math.floor(s % 60)
  const tenths = s < 20 ? `.${Math.floor((s * 10) % 10)}` : ''
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}${tenths}`
}

function PlayerBar(props: { game: GameRecord; color: 'w' | 'b'; clock: number | null; accuracy?: number | null }) {
  const p = props.color === 'w' ? props.game.white : props.game.black
  const isUser = props.game.userColor === colorName(props.color)
  // Only with a listed rating: without one it's a range too wide for this bar (the summary has it).
  const rating = props.accuracy != null && p.rating ? gameRating(props.accuracy, p.rating) : null
  const profile = usePlayerProfile(profilePlatform(props.game), p.name)
  return (
    <div className="flex items-center justify-between gap-2 px-1 text-sm">
      <div className="flex min-w-0 items-center gap-2">
        <PlayerAvatar src={profile.avatar} name={p.name} side={props.color} className="h-7 w-7 rounded-md" />
        <span className={`truncate font-semibold ${isUser ? 'text-accent' : ''}`}>{p.name}</span>
        {profile.flag && (
          <img
            src={`/flags/${profile.flag}.svg`}
            alt={profile.country}
            title={profile.country}
            className="h-3.5 w-[21px] shrink-0 rounded-[2px] object-cover ring-1 ring-black/10"
          />
        )}
        {p.rating && <span className="text-stone-500">({p.rating})</span>}
        {props.accuracy != null && <span className="chip bg-black/5 dark:bg-white/10">{pct(props.accuracy)}%</span>}
        {rating && (
          <span className="chip hidden bg-black/5 sm:inline-flex dark:bg-white/10" title="Game rating: the rating this game was played like">
            plays {formatGameRating(rating)}
          </span>
        )}
      </div>
      {props.clock !== null && (
        <span className="rounded bg-black/5 px-2 py-0.5 font-mono text-sm tabular-nums dark:bg-white/10">{formatClock(props.clock)}</span>
      )}
    </div>
  )
}

/** A file name for the game's PGN, like "dawgledore-vs-Yaroslav-20-2026-12-21.pgn". */
function pgnFileName(game: Pick<GameRecord, 'white' | 'black' | 'date'>): string {
  const safe = (s: string) => s.replace(/[^\w.-]+/g, '_').slice(0, 40) || 'player'
  const day = new Date(game.date)
  const date = Number.isNaN(day.getTime())
    ? ''
    : `-${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
  return `${safe(game.white.name)}-vs-${safe(game.black.name)}${date}.pgn`
}

/**
 * "Share": copy a link to this review (the game and its evals travel in the link
 * itself), copy the game's PGN, or download it. If the browser blocks the
 * clipboard, the text is shown to copy by hand.
 */
function ShareMenu(props: { game: GameRecord; analysis: AnalysisRecord | null; ply: number; orientation: 'white' | 'black' }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState<'link' | 'pgn' | null>(null)
  const [manual, setManual] = useState<{ kind: 'link' | 'pgn'; text: string } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(null), 2000)
    return () => clearTimeout(t)
  }, [copied])
  useEffect(() => {
    if (!open && !manual) return
    const close = (e: PointerEvent) => {
      if (box.current?.contains(e.target as Node)) return
      setOpen(false)
      setManual(null)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [open, manual])

  const pgn = props.game.pgn.trim() + '\n'
  const copy = async (kind: 'link' | 'pgn', text: string) => {
    setOpen(false)
    try {
      await navigator.clipboard.writeText(text)
      setCopied(kind)
    } catch {
      // Clipboard blocked (permissions, insecure context): show the text to copy by hand.
      setManual({ kind, text })
    }
  }
  const copyLink = async () => {
    const { game, analysis } = props
    const fragment = await encodeShare({
      pgn: game.pgn,
      positions: analysis?.positions,
      depth: analysis?.depth,
      ply: props.ply,
      orientation: props.orientation,
    })
    track('share_link_copied', { reviewed: !!analysis })
    await copy('link', shareUrl(window.location.origin, fragment))
  }
  const copyPgn = () => {
    track('pgn_copied')
    return copy('pgn', pgn)
  }
  const downloadPgn = () => {
    setOpen(false)
    track('pgn_downloaded')
    const url = URL.createObjectURL(new Blob([pgn], { type: 'application/x-chess-pgn' }))
    const a = document.createElement('a')
    a.href = url
    a.download = pgnFileName(props.game)
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const items = [
    {
      label: 'Copy link',
      hint: props.analysis ? 'Opens this review, evals included' : 'Opens this game (the review is still running)',
      icon: Link2,
      onClick: copyLink,
    },
    { label: 'Copy PGN', hint: 'The game as text, for any chess app', icon: ClipboardCopy, onClick: copyPgn },
    { label: 'Download PGN', hint: 'Save the game as a .pgn file', icon: Download, onClick: downloadPgn },
  ]

  return (
    <div ref={box} className="relative flex h-full items-center">
      <button
        className="flex h-10 items-center gap-1.5 rounded-md px-2.5 text-sm font-semibold text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setManual(null)
          setOpen((o) => !o)
        }}
        title="Share this game"
        aria-live="polite"
      >
        {copied ? <Check className="h-4 w-4" aria-hidden /> : <Share2 className="h-4 w-4" aria-hidden />}
        <span className="whitespace-nowrap">{copied === 'link' ? 'Link copied' : copied === 'pgn' ? 'PGN copied' : 'Share'}</span>
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-40 mt-1 w-[min(19rem,calc(100vw-1.5rem))] overflow-hidden rounded-lg bg-white py-1 shadow-lg ring-1 ring-black/10 dark:bg-[#2b2926] dark:ring-white/10"
        >
          {items.map((item) => (
            <button
              key={item.label}
              role="menuitem"
              className="flex w-full items-start gap-3 px-3 py-2.5 text-left hover:bg-black/5 dark:hover:bg-white/5"
              onClick={item.onClick}
            >
              <item.icon className="mt-0.5 h-4 w-4 shrink-0 text-stone-500" aria-hidden />
              <span className="min-w-0">
                <span className="block text-sm">{item.label}</span>
                <span className="block text-xs text-stone-500">{item.hint}</span>
              </span>
            </button>
          ))}
        </div>
      )}
      {manual && (
        <div className="absolute right-0 top-full z-40 mt-1 w-[min(20rem,calc(100vw-1.5rem))] space-y-2 rounded-lg bg-white p-3 text-sm shadow-lg ring-1 ring-black/10 dark:bg-[#2b2926] dark:ring-white/10">
          <div className="flex items-center justify-between">
            <span className="font-semibold">{manual.kind === 'link' ? 'Copy this link' : 'Copy this PGN'}</span>
            <button className="text-stone-500" onClick={() => setManual(null)} aria-label="Close">
              ✕
            </button>
          </div>
          {manual.kind === 'link' ? (
            <input
              className="input w-full font-mono text-xs"
              readOnly
              value={manual.text}
              data-testid="share-url"
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
            />
          ) : (
            <textarea
              className="input h-40 w-full resize-none font-mono text-xs"
              readOnly
              value={manual.text}
              data-testid="share-pgn"
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
            />
          )}
        </div>
      )}
    </div>
  )
}
