import { TrendingDown, TrendingUp } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { WeekReport } from '../stats/weekly'
import { ClassIcon } from './ClassIcon'
import { CLASS_META } from './classMeta'
import { MiniBoard, WdlDonut } from './statsVisuals'
import { Card } from './statsUi'
import { ShareWeekButton } from './ShareWeek'

const pct = (v: number | null) => (v === null ? '–' : `${v.toFixed(0)}%`)
function Delta({ now, before, suffix = '' }: { now: number | null; before: number | null; suffix?: string }) {
  if (now === null || before === null) return null
  const d = now - before
  if (Math.abs(d) < 0.5) return <span className="text-xs text-muted">same as last week</span>
  const Up = d > 0 ? TrendingUp : TrendingDown
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-semibold ${d > 0 ? 'text-[var(--chip-win-ink)]' : 'text-[var(--chip-loss-ink)]'}`}>
      <Up size={12} aria-hidden /> {d > 0 ? '+' : ''}
      {d.toFixed(0)}
      {suffix} vs last week
    </span>
  )
}

export function WeeklyReportCard({ r, onPrev, onNext, canNext }: { r: WeekReport; onPrev: () => void; onNext: () => void; canNext: boolean }) {
  const fmt = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  return (
    <Card
      title="Your week"
      note={`${fmt(r.start)} – ${fmt(r.end - 1)}`}
      action={
        <div className="flex gap-1 text-sm">
          {r.games > 0 && <ShareWeekButton r={r} />}
          <button className="btn-ghost !px-2 !py-1" onClick={onPrev} aria-label="Previous week">
            ←
          </button>
          <button className="btn-ghost !px-2 !py-1 disabled:opacity-30" onClick={onNext} disabled={!canNext} aria-label="Next week">
            →
          </button>
        </div>
      }
    >
      {r.games === 0 ? (
        <div className="py-6 text-center text-sm text-muted">No games this week{r.prev.games ? ` (${r.prev.games} the week before)` : ''}.</div>
      ) : (
        <div className="grid gap-4 md:grid-cols-[auto_1fr_1fr]">
          <div className="flex items-center gap-3">
            <WdlDonut w={r.wdl} size={84} label={`${r.games} games`} />
            <div className="space-y-1 text-sm">
              <div>
                <b>{r.wdl.win}</b> won · <b>{r.wdl.draw}</b> drawn · <b>{r.wdl.loss}</b> lost
              </div>
              <Delta now={r.score} before={r.prev.score} suffix="%" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
            <Stat label="Accuracy" value={pct(r.accuracy)} sub={<Delta now={r.accuracy} before={r.prev.accuracy} />} />
            <Stat
              label={r.rating ? `${r.rating.timeClass} rating` : 'Rating'}
              value={r.rating ? String(r.rating.to) : '–'}
              sub={
                r.rating ? (
                  <span className={`text-xs font-semibold ${r.rating.to >= r.rating.from ? 'text-[var(--chip-win-ink)]' : 'text-[var(--chip-loss-ink)]'}`}>
                    {r.rating.to >= r.rating.from ? '+' : ''}
                    {r.rating.to - r.rating.from} this week
                  </span>
                ) : null
              }
            />
            <Stat label="Puzzles solved" value={String(r.puzzlesSolved)} />
            <Stat
              label="Most mistakes in"
              value={r.mistakesByPhase ? r.mistakesByPhase.phase : '–'}
              sub={r.mistakesByPhase ? <span className="text-xs text-muted">{r.mistakesByPhase.count} mistakes</span> : r.reviewed ? null : <span className="text-xs text-muted">review games to see</span>}
            />
          </div>
          {r.bestMove ? (
            <Link
              to={`/review/${encodeURIComponent(r.bestMove.gameId)}?ply=${r.bestMove.ply}`}
              className="flex items-center gap-3 rounded-lg p-2 hover:bg-black/5 dark:hover:bg-white/5"
              title="See it in the review"
            >
              <MiniBoard fen={r.bestMove.fenBefore} size={96} orientation={r.bestMove.fenBefore.split(' ')[1] === 'w' ? 'white' : 'black'} arrow={r.bestMove.uci} />
              <div className="min-w-0 text-sm">
                <div className="text-xs text-muted">Move of the week</div>
                <div className="flex items-center gap-1.5 text-lg font-bold">
                  <ClassIcon cls={r.bestMove.cls} size={20} />
                  {Math.ceil(r.bestMove.ply / 2)}
                  {r.bestMove.ply % 2 ? '.' : '...'} {r.bestMove.san}
                </div>
                <div className="text-xs text-muted">
                  {CLASS_META[r.bestMove.cls].label} vs {r.bestMove.opponent}
                </div>
              </div>
            </Link>
          ) : (
            <div className="flex items-center text-sm text-muted">{r.reviewed ? 'No brilliant or great moves this week. Next week!' : 'Review this week’s games to find your move of the week.'}</div>
          )}
        </div>
      )}
    </Card>
  )
}

function Stat(props: { label: string; value: string; sub?: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-muted first-letter:uppercase">{props.label}</div>
      <div className="font-display text-xl font-semibold capitalize tabular-nums">{props.value}</div>
      {props.sub}
    </div>
  )
}
