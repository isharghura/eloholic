import { SlidersHorizontal } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { StatsHabits } from '../components/StatsHabits'
import { StatsMistakes } from '../components/StatsMistakes'
import { StatsOpenings } from '../components/StatsOpenings'
import { PhoneTopBar } from '../components/PhoneBars'
import { SectionList } from '../components/SectionList'
import { Select } from '../components/Select'
import { TimeSelect } from '../components/TimeIcon'
import { StatsOverview, WorthKnowing } from '../components/StatsOverview'
import { WhyLost } from '../components/WhyLost'
import { YourWeek } from '../components/YourWeek'
import type { GameRecord, TimeClass } from '../db/db'
import { useDigests, useGames } from '../db/library'
import { isFriendGame } from '../import/owner'
import type { ReviewDigest } from '../stats/digest'
import { capital } from '../lib/format'
import { remember } from '../lib/remember'
import { accountKey, useSettings, type Account } from '../settings'
import { useDesktop, useOpeningsView, useSection, useSectionBack } from '../lib/section'
import { mistakeProfile, overview } from '../stats/compute'
import { openingRange, RANGES, rangeStart, TIME_CLASSES } from '../stats/filters'

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'losses', label: 'Why you lost' },
  { id: 'openings', label: 'Openings' },
  { id: 'mistakes', label: 'Mistakes' },
  { id: 'habits', label: 'Habits' },
] as const

/** Phones open on the overview, with the rest behind a list. */
const SECTIONS = [
  { id: 'losses', label: 'Why you lost' },
  { id: 'openings', label: 'Openings' },
  { id: 'mistakes', label: 'Mistakes' },
  { id: 'habits', label: 'Habits' },
  { id: 'week', label: 'Your week' },
]

const VIEWS = { opening: 'Opening', all: 'All openings', slips: 'Slips you repeat', moves: 'Your moves' }


const NONE = new Map<string, ReviewDigest>()
const overviewOf = remember(overview)
const mistakesOf = remember(mistakeProfile)
/** Your games under the filters; `today` (days since 1970) moves the date ranges on. */
const pick = remember(
  (all: GameRecord[], accounts: Account[], account: string, timeClass: TimeClass | 'all', range: string, ratedOnly: boolean, today: number) => {
    const owners = new Set(accounts.map(accountKey))
    const since = rangeStart(range, today)
    return all.filter(
      (g) =>
        g.userColor &&
        !isFriendGame(g) &&
        (account === 'all' ? owners.has(g.owner) || owners.size === 0 : g.owner === account) &&
        (timeClass === 'all' || g.timeClass === timeClass) &&
        g.date >= since &&
        (!ratedOnly || g.rated),
    )
  },
)
/** The date of your newest game, for the range to open on. */
const newestOf = remember((all: GameRecord[], accounts: Account[]) => {
  const owners = new Set(accounts.map(accountKey))
  let newest: number | undefined
  for (const g of all) if (g.userColor && !isFriendGame(g) && (owners.has(g.owner) || owners.size === 0) && g.date > (newest ?? -Infinity)) newest = g.date
  return newest
})

export default function Stats() {
  const accounts = useSettings((s) => s.accounts)
  const tabButtons = useRef<(HTMLButtonElement | null)[]>([])
  const [params, setParams] = useSearchParams()
  const section = useSection()
  const back = useSectionBack()
  const view = useOpeningsView()
  const desktop = useDesktop()
  // On desktop your week is in the overview.
  const asked = params.get('tab')
  const tab = section ?? TABS.find((t) => t.id === asked)?.id ?? 'overview'
  function selectTab(id: (typeof TABS)[number]['id']) {
    setParams(id === 'overview' ? {} : { tab: id }, { replace: true })
  }

  const [account, setAccount] = useState('all')
  const [timeClass, setTimeClass] = useState<TimeClass | 'all'>('all')
  const [pickedRange, setRange] = useState<string | null>(null)
  const [ratedOnly, setRatedOnly] = useState(false)
  const [filtering, setFiltering] = useState(false)

  const allGames = useGames()
  const analyses = useDigests()
  const today = Math.floor(Date.now() / 86400_000)
  if (!allGames) return <div className="p-8 text-muted">Loading…</div>
  const range = pickedRange ?? openingRange(newestOf(allGames, accounts), today)
  const games = pick(allGames, accounts, account, timeClass, range, ratedOnly, today)
  const o = overviewOf(games)
  const mistakes = mistakesOf(games, analyses ?? NONE)

  if (games.length === 0 && allGames.length === 0)
    return (
      <div className="mx-auto max-w-xl space-y-4 p-4 lg:pt-8">
        <h1 className="text-3xl">Stats</h1>
        <p className="text-lg text-muted">Your rating, openings and mistakes, worked out from your own games.</p>
        <Link to="/" className="btn-primary px-5 py-3 text-base">
          Import your games
        </Link>
      </div>
    )

  const filters = tab !== 'losses'
  // What's being shown, on the button itself.
  const active = [
    account !== 'all' && accounts.find((a) => accountKey(a) === account)?.username,
    timeClass !== 'all' && capital(timeClass),
    range !== 'all' && RANGES.find((r) => r.id === range)!.label,
    ratedOnly && 'Rated',
  ].filter(Boolean)

  const content =
    // These two always look at your latest games, whatever the filters.
    tab === 'week' ? (
      <YourWeek alone />
    ) : tab === 'losses' ? (
      <WhyLost />
    ) : games.length === 0 ? (
      <div className="flex-1 py-10 text-center text-muted">No games match these filters.</div>
    ) : tab === 'overview' ? (
      <StatsOverview games={games} o={o} mistakes={mistakes} timeClass={timeClass} />
    ) : !analyses ? (
      <div className="py-10 text-center text-muted">Reading your reviews…</div>
    ) : tab === 'openings' ? (
      <StatsOpenings games={games} analyses={analyses} />
    ) : tab === 'mistakes' ? (
      <StatsMistakes games={games} analyses={analyses} mistakes={mistakes} />
    ) : (
      <div className="space-y-5">
        <StatsHabits games={games} analyses={analyses} o={o} />
        {/* On desktop this is in the overview. */}
        {!desktop && <WorthKnowing games={games} o={o} mistakes={mistakes} />}
      </div>
    )

  if (section)
    return (
      <div className="flex min-h-full flex-col">
        <PhoneTopBar
          title={view ? (view.name ?? VIEWS[view.kind]) : SECTIONS.find((s) => s.id === section)?.label}
          note={section !== 'week' && section !== 'losses' && [view && `As ${capital(view.color)}`, ...active].filter(Boolean).join(', ')}
          onBack={back}
        />
        {/* A section can fill the rest of the screen. */}
        <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 py-4 short:py-2.5">{content}</div>
      </div>
    )

  return (
    <div className="mx-auto max-w-5xl px-4 py-3 max-lg:flex max-lg:min-h-full max-lg:flex-col max-lg:gap-3 short:gap-2 short:py-2 lg:space-y-4 lg:pt-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-3xl">Stats</h1>
        {/* Why you lost picks its own games; the button keeps its room, so the tabs don't move. */}
        <button className={`btn-ghost min-w-0 ${filters ? '' : 'invisible'}`} onClick={() => setFiltering(!filtering)} aria-expanded={filtering}>
          <SlidersHorizontal className="h-4 w-4 shrink-0" aria-hidden />
          <span className="truncate">{active.length ? active.join(', ') : 'All games'}</span>
        </button>
      </div>
      {filtering && filters && (
        <div className="card flex flex-wrap items-center gap-2 p-3">
          {accounts.length > 1 && (
            <Select aria-label="Account" value={account} onChange={(e) => setAccount(e.target.value)}>
              <option value="all">All accounts</option>
              {accounts.map((a) => (
                <option key={accountKey(a)} value={accountKey(a)}>
                  {a.username} ({a.platform === 'chesscom' ? 'chess.com' : 'lichess'})
                </option>
              ))}
            </Select>
          )}
          <TimeSelect timeClass={timeClass} aria-label="Time control" value={timeClass} onChange={(e) => setTimeClass(e.target.value as TimeClass | 'all')}>
            <option value="all">All time controls</option>
            {TIME_CLASSES.map((t) => (
              <option key={t} value={t}>
                {capital(t)}
              </option>
            ))}
          </TimeSelect>
          <Select aria-label="Dates" value={range} onChange={(e) => setRange(e.target.value)}>
            {RANGES.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </Select>
          <label className="flex h-10 items-center gap-2 text-sm">
            <input type="checkbox" checked={ratedOnly} onChange={(e) => setRatedOnly(e.target.checked)} /> Rated only
          </label>
          <Link to="/compare" className="ml-auto text-sm underline">
            Compare with a friend
          </Link>
        </div>
      )}
      <div role="tablist" aria-label="Stats" className="hidden gap-6 border-b border-black/10 lg:flex dark:border-white/10">
        {TABS.map((t, index) => (
          <button
            key={t.id}
            ref={(button) => {
              tabButtons.current[index] = button
            }}
            role="tab"
            id={`stats-tab-${t.id}`}
            aria-controls={`stats-panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onKeyDown={(event) => {
              if (event.altKey || event.ctrlKey || event.metaKey) return
              let next: number
              if (event.key === 'ArrowRight') next = (index + 1) % TABS.length
              else if (event.key === 'ArrowLeft') next = (index + TABS.length - 1) % TABS.length
              else if (event.key === 'Home') next = 0
              else if (event.key === 'End') next = TABS.length - 1
              else return
              event.preventDefault()
              tabButtons.current[next]?.focus()
              selectTab(TABS[next].id)
            }}
            aria-selected={tab === t.id}
            onClick={() => selectTab(t.id)}
            className={`-mb-px h-11 border-b-2 text-base font-semibold ${tab === t.id ? 'border-accent' : 'border-transparent text-muted hover:text-stone-900 dark:hover:text-stone-100'}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {desktop
        ? TABS.map((t) => (
            <div
              key={t.id}
              role="tabpanel"
              id={`stats-panel-${t.id}`}
              aria-labelledby={`stats-tab-${t.id}`}
              hidden={tab !== t.id}
              tabIndex={0}
            >
              {tab === t.id && content}
            </div>
          ))
        : content}
      {!desktop && <SectionList page="/stats" rows={SECTIONS} />}
    </div>
  )
}
