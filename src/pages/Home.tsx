import { useLiveQuery } from 'dexie-react-hooks'
import { X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { MovedNotice } from '../components/MovedNotice'
import { NextUp } from '../components/NextUp'
import { PgnForm } from '../components/PgnForm'
import { db, type GameRecord } from '../db/db'
import { useHeldDigests, useHeldGames } from '../db/library'
import { remember } from '../lib/remember'
import { useFit } from '../lib/useFit'
import { useImport } from '../import/importStore'
import { gameFromPgn } from '../import/pgn'
import { SAMPLE_PGN } from '../import/sample'
import { SampleReview } from '../components/SampleReview'
import { SupportLine } from '../components/SupportLine'
import { loadBook } from '../openings/book'
import { accountKey, otherPlatform, useSettings, type Account } from '../settings'
import { isFriendGame, ownerKey } from '../import/owner'
import { GameListHeader, GameRow } from '../components/GameRow'
import { AccountChips, OtherSiteNudge, SyncLine } from '../components/AccountSync'
import { AccountForm } from '../components/AccountForm'
import { useAutoSync } from '../import/useAutoSync'
import { useBatch } from '../analysis/batch'
import { track } from '../lib/analytics'
import { isSeen, useSeen } from '../lib/seen'
import { setGamesBadge } from '../lib/reminders'

/** Games looked at for new ones, and how many are listed: as many as fit on a phone, five on a laptop. */
const RECENT = 10
const SHOWN = 5
const FEWEST = 2
/** Games you've opened before Home asks for help with the domain: by then the app has been some use. */
const ASK_AFTER = 5

/** Your newest games, or one account's. */
const newest = remember((games: GameRecord[], owner?: string) => {
  const out: GameRecord[] = []
  for (const g of games) if (owner ? g.owner === owner : !isFriendGame(g)) if (out.push(g) === RECENT) break
  return out
})

export default function Home() {
  const accounts = useSettings((s) => s.accounts)
  const held = useHeldGames()
  const read = useLiveQuery(
    async () => (held ? undefined : db.games.orderBy('date').reverse().filter((g) => !isFriendGame(g)).limit(RECENT).toArray()),
    [!held],
  )
  const recent = held ? newest(held) : read
  useAutoSync()

  // Wait for the games to load before choosing a layout, so returning users don't see the welcome flash by.
  if (accounts.length === 0 && recent === undefined) return null
  const returning = accounts.length > 0 || (recent?.length ?? 0) > 0
  return returning ? <Returning games={recent} /> : <Welcome />
}

/** First visit: the username box, beside a real reviewed game to play through. */
function Welcome() {
  const [pgnOpen, setPgnOpen] = useState(false)
  const navigate = useNavigate()
  // What they came for: their newest game, reviewed. Going back from it leads to all of them.
  const openNewest = async (a: Account) => {
    const games = await db.games.where('owner').equals(ownerKey(a.platform, a.username)).sortBy('date')
    const newest = games.at(-1)
    // Not if they've gone to look at something else while it imported.
    if (!newest || window.location.pathname !== '/') return
    track('first_game_opened')
    navigate(`/review/${encodeURIComponent(newest.id)}`)
  }
  return (
    <div className="mx-auto grid max-w-6xl gap-x-14 gap-y-10 p-4 pt-8 pb-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,min(30rem,calc(100dvh-15rem)))] lg:items-center lg:pt-10">
      <div className="space-y-6">
        <MovedNotice />
        <div className="space-y-3">
          <h1 className="text-4xl leading-[1.08] font-semibold sm:text-5xl">Review every game you play, free.</h1>
          <p className="max-w-lg text-lg text-muted">See each mistake, find the better move, then practise it. No account and no daily limit.</p>
        </div>
        <AccountForm onDone={openNewest} />
        {pgnOpen ? (
          <PgnForm />
        ) : (
          <button type="button" className="text-sm text-muted underline" onClick={() => setPgnOpen(true)}>
            Paste a PGN instead
          </button>
        )}
      </div>
      <SampleReview action={<SampleGameButton />} />
    </div>
  )
}

/** Try the review on a famous game, no username needed. */
function SampleGameButton() {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  return (
    <button
      type="button"
      className="btn-ghost"
      disabled={busy}
      onClick={async () => {
        setBusy(true)
        await loadBook()
        const g = gameFromPgn(SAMPLE_PGN)
        await db.games.put(g)
        track('sample_game_opened')
        navigate(`/review/${encodeURIComponent(g.id)}`)
      }}
    >
      Open the full review
    </button>
  )
}

/** You've been here before: your newest games first, everything else below. */
function Returning({ games: all }: { games: GameRecord[] | undefined }) {
  const accounts = useSettings((s) => s.accounts)
  // Tapping an account chip shows only that account's games. Dropped if the account is removed.
  const [picked, setPicked] = useState<Account | null>(null)
  const filter = picked && accounts.some((a) => accountKey(a) === accountKey(picked)) ? picked : null
  const held = useHeldGames()
  const read = useLiveQuery(
    async () =>
      filter && !held
        ? (await db.games.where('owner').equals(ownerKey(filter.platform, filter.username)).reverse().sortBy('date')).slice(0, RECENT)
        : undefined,
    [filter?.platform, filter?.username, !held],
  )
  const filtered = filter && held ? newest(held, ownerKey(filter.platform, filter.username)) : read
  const games = filter ? filtered : all
  const pick = (a: Account | null) => {
    if (a) track('account_filter_used')
    setPicked(a)
    setAdded(null)
  }
  // The account you just added, so its games are one tap away even when they're older than your newest ten.
  const [added, setAdded] = useState<{ account: Account; newGames: number } | null>(null)
  const imp = useImport()
  const active = useBatch((s) => s.active)
  const queued = useBatch((s) => s.queue)
  const ids = useMemo(() => (games ?? []).map((g) => g.id), [games])
  const digests = useHeldDigests()
  const readSummaries = useLiveQuery(async () => {
    if (digests) return undefined
    const rows = await db.analyses.bulkGet(ids)
    return new Map(rows.flatMap((a) => (a ? [[a.gameId, a.summary] as const] : [])))
  }, [ids, !digests])
  const summaries = digests ?? readSummaries
  // The add-account form opens in the header; `site` is the site it starts on (null: the last one you picked).
  const [adding, setAdding] = useState<{ site: Account['platform'] | null } | null>(null)
  const openAdd = (from: 'home' | 'nudge' | 'empty', site: Account['platform'] | null) => {
    track('add_account_opened', { from })
    setAdded(null)
    setAdding({ site })
  }
  const onAdded = (account: Account, newGames: number) => {
    setAdding(null)
    setAdded({ account: { platform: account.platform, username: account.username.trim().toLowerCase() }, newGames })
  }
  const [page, setPage] = useState<HTMLDivElement | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const shown = (games ?? []).slice(0, useFit('home', page, list, FEWEST, SHOWN))
  const syncing = !!imp.running || !!imp.queue
  const seen = useSeen()
  const navigate = useNavigate()
  // Games you haven't opened yet, newest first: "Review" starts at the newest, and Next game works back.
  const unseen = useMemo(() => (games ?? []).filter((g) => !isSeen(seen, g)), [games, seen])
  // The installed app's icon shows how many of your games you haven't opened.
  useEffect(() => {
    if (games && !filter) setGamesBadge(unseen.length)
  }, [games, filter, unseen.length])
  const reviewLatest = () => {
    track('review_latest_clicked', { unseen: unseen.length })
    navigate(`/review/${encodeURIComponent(unseen[0].id)}`)
  }

  return (
    <div ref={setPage} className="mx-auto max-w-4xl space-y-3 px-4 py-3 lg:space-y-4 lg:pt-4">
      <MovedNotice saved />
      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
          <div className="min-w-0 max-w-full space-y-0.5">
            <h1 className="text-3xl">Your latest games</h1>
            <SyncLine />
          </div>
          {unseen.length > 0 && (
            <button className="btn-primary w-full px-4 py-2 sm:w-auto" onClick={reviewLatest}>
              Review {unseen.length === 1 ? 'your new game' : `${unseen.length} new games`}
            </button>
          )}
        </div>
        <AccountChips
          adding={!!adding}
          onAdd={() => (adding ? setAdding(null) : openAdd('home', otherPlatform(accounts)))}
          filter={filter}
          onFilter={pick}
        />
        {adding ? (
          <AccountForm initialPlatform={adding.site} autoFocus onDone={onAdded} onCancel={() => setAdding(null)} />
        ) : added ? (
          <AddedLine {...added} onShow={() => pick(added.account)} onClose={() => setAdded(null)} />
        ) : (
          // Only alongside games: on an empty list the way forward is the button in the list.
          // Phones have the + Add chip right above.
          shown.length > 0 &&
          !filter && (
            <div className="hidden lg:block">
              <OtherSiteNudge onAdd={(site) => openAdd('nudge', site)} />
            </div>
          )
        )}
        {shown.length > 0 ? (
          <div className="card divide-y divide-black/5 dark:divide-white/5">
            <GameListHeader />
            <div ref={list} className="divide-y divide-black/5 dark:divide-white/5">
              {shown.map((g, index) => (
                <GameRow
                  key={g.id}
                  game={g}
                  onOpen={() => track('home_game_opened', { index, fresh: !isSeen(seen, g), filtered: !!filter })}
                  summary={summaries?.get(g.id)}
                  reviewing={active.includes(g.id) || queued.includes(g.id)}
                  fresh={!isSeen(seen, g)}
                />
              ))}
            </div>
          </div>
        ) : (
          <div className="card flex flex-wrap items-center justify-between gap-3 p-5 text-sm text-muted">
            <span>
              {games === undefined || syncing
                ? 'Fetching your games…'
                : filter
                  ? `No games from ${filter.username} yet.`
                  : accounts.length > 0
                    ? 'No games found yet. Play one, then come back here.'
                    : 'No games yet.'}
            </span>
            {games !== undefined && !syncing && !adding && (
              <button className="btn-ghost" onClick={() => openAdd('empty', otherPlatform(accounts))}>
                {accounts.length > 0 ? 'Add another account' : 'Add your account'}
              </button>
            )}
          </div>
        )}
        {shown.length > 0 && !filter && (
          <Link to="/games" className="hidden text-sm underline lg:inline-block">
            All games
          </Link>
        )}
      </section>

      <NextUp />
      {/* Not on phones, where the line would take the place of a game. Settings has it there. */}
      {seen.ids.length >= ASK_AFTER && <SupportLine from="home" className="hidden lg:block" />}
    </div>
  )
}

/** "Added magnus, 16 new games. Show them" after adding an account: its games may be older than the newest ten. */
function AddedLine({ account, newGames, onShow, onClose }: { account: Account; newGames: number; onShow: () => void; onClose: () => void }) {
  return (
    <div className="flex items-center gap-2 text-sm text-muted">
      <span>
        Added <span className="font-medium text-stone-800 dark:text-stone-200">{account.username}</span>
        {newGames > 0 ? `, ${newGames} new ${newGames === 1 ? 'game' : 'games'}. ` : ', no new games found.'}
        {newGames > 0 && (
          <button type="button" className="text-accent underline" onClick={onShow}>
            Show them
          </button>
        )}
      </span>
      <button type="button" className="rounded p-0.5 hover:bg-black/5 dark:hover:bg-white/5" aria-label="Dismiss" onClick={onClose}>
        <X size={14} aria-hidden />
      </button>
    </div>
  )
}
