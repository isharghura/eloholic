import { Chess } from 'chess.js'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeft, Bot, Flag, Loader2, Play as PlayIcon, Repeat, RotateCcw, Search, Undo2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Board, type Promotion } from '../components/board/Board'
import { BoardScreen } from '../components/BoardScreen'
import { db } from '../db/db'
import { useHeldGames } from '../db/library'
import { PhoneFooter, PhoneTopBar } from '../components/PhoneBars'
import { useGameScreen } from '../lib/ownScreen'
import { useSideways } from '../lib/section'
import { isFriendGame } from '../import/owner'
import { legalDests } from '../lib/chess'
import { useHoldScroll } from '../lib/holdScroll'
import { scrollWithin } from '../lib/scroll'
import { useWakeLock } from '../lib/wakeLock'
import { loadMaia, predictMaia, useMaiaStatus } from '../maia/client'
import { botGameRecord, botRatingFor, clockOf, outcomeOf, pickMove, readFromHere, thinkTime, TIME_CONTROLS, type FromReview, type Outcome } from '../play/bot'
import { accountKey, useSettings } from '../settings'
import { track } from '../lib/analytics'
import { playSound, soundForSan } from '../theme/sound'
import { OpeningName } from '../components/OpeningName'

interface Setup {
  botRating: number
  color: 'white' | 'black' | 'random'
  tc: string
}

interface Game {
  userColor: 'white' | 'black'
  botRating: number
  tc: string
  sans: string[]
  fens: string[]
  lastMove?: [string, string]
  clocks: number[]
  /** Time left for each side at `turnStart` (ms). */
  time: { w: number; b: number }
  turnStart: number
  outcome: Outcome | null
  savedId?: string
}

const START = new Chess().fen()
const SETUP_KEY = 'play-setup'
/** The game in progress, so leaving the page (or the phone unloading a background tab) doesn't lose it. */
const CURRENT_KEY = 'play-current'
/** The same for a game from a review, kept apart so starting one doesn't cost you the other. */
const FROM_REVIEW_KEY = 'play-from-review'

function restoreGame(key: string): Game | null {
  try {
    const g = JSON.parse(localStorage.getItem(key) ?? 'null') as Game | null
    if (!g || g.outcome || !Array.isArray(g.fens) || !g.fens.length || g.sans.length !== g.fens.length - 1) return null
    // The clock was paused while you were away.
    return { ...g, turnStart: Date.now() }
  } catch {
    return null
  }
}

const newGame = (o: { userColor: 'white' | 'black'; botRating: number; tc: string; startFen?: string }): Game => {
  const base = clockOf(o.tc)?.base ?? 0
  return {
    userColor: o.userColor,
    botRating: o.botRating,
    tc: o.tc,
    sans: [],
    fens: [o.startFen ?? START],
    clocks: [],
    time: { w: base, b: base },
    turnStart: Date.now(),
    outcome: null,
  }
}

/** Played on from a review's position, with nothing to set up: no clock, and a bot at your level. */
const gameFrom = (from: FromReview): Game =>
  newGame({ userColor: from.color, botRating: botRatingFor(from.rating ?? useSettings.getState().maiaRating), tc: '-', startFen: from.fen })

export default function PlayPage() {
  const [query] = useSearchParams()
  const from = useMemo(() => readFromHere(query), [query])
  return <PlayGame key={query.toString()} from={from} />
}

function PlayGame({ from }: { from: FromReview | null }) {
  const settings = useSettings()
  const navigate = useNavigate()
  const myRating = useMyRating() ?? settings.maiaRating
  const [setup, setSetup] = useState<Setup>(() => {
    try {
      return { botRating: 1500, color: 'random', tc: '-', ...JSON.parse(localStorage.getItem(SETUP_KEY) ?? '{}') }
    } catch {
      return { botRating: 1500, color: 'random', tc: '-' }
    }
  })
  const [game, setGame] = useState<Game | null>(() => {
    if (!from) return restoreGame(CURRENT_KEY)
    // Back at the position you were playing from: carry on.
    const g = restoreGame(FROM_REVIEW_KEY)
    return g && g.fens[0] === from.fen && g.userColor === from.color ? g : gameFrom(from)
  })
  const storageKey = from ? FROM_REVIEW_KEY : CURRENT_KEY
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [thinking, setThinking] = useState(false)
  /** Goes up to ask the bot for its move again after its model failed to load. */
  const [attempt, setAttempt] = useState(0)
  const maia = useMaiaStatus()

  useEffect(() => {
    if (game && !game.outcome) localStorage.setItem(storageKey, JSON.stringify(game))
    else localStorage.removeItem(storageKey)
  }, [game, storageKey])
  useWakeLock(!!game && !game.outcome)

  // ---- Clocks ----
  const clock = game ? clockOf(game.tc) : null
  const [now, setNow] = useState(0)
  const gameRef = useRef(game)
  useEffect(() => {
    gameRef.current = game
  })
  const fen = game ? game.fens[game.fens.length - 1] : START
  const turn = fen.split(' ')[1] as 'w' | 'b'
  const running = !!game && !game.outcome && !!clock && game.sans.length >= 2

  const left = (side: 'w' | 'b') => {
    if (!clock || !game) return null
    const t = game.time[side]
    return running && turn === side ? Math.max(0, t - Math.max(0, now - game.turnStart)) : t
  }

  // ---- Game flow ----
  const record = useCallback(
    (g: Game, outcome: Outcome) =>
      botGameRecord({
        startFen: g.fens[0] === START ? undefined : g.fens[0],
        sans: g.sans,
        clocks: clockOf(g.tc) ? g.clocks : null,
        userColor: g.userColor,
        userName: useSettings.getState().accounts[0]?.username ?? 'You',
        userRating: from?.rating ?? myRating,
        botRating: g.botRating,
        timeControl: g.tc,
        outcome,
        date: Date.now(),
      }),
    [from, myRating],
  )

  const finish = useCallback(
    async (g: Game, outcome: Outcome) => {
      const userWon = outcome.result !== '1/2-1/2' && (outcome.result === '1-0') === (g.userColor === 'white')
      playSound(outcome.result === '1/2-1/2' ? 'draw' : userWon ? 'victory' : 'defeat')
      track('bot_game_finished', { bot_rating: g.botRating, time_control: g.tc, moves: g.sans.length, from_review: !!from })
      // Tries from a review's position are only saved if you go on to review them, so they don't crowd out your games.
      if (from || g.sans.length < 2) return setGame({ ...g, outcome })
      const rec = record(g, outcome)
      setGame({ ...g, outcome, savedId: rec.id })
      await db.games.put(rec)
    },
    [from, record],
  )

  const review = async () => {
    if (!game?.outcome) return
    let id = game.savedId
    if (!id) {
      const rec = record(game, game.outcome)
      await db.games.put(rec)
      id = rec.id
    }
    navigate(`/review/${encodeURIComponent(id)}`)
  }

  // Armed while your clock is above the low-time mark; plays once when it drops below.
  const lowTimeArmed = useRef(true)

  useEffect(() => {
    if (!running) return
    const id = setInterval(() => {
      const t = Date.now()
      setNow(t)
      // Flag fall.
      const g = gameRef.current
      if (!g || g.outcome) return
      const side = g.fens[g.fens.length - 1].split(' ')[1] as 'w' | 'b'
      const left = g.time[side] - (t - g.turnStart)
      if (left <= 0) return finish(g, { result: side === 'w' ? '0-1' : '1-0', termination: 'time' })
      // Low-time warning, at lichess's mark: 1/8 of the base time, kept between 10 s and 60 s.
      const cl = clockOf(g.tc)
      if (cl && side === g.userColor[0]) {
        const mark = Math.min(60_000, Math.max(10_000, cl.base / 8))
        if (left >= mark) lowTimeArmed.current = true
        else if (lowTimeArmed.current) {
          lowTimeArmed.current = false
          playSound('lowTime')
        }
      }
    }, 100)
    return () => clearInterval(id)
  }, [running, finish])

  /** Play `san` for whoever is to move. Returns the new game state. */
  const apply = useCallback(
    (g: Game, move: string | { from: string; to: string; promotion?: Promotion }): Game | null => {
      const c = new Chess(g.fens[g.fens.length - 1])
      let mv
      try {
        mv = c.move(move)
      } catch {
        return null
      }
      const side = mv.color
      const cl = clockOf(g.tc)
      const at = Date.now()
      let clocks = g.clocks
      const time = { ...g.time }
      if (cl) {
        // The clock starts after each side's first move, as on chess.com.
        if (g.sans.length >= 2) time[side] -= at - g.turnStart
        time[side] += cl.inc
        clocks = [...g.clocks, time[side]]
      }
      playSound(soundForSan(mv.san))
      const fens = [...g.fens, c.fen()]
      const next: Game = { ...g, sans: [...g.sans, mv.san], fens, lastMove: [mv.from, mv.to], clocks, time, turnStart: at }
      const outcome = outcomeOf(c, fens)
      if (outcome) {
        finish(next, outcome)
        return { ...next, outcome }
      }
      setGame(next)
      return next
    },
    [finish],
  )

  // The bot's move.
  const botTurn = !!game && !game.outcome && (turn === 'w') !== (game.userColor === 'white')
  useEffect(() => {
    if (!botTurn || !game) return
    let cancelled = false
    const plies = game.sans.length
    ;(async () => {
      setThinking(true)
      try {
        const [pred] = await predictMaia(settings.maiaModel, [{ fen, eloSelf: game.botRating, eloOppo: from?.rating ?? myRating }])
        const choice = pickMove(pred.moves)
        if (!choice || cancelled) return
        const g0 = gameRef.current
        const clockMs = g0 && clockOf(g0.tc) ? g0.time[turn] - (Date.now() - g0.turnStart) : null
        const wait = thinkTime({ topP: pred.moves[0]?.p ?? 0, clockMs })
        await new Promise((r) => setTimeout(r, plies < 2 ? 400 : wait))
        const cur = gameRef.current
        if (cancelled || !cur || cur.outcome || cur.sans.length !== plies) return
        apply(cur, { from: choice.uci.slice(0, 2), to: choice.uci.slice(2, 4), promotion: (choice.uci[4] as Promotion) || undefined })
      } catch (e) {
        if (!cancelled) setLoadError((e as Error).message)
      } finally {
        if (!cancelled) setThinking(false)
      }
    })()
    return () => {
      cancelled = true
    }
    // The move only depends on the position.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [botTurn, fen, attempt])

  const start = async (s: Setup) => {
    localStorage.setItem(SETUP_KEY, JSON.stringify(s))
    setLoadError(null)
    setLoading(true)
    try {
      await loadMaia(settings.maiaModel)
    } catch (e) {
      setLoadError((e as Error).message)
      setLoading(false)
      return
    }
    setLoading(false)
    const userColor = s.color === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : s.color
    playSound('notify')
    setGame(newGame({ userColor, botRating: s.botRating, tc: s.tc }))
  }

  const onMove = (from: string, to: string, promotion?: Promotion) => {
    if (!game || game.outcome || botTurn) return
    if (!apply(game, { from, to, promotion: promotion ?? 'q' })) playSound('error')
  }

  const takeBack = () => {
    if (!game || game.outcome || clock) return
    // Undo the bot's reply too, so it is your move again.
    const n = botTurn ? 1 : 2
    if (game.sans.length < n) return
    setGame({ ...game, sans: game.sans.slice(0, -n), fens: game.fens.slice(0, -n), clocks: game.clocks.slice(0, -n), lastMove: undefined })
  }

  // A game that isn't over is kept, and is here when you come back.
  const leave = () => (from ? navigate(from.back, { replace: true }) : navigate('/games'))

  const chess = useMemo(() => new Chess(fen), [fen])
  const dests = game && !game.outcome && !botTurn ? legalDests(chess) : undefined
  const orientation = game?.userColor ?? (setup.color === 'black' ? 'black' : 'white')
  const botSide = orientation === 'white' ? 'b' : 'w'
  const userSide = orientation === 'white' ? 'w' : 'b'

  const blackFirst = !!game && game.fens[0].split(' ')[1] === 'b'
  const status = (
    <>
      {(loading || maia.status === 'downloading') && maia.progress && (
        <div className="text-xs text-muted">
          Downloading the Maia model… {Math.round((maia.progress.loaded / Math.max(1, maia.progress.total)) * 100)}%
        </div>
      )}
      {loadError && (
        <div className="flex items-center gap-3 rounded-md bg-[var(--loss)]/10 p-2 text-xs text-[var(--loss)]">
          <span className="min-w-0 flex-1">{loadError}</span>
          {botTurn && (
            <button
              className="shrink-0 underline"
              onClick={() => {
                setLoadError(null)
                setAttempt((n) => n + 1)
              }}
            >
              Try again
            </button>
          )}
        </div>
      )}
    </>
  )

  // Phones: a game is a screen of its own, with these at the bottom. They're in the panel on desktop.
  useGameScreen(!!game)
  const boardColumn = useRef<HTMLDivElement>(null)
  /** A phone on its side: the board goes beside what's under it otherwise. */
  const beside = useSideways() && !!game
  useHoldScroll(boardColumn, beside ? 'beside' : !!game)
  const result = game?.outcome && <ResultCard game={game} onReview={game.sans.length >= 2 ? review : undefined} />
  const buttons =
    game &&
    (game.outcome && from ? (
      <>
        <button
          className="btn-ghost flex flex-1 items-center justify-center gap-1.5 max-lg:h-11"
          onClick={() => {
            playSound('notify')
            setGame(gameFrom(from))
          }}
        >
          <RotateCcw size={15} /> Try again
        </button>
        <button className="btn-ghost flex flex-1 items-center justify-center gap-1.5 max-lg:h-11" onClick={leave}>
          <ArrowLeft size={15} /> Back to review
        </button>
      </>
    ) : game.outcome ? (
      <>
        <button className="btn-ghost flex flex-1 items-center justify-center gap-1.5 max-lg:h-11" onClick={() => start({ ...setup, color: game.userColor === 'white' ? 'black' : 'white' })}>
          <Repeat size={15} /> Rematch
        </button>
        <button className="btn-ghost flex flex-1 items-center justify-center gap-1.5 max-lg:h-11" onClick={() => setGame(null)}>
          <RotateCcw size={15} /> New game
        </button>
      </>
    ) : (
      <>
        {!clock && (
          <button className="btn-ghost flex flex-1 items-center justify-center gap-1.5 max-lg:h-11" onClick={takeBack} disabled={game.sans.length < 2 || thinking}>
            <Undo2 size={15} /> Take back
          </button>
        )}
        <ResignButton onResign={() => finish(game, { result: game.userColor === 'white' ? '0-1' : '1-0', termination: 'resignation' })} />
      </>
    ))

  const topBar = game && (
    <PhoneTopBar
      title="Bot game"
      note={`${TIME_CONTROLS.find((t) => t.id === game.tc)?.label}, you play ${game.userColor}`}
      onBack={leave}
      backLabel={from ? 'Back to the review' : undefined}
    />
  )
  const board = (
    <Board fen={fen} orientation={orientation} lastMove={game?.lastMove} check={chess.inCheck()} turnColor={turn === 'w' ? 'white' : 'black'} dests={dests} onMove={onMove} />
  )
  const botBar = (
    <Bar
      icon={<Bot size={16} />}
      name={`Maia bot`}
      rating={game?.botRating ?? setup.botRating}
      clock={left(botSide)}
      active={!!game && !game.outcome && turn === botSide}
      note={thinking ? 'thinking…' : undefined}
    />
  )
  const userBar = (
    <Bar name={settings.accounts[0]?.username ?? 'You'} rating={from?.rating ?? myRating} clock={left(userSide)} active={!!game && !game.outcome && turn === userSide} />
  )

  if (beside) {
    return (
      <div className="flex h-full flex-col">
        {topBar}
        <div className="min-h-0 flex-1">
          <div ref={boardColumn} className="h-full">
            <BoardScreen board={board} actions={buttons}>
              {result}
              {/* Together at the top, so both clocks are always in sight. */}
              <div>
                {botBar}
                {userBar}
              </div>
              {!result && <MoveLine sans={game.sans} blackFirst={blackFirst} />}
              {status}
            </BoardScreen>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className={game ? 'max-lg:flex max-lg:h-full max-lg:flex-col' : ''}>
    {topBar}
    <div className={`mx-auto grid w-full max-w-[1400px] gap-4 px-1.5 sm:px-3 lg:grid-cols-[min(calc(100%-396px),calc(100dvh-166px))_380px] lg:justify-center lg:p-5 lg:pb-3 ${game ? 'max-lg:min-h-0 max-lg:flex-1 max-lg:content-start max-lg:overflow-y-auto max-lg:pt-1' : 'py-3'}`}>
      {/* Phones: before a game there's only the setup, not an empty board under it. */}
      <div ref={boardColumn} className={`mx-auto w-full max-w-[calc(100dvh-166px)] max-lg:max-w-[max(15rem,100dvh-17.5rem)] ${game ? '' : 'max-lg:hidden'}`}>
        {botBar}
        <div className="my-1.5">{board}</div>
        {userBar}
        {game && (
          <div className="mt-1 space-y-2 lg:hidden">
            {result ?? <MoveLine sans={game.sans} blackFirst={blackFirst} />}
            {status}
          </div>
        )}
      </div>

      <div className={`flex flex-col gap-4 self-start max-lg:px-2.5 short:gap-2.5 lg:card lg:p-4 ${game ? 'max-lg:hidden' : ''}`}>
        {!game ? (
          <SetupPanel setup={setup} onChange={setSetup} onStart={() => start(setup)} loading={loading} myRating={myRating} />
        ) : (
          <>
            <div>
              {from && !game.outcome && (
                <button className="mb-2 flex items-center gap-1.5 text-sm text-muted hover:underline" onClick={leave}>
                  <ArrowLeft size={14} /> Back to the review
                </button>
              )}
              <div>
                <div className="font-semibold">Maia bot ({game.botRating})</div>
                <div className="text-xs text-muted">
                  {TIME_CONTROLS.find((t) => t.id === game.tc)?.label}, you play {game.userColor}
                </div>
                <OpeningName fens={game.fens} className="mt-0.5" />
              </div>
            </div>
            {result}
            <MoveTable sans={game.sans} blackFirst={blackFirst} />
            <div className="flex flex-wrap gap-2">{buttons}</div>
          </>
        )}
        {status}
      </div>
    </div>
    {game && <PhoneFooter>{buttons}</PhoneFooter>}
    </div>
  )
}

/** Your latest rating across your own games, to pitch the bot and its opponent model. */
function useMyRating(): number | undefined {
  const accounts = useSettings((s) => s.accounts)
  const held = useHeldGames()
  const read = useLiveQuery(async () => (held ? undefined : db.games.orderBy('date').reverse().limit(200).toArray()), [!held])
  const recent = held ?? read
  return useMemo(() => {
    const owners = new Set(accounts.map(accountKey))
    const g = recent?.slice(0, 200).find((x) => x.userColor && x.rated !== false && !isFriendGame(x) && owners.has(x.owner) && x[x.userColor].rating)
    return g ? g[g.userColor!].rating : undefined
  }, [recent, accounts])
}

function SetupPanel(props: { setup: Setup; onChange: (s: Setup) => void; onStart: () => void; loading: boolean; myRating: number }) {
  const { setup } = props
  const set = (p: Partial<Setup>) => props.onChange({ ...setup, ...p })
  return (
    <>
      <div>
        <div>
          <h1 className="text-3xl lg:text-2xl">Play a bot</h1>
          <div className="text-sm text-muted short:hidden">It plays like people do at the rating you pick, mistakes included.</div>
        </div>
      </div>
      <div>
        <div className="mb-1 flex justify-between text-sm font-medium">
          <span>Bot rating</span>
          <span className="tabular-nums">{setup.botRating}</span>
        </div>
        <input
          type="range"
          min={600}
          max={2600}
          step={50}
          value={setup.botRating}
          onChange={(e) => set({ botRating: Number(e.target.value) })}
          className="w-full accent-[var(--accent)]"
        />
        <div className="mt-1 flex flex-wrap gap-1">
          {[-200, 0, 200].map((d, i) => {
            // Maia knows 600–2600; keep all three choices inside that range.
            const mid = Math.max(800, Math.min(2400, Math.round(props.myRating / 50) * 50))
            const v = mid + d
            return (
              <button key={i} className={`chip ${setup.botRating === v ? 'bg-accent text-accent-ink' : 'bg-black/5 dark:bg-white/5'}`} onClick={() => set({ botRating: v })}>
                {['Easier', 'Your level', 'Harder'][i]} {v}
              </button>
            )
          })}
        </div>
      </div>
      <div>
        <div className="mb-1 text-sm font-medium">You play</div>
        <div className="grid grid-cols-3 gap-1">
          {(['white', 'random', 'black'] as const).map((c) => (
            <button
              key={c}
              onClick={() => set({ color: c })}
              className={`flex items-center justify-center gap-1.5 rounded-lg border py-2 text-sm capitalize ${setup.color === c ? 'border-accent bg-accent/10' : 'border-black/10 dark:border-white/10'}`}
            >
              <span
                className={`h-3.5 w-3.5 rounded-sm ring-1 ring-black/30 ${c === 'white' ? 'bg-white' : c === 'black' ? 'bg-stone-800' : 'bg-gradient-to-r from-white from-50% to-stone-800 to-50%'}`}
              />
              {c}
            </button>
          ))}
        </div>
      </div>
      <div>
        <div className="mb-1 text-sm font-medium">Time</div>
        <div className="grid grid-cols-3 gap-1">
          {TIME_CONTROLS.map((t) => (
            <button
              key={t.id}
              onClick={() => set({ tc: t.id })}
              className={`rounded-lg border py-1.5 text-sm ${setup.tc === t.id ? 'border-accent bg-accent/10' : 'border-black/10 dark:border-white/10'}`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <button className="btn-primary flex items-center justify-center gap-2 py-3 text-base shadow-[0_4px_0_var(--accent-ledge)]" onClick={props.onStart} disabled={props.loading}>
        {props.loading ? <Loader2 size={18} className="animate-spin" /> : <PlayIcon size={18} />}
        {props.loading ? 'Loading the bot…' : 'Play'}
      </button>
      <p className="text-xs text-muted short:hidden">Saved to your games for review. Doesn’t count in your stats.</p>
    </>
  )
}

/** Two taps to resign: on a phone it sits right where a stray thumb lands. */
function ResignButton({ onResign }: { onResign: () => void }) {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const t = setTimeout(() => setArmed(false), 3000)
    return () => clearTimeout(t)
  }, [armed])
  return (
    <button
      className={`btn-ghost flex flex-1 items-center justify-center gap-1.5 max-lg:h-11 ${armed ? 'bg-[var(--loss)]! text-white' : ''}`}
      onClick={() => (armed ? onResign() : setArmed(true))}
    >
      <Flag size={15} /> {armed ? 'Really resign?' : 'Resign'}
    </button>
  )
}

function ResultCard({ game, onReview }: { game: Game; onReview?: () => void }) {
  const o = game.outcome!
  const won = o.result !== '1/2-1/2' && (o.result === '1-0') === (game.userColor === 'white')
  const title = o.result === '1/2-1/2' ? 'Draw' : won ? 'You won' : 'You lost'
  return (
    <div className={`flex items-center gap-3 rounded-lg p-3 ${o.result === '1/2-1/2' ? 'bg-black/5 dark:bg-white/5' : won ? 'bg-[var(--win)]/15' : 'bg-[var(--loss)]/15'}`}>
      <div className="min-w-0 flex-1">
        <div className="font-display text-xl font-semibold">{title}</div>
        <div className="text-sm text-muted first-letter:uppercase">by {o.termination}</div>
      </div>
      {onReview && (
        <button className="btn-primary flex shrink-0 items-center justify-center gap-2" onClick={onReview}>
          <Search size={16} /> Review
        </button>
      )}
    </div>
  )
}

/** Phones: the moves so far on one line, kept at the latest. */
function MoveLine({ sans, blackFirst }: { sans: string[]; blackFirst: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (box.current) box.current.scrollLeft = box.current.scrollWidth
  }, [sans.length])
  if (sans.length === 0) return <p className="px-1 text-sm text-muted">Make your move</p>
  const off = blackFirst ? 1 : 0
  return (
    <div ref={box} className="no-scrollbar overflow-x-auto whitespace-nowrap px-1 font-mono text-[13px]">
      {sans.map((san, i) => (
        <span key={i} className={i === sans.length - 1 ? 'font-semibold' : 'text-muted'}>
          {(i + off) % 2 === 0 ? <span className="text-muted">{(i + off) / 2 + 1}. </span> : i === 0 && <span className="text-muted">1… </span>}
          {san}{' '}
        </span>
      ))}
    </div>
  )
}

function MoveTable({ sans, blackFirst }: { sans: string[]; blackFirst: boolean }) {
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scrollWithin(end.current)
  }, [sans.length])
  const rows: [string, string?][] = []
  const cells = blackFirst && sans.length ? ['…', ...sans] : sans
  for (let i = 0; i < cells.length; i += 2) rows.push([cells[i], cells[i + 1]])
  return (
    <div className="max-h-64 min-h-24 overflow-y-auto rounded-lg bg-black/[0.03] p-2 font-mono text-[13px] dark:bg-white/[0.04]">
      {rows.length === 0 && <div className="p-2 text-center font-sans text-sm text-muted">Make your move</div>}
      {rows.map(([w, b], i) => (
        <div key={i} className="grid grid-cols-[2.5rem_1fr_1fr]">
          <span className="text-muted">{i + 1}.</span>
          <span>{w}</span>
          <span>{b}</span>
        </div>
      ))}
      <div ref={end} />
    </div>
  )
}

function Bar(props: { name: string; rating?: number; clock: number | null; active: boolean; icon?: React.ReactNode; note?: string }) {
  const c = props.clock
  const fmt = (ms: number) => {
    const s = ms / 1000
    const m = Math.floor(s / 60)
    return s < 20 ? `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}.${Math.floor((s * 10) % 10)}` : `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`
  }
  return (
    // On desktop the board is there before the game: a fixed height keeps it in place when one with a clock starts.
    <div className="flex items-center justify-between gap-2 py-1 lg:h-9 lg:py-0">
      <div className="flex min-w-0 items-center gap-2 text-sm">
        {props.icon && <span className="text-muted">{props.icon}</span>}
        <span className="truncate font-semibold">{props.name}</span>
        {props.rating && <span className="text-muted">({props.rating})</span>}
        {props.note && <span className="animate-pulse text-xs text-muted">{props.note}</span>}
      </div>
      {c !== null && (
        <span
          className={`rounded-md px-2.5 py-1 font-mono text-lg font-semibold tabular-nums ${props.active ? (c < 20000 ? 'bg-[var(--loss)] text-white' : 'bg-white text-stone-900 dark:bg-stone-100') : 'bg-black/10 text-muted dark:bg-white/10'}`}
        >
          {fmt(c)}
        </span>
      )}
    </div>
  )
}
