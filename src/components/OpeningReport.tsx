import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useOpeningCheck } from '../analysis/openingCheck'
import { db, type AnalysisRecord, type GameRecord } from '../db/db'
import { track } from '../lib/analytics'
import { MIN_GAMES, openingReport, type OpeningReport, type OpeningReportRow, type Verdict } from '../stats/openingReport'
import { Card, Empty } from './statsUi'
import { MiniBoard } from './statsVisuals'

const VERDICT: Record<Exclude<Verdict, 'few'>, { label: string; color: string }> = {
  keep: { label: 'Keep', color: 'var(--win)' },
  fix: { label: 'Fix', color: 'var(--loss)' },
  later: { label: 'Not the opening', color: 'var(--draw)' },
  unchecked: { label: 'Not checked yet', color: 'var(--chart-grid)' },
}

/** Openings listed for each choice; the tables below have the rest. */
const SHOWN = 4

/** Which of your openings work: a verdict on each, from your results and where you stand after move 12. */
export function OpeningReportCard(props: {
  games: GameRecord[]
  analyses: Map<string, AnalysisRecord>
  fenOf: (family: string) => string | null
  onExplore: (color: 'white' | 'black', family: string) => void
}) {
  const { games, analyses } = props
  const saved = useLiveQuery(() => db.openingEvals.toArray(), [])
  const report = useMemo(() => saved && openingReport(games, analyses, new Map(saved.map((e) => [e.line, e]))), [games, analyses, saved])
  if (!report) return null
  const slots = report.slots.filter((s) => s.games > 0)
  return (
    <Card
      title="Opening report"
      note="Your score against what the ratings predicted, and how you stand after move 12."
      action={<CheckButton report={report} />}
    >
      {slots.length === 0 ? (
        <Empty>No openings in these games.</Empty>
      ) : (
        <div className="grid gap-x-10 gap-y-8 lg:grid-cols-2">
          {slots.map((s) => {
            const judged = s.rows.filter((r) => r.verdict !== 'few')
            const few = s.rows.length - judged.length
            return (
              <section key={s.id} className="min-w-0">
                <h3 className="mb-2 flex items-baseline justify-between gap-3 text-sm font-semibold">
                  {s.title}
                  <span className="text-xs font-normal tabular-nums text-stone-500">
                    {s.games} {s.games === 1 ? 'game' : 'games'}
                  </span>
                </h3>
                <ul className="space-y-4">
                  {judged.slice(0, SHOWN).map((r) => (
                    <Row key={r.name} row={r} fen={props.fenOf(r.name)} onExplore={() => props.onExplore(r.color, r.name)} />
                  ))}
                </ul>
                {few > 0 && (
                  <p className="mt-3 text-xs text-stone-500">
                    {judged.length ? `${few} more` : few} {few === 1 ? 'opening has' : 'openings have'} fewer than {MIN_GAMES} games, too few to judge.
                  </p>
                )}
              </section>
            )
          })}
        </div>
      )}
    </Card>
  )
}

function Row({ row, fen, onExplore }: { row: OpeningReportRow; fen: string | null; onExplore: () => void }) {
  const v = VERDICT[row.verdict as Exclude<Verdict, 'few'>]
  return (
    <li className="flex gap-3 border-l-2 pl-3 text-sm" style={{ borderColor: v.color }}>
      {fen ? <MiniBoard fen={fen} size={48} orientation={row.color} /> : <span className="h-12 w-12 shrink-0 rounded-[3px] bg-black/5 dark:bg-white/5" />}
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex items-baseline justify-between gap-3">
          <span className="font-semibold">{row.name}</span>
          <span className="shrink-0 text-xs font-semibold">{v.label}</span>
        </div>
        {row.reason && <p>{row.reason}</p>}
        <p className="text-xs tabular-nums text-stone-500">
          {row.games} games · scored {row.score.toFixed(0)}%, ratings predicted {row.expected.toFixed(0)}%
        </p>
        {row.verdict === 'fix' && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 pt-0.5">
            <button className="text-accent hover:underline" onClick={onExplore}>
              Explore your moves
            </button>
            <Link className="text-accent hover:underline" to={`/puzzles?opening=${encodeURIComponent(row.name)}`}>
              Train this opening
            </Link>
          </div>
        )}
      </div>
    </li>
  )
}

function CheckButton({ report }: { report: OpeningReport }) {
  const check = useOpeningCheck()
  const n = report.missing.length
  if (check.running)
    return (
      <div className="flex items-center gap-2 text-xs tabular-nums text-stone-500" role="status">
        Checking {check.done}/{check.total}…
        <button className="underline" onClick={check.cancel}>
          Stop
        </button>
      </div>
    )
  return (
    <div className="flex items-center gap-3">
      {check.error && <span className="text-sm text-red-500">{check.error}</span>}
      {n > 0 && (
        <button
          className="btn-ghost px-2 py-1 text-xs"
          title="Evaluates one position per game with Stockfish, in your browser"
          onClick={() => {
            track('opening_check_started', { positions: n })
            check.run(report.missing)
          }}
        >
          Check my openings ({n} {n === 1 ? 'position' : 'positions'})
        </button>
      )}
    </div>
  )
}
