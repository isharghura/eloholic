import { ChevronDown, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useBatch } from '../analysis/batch'
import type { GameRecord, TimeClass } from '../db/db'
import { useDigests, useGames, useHeldDigests, useHeldGames } from '../db/library'
import { track } from '../lib/analytics'
import { capital, formatShortDate } from '../lib/format'
import { remember } from '../lib/remember'
import { useDesktop } from '../lib/section'
import { useSettings, type Account } from '../settings'
import type { ReviewDigest } from '../stats/digest'
import { CAUSES, lostTimeClasses, MIN_LOSSES, whyLost, type Loss, type LossCause, type WhyLost as Why } from '../stats/losses'
import { moveLabel } from '../stats/openingSlips'
import { myGames } from '../stats/weekly'
import { ReviewMore } from './ReviewMore'
import { Empty } from './statsUi'
import { TimeSelect } from './TimeIcon'

const mineOf = remember(myGames)
const whyOf = remember((games: GameRecord[], digests: Map<string, ReviewDigest>, accounts: Account[], timeClass?: TimeClass) =>
  whyLost(mineOf(games, accounts), digests, timeClass),
)
const classesOf = remember((games: GameRecord[], accounts: Account[]) => lostTimeClasses(mineOf(games, accounts)))

/** For Home: your rated losses in the time control you play most. Undefined while loading, null with no losses. */
export function useWhyLost(): Why | null | undefined {
  const accounts = useSettings((s) => s.accounts)
  const games = useHeldGames()
  const digests = useHeldDigests()
  return games && digests && whyOf(games, digests, accounts)
}

export const reviewedLosses = (w: Why) => w.games - w.unreviewed.length

/** Stats: what decided each of your recent rated losses, the most common reason first and open. */
export function WhyLost() {
  const accounts = useSettings((s) => s.accounts)
  const games = useGames()
  const digests = useDigests()
  const desktop = useDesktop()
  const error = useBatch((s) => s.error)
  const [timeClass, setTimeClass] = useState<TimeClass>()
  /** The reason you opened; null once you close it. */
  const [picked, setPicked] = useState<LossCause | null>()
  if (!games || !digests) return <Empty>Reading your reviews…</Empty>
  const w = whyOf(games, digests, accounts, timeClass)
  if (!w) return <Empty>No rated losses to look at yet.</Empty>

  const done = reviewedLosses(w)
  const open = picked === null && !desktop ? undefined : (w.causes.find((c) => c.cause === picked) ?? w.causes[0])
  const most = w.causes[0]?.losses.length ?? 1
  const choose = (cause: LossCause) => {
    const closing = !desktop && open?.cause === cause
    setPicked(closing ? null : cause)
    if (!closing) track('loss_cause_opened', { cause, from: 'stats' })
  }

  const picker = (
    <TimeSelect
      timeClass={w.timeClass}
      className="shrink-0"
      aria-label="Time control"
      value={w.timeClass}
      onChange={(e) => {
        setTimeClass(e.target.value as TimeClass)
        setPicked(undefined)
      }}
    >
      {classesOf(games, accounts).map((t) => (
        <option key={t} value={t}>
          {capital(t)}
        </option>
      ))}
    </TimeSelect>
  )
  const problem = error && <p className="text-sm text-[var(--ink-blunder)]">{error}</p>

  if (done < MIN_LOSSES)
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <p>See what decides your losses, and what to fix first.</p>
          {picker}
        </div>
        {w.games < MIN_LOSSES ? (
          <p className="text-sm text-muted">It takes {MIN_LOSSES} rated losses to see a pattern. You have {w.games} here.</p>
        ) : (
          <ReviewMore ids={w.unreviewed} label={`Review my last ${w.games} rated losses`} primary />
        )}
        {problem}
      </div>
    )

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p>{w.unreviewed.length ? `${done} of your last ${w.games} rated losses` : `Your last ${done} rated losses`}</p>
        {picker}
      </div>
      <div className="lg:grid lg:grid-cols-2 lg:gap-12">
        <div className="space-y-4">
          <ul className="divide-y divide-black/5 dark:divide-white/5">
            {w.causes.map(({ cause, losses }) => {
              const on = open?.cause === cause
              return (
                <li key={cause}>
                  <button
                    className={`grid h-11 w-full grid-cols-[1fr_5rem_1.5rem_1rem] items-center gap-3 text-left lg:grid-cols-[1fr_8rem_1.5rem_1rem] ${on ? 'font-semibold' : ''}`}
                    aria-expanded={on}
                    onClick={() => choose(cause)}
                  >
                    <span className="truncate">{CAUSES[cause].title}</span>
                    <span className="h-2.5 rounded bg-[var(--chart-grid)]" aria-hidden>
                      <span className="block h-full rounded bg-[var(--series-1)]" style={{ width: `${(losses.length / most) * 100}%` }} />
                    </span>
                    <span className="text-right tabular-nums">{losses.length}</span>
                    <ChevronDown size={16} className={`text-muted ${on ? 'rotate-180 lg:-rotate-90' : 'lg:-rotate-90'}`} aria-hidden />
                  </button>
                  {on && !desktop && <Detail key={cause} cause={cause} losses={losses} show={2} />}
                </li>
              )
            })}
          </ul>
          {w.wasWinning > 1 && (
            <p className="text-sm">
              You were winning at some point in <b className="tabular-nums">{w.wasWinning}</b> of these {done}.
            </p>
          )}
          {(w.unreviewed.length > 0 || problem) && (
            <div className="space-y-2">
              <ReviewMore ids={w.unreviewed} label={w.unreviewed.length === 1 ? 'Review the other one' : `Review the other ${w.unreviewed.length}`} />
              {problem}
            </div>
          )}
        </div>
        {desktop && open && (
          <section aria-live="polite">
            <h2 className="mb-1 text-lg">{CAUSES[open.cause].title}</h2>
            <Detail key={open.cause} cause={open.cause} losses={open.losses} show={6} />
          </section>
        )}
      </div>
    </div>
  )
}

/** One reason: what to do about it, and the games it cost you, each opening at the move that decided it. */
function Detail({ cause, losses, show }: { cause: LossCause; losses: Loss[]; show: number }) {
  const [all, setAll] = useState(false)
  const { tip, practice } = CAUSES[cause]
  // A button to show one more game would take the room of that game.
  const shown = all || losses.length <= show + 1 ? losses : losses.slice(0, show)
  return (
    <div className="space-y-2 pb-3">
      <p className="text-sm">{tip}</p>
      {practice && (
        <Link to={practice.to} className="inline-block text-sm underline" onClick={() => track('loss_cause_opened', { cause, from: 'practice' })}>
          {practice.label}
        </Link>
      )}
      <ul>
        {shown.map((l) => (
          <li key={l.gameId}>
            <Link
              to={`/review/${encodeURIComponent(l.gameId)}?ply=${l.ply}`}
              className="-mx-2 flex items-center gap-3 rounded-md px-2 py-1.5 hover:bg-black/5 dark:hover:bg-white/5"
              onClick={() => track('loss_cause_opened', { cause, from: 'game' })}
            >
              <span className="min-w-0 flex-1 text-sm leading-snug">
                <span className="block">
                  <b>{moveLabel(l.ply, l.san)}</b> {l.what}
                </span>
                <span className="block truncate text-xs text-muted">
                  Against {l.opponent}, {formatShortDate(l.date)}
                </span>
              </span>
              <ChevronRight size={16} className="shrink-0 text-muted" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      {shown.length < losses.length && (
        <button className="text-sm underline" onClick={() => setAll(true)}>
          Show all {losses.length}
        </button>
      )}
    </div>
  )
}
