import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useBatch } from '../analysis/batch'
import { GameRow } from '../components/GameRow'
import { Select } from '../components/Select'
import { TimeIcon, TimeSelect } from '../components/TimeIcon'
import { ARCHETYPES, playstyle, type Playstyle } from '../stats/playstyle'
import { Card, ChartTip, Empty, WdlBar, WdlText } from '../components/statsUi'
import { deleteOwnerData, type GameRecord, type TimeClass } from '../db/db'
import { useDigests, useGames } from '../db/library'
import type { ReviewDigest } from '../stats/digest'
import { useImport } from '../import/importStore'
import { isFriendGame, ownerKey } from '../import/owner'
import { capital, dateTick, formatDate } from '../lib/format'
import { accountKey, useSettings, type Account } from '../settings'
import { compareOpenings, headToHead, mergeRatings, styleProfile, type StyleProfile } from '../stats/compare'
import { openingStats, accountName, mainRating, overview, ratingLines, score, total, type OpeningRow, type Overview, type RatingPoint, type Wdl } from '../stats/compute'
import { RANGES, TIME_CLASSES } from '../stats/filters'

const platformName = (p: Account['platform']) => (p === 'chesscom' ? 'chess.com' : 'lichess')
const NO_RATINGS: RatingPoint[] = []
const friendOwner = (f: Account) => ownerKey(f.platform, f.username, true)

export default function Compare() {
  const accounts = useSettings((s) => s.accounts)
  const friends = useSettings((s) => s.friends)
  const [me, setMe] = useState('all')
  const [friendSel, setFriendSel] = useState<string | null>(null)
  const [timeClass, setTimeClass] = useState<TimeClass | 'all'>('all')
  const [range, setRange] = useState('all')
  const [ratedOnly, setRatedOnly] = useState(false)
  const [adding, setAdding] = useState(false)

  const allGames = useGames()
  const analyses = useDigests()

  const friend = friends.find((f) => friendOwner(f) === friendSel) ?? friends[0]

  const { myGames, theirGames } = useMemo(() => {
    const days = RANGES.find((r) => r.id === range)!.days
    // eslint-disable-next-line react-hooks/purity -- the range filter is relative to now by design
    const since = Number.isFinite(days) ? Date.now() - days * 86400_000 : 0
    const keep = (g: GameRecord) =>
      !!g.userColor && (timeClass === 'all' || g.timeClass === timeClass) && g.date >= since && (!ratedOnly || !!g.rated)
    const owners = new Set(accounts.map(accountKey))
    const games = allGames ?? []
    return {
      myGames: games.filter((g) => keep(g) && !isFriendGame(g) && (me === 'all' ? owners.has(g.owner) : g.owner === me)),
      theirGames: friend ? games.filter((g) => keep(g) && g.owner === friendOwner(friend)) : [],
    }
  }, [allGames, accounts, me, friend, timeClass, range, ratedOnly])

  if (!allGames || !analyses) return <div className="p-8 text-muted">Loading…</div>

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-bold">Compare</h1>
        <Select value={me} onChange={(e) => setMe(e.target.value)} aria-label="Your account">
          <option value="all">All my accounts</option>
          {accounts.map((a) => (
            <option key={accountKey(a)} value={accountKey(a)}>
              {a.username} ({platformName(a.platform)})
            </option>
          ))}
        </Select>
        <span className="text-sm text-muted">vs</span>
        {friends.length > 0 && (
          <Select
            value={friend ? friendOwner(friend) : ''}
            onChange={(e) => setFriendSel(e.target.value)}
            aria-label="Friend"
          >
            {friends.map((f) => (
              <option key={friendOwner(f)} value={friendOwner(f)}>
                {f.username} ({platformName(f.platform)})
              </option>
            ))}
          </Select>
        )}
        <button className="btn-ghost" onClick={() => setAdding((a) => !a)}>
          + Add friend
        </button>
      </div>

      {(adding || friends.length === 0) && (
        <AddFriend
          onAdded={(f) => {
            setFriendSel(friendOwner(f))
            setAdding(false)
          }}
        />
      )}

      {friend && (
        <>
          <FriendBar friend={friend} count={allGames.filter((g) => g.owner === friendOwner(friend)).length} />
          <div className="flex flex-wrap items-center gap-2">
            <TimeSelect timeClass={timeClass} aria-label="Time control" value={timeClass} onChange={(e) => setTimeClass(e.target.value as TimeClass | 'all')}>
              <option value="all">All time controls</option>
              {TIME_CLASSES.map((t) => (
                <option key={t} value={t}>
                  {capital(t)}
                </option>
              ))}
            </TimeSelect>
            <div className="flex rounded-md bg-black/5 p-0.5 dark:bg-white/5">
              {RANGES.map((r) => (
                <button
                  key={r.id}
                  onClick={() => setRange(r.id)}
                  className={`rounded px-2.5 py-1 text-sm ${range === r.id ? 'bg-white shadow-sm dark:bg-white/15' : 'text-muted'}`}
                >
                  {r.label}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" checked={ratedOnly} onChange={(e) => setRatedOnly(e.target.checked)} /> Rated only
            </label>
          </div>
          {myGames.length === 0 && accounts.length === 0 ? (
            <div className="card p-10 text-center text-muted">
              <Link to="/" className="text-accent underline">
                Import your own games
              </Link>{' '}
              first, then compare.
            </div>
          ) : theirGames.length === 0 && myGames.length === 0 ? (
            <div className="card p-10 text-center text-muted">No games match these filters.</div>
          ) : (
            <CompareBody
              myGames={myGames}
              theirGames={theirGames}
              analyses={analyses}
              friend={friend}
              myName={me === 'all' ? 'You' : me.split(':')[1]}
              timeClass={timeClass}
            />
          )}
        </>
      )}
    </div>
  )
}

function AddFriend({ onAdded }: { onAdded: (f: Account) => void }) {
  const imp = useImport()
  const [platform, setPlatform] = useState<Account['platform']>('chesscom')
  const [username, setUsername] = useState('')
  const running = imp.running?.friend
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const f = { platform, username: username.trim().toLowerCase() }
    if (!f.username) return
    const n = await imp.start(f, { friend: true })
    if (n !== null) {
      setUsername('')
      onAdded(f)
    }
  }
  return (
    <form onSubmit={submit} className="card space-y-3 p-4">
      <div>
        <div className="font-semibold">Add a friend</div>
        <p className="text-xs text-muted">
          Their games are imported into this browser and kept separate from yours: they won’t show up in your games, stats or puzzles.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <div className="flex rounded-md bg-black/5 p-0.5 dark:bg-white/5">
          {(['chesscom', 'lichess'] as const).map((p) => (
            <button
              type="button"
              key={p}
              onClick={() => setPlatform(p)}
              className={`rounded px-3 py-1 text-sm ${platform === p ? 'bg-white shadow-sm dark:bg-white/15' : 'text-muted'}`}
            >
              {platformName(p)}
            </button>
          ))}
        </div>
        <input
          className="input min-w-48 flex-1"
          placeholder={`Their ${platformName(platform)} username`}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
        <button className="btn-primary" disabled={!!imp.running || !username.trim()}>
          {running ? 'Importing…' : 'Import their games'}
        </button>
      </div>
      {running && imp.progress && (
        <div className="flex justify-between text-sm text-muted">
          <span>
            {imp.progress.phase}, {imp.progress.games} games
          </span>
          <button type="button" className="underline" onClick={imp.cancel}>
            Cancel
          </button>
        </div>
      )}
      {imp.error && <div className="text-sm text-[var(--ink-blunder)]">{imp.error}</div>}
    </form>
  )
}

/** Sync or remove the selected friend. Removing deletes their imported games from this browser. */
function FriendBar({ friend, count }: { friend: Account; count: number }) {
  const imp = useImport()
  const removeFriend = useSettings((s) => s.removeFriend)
  const [confirming, setConfirming] = useState(false)
  const remove = async () => {
    await deleteOwnerData(friendOwner(friend))
    removeFriend(friend)
  }
  const syncing = imp.running?.friend && imp.running.username === friend.username
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
      <span>
        {count.toLocaleString()} of {friend.username}’s {platformName(friend.platform)} games imported.
      </span>
      <button className="underline disabled:opacity-50" disabled={!!imp.running} onClick={() => imp.start(friend, { friend: true })}>
        {syncing ? `Syncing… ${imp.progress?.games ?? 0}` : 'Sync new games'}
      </button>
      {confirming ? (
        <span className="flex items-center gap-2">
          Delete their {count} games from this browser?
          <button className="font-semibold text-[var(--ink-blunder)] underline" onClick={remove}>
            Remove
          </button>
          <button className="underline" onClick={() => setConfirming(false)}>
            Keep
          </button>
        </span>
      ) : (
        <button className="underline" onClick={() => setConfirming(true)}>
          Remove friend
        </button>
      )}
    </div>
  )
}

interface Side {
  name: string
  games: GameRecord[]
  o: Overview
  style: StyleProfile
  playstyle: Playstyle | null
  openings: OpeningRow[]
}

function CompareBody(props: {
  myGames: GameRecord[]
  theirGames: GameRecord[]
  analyses: Map<string, ReviewDigest>
  friend: Account
  myName: string
  timeClass: TimeClass | 'all'
}) {
  const { analyses, friend, myGames, theirGames } = props
  const me: Side = useMemo(
    () => ({
      name: props.myName,
      games: props.myGames,
      o: overview(props.myGames),
      style: styleProfile(props.myGames, analyses),
      playstyle: playstyle(props.myGames, analyses),
      openings: openingStats(props.myGames, analyses),
    }),
    [props.myGames, props.myName, analyses],
  )
  const them: Side = useMemo(
    () => ({
      name: friend.username,
      games: props.theirGames,
      o: overview(props.theirGames),
      style: styleProfile(props.theirGames, analyses),
      playstyle: playstyle(props.theirGames, analyses),
      openings: openingStats(props.theirGames, analyses),
    }),
    [props.theirGames, friend.username, analyses],
  )

  // Rating time class: the filter if set, otherwise the one you two play most together.
  const playedTcs = TIME_CLASSES.filter((t) => me.o.byTimeClass[t] && them.o.byTimeClass[t])
  const busiest = [...playedTcs].sort(
    (a, b) => total(me.o.byTimeClass[b]!) + total(them.o.byTimeClass[b]!) - (total(me.o.byTimeClass[a]!) + total(them.o.byTimeClass[a]!)),
  )[0]
  const [ratingTc, setRatingTc] = useState<TimeClass | null>(null)
  const tc: TimeClass = props.timeClass !== 'all' ? props.timeClass : (ratingTc ?? busiest ?? 'blitz')
  // One account of yours: on your friend's site if you can, so the two ratings are on the same scale.
  const allMyLines = useMemo(() => ratingLines(myGames), [myGames])
  const myLines = allMyLines.filter((l) => l.timeClass === tc)
  const onTheirSite = myLines.filter((l) => l.owner.startsWith(`${friend.platform}:`))
  const mine = mainRating(onTheirSite.length ? onTheirSite : myLines)
  const myRatings = mine?.history ?? NO_RATINGS
  const theirLines = useMemo(() => ratingLines(theirGames), [theirGames])
  const theirRatings = theirLines.find((l) => l.timeClass === tc)?.history ?? NO_RATINGS
  const crossPlatform = !!mine && onTheirSite.length === 0

  const openings = useMemo(() => compareOpenings(me.openings, them.openings), [me.openings, them.openings])
  const h2h = useMemo(() => headToHead(me.games, friend), [me.games, friend])

  return (
    <div className="space-y-5">
      <Card title="At a glance" note={crossPlatform ? 'chess.com and lichess ratings use different pools, so compare them loosely.' : undefined}>
        <GlanceTable
          me={me}
          them={them}
          tc={tc}
          myRating={myRatings}
          theirRating={theirRatings}
        />
      </Card>

      <Card
        title={`${tc[0].toUpperCase()}${tc.slice(1)} rating`}
        note={mine && myLines.length > 1 ? `Yours is from ${accountName(mine.owner, myLines.map((l) => l.owner))}.` : undefined}
        action={
          props.timeClass === 'all' && playedTcs.length > 1 ? (
            <div className="flex flex-wrap gap-1">
              {playedTcs.map((t) => (
                <button
                  key={t}
                  onClick={() => setRatingTc(t)}
                  className={`chip inline-flex items-center gap-1 capitalize ${tc === t ? 'bg-accent text-accent-ink' : 'bg-black/5 dark:bg-white/5'}`}
                >
                  <TimeIcon timeClass={t} className="h-3.5 w-3.5" />
                  {t}
                </button>
              ))}
            </div>
          ) : undefined
        }
      >
        <RatingChart me={myRatings} them={theirRatings} names={[me.name, them.name]} />
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Results">
          <div className="space-y-4">
            {(['white', 'black'] as const).map((c) => (
              <PairedWdl key={c} label={`As ${c}`} a={me.o.byColor[c]} b={them.o.byColor[c]} names={[me.name, them.name]} />
            ))}
            {TIME_CLASSES.filter((t) => me.o.byTimeClass[t] || them.o.byTimeClass[t]).map((t) => (
              <PairedWdl
                key={t}
                label={t}
                icon={<TimeIcon timeClass={t} className="h-3.5 w-3.5" />}
                a={me.o.byTimeClass[t] ?? { win: 0, draw: 0, loss: 0 }}
                b={them.o.byTimeClass[t] ?? { win: 0, draw: 0, loss: 0 }}
                names={[me.name, them.name]}
              />
            ))}
          </div>
        </Card>
        <HeadToHead h2h={h2h} friend={friend} />
      </div>

      <Card title="Openings" note="Opening families you both play with the same colour, and what only one of you plays.">
        {openings.shared.length === 0 ? (
          <Empty>No openings in common yet.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th className="py-1 font-medium">Opening</th>
                  <th className="py-1 text-right font-medium">{me.name}</th>
                  <th className="py-1 text-right font-medium">{them.name}</th>
                </tr>
              </thead>
              <tbody>
                {openings.shared.slice(0, 12).map((o) => (
                  <tr key={`${o.color}|${o.name}`} className="border-t border-black/5 dark:border-white/5">
                    <td className="py-1.5">
                      <ColorDot color={o.color} /> {o.name}
                    </td>
                    <td className="py-1.5 text-right tabular-nums">
                      {o.me.score.toFixed(0)}% <span className="text-muted">({o.me.games})</span>
                    </td>
                    <td className="py-1.5 text-right tabular-nums">
                      {o.them.score.toFixed(0)}% <span className="text-muted">({o.them.games})</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-xs text-muted">Score % (games)</p>
          </div>
        )}
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <OnlyList title={`Only ${me.name === 'You' ? 'you play' : `${me.name} plays`}`} rows={openings.onlyMe} />
          <OnlyList title={`Only ${them.name} plays`} rows={openings.onlyThem} />
        </div>
      </Card>

      <ReviewCoverage me={me} them={them} />
    </div>
  )
}

function GlanceTable(props: {
  me: Side
  them: Side
  tc: TimeClass
  myRating: { rating: number }[]
  theirRating: { rating: number }[]
}) {
  const { me, them, tc } = props
  const fmt = (v: number | undefined, digits = 1, suffix = '') => (v === undefined ? '–' : `${v.toFixed(digits)}${suffix}`)
  const peak = (r: { rating: number }[]) => (r.length ? Math.max(...r.map((x) => x.rating)) : undefined)
  const pctOf = (v: number, n: number) => (n ? `${(v * 100).toFixed(0)}%` : '–')
  const wins = (s: Side) => s.o.all.win
  const losses = (s: Side) => s.o.all.loss
  const rows: { label: string; a: React.ReactNode; b: React.ReactNode; hint?: string }[] = [
    { label: 'Games', a: total(me.o.all).toLocaleString(), b: total(them.o.all).toLocaleString() },
    {
      label: 'Playstyle',
      a: me.playstyle ? ARCHETYPES[me.playstyle.archetype].name : '–',
      b: them.playstyle ? ARCHETYPES[them.playstyle.archetype].name : '–',
      hint: 'Just for fun: see the Stats page for the breakdown',
    },
    {
      label: 'Score',
      a: <ScoreCell w={me.o.all} />,
      b: <ScoreCell w={them.o.all} />,
    },
    {
      label: `Current ${tc} rating`,
      a: props.myRating.at(-1)?.rating ?? '–',
      b: props.theirRating.at(-1)?.rating ?? '–',
    },
    { label: `Peak ${tc} rating`, a: peak(props.myRating) ?? '–', b: peak(props.theirRating) ?? '–' },
    { label: 'Best win streak', a: me.o.streak.best, b: them.o.streak.best },
    {
      label: 'Average accuracy',
      a: <Sub v={fmt(me.style.accuracy)} n={me.style.accuracyGames} />,
      b: <Sub v={fmt(them.style.accuracy)} n={them.style.accuracyGames} />,
      hint: 'From games reviewed here, or the platform’s own analysis',
    },
    {
      label: 'Errors per game',
      a: <Sub v={fmt(me.style.errorsPerGame)} n={me.style.reviewed} />,
      b: <Sub v={fmt(them.style.errorsPerGame)} n={them.style.reviewed} />,
      hint: 'Inaccuracies, mistakes, misses and blunders, in reviewed games',
    },
    {
      label: 'Blunders per game',
      a: <Sub v={fmt(me.style.blundersPerGame, 2)} n={me.style.reviewed} />,
      b: <Sub v={fmt(them.style.blundersPerGame, 2)} n={them.style.reviewed} />,
    },
    { label: 'Average game length', a: fmt(me.style.avgMoves, 0, ' moves'), b: fmt(them.style.avgMoves, 0, ' moves') },
    { label: 'Time per move', a: fmt(me.style.secondsPerMove, 1, ' s'), b: fmt(them.style.secondsPerMove, 1, ' s') },
    { label: 'Wins by checkmate', a: pctOf(me.style.winsBy.checkmate, wins(me)), b: pctOf(them.style.winsBy.checkmate, wins(them)) },
    { label: 'Losses on time', a: pctOf(me.style.lossesBy.time, losses(me)), b: pctOf(them.style.lossesBy.time, losses(them)) },
  ]
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-xs text-muted">
          <th className="py-1 font-medium" />
          <th className="py-1 text-right font-medium">
            <SeriesKey n={1} /> {me.name}
          </th>
          <th className="py-1 text-right font-medium">
            <SeriesKey n={2} /> {them.name}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label} className="border-t border-black/5 dark:border-white/5" title={r.hint}>
            <td className="py-1.5 text-muted">{r.label}</td>
            <td className="py-1.5 text-right font-semibold tabular-nums">{r.a}</td>
            <td className="py-1.5 text-right font-semibold tabular-nums">{r.b}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const ScoreCell = ({ w }: { w: Wdl }) => (
  <span>
    {total(w) ? `${score(w).toFixed(1)}%` : '–'}{' '}
    <span className="text-xs font-normal text-muted">
      <WdlText w={w} />
    </span>
  </span>
)

const Sub = ({ v, n }: { v: string; n: number }) => (
  <span>
    {v} <span className="text-xs font-normal text-muted">({n} games)</span>
  </span>
)

const SeriesKey = ({ n }: { n: 1 | 2 }) => (
  <span className="mr-1 inline-block h-2 w-2 rounded-full align-middle" style={{ background: `var(--series-${n})` }} />
)

const ColorDot = ({ color }: { color: 'white' | 'black' }) => (
  <span
    title={`As ${color}`}
    className={`mr-1 inline-block h-2.5 w-2.5 rounded-sm align-middle ring-1 ring-black/30 dark:ring-white/60 ${color === 'white' ? 'bg-white' : 'bg-stone-900'}`}
  />
)

function RatingChart({ me, them, names }: { me: { date: number; rating: number }[]; them: { date: number; rating: number }[]; names: [string, string] }) {
  const rows = useMemo(() => mergeRatings(me, them), [me, them])
  if (me.length < 2 && them.length < 2) return <Empty>Not enough rated games in this time control.</Empty>
  const lastMe = rows.findLastIndex((r) => r.me !== undefined)
  const lastThem = rows.findLastIndex((r) => r.them !== undefined)
  // Direct labels at each line's end (the orange step is below 3:1 contrast on light, so it must be labelled).
  const endLabel = (last: number, text: string) =>
    function EndLabel(p: { x?: number | string; y?: number | string; index?: number }) {
      if (p.index !== last || p.x === undefined || p.y === undefined) return null
      return (
        <text x={Number(p.x) + 6} y={Number(p.y)} dy={4} fontSize={11} fill="var(--chart-text)">
          {text}
        </text>
      )
    }
  return (
    <ResponsiveContainer width="100%" height={260}>
      <LineChart data={rows} margin={{ top: 8, right: 72, bottom: 0, left: -8 }}>
        <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
        <XAxis
          dataKey="date"
          type="number"
          scale="time"
          domain={['dataMin', 'dataMax']}
          tickFormatter={dateTick(rows[0].date, rows[rows.length - 1].date)}
          tick={{ fill: 'var(--chart-text)', fontSize: 11 }}
          stroke="var(--chart-grid)"
          minTickGap={40}
        />
        <YAxis domain={['dataMin - 25', 'dataMax + 25']} tick={{ fill: 'var(--chart-text)', fontSize: 11 }} stroke="var(--chart-grid)" width={48} />
        <Legend verticalAlign="top" height={24} iconType="plainline" wrapperStyle={{ fontSize: 12, color: 'var(--chart-text)' }} />
        <Tooltip
          content={({ active, payload }) => {
            const row = payload?.[0]?.payload as { date: number; me?: number; them?: number } | undefined
            return active && row ? (
              <ChartTip>
                {row.me !== undefined && (
                  <div>
                    {names[0]}: <b>{row.me}</b>
                  </div>
                )}
                {row.them !== undefined && (
                  <div>
                    {names[1]}: <b>{row.them}</b>
                  </div>
                )}
                <div className="opacity-70">{formatDate(row.date)}</div>
              </ChartTip>
            ) : null
          }}
        />
        <Line
          name={names[0]}
          type="monotone"
          dataKey="me"
          stroke="var(--series-1)"
          strokeWidth={2}
          dot={false}
          activeDot={{ r: 4 }}
          connectNulls
          label={endLabel(lastMe, names[0])}
          isAnimationActive={false}
        />
        <Line
          name={names[1]}
          type="monotone"
          dataKey="them"
          stroke="var(--series-2)"
          strokeWidth={2}
          dot={false}
          activeDot={{ r: 4 }}
          connectNulls
          label={endLabel(lastThem, names[1])}
          isAnimationActive={false}
        />
      </LineChart>
    </ResponsiveContainer>
  )
}

function PairedWdl({ label, icon, a, b, names }: { label: string; icon?: React.ReactNode; a: Wdl; b: Wdl; names: [string, string] }) {
  const row = (name: string, w: Wdl) => (
    <div className="grid grid-cols-[6rem_1fr_7.5rem] items-center gap-3 text-sm">
      <span className="truncate text-muted">{name}</span>
      <WdlBar w={w} />
      <span className="text-right text-xs tabular-nums text-muted">{total(w) ? `${score(w).toFixed(0)}%, ${total(w)} games` : '-'}</span>
    </div>
  )
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1 text-xs font-medium capitalize">
        {icon}
        {label}
      </div>
      {row(names[0], a)}
      {row(names[1], b)}
    </div>
  )
}

function HeadToHead({ h2h, friend }: { h2h: ReturnType<typeof headToHead>; friend: Account }) {
  return (
    <Card title="Head to head" note={`Your ${platformName(friend.platform)} games against ${friend.username}`}>
      {h2h.games.length === 0 ? (
        <Empty>No games between you two in your imported games.</Empty>
      ) : (
        <div className="space-y-3">
          <div className="flex items-baseline gap-3">
            <span className="text-2xl font-bold tabular-nums">{score(h2h.wdl).toFixed(0)}%</span>
            <span className="text-sm text-muted">
              <WdlText w={h2h.wdl} /> in {h2h.games.length} games
            </span>
          </div>
          <WdlBar w={h2h.wdl} />
          <div className="-mx-2.5 divide-y divide-black/5 dark:divide-white/5">
            {h2h.games.slice(0, 8).map((g) => (
              <GameRow key={g.id} game={g} />
            ))}
          </div>
        </div>
      )}
    </Card>
  )
}

function OnlyList({ title, rows }: { title: string; rows: OpeningRow[] }) {
  return (
    <div>
      <div className="mb-1 text-xs font-medium text-muted">{title}</div>
      {rows.length === 0 && <div className="text-sm text-muted">-</div>}
      {rows.map((r) => (
        <div key={`${r.color}|${r.name}`} className="flex justify-between text-sm">
          <span className="truncate">
            <ColorDot color={r.color} /> {r.name}
          </span>
          <span className="tabular-nums text-muted">
            {score(r.wdl).toFixed(0)}% ({r.games})
          </span>
        </div>
      ))}
    </div>
  )
}

/** Accuracy needs reviews; offer to review recent games for either side. */
function ReviewCoverage({ me, them }: { me: Side; them: Side }) {
  const batch = useBatch()
  const recent = (s: Side) => [...s.games].sort((a, b) => b.date - a.date).slice(0, 20)
  const busy = batch.total > 0 && batch.done < batch.total
  return (
    <Card
      title="Reviews"
      note="Accuracy and error rates come from reviewed games. Review recent games in the background to fill them in."
    >
      <div className="flex flex-wrap items-center gap-3 text-sm">
        {[me, them].map((s, i) => (
          <button key={i} className="btn-ghost" disabled={busy || s.games.length === 0} onClick={() => batch.enqueue(recent(s).map((g) => g.id))}>
            Review {s.name === 'You' ? 'your' : `${s.name}’s`} last 20 ({s.style.reviewed} reviewed)
          </button>
        ))}
        {busy && (
          <span className="text-muted">
            Reviewing {batch.done}/{batch.total}…
          </span>
        )}
      </div>
    </Card>
  )
}
