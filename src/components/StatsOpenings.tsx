import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useOpeningCheck, type OpeningJob } from '../analysis/openingCheck'
import { db, type GameRecord } from '../db/db'
import type { ReviewDigest } from '../stats/digest'
import { track } from '../lib/analytics'
import { useDesktop, useOpeningsView, useOpenOpeningsView } from '../lib/section'
import { useFit } from '../lib/useFit'
import { familyFen, loadBook } from '../openings/book'
import { slipPuzzle } from '../puzzles/slip'
import { openingStats, repertoireTree, score, type OpeningRow, type TreeNode } from '../stats/compute'
import { openingReport, type OpeningReportRow, type Verdict } from '../stats/openingReport'
import { SLIP_DEPTH, moveLabel, numbered, openingSlips, type OpeningSlip } from '../stats/openingSlips'
import { Empty, WdlBar } from './statsUi'
import { MiniBoard } from './statsVisuals'

/** Said on the row. An opening without one has too few games to judge, or hasn't been checked. */
const VERDICT: Partial<Record<Verdict, { label: string; color: string; ink: string }>> = {
  keep: { label: 'Keep', color: 'var(--win)', ink: 'var(--chip-win-ink)' },
  fix: { label: 'Fix', color: 'var(--loss)', ink: 'var(--chip-loss-ink)' },
}

const SHOWN = 6
/** On phones, as many as fit. */
const FEWEST = 2
const MOST = 12
const SLIPS_SHOWN = 3

/**
 * Every opening you play in one list, with what the engine makes of it, and the slips you repeat.
 * On phones: as many openings as fit on the screen, with everything else on screens opened from it.
 */
export function StatsOpenings({ games, analyses }: { games: GameRecord[]; analyses: Map<string, ReviewDigest> }) {
  const desktop = useDesktop()
  const view = useOpeningsView()
  const show = useOpenOpeningsView()
  const [color, setColor] = useState<'white' | 'black'>(view?.color ?? 'white')
  const [explore, setExplore] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const [allSlips, setAllSlips] = useState(false)
  const [page, setPage] = useState<HTMLDivElement | null>(null)
  const list = useRef<HTMLUListElement>(null)
  const fits = useFit('openings', page, list, desktop ? SHOWN : FEWEST, desktop ? SHOWN : MOST)
  // The opening book (for thumbnail positions) loads lazily.
  const [bookReady, setBookReady] = useState(false)
  useEffect(() => {
    loadBook().then(() => setBookReady(true))
  }, [])

  const saved = useLiveQuery(() => db.openingEvals.toArray(), [])
  const evals = useMemo(() => saved && new Map(saved.map((e) => [e.line, e])), [saved])
  const report = useMemo(() => evals && openingReport(games, analyses, evals), [games, analyses, evals])
  const repeated = useMemo(() => (evals && bookReady ? openingSlips(games, evals) : null), [games, evals, bookReady])
  // The report judges Black's openings by White's first move; a family met both ways goes by where it's played most.
  const judged = useMemo(() => {
    const m = new Map<string, OpeningReportRow>()
    for (const r of (report?.slots ?? []).flatMap((s) => s.rows)) {
      const key = `${r.color}|${r.name}`
      if (r.games > (m.get(key)?.games ?? 0)) m.set(key, r)
    }
    return m
  }, [report])
  const rows = useMemo(() => openingStats(games, analyses).filter((r) => r.color === color && r.name !== 'Unknown'), [games, analyses, color])
  const jobs: OpeningJob[] = [
    ...(report?.missing ?? []).map((line) => ({ line })),
    ...(repeated?.missing ?? []).map((line) => ({ line, minDepth: SLIP_DEPTH })),
  ]
  const slips = (repeated?.slips ?? []).filter((s) => s.color === color)

  const row = (r: OpeningRow) => (
    <Row
      key={r.name}
      row={r}
      report={judged.get(`${color}|${r.name}`)}
      fen={bookReady ? familyFen(r.name) : null}
      open={desktop && open === r.name}
      onOpen={() => (desktop ? setOpen(open === r.name ? null : r.name) : show({ kind: 'opening', color, name: r.name }))}
      onExplore={() => setExplore(r.name)}
      elsewhere={!desktop}
    />
  )

  if (view?.kind === 'moves') return <RepertoireExplorer key={`${color}|${view.name}`} games={games} color={color} family={view.name} />
  if (view?.kind === 'all') return <ul className="-mt-2">{rows.map(row)}</ul>
  if (view?.kind === 'slips')
    return !repeated ? (
      <Empty>Loading…</Empty>
    ) : slips.length === 0 ? (
      <Empty>No slips you repeat in these games.</Empty>
    ) : (
      <ul className="space-y-4">
        {slips.map((s) => (
          <SlipRow key={`${s.line.join(' ')}|${s.san}`} slip={s} />
        ))}
      </ul>
    )
  const one = view?.kind === 'opening' && rows.find((r) => r.name === view.name)
  if (one)
    return (
      <div className="space-y-4">
        <Summary row={one} report={judged.get(`${color}|${one.name}`)} fen={bookReady ? familyFen(one.name) : null} />
        <Details row={one} report={judged.get(`${color}|${one.name}`)} onExplore={() => show({ kind: 'moves', color, name: one.name })} />
      </div>
    )

  if (desktop && explore !== null)
    return <RepertoireExplorer key={`${color}|${explore}`} games={games} color={color} family={explore || undefined} onClose={() => setExplore(null)} />

  return (
    <div ref={setPage} className="space-y-4 max-lg:space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-md bg-black/5 p-1 dark:bg-white/5">
          {(['white', 'black'] as const).map((c) => (
            <button
              key={c}
              onClick={() => {
                setColor(c)
                setOpen(null)
              }}
              aria-pressed={color === c}
              className={`h-9 rounded px-2.5 text-sm lg:px-4 font-semibold ${color === c ? 'bg-white shadow-sm dark:bg-white/15' : 'text-muted'}`}
            >
              {c === 'white' ? 'As White' : 'As Black'}
            </button>
          ))}
        </div>
        {repeated && <CheckButton jobs={jobs} />}
      </div>
      <div className={`grid gap-6 lg:gap-12 ${slips.length ? 'lg:grid-cols-[3fr_2fr]' : ''}`}>
        {rows.length === 0 ? (
          <Empty>No games as {color === 'white' ? 'White' : 'Black'}.</Empty>
        ) : (
          <div>
            <ul ref={list} className={slips.length ? '' : 'lg:grid lg:grid-cols-2 lg:gap-x-12'}>
              {rows.slice(0, desktop && all ? undefined : fits).map(row)}
            </ul>
            <div className="flex gap-4 text-sm lg:mt-2 lg:gap-6">
              {rows.length > fits && (
                <button className="h-10 underline" onClick={() => (desktop ? setAll(!all) : show({ kind: 'all', color }))}>
                  {desktop && all ? 'Show fewer' : `All ${rows.length} openings`}
                </button>
              )}
              <button className="h-10 underline" onClick={() => (desktop ? setExplore('') : show({ kind: 'moves', color }))}>
                {desktop ? 'Explore your moves' : 'Your moves'}
              </button>
              {!desktop && slips.length > 0 && (
                <button className="h-10 underline" onClick={() => show({ kind: 'slips', color })}>
                  {slips.length} repeated {slips.length === 1 ? 'slip' : 'slips'}
                </button>
              )}
            </div>
          </div>
        )}
        {desktop && slips.length > 0 && (
          <section>
            <h2 className="mb-3 text-lg">Slips you repeat</h2>
            <ul className="space-y-4">
              {slips.slice(0, allSlips ? undefined : SLIPS_SHOWN).map((s) => (
                <SlipRow key={`${s.line.join(' ')}|${s.san}`} slip={s} />
              ))}
            </ul>
            {slips.length > SLIPS_SHOWN && (
              <button className="mt-2 h-10 text-sm underline" onClick={() => setAllSlips(!allSlips)}>
                {allSlips ? 'Show fewer' : `All ${slips.length} slips`}
              </button>
            )}
          </section>
        )}
      </div>
    </div>
  )
}

/** `elsewhere`: it opens on a screen of its own rather than in place. */
function Row(props: {
  row: OpeningRow
  report?: OpeningReportRow
  fen: string | null
  open: boolean
  elsewhere: boolean
  onOpen: () => void
  onExplore: () => void
}) {
  const { row, report, open, elsewhere } = props
  return (
    <li className="border-b border-black/5 dark:border-white/5">
      <button
        className="flex w-full items-center gap-3 rounded-md py-2 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.03]"
        onClick={props.onOpen}
        aria-expanded={elsewhere ? undefined : open}
      >
        <Summary row={row} report={report} fen={props.fen} name />
        {elsewhere ? (
          <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
        ) : (
          <ChevronDown size={18} className={`shrink-0 text-muted ${open ? 'rotate-180' : ''}`} aria-hidden />
        )}
      </button>
      {open && (
        <div className="pb-4 pl-14">
          <Details row={row} report={report} onExplore={props.onExplore} />
        </div>
      )}
    </li>
  )
}

/** The opening's position, how you score in it and whether to keep it. `name` when nothing else on the screen says it. */
function Summary({ row: r, report, fen, name }: { row: OpeningRow; report?: OpeningReportRow; fen: string | null; name?: boolean }) {
  const v = report && VERDICT[report.verdict]
  const size = name ? 44 : 88
  return (
    <span className="flex min-w-0 flex-1 items-center gap-3">
      {fen ? (
        <MiniBoard fen={fen} size={size} orientation={r.color} />
      ) : (
        <span className="shrink-0 rounded-[3px] bg-black/5 dark:bg-white/5" style={{ width: size, height: size }} />
      )}
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          {name && <span className="truncate font-semibold">{r.name}</span>}
          {v && (
            <span className="flex shrink-0 items-center gap-1 text-sm font-semibold" style={{ color: v.ink }}>
              <span className="h-2 w-2 rounded-full" style={{ background: v.color }} aria-hidden />
              {v.label}
            </span>
          )}
        </span>
        <span className="mt-1 flex items-center gap-3">
          <span className="w-full max-w-40">
            <WdlBar w={r.wdl} />
          </span>
          <span className="shrink-0 text-sm tabular-nums text-muted">
            {score(r.wdl).toFixed(0)}% of {r.games}
          </span>
        </span>
      </span>
    </span>
  )
}

/** Why it's worth keeping or fixing, its variations, and what to do with it. */
function Details({ row: r, report, onExplore }: { row: OpeningRow; report?: OpeningReportRow; onExplore: () => void }) {
  return (
    <div className="space-y-3 text-sm">
      {report?.reason && <p>{report.reason}</p>}
      <p className="tabular-nums text-muted">
        {r.wdl.win} won, {r.wdl.draw} drawn, {r.wdl.loss} lost.
        {report && report.verdict !== 'few' && ` Ratings predicted ${report.expected.toFixed(0)}%.`}
        {r.accuracy ? ` ${r.accuracy.toFixed(0)}% accuracy.` : ''}
      </p>
      {r.variations.size > 1 && (
        <ul className="space-y-1.5">
          {[...r.variations.entries()]
            .sort((a, b) => b[1].games - a[1].games)
            .slice(0, 4)
            .map(([name, w]) => (
              <li key={name} className="grid grid-cols-[1fr_5rem_5.5rem] items-center gap-3">
                <span className="truncate" title={name}>
                  {name.split(':')[1]?.trim() || 'Main line'}
                </span>
                <WdlBar w={w.wdl} />
                <span className="text-right tabular-nums text-muted">
                  {score(w.wdl).toFixed(0)}% of {w.games}
                </span>
              </li>
            ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <Link className="btn-primary" to={`/puzzles?opening=${encodeURIComponent(r.name)}`}>
          Train it
        </Link>
        <button className="btn-ghost" onClick={onExplore}>
          Your moves
        </button>
      </div>
    </div>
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
      <MiniBoard fen={s.fen} size={88} orientation={s.color} arrow={s.bestUci} />
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="font-semibold">
          {moveLabel(s.ply, s.san)} <span className="font-normal text-muted">in the {s.opening}</span>
        </div>
        <p>
          Reached {s.reached} times, you played {s.san} in {s.times === s.reached ? 'all of them' : s.times}. <b>{s.bestSan}</b> is better by about{' '}
          {s.pawns.toFixed(1)} {s.pawns.toFixed(1) === '1.0' ? 'pawn' : 'pawns'}.
        </p>
        <p className="text-xs text-muted">{numbered(s.line)}</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 pt-0.5">
          <button className="underline" onClick={practise}>
            Practise it
          </button>
          <Link
            className="underline"
            to={`/review/${encodeURIComponent(s.gameId)}?ply=${s.ply}`}
            onClick={() => track('opening_slip_opened', { to: 'game' })}
          >
            See it in a game
          </Link>
          {failed && <span className="text-muted">Couldn't make the puzzle. Try again.</span>}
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
      <div className="flex items-center gap-2 text-sm tabular-nums text-muted" role="status">
        Checking {check.done}/{check.total}…
        <button className="underline" onClick={check.cancel}>
          Stop
        </button>
      </div>
    )
  return (
    <div className="flex items-center gap-3">
      {check.error && <span className="text-sm text-[var(--ink-blunder)]">{check.error}</span>}
      {n > 0 && (
        <button
          className="btn-ghost"
          title={`Looks at ${n} ${n === 1 ? 'position' : 'positions'} with Stockfish, in your browser`}
          onClick={() => {
            track('opening_check_started', { positions: n })
            check.run(jobs)
          }}
        >
          Check my openings
        </button>
      )}
    </div>
  )
}

/** Every move you've played from the start, or within one opening, and how it went. Without `onClose` the screen it's on has the title and a way back. */
function RepertoireExplorer(props: { games: GameRecord[]; color: 'white' | 'black'; family?: string; onClose?: () => void }) {
  const tree = useMemo(
    () =>
      repertoireTree(props.games, props.color, 16, props.family ? (g) => (g.opening ?? '').split(':')[0].trim() === props.family : undefined),
    [props.games, props.color, props.family],
  )
  const [path, setPath] = useState<string[]>([])
  let node: TreeNode = tree
  for (const san of path) node = node.children.get(san) ?? node
  const children = [...node.children.values()].sort((a, b) => b.games - a.games)
  const myTurn = (path.length % 2 === 0) === (props.color === 'white')

  return (
    <section>
      {props.onClose && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <h2 className="text-lg">{props.family ?? `Your moves as ${props.color === 'white' ? 'White' : 'Black'}`}</h2>
          <button className="btn-ghost" onClick={props.onClose}>
            Back to openings
          </button>
        </div>
      )}
      <div className="mb-3 flex flex-wrap items-center gap-1 font-mono text-sm">
        <button className="chip bg-black/5 dark:bg-white/5" onClick={() => setPath([])}>
          Start
        </button>
        {path.map((san, i) => (
          <button key={i} className="chip bg-black/5 dark:bg-white/5" onClick={() => setPath(path.slice(0, i + 1))}>
            {i % 2 === 0 ? `${i / 2 + 1}.` : ''}
            {san}
          </button>
        ))}
      </div>
      <div className="mb-2 text-xs text-muted">
        {node.games} {node.games === 1 ? 'game reaches' : 'games reach'} this position. {myTurn ? 'Your move' : "Opponent's move"}.
      </div>
      {children.length === 0 ? (
        <Empty>No further moves in your games.</Empty>
      ) : (
        <div className="space-y-1">
          {children.slice(0, 12).map((c) => (
            <button
              key={c.san}
              onClick={() => setPath([...path, c.san])}
              className="grid w-full grid-cols-[3.5rem_5rem_1fr_3rem] lg:grid-cols-[4.5rem_5rem_1fr_3rem] items-center gap-3 rounded px-2 py-1 text-left text-sm hover:bg-black/5 dark:hover:bg-white/5"
            >
              <span className="font-mono font-semibold">{c.san}</span>
              <span className="whitespace-nowrap tabular-nums text-muted">
                {c.games} <span className="text-xs">({((c.games / node.games) * 100).toFixed(0)}%)</span>
              </span>
              <WdlBar w={c.wdl} />
              <span className="text-right tabular-nums">{score(c.wdl).toFixed(0)}%</span>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
