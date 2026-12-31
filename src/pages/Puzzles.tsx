import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { Board } from '../components/board/Board'
import { PAST_PAGE, PastPuzzles } from '../components/PastPuzzles'
import { PhoneTopBar } from '../components/PhoneBars'
import { PuzzleScreen } from '../components/PuzzleScreen'
import { PuzzleTrainer } from '../components/PuzzleTrainer'
import { db } from '../db/db'
import { useGames } from '../db/library'
import { START_FEN } from '../lib/chess'
import { sectionIn, sectionLink, useDesktop, useSectionBack } from '../lib/section'
import { todayEntry, usePuzzleStreak } from '../puzzles/daily'
import { usePuzzleFinder } from '../puzzles/find'
import { usePuzzleRating, useUpcoming } from '../puzzles/rated'
import { inQueue, pastPuzzles, pickRun, type Mode } from '../puzzles/run'
import { accountKey, useSettings } from '../settings'
import { openingStats, type OpeningRow } from '../stats/compute'

/**
 * What's being trained lives in the history entry, so the phone's back gesture leaves the
 * puzzle for this page and a reload stays on it. `inApp`: there's a page of ours to go back to.
 */
interface TrainState {
  mode?: Mode
  inApp?: boolean
}

export default function Puzzles() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { mode, inApp } = (location.state ?? {}) as TrainState
  const accounts = useSettings((s) => s.accounts)
  const rating = usePuzzleRating()
  const streak = usePuzzleStreak()
  const desktop = useDesktop()
  const back = useSectionBack()
  const train = (m: Mode) => navigate('/puzzles', { state: { mode: m, inApp: true } satisfies TrainState })

  const owners = useMemo(() => new Set(accounts.map(accountKey)), [accounts])
  const games = useGames()
  const myGames = useMemo(() => (games ?? []).filter((g) => g.userColor && owners.has(g.owner)), [games, owners])
  const puzzles = useLiveQuery(() => db.puzzles.toArray(), [])
  const attempts = useLiveQuery(() => db.puzzleAttempts.toArray(), [])
  const past = useMemo(() => puzzles && attempts && pastPuzzles(puzzles, attempts), [puzzles, attempts])
  /** How much of the past list is showing. Kept here, so it's the same after looking at a puzzle. */
  const [shown, setShown] = useState(PAST_PAGE)

  // Counted on every render (cheap), so puzzles found after the page opened count as ready.
  const now = Date.now()
  const ready = (puzzles ?? []).filter((p) => inQueue(p, 'auto', now)).length
  /** Your own mistakes come first. With none ready, the page leads with puzzles at your level. */
  const mistake = puzzles && pickRun(puzzles, 'auto', now, 1)[0]
  const rated = useUpcoming(mode || !puzzles || mistake ? undefined : rating)
  const upcoming = mistake ?? rated
  const anyMine = !!puzzles?.some((p) => p.source === 'mine')

  // Openings to train: the most played families per colour.
  const openings = useMemo(() => openingStats(myGames.slice(0, 500), new Map()).filter((r) => r.name !== 'Unknown'), [myGames])

  // Deep links: ?opening=Sicilian%20Defense (Stats), ?train=tactic or drill (Things to work on),
  // ?train=daily (Home), ?puzzle=<id> (a repeated opening slip)
  useEffect(() => {
    const family = params.get('opening')
    const kind = params.get('train')
    const id = params.get('puzzle')
    let m: Mode | null = null
    if (family) {
      if (!games) return
      m = { kind: 'opening', family, color: openings.find((r) => r.name === family)?.color ?? 'white' }
    } else if (kind === 'daily') m = { kind: 'daily' }
    else if (id) m = { kind: 'one', id }
    else if (kind === 'tactic' || kind === 'drill') m = { kind: 'mine', filter: kind }
    if (m) navigate('/puzzles', { replace: true, state: { mode: m } satisfies TrainState })
  }, [params, games, openings, navigate])

  if (mode) {
    return (
      <PuzzleTrainer
        key={location.key}
        mode={mode}
        onExit={() => (inApp ? navigate(-1) : navigate('/puzzles', { replace: true, state: null }))}
        // In place of the finished run, so going back still leads to this page.
        onRated={() => navigate('/puzzles', { replace: true, state: { mode: { kind: 'rated' }, inApp } satisfies TrainState })}
      />
    )
  }

  const section = sectionIn(location.pathname, location.search)
  if (section === 'past') return <PastPuzzles past={past} shown={shown} onMore={() => setShown(shown + PAST_PAGE)} />

  const solveRated = () => train({ kind: 'rated' })
  const solveMine = () => train({ kind: 'mine', filter: 'auto' })
  const solve = mistake ? solveMine : solveRated
  const daily = todayEntry()
  const openingList = <OpeningList openings={openings.slice(0, 8)} onPick={(r) => train({ kind: 'opening', family: r.name, color: r.color })} />
  if (section === 'openings' && !desktop) {
    return (
      <>
        <PhoneTopBar title="My openings" onBack={back} />
        <div className="mx-auto max-w-3xl px-4 py-3">{openingList}</div>
      </>
    )
  }

  const toMove = upcoming?.fen.split(' ')[1] === 'b' ? 'black' : 'white'
  return (
    <div className="h-full lg:h-[calc(100dvh-var(--bar))]">
      <PuzzleScreen
        below="18.5rem"
        tabBar
        header={
          section === 'openings' ? (
            <div className="flex items-center gap-1">
              <button className="-ml-2 flex h-10 w-10 items-center justify-center rounded-md hover:bg-black/5 dark:hover:bg-white/5" onClick={back} aria-label="Back to puzzles" title="Back to puzzles">
                <ArrowLeft className="h-5 w-5" aria-hidden />
              </button>
              <h1 className="text-xl">My openings</h1>
            </div>
          ) : (
            <h1 className="text-3xl">Puzzles</h1>
          )
        }
        board={
          upcoming === undefined ? (
            <div className="aspect-square" aria-hidden />
          ) : (
            // The next puzzle, as it stands before the other side's move. Trying to move a piece starts it.
            <div className="cursor-pointer" onClick={solve}>
              <Board fen={upcoming?.prevFen ?? START_FEN} orientation={toMove} viewOnly />
            </div>
          )
        }
      >
        {section === 'openings' ? (
          openingList
        ) : (
          <>
            {/* The tab bar says it on a phone. */}
            <h1 className="sr-only lg:hidden">Puzzles</h1>
            <div className="flex items-center gap-3 wide:block wide:space-y-4">
              <dl className="flex flex-1 gap-6 wide:gap-10">
                {mistake ? <Figure label={ready === 1 ? 'Mistake ready' : 'Mistakes ready'} value={ready} /> : <Figure label="Rating" value={(puzzles && rating) ?? '–'} />}
                <Figure label="Streak" value={streak === undefined ? '–' : `${streak} ${streak === 1 ? 'day' : 'days'}`} />
              </dl>
              <button className="btn-primary h-12 px-8 text-lg font-semibold wide:w-full" onClick={solve}>
                {/* One item, so the button's gap doesn't widen the space between the words. */}
                <span>
                  Solve<span className="max-wide:hidden">{mistake ? ' my mistakes' : ' puzzles at my level'}</span>
                </span>
              </button>
            </div>
            <ul className="grid grid-cols-2 gap-2 wide:block wide:divide-y wide:divide-black/5 dark:wide:divide-white/5">
              <Row label="Daily puzzle" value={!daily?.done ? 'Ready' : daily.solved ? 'Solved' : 'Done'} onClick={() => train({ kind: 'daily' })} />
              {mistake ? (
                <Row label="At my level" value={rating === undefined ? 'Any kind' : `Rating ${rating}`} onClick={solveRated} />
              ) : (
                <FindMistakes any={anyMine} hasGames={myGames.length > 0} recentIds={myGames.slice(0, 20).map((g) => g.id)} />
              )}
              {openings.length > 0 ? (
                <Row label="My openings" value={`${Math.min(8, openings.length)} to pick from`} to={sectionLink('/puzzles', 'openings')} />
              ) : (
                <Row label="My openings" value="Import your games" to="/" />
              )}
              <Row label="Past puzzles" value={past?.length ? `${past.length} done` : 'None yet'} to={sectionLink('/puzzles', 'past')} />
            </ul>
          </>
        )}
      </PuzzleScreen>
    </div>
  )
}

const Figure = ({ label, value }: { label: string; value: string | number }) => (
  <div className="flex flex-col-reverse">
    <dt className="text-sm text-muted">{label}</dt>
    <dd className="font-display text-2xl leading-tight whitespace-nowrap tabular-nums wide:text-3xl">{value}</dd>
  </div>
)

/** One kind of puzzles: a tile on a phone, a row beside the board on a wide screen. */
function Row({ label, value, to, onClick, disabled }: { label: string; value: string; to?: string; onClick?: () => void; disabled?: boolean }) {
  const cls =
    'flex h-13 w-full flex-col justify-center rounded-md bg-black/5 px-3 text-left enabled:hover:bg-black/10 wide:h-12 wide:flex-row wide:items-center wide:justify-between wide:gap-3 wide:rounded-none wide:bg-transparent wide:px-1 wide:hover:bg-black/5 dark:bg-white/5 dark:wide:bg-transparent dark:wide:hover:bg-white/5'
  const inner = (
    <>
      <span className="truncate font-medium">{label}</span>
      <span className="truncate text-sm text-muted tabular-nums max-wide:text-xs">{value}</span>
    </>
  )
  return (
    <li className="min-w-0">
      {to ? (
        <Link to={to} state={{ listed: true }} className={cls}>
          {inner}
        </Link>
      ) : (
        <button className={cls} onClick={onClick} disabled={disabled}>
          {inner}
        </button>
      )}
    </li>
  )
}

/** No mistakes ready to solve: looks for some in your last 20 games. */
function FindMistakes(props: { any: boolean; hasGames: boolean; recentIds: string[] }) {
  const finder = usePuzzleFinder()
  const label = 'My mistakes'
  if (!props.hasGames) return <Row label={label} value="Import your games" to="/" />
  if (finder.running) return <Row label={label} value={`Checking game ${Math.min(finder.done + 1, finder.total)} of ${finder.total}`} disabled />
  const value = finder.last ? 'None ready today' : props.any ? 'Look for new ones' : 'Find some in my games'
  return <Row label={label} value={value} onClick={() => finder.run(props.recentIds)} />
}

function OpeningList({ openings, onPick }: { openings: OpeningRow[]; onPick: (r: OpeningRow) => void }) {
  return (
    <ul className="grid gap-2">
      {openings.map((r) => (
        <li key={`${r.color}|${r.name}`}>
          <button onClick={() => onPick(r)} aria-label={`${r.name} as ${r.color}`} className="btn-ghost h-11 w-full min-w-0 justify-start text-left">
            <span className={`h-3.5 w-3.5 shrink-0 rounded-sm ring-1 ${r.color === 'white' ? 'bg-white ring-black/30' : 'bg-black ring-white/40'}`} aria-hidden />
            <span className="truncate">{r.name}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}
