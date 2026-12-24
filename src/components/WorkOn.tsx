import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { GameRecord } from '../db/db'
import { useHeldDigests, useHeldGames } from '../db/library'
import { remember } from '../lib/remember'
import { useSettings, type Account } from '../settings'
import type { ReviewDigest } from '../stats/digest'
import { myGames } from '../stats/weekly'
import { MIN_GAMES, RECENT, workOn, type WorkOn } from '../stats/workOn'
import { track } from '../lib/analytics'

const moveLabel = (ply: number, san: string) => `${Math.ceil(ply / 2)}${ply % 2 ? '.' : '…'} ${san}`

// Newest first; enough games that RECENT of them are likely reviewed.
const workOnOf = remember((games: GameRecord[], digests: Map<string, ReviewDigest>, accounts: Account[]) =>
  workOn(myGames(games.slice(0, RECENT * 5), accounts), digests),
)

/** From your recent reviewed games; undefined while loading. */
export function useWorkOn(): WorkOn | undefined {
  const accounts = useSettings((s) => s.accounts)
  const games = useHeldGames()
  const digests = useHeldDigests()
  return games && digests && workOnOf(games, digests, accounts)
}

/** Stats: the three habits costing you most, with an example and somewhere to practise. `alone`: on a screen that already has the title. */
export function WorkOnList({ alone }: { alone?: boolean }) {
  const w = useWorkOn()
  if (!w || (!alone && w.items.length === 0 && w.games === 0)) return null
  return (
    <section className={alone ? '' : 'border-t border-black/10 pt-5 dark:border-white/10'}>
      {!alone && <h2 className="mb-3 text-lg">Things to work on</h2>}
      {w.items.length === 0 ? (
        <p className="text-sm text-muted">
          {w.games < MIN_GAMES
            ? `Review ${MIN_GAMES - w.games} more of your games and this shows the habits costing you the most.`
            : 'Nothing stands out in your recent games. Keep it up.'}
        </p>
      ) : (
        <ol className="grid gap-5 lg:grid-cols-3 lg:gap-10">
          {w.items.map((it) => (
            <li key={it.theme} className="space-y-1 text-sm">
              <h3 className="text-base font-semibold">{it.title}</h3>
              <p className="text-muted">{it.evidence}</p>
              <p>{it.tip}</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1 pt-0.5">
                <Link
                  to={`/review/${encodeURIComponent(it.example.gameId)}?ply=${it.example.ply}`}
                  className="underline"
                  onClick={() => track('work_on_opened', { theme: it.theme, to: 'example' })}
                >
                  See {moveLabel(it.example.ply, it.example.san)}
                </Link>
                {it.practice && (
                  <Link to={it.practice.to} className="underline" onClick={() => track('work_on_opened', { theme: it.theme, to: 'practice' })}>
                    {it.practice.label}
                  </Link>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

/** Review summary: the same three, marking the ones this game has, one tap from the move. */
export function WorkOnInGame({ game, onJump }: { game: GameRecord; onJump: (ply: number) => void }) {
  const accounts = useSettings((s) => s.accounts)
  const w = useWorkOn()
  if (!w || w.items.length === 0 || myGames([game], accounts).length === 0) return null
  return (
    <section className="border-t border-black/10 pt-3 dark:border-white/10">
      <div className="mb-1 flex items-baseline justify-between gap-x-3 pl-1">
        <h3 className="text-sm font-semibold">Things to work on</h3>
        <span className="text-xs text-muted">Last {w.games} games</span>
      </div>
      <ul className="divide-y divide-black/5 dark:divide-white/5">
        {w.items.map((it) => {
          const here = it.byGame[game.id]
          const text = (
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{it.title}</span>
              <span className="block truncate text-xs text-muted">
                {here
                  ? `This game at ${moveLabel(here.ply, here.san)} (${it.count} of ${w.games} games)`
                  : `${it.count} of ${w.games} games`}
              </span>
            </span>
          )
          return (
            <li key={it.theme}>
              {here ? (
                <button
                  className="flex w-full items-center gap-3 rounded-md px-1 py-2 text-left hover:bg-black/5 dark:hover:bg-white/5"
                  title="Jump to the move in this game"
                  onClick={() => {
                    track('work_on_opened', { theme: it.theme, to: 'this-game' })
                    onJump(here.ply)
                  }}
                >
                  {text}
                  <ChevronRight size={16} className="shrink-0 text-stone-400" aria-hidden />
                </button>
              ) : (
                <div className="flex items-center gap-3 px-1 py-2">{text}</div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
