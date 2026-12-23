import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useOpeningCheck, type OpeningJob } from '../analysis/openingCheck'
import { db, type AnalysisRecord, type GameRecord } from '../db/db'
import { track } from '../lib/analytics'
import { familyFen } from '../openings/book'
import { slipPuzzle } from '../puzzles/slip'
import { MIN_GAMES, openingReport, type OpeningReportRow, type Verdict } from '../stats/openingReport'
import { SLIP_DEPTH, moveLabel, numbered, openingSlips, type OpeningSlip } from '../stats/openingSlips'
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
const SLIPS_SHOWN = 6

/** Which of your openings work: a verdict on each, from your results and where you stand after move 12. */
export function OpeningReportCard(props: {
  games: GameRecord[]
  analyses: Map<string, AnalysisRecord>
  bookReady: boolean
  onExplore: (color: 'white' | 'black', family: string) => void
}) {
  const { games, analyses, bookReady } = props
  const saved = useLiveQuery(() => db.openingEvals.toArray(), [])
  const evals = useMemo(() => saved && new Map(saved.map((e) => [e.line, e])), [saved])
  const report = useMemo(() => evals && openingReport(games, analyses, evals), [games, analyses, evals])
  const repeated = useMemo(() => (evals && bookReady ? openingSlips(games, evals) : null), [games, evals, bookReady])
  if (!report) return null
  const jobs: OpeningJob[] = [
    ...report.missing.map((line) => ({ line })),
    ...(repeated?.missing ?? []).map((line) => ({ line, minDepth: SLIP_DEPTH })),
  ]
  const slots = report.slots.filter((s) => s.games > 0)
  return (
    <Card
      title="Opening report"
      note="Your score against what the ratings predicted, and how you stand after move 12."
      action={repeated && <CheckButton jobs={jobs} />}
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
                    <Row key={r.name} row={r} fen={bookReady ? familyFen(r.name) : null} onExplore={() => props.onExplore(r.color, r.name)} />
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
      {repeated && repeated.slips.length > 0 && (
        <section className="mt-8">
          <h3 className="text-sm font-semibold">Slips you repeat</h3>
          <p className="mb-3 text-xs text-stone-500">Positions you keep reaching, and the move there that keeps costing you. The arrow is the better move.</p>
          <ul className="grid gap-x-10 gap-y-5 lg:grid-cols-2">
            {repeated.slips.slice(0, SLIPS_SHOWN).map((s) => (
              <SlipRow key={`${s.color}|${s.line.join(' ')}|${s.san}`} slip={s} />
            ))}
          </ul>
        </section>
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

function SlipRow({ slip: s }: { slip: OpeningSlip }) {
  const navigate = useNavigate()
  const [failed, setFailed] = useState(false)
  const practise = async () => {
    track('opening_slip_opened', { to: 'practice' })
    try {
      navigate(`/puzzles?puzzle=${encodeURIComponent(await slipPuzzle(s))}`)
    } catch {
      setFailed(true)
    }
  }
  return (
    <li className="flex gap-3 text-sm">
      <MiniBoard fen={s.fen} size={96} orientation={s.color} arrow={s.bestUci} />
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="font-semibold">
          {moveLabel(s.ply, s.san)} <span className="font-normal text-stone-500">in the {s.opening}</span>
        </div>
        <p>
          Reached {s.reached} times, you played {s.san} in {s.times === s.reached ? 'all of them' : s.times}. <b>{s.bestSan}</b> is better by about{' '}
          {s.pawns.toFixed(1)} {s.pawns.toFixed(1) === '1.0' ? 'pawn' : 'pawns'}.
        </p>
        <p className="text-xs text-stone-500">{numbered(s.line)}</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 pt-0.5">
          <button className="text-accent hover:underline" onClick={practise}>
            Practise it
          </button>
          <Link
            className="text-accent hover:underline"
            to={`/review/${encodeURIComponent(s.gameId)}?ply=${s.ply}`}
            onClick={() => track('opening_slip_opened', { to: 'game' })}
          >
            See it in a game
          </Link>
          {failed && <span className="text-stone-500">Couldn't make the puzzle. Try again.</span>}
        </div>
      </div>
    </li>
  )
}

function CheckButton({ jobs }: { jobs: OpeningJob[] }) {
  const check = useOpeningCheck()
  const n = jobs.length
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
          title="Evaluates your opening positions with Stockfish, in your browser"
          onClick={() => {
            track('opening_check_started', { positions: n })
            check.run(jobs)
          }}
        >
          Check my openings ({n} {n === 1 ? 'position' : 'positions'})
        </button>
      )}
    </div>
  )
}
