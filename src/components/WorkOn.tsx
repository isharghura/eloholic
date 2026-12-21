import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { db, type AnalysisRecord, type GameRecord } from '../db/db'
import { useSettings } from '../settings'
import { myGames } from '../stats/weekly'
import { MIN_GAMES, RECENT, workOn, type WorkOn } from '../stats/workOn'
import { track } from '../lib/analytics'
import { Card } from './statsUi'

const moveLabel = (ply: number, san: string) => `${Math.ceil(ply / 2)}${ply % 2 ? '.' : '…'} ${san}`

/** Your recent reviewed games, read from the database; undefined while loading. */
function useWorkOn(): WorkOn | undefined {
  const accounts = useSettings((s) => s.accounts)
  return useLiveQuery(async () => {
    // Newest first; enough games that RECENT of them are likely reviewed.
    const recent = myGames(await db.games.orderBy('date').reverse().limit(RECENT * 5).toArray(), accounts)
    const rows = await db.analyses.bulkGet(recent.map((g) => g.id))
    const analyses = new Map<string, AnalysisRecord>(rows.flatMap((a) => (a ? [[a.gameId, a] as const] : [])))
    return workOn(recent, analyses)
  }, [accounts])
}

/** Home: the three habits costing you most, with an example and somewhere to practise. */
export function WorkOnCard() {
  const w = useWorkOn()
  if (!w || (w.items.length === 0 && w.games === 0)) return null
  return (
    <Card title="Things to work on" note={w.items.length ? `From your last ${w.games} reviewed games` : undefined}>
      {w.items.length === 0 ? (
        <p className="text-sm text-stone-500">
          {w.games < MIN_GAMES
            ? `Review ${MIN_GAMES - w.games} more of your games and this shows the habits costing you the most.`
            : 'Nothing stands out in your recent games. Keep it up.'}
        </p>
      ) : (
        <ol className="divide-y divide-black/5 dark:divide-white/5">
          {w.items.map((it, i) => (
            <li key={it.theme} className="grid grid-cols-[1.75rem_1fr] gap-x-2 py-3 first:pt-0 last:pb-0">
              <span className="font-display text-xl font-semibold text-stone-400">{i + 1}</span>
              <div className="min-w-0 space-y-1">
                <div className="font-semibold">{it.title}</div>
                <div className="text-sm text-stone-500">{it.evidence}</div>
                <p className="text-sm">{it.tip}</p>
                <div className="flex flex-wrap gap-x-4 gap-y-1 pt-0.5 text-sm">
                  <Link
                    to={`/review/${encodeURIComponent(it.example.gameId)}?ply=${it.example.ply}`}
                    className="text-accent hover:underline"
                    onClick={() => track('work_on_opened', { theme: it.theme, to: 'example' })}
                  >
                    See it: {moveLabel(it.example.ply, it.example.san)}
                  </Link>
                  {it.practice && (
                    <Link to={it.practice.to} className="text-accent hover:underline" onClick={() => track('work_on_opened', { theme: it.theme, to: 'practice' })}>
                      {it.practice.label}
                    </Link>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Card>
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
        <span className="text-xs text-stone-500">Last {w.games} games</span>
      </div>
      <ul className="divide-y divide-black/5 dark:divide-white/5">
        {w.items.map((it) => {
          const here = it.byGame[game.id]
          const text = (
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{it.title}</span>
              <span className="block truncate text-xs text-stone-500">
                {here ? `This game at ${moveLabel(here.ply, here.san)} · ` : ''}
                {it.count} of {w.games} games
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
