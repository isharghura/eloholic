import { ArrowLeft } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { PuzzleRecord } from '../db/db'
import { formatShortDate } from '../lib/format'
import { useSectionBack } from '../lib/section'
import type { PastPuzzle } from '../puzzles/run'
import { PhoneTopBar } from './PhoneBars'
import { MiniBoard } from './statsVisuals'

/** Puzzles to show at first, and with each "Show more". */
export const PAST_PAGE = 20

const NAME: Record<NonNullable<PuzzleRecord['kind']>, string> = { tactic: 'Missed tactic', drill: 'Opening slip', lichess: 'lichess puzzle' }

/** The puzzles you've done, latest first. Opening one shows its answer, so the list itself doesn't give it away. */
export function PastPuzzles({ past, shown, onMore }: { past?: PastPuzzle[]; shown: number; onMore: () => void }) {
  const back = useSectionBack()
  return (
    <>
      <PhoneTopBar title="Past puzzles" onBack={back} />
      <div className="mx-auto max-w-3xl space-y-3 px-4 py-3 lg:space-y-4 lg:pt-8">
        <div className="hidden items-center gap-2 lg:flex">
          <button
            className="-ml-2 flex h-10 w-10 items-center justify-center rounded-md hover:bg-black/5 dark:hover:bg-white/5"
            onClick={back}
            aria-label="Back to puzzles"
            title="Back to puzzles"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden />
          </button>
          <h1 className="text-3xl">Past puzzles</h1>
        </div>
        {past?.length === 0 && <p className="text-muted">Puzzles you do show up here, with their answers.</p>}
        {!!past?.length && (
          <ul className="card divide-y divide-black/5 dark:divide-white/5">
            {past.slice(0, shown).map((p) => (
              <li key={p.puzzle.id}>
                <Row {...p} />
              </li>
            ))}
          </ul>
        )}
        {past && past.length > shown && (
          <button className="btn-ghost h-11 w-full" onClick={onMore}>
            Show more
          </button>
        )}
      </div>
    </>
  )
}

function Row({ puzzle, solved, at }: PastPuzzle) {
  const toMove = puzzle.fen.split(' ')[1] === 'w' ? 'white' : 'black'
  return (
    <Link
      to="/puzzles"
      state={{ mode: { kind: 'past', id: puzzle.id }, inApp: true }}
      className="flex items-center gap-3 px-3 py-2.5 hover:bg-black/[0.03] dark:hover:bg-white/[0.03]"
    >
      <MiniBoard fen={puzzle.fen} size={72} orientation={toMove} />
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{puzzle.opening ?? NAME[puzzle.kind ?? 'tactic']}</div>
        <div className="truncate text-sm text-muted">{toMove === 'white' ? 'White' : 'Black'} to play</div>
        {puzzle.playedSan && <div className="truncate text-sm text-muted">You played {puzzle.playedSan}</div>}
      </div>
      <div className="shrink-0 text-right text-sm">
        <div className={`font-semibold ${solved ? 'text-[var(--chip-win-ink)]' : 'text-[var(--chip-loss-ink)]'}`}>{solved ? 'Solved' : 'Missed'}</div>
        <div className="text-muted">{formatShortDate(at)}</div>
      </div>
    </Link>
  )
}
