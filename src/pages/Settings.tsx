import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { canUseThreads, ENGINE_INFO } from '../engine/engine'
import type { EngineFlavor } from '../engine/types'
import { exportBackup, importBackup } from '../db/backup'
import { clearAll, db, deleteOwnerData } from '../db/db'
import { useImport } from '../import/importStore'
import { playSound } from '../theme/sound'
import { ownerKey } from '../import/owner'
import { BOARD_THEMES, PIECE_SETS, boardSvg } from '../theme/boards'
import { DEFAULT_DEPTH, DEFAULT_SETTINGS, LIVE_EXTRA_DEPTH, accountKey, otherPlatform, siteName, usePace, useSettings, type Account, type Pace } from '../settings'
import { AccountForm } from '../components/AccountForm'
import { PhoneTopBar } from '../components/PhoneBars'
import { Select } from '../components/Select'
import { SectionList } from '../components/SectionList'
import { SupportLine } from '../components/SupportLine'
import { useSection, useSectionBack } from '../lib/section'
import { USAGE_COUNTS, setUsageCountsOff, track, usageCountsOff } from '../lib/analytics'
import { disableReminders, enableReminders, remindersSupported } from '../lib/reminders'
import { Footprints, Plus, Rabbit, Turtle } from 'lucide-react'
import { deleteMaiaModels, isMaiaCached, useMaiaStatus } from '../maia/client'
import { MAIA_MODELS, type MaiaModel } from '../maia/models'

const DEPTHS = [
  { depth: 12, label: 'Fast', note: 'Quicker reviews, fine for a fast check' },
  { depth: 16, label: 'Balanced', note: 'Recommended' },
  { depth: 20, label: 'Deep', note: 'Reviews take about 4× as long' },
  { depth: 24, label: 'Max', note: 'Reviews take over 10× as long; best with the full engine' },
]

const PACES: { pace: Pace; label: string; icon: typeof Turtle }[] = [
  { pace: 'slow', label: 'Slow', icon: Turtle },
  { pace: 'normal', label: 'Normal', icon: Footprints },
  { pace: 'fast', label: 'Fast', icon: Rabbit },
]

const LABELS = { accounts: 'Accounts', review: 'Review', look: 'Look and sound', reminders: 'Reminders', data: 'Data', advanced: 'Advanced' }
type SectionId = keyof typeof LABELS

/** On phones only the open one shows, on a screen of its own with the title in the bar. */
function Section(props: { id: SectionId; children: React.ReactNode; note?: string }) {
  const open = useSection() === props.id
  return (
    <section className={`space-y-4 lg:card lg:p-4 ${open ? '' : 'max-lg:hidden'}`}>
      <div className={props.note ? '' : 'max-lg:hidden'}>
        <h2 className="hidden text-lg lg:block">{LABELS[props.id]}</h2>
        {props.note && <p className="text-sm text-muted">{props.note}</p>}
      </div>
      {props.children}
    </section>
  )
}

function Row(props: { label: string; children: React.ReactNode; note?: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      {/* Beside its control where that fits; wide controls go to a line of their own. */}
      <div className="min-w-0 flex-1 basis-48">
        <div className="text-sm font-medium">{props.label}</div>
        {props.note && <div className="text-xs text-muted">{props.note}</div>}
      </div>
      <div className="max-w-full">{props.children}</div>
    </div>
  )
}

/** A row of small pictures to choose from, with the chosen one's name beside the label. */
function Picker(props: { label: string; chosen?: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-2 text-sm">
        <span className="font-medium">{props.label}</span> <span className="text-muted">{props.chosen}</span>
      </div>
      <div className="flex flex-wrap gap-2">{props.children}</div>
    </div>
  )
}

function Choice(props: { name: string; on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={props.onClick}
      title={props.name}
      aria-label={props.name}
      aria-pressed={props.on}
      className={`h-11 w-11 overflow-hidden rounded-md ring-2 ring-offset-2 ring-offset-(--card) ${props.on ? 'ring-accent' : 'ring-transparent'}`}
    >
      {props.children}
    </button>
  )
}

export default function SettingsPage() {
  const s = useSettings()
  const pace = usePace()
  const section = useSection() as SectionId | null
  const back = useSectionBack()
  const { hash } = useLocation()
  const fileInput = useRef<HTMLInputElement>(null)
  const [dataMsg, setDataMsg] = useState<string | null>(null)
  const [countUsage, setCountUsage] = useState(() => !usageCountsOff())
  const threadsOk = canUseThreads()
  const cores = navigator.hardwareConcurrency || 4

  const doExport = async () => {
    const blob = await exportBackup()
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `eloholic-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <>
    {section && <PhoneTopBar title={LABELS[section]} onBack={back} />}
    <div className="mx-auto max-w-3xl p-4 lg:space-y-4">
      {!section && (
        <>
          <h1 className="text-3xl max-lg:mb-3">Settings</h1>
          <SectionList
            page="/settings"
            rows={[
              { id: 'accounts', label: LABELS.accounts, value: s.accounts.map((a) => a.username).join(', ') || 'None yet' },
              { id: 'review', label: LABELS.review, value: DEPTHS.find((d) => d.depth === s.analysisDepth)?.label ?? `Depth ${s.analysisDepth}` },
              { id: 'look', label: LABELS.look, value: s.uiTheme === 'dark' ? 'Dark' : 'Light' },
              { id: 'reminders', label: LABELS.reminders, value: s.reminders ? 'On' : 'Off' },
              { id: 'data', label: LABELS.data },
              { id: 'advanced', label: LABELS.advanced },
            ]}
          />
        </>
      )}

      <AccountsSettings />

      <Section id="review" note="Stockfish runs entirely in your browser.">
        <Row label="Analysis strength" note={`${DEPTHS.find((d) => d.depth === s.analysisDepth)?.note ?? 'Custom depth'}. Reviews search to depth ${s.analysisDepth}, the live engine to ${s.analysisDepth + LIVE_EXTRA_DEPTH}.`}>
          <div className="flex flex-wrap items-center gap-1">
            {DEPTHS.map((d) => (
              <button
                key={d.depth}
                onClick={() => s.set({ analysisDepth: d.depth })}
                className={`btn px-2.5 ${s.analysisDepth === d.depth ? 'bg-accent text-accent-ink' : 'bg-black/5 dark:bg-white/5'}`}
              >
                {d.label} <span className="opacity-70">{d.depth}</span>
              </button>
            ))}
          </div>
        </Row>
        <Row label="Playback speed" note="How fast a review plays through your game. Until you choose, it's fast on a phone and normal on a computer.">
          <div className="flex flex-wrap items-center gap-1">
            {PACES.map(({ pace: p, label, icon: Icon }) => (
              <button
                key={p}
                onClick={() => s.set({ pace: p })}
                aria-pressed={pace === p}
                className={`btn px-2.5 ${pace === p ? 'bg-accent text-accent-ink' : 'bg-black/5 dark:bg-white/5'}`}
              >
                <Icon size={18} aria-hidden /> {label}
              </button>
            ))}
          </div>
        </Row>
        <Row label="Human moves (Maia)" note="Show what players of a given rating would play here, under the engine lines">
          <input type="checkbox" checked={s.humanMoves} onChange={(e) => s.set({ humanMoves: e.target.checked })} />
        </Row>
      </Section>

      <Section id="look">
        <Row label="Theme">
          <div className="flex gap-1">
            {(['dark', 'light'] as const).map((t) => (
              <button
                key={t}
                onClick={() => s.set({ uiTheme: t })}
                className={`btn capitalize ${s.uiTheme === t ? 'bg-accent text-accent-ink' : 'bg-black/5 dark:bg-white/5'}`}
              >
                {t}
              </button>
            ))}
          </div>
        </Row>
        <Picker label="Colours" chosen={BOARD_THEMES.find((t) => t.id === s.boardTheme)?.name}>
          {BOARD_THEMES.map((t) => (
            <Choice key={t.id} name={t.name} on={s.boardTheme === t.id} onClick={() => s.set({ boardTheme: t.id })}>
              <span className="block h-full w-full" style={{ backgroundImage: boardSvg(t.light, t.dark), backgroundSize: '200%' }} />
            </Choice>
          ))}
        </Picker>
        <Picker label="Pieces" chosen={PIECE_SETS.find((p) => p.id === s.pieceSet)?.name}>
          {PIECE_SETS.map((p) => (
            <Choice key={p.id} name={p.name} on={s.pieceSet === p.id} onClick={() => s.set({ pieceSet: p.id })}>
              <span className="block h-full w-full p-1" style={{ background: 'var(--board-dark)' }}>
                <img src={`/pieces/${p.id}/wN.svg`} className="h-full w-full" alt="" />
              </span>
            </Choice>
          ))}
        </Picker>
        <Row label="Coordinates">
          <input type="checkbox" checked={s.coordinates} onChange={(e) => s.set({ coordinates: e.target.checked })} />
        </Row>
        <Row label="Best-move arrows" note="A blue arrow shows the engine's best move when you explore a line. A review never shows it on the game's own moves.">
          <input type="checkbox" checked={s.showBestArrow} onChange={(e) => s.set({ showBestArrow: e.target.checked })} />
        </Row>
        <Row label="Reply arrows" note="In a review, a red arrow shows the best reply to your bad moves.">
          <input type="checkbox" checked={s.showReplyArrow} onChange={(e) => s.set({ showReplyArrow: e.target.checked })} />
        </Row>
        <Row label="Idea arrows" note="In a review, an orange arrow shows what a move threatens, protects or looks at.">
          <input type="checkbox" checked={s.showPointArrow} onChange={(e) => s.set({ showPointArrow: e.target.checked })} />
        </Row>
        <Row label="Animation speed">
          <Select value={s.animationMs} onChange={(e) => s.set({ animationMs: Number(e.target.value) })}>
            <option value={0}>None</option>
            <option value={120}>Fast</option>
            <option value={200}>Normal</option>
            <option value={320}>Slow</option>
          </Select>
        </Row>
        <Row label="Move and game sounds">
          <input type="checkbox" checked={s.sound} onChange={(e) => s.set({ sound: e.target.checked })} />
        </Row>
        <Row label="Volume">
          <input
            type="range"
            min={0.05}
            max={1}
            step={0.05}
            disabled={!s.sound}
            value={s.volume}
            onChange={(e) => s.set({ volume: Number(e.target.value) })}
            onPointerUp={() => playSound('capture')}
            onKeyUp={() => playSound('capture')}
            className="accent-[var(--accent)] disabled:opacity-40"
          />
        </Row>
      </Section>

      <RemindersSettings />

      <Section id="data" note="Everything is kept in this browser. Export a backup to move it to another device.">
        <div className="flex flex-wrap gap-2">
          <button className="btn-ghost" onClick={doExport}>
            Export backup
          </button>
          <button className="btn-ghost" onClick={() => fileInput.current?.click()}>
            Import backup
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (!f) return
              try {
                await importBackup(f)
                setDataMsg('Backup imported.')
              } catch (err) {
                setDataMsg((err as Error).message)
              }
            }}
          />
          <button
            className="btn bg-red-500/10 text-[var(--ink-blunder)] hover:bg-red-500/20"
            onClick={async () => {
              if (!confirm('Delete all games, reviews and puzzles stored in this browser?')) return
              await clearAll()
              s.set({ accounts: [], friends: [] })
              setDataMsg('All data cleared.')
            }}
          >
            Clear all data
          </button>
          <button className="btn-ghost" onClick={() => s.set({ ...DEFAULT_SETTINGS, accounts: s.accounts })}>
            Reset settings
          </button>
        </div>
        {dataMsg && <div className="text-sm text-muted">{dataMsg}</div>}
        {USAGE_COUNTS && (
          <Row label="Usage counts" note="Anonymous counts of which features get used. Never your games or usernames.">
            <input
              type="checkbox"
              checked={countUsage}
              onChange={(e) => {
                setUsageCountsOff(!e.target.checked)
                setCountUsage(e.target.checked)
              }}
            />
          </Row>
        )}
      </Section>

      <details className={`group lg:card lg:p-5 ${section === 'advanced' ? '' : 'max-lg:hidden'}`} open={section === 'advanced' || hash === '#advanced'}>
        <summary className="cursor-pointer select-none max-lg:hidden">
          <h2 className="inline text-lg">Advanced</h2>
          <span className="ml-2 text-sm font-normal text-muted">Engine, analysis depth, human-move model, imports</span>
        </summary>
        <div className="space-y-6 lg:mt-5">
          <div className="space-y-4">
            <h3 className="text-sm font-semibold">Engine</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {(Object.keys(ENGINE_INFO) as EngineFlavor[]).map((f) => {
                const info = ENGINE_INFO[f]
                const unavailable = info.threads && !threadsOk
                return (
                  <button
                    key={f}
                    onClick={() => s.set({ engine: f })}
                    className={`rounded-lg p-3 text-left ring-1 ${
                      s.engine === f ? 'bg-accent/15 ring-accent' : 'ring-black/10 hover:bg-black/5 dark:ring-white/10 dark:hover:bg-white/5'
                    }`}
                  >
                    <div className="text-sm font-semibold">{info.label}</div>
                    <div className="text-xs text-muted">{info.detail}</div>
                    {unavailable && <div className="mt-1 text-xs text-amber-600">This page isn't cross-origin isolated: falls back to single thread</div>}
                  </button>
                )
              })}
            </div>
            <Row label="Custom analysis depth" note="Overrides the strength presets above">
              <input
                type="number"
                min={6}
                max={40}
                className="input w-16 px-2 py-1"
                value={s.analysisDepth}
                onChange={(e) => s.set({ analysisDepth: Math.max(6, Math.min(40, Number(e.target.value) || DEFAULT_DEPTH)) })}
              />
            </Row>
            <Row label="Background review depth" note="Used when reviewing many games at once for stats and puzzles">
              <input
                type="number"
                min={8}
                max={30}
                className="input w-20 px-2 py-1"
                value={s.batchDepth}
                onChange={(e) => s.set({ batchDepth: Math.max(8, Math.min(30, Number(e.target.value) || 12)) })}
              />
            </Row>
            <Row label="Live engine lines" note="MultiPV">
              <Select value={s.liveLines} onChange={(e) => s.set({ liveLines: Number(e.target.value) })}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </Select>
            </Row>
            <Row label="Threads" note={threadsOk ? `${cores} logical cores available` : 'Multi-threading unavailable on this page'}>
              <input
                type="range"
                min={1}
                max={Math.max(1, cores)}
                value={s.threads}
                disabled={!threadsOk}
                onChange={(e) => s.set({ threads: Number(e.target.value) })}
              />
              <span className="ml-2 text-sm tabular-nums">{s.threads}</span>
            </Row>
            <Row label="Hash" note="Engine memory per worker">
              <Select value={s.hash} onChange={(e) => s.set({ hash: Number(e.target.value) })}>
                {[16, 32, 64, 128, 256].map((n) => (
                  <option key={n} value={n}>
                    {n} MB
                  </option>
                ))}
              </Select>
            </Row>
          </div>
          <HumanMovesSettings />
          <div className="space-y-4">
            <h3 className="text-sm font-semibold">Imports</h3>
            <Row label="Games to import per account" note="Newest first; 0 = all games">
              <input
                type="number"
                min={0}
                step={500}
                className="input w-24 px-2 py-1"
                value={s.importLimit}
                onChange={(e) => s.set({ importLimit: Math.max(0, Number(e.target.value) || 0) })}
              />
            </Row>
            <Row
              label="lichess API token (optional)"
              note="Only needed if lichess refuses anonymous game downloads. Create one with no scopes at lichess.org/account/oauth/token. Stored in this browser only."
            >
              <input
                type="password"
                className="input w-56 px-2 py-1"
                placeholder="lip_…"
                value={s.lichessToken}
                onChange={(e) => s.set({ lichessToken: e.target.value.trim() })}
                autoComplete="off"
              />
            </Row>
          </div>
        </div>
      </details>
      {/* On phones it sits under the list of sections, not inside each one. */}
      <SupportLine from="settings" className={`max-lg:mt-4 ${section ? 'max-lg:hidden' : ''}`} />
    </div>
    </>
  )
}

/** Your imported accounts. Removing one deletes its games, reviews and puzzles from this browser. */
function AccountsSettings() {
  const accounts = useSettings((s) => s.accounts)
  const counts = useLiveQuery(async () => {
    const out: Record<string, number> = {}
    for (const a of accounts) out[accountKey(a)] = await db.games.where('owner').equals(ownerKey(a.platform, a.username)).count()
    return out
  }, [accounts])
  const [adding, setAdding] = useState(false)
  return (
    <Section id="accounts" note="Removing an account deletes its games, reviews and puzzles from this browser. Nothing changes on chess.com or lichess.">
      {accounts.length === 0 ? (
        <p className="text-sm text-muted">No accounts imported yet.</p>
      ) : (
        <ul className="space-y-2">
          {accounts.map((a) => (
            <AccountRow key={accountKey(a)} account={a} count={counts?.[accountKey(a)]} />
          ))}
        </ul>
      )}
      {adding ? (
        <AccountForm initialPlatform={otherPlatform(accounts)} autoFocus onDone={() => setAdding(false)} onCancel={() => setAdding(false)} />
      ) : (
        <button
          className="btn-ghost"
          onClick={() => {
            track('add_account_opened', { from: 'settings' })
            setAdding(true)
          }}
        >
          <Plus size={14} aria-hidden />
          Add account
        </button>
      )}
      {/* Phones' browsers don't take it. */}
      <p className="text-sm text-muted max-lg:hidden">
        <a className="underline" href="https://github.com/isharghura/eloholic/blob/main/docs/extension.md" target="_blank" rel="noreferrer" onClick={() => track('extension_link_opened')}>
          The browser extension
        </a>{' '}
        adds a Review button to your games on chess.com and lichess.
      </p>
    </Section>
  )
}

function AccountRow({ account, count }: { account: Account; count: number | undefined }) {
  const removeAccount = useSettings((s) => s.removeAccount)
  const importing = useImport((s) => !!s.running)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const games = count === undefined ? '' : `${count.toLocaleString()} ${count === 1 ? 'game' : 'games'}`
  const remove = async () => {
    setBusy(true)
    try {
      await deleteOwnerData(ownerKey(account.platform, account.username))
      removeAccount(account)
    } finally {
      setBusy(false)
    }
  }
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span>
        <span className="font-medium">{account.username}</span>{' '}
        <span className="text-muted">
          {siteName(account.platform)}
          {games && `, ${games}`}
        </span>
      </span>
      {confirming ? (
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-muted">Delete {games || 'its games'} from this browser?</span>
          <button className="btn bg-red-500/10 text-[var(--ink-blunder)] hover:bg-red-500/20" disabled={busy} onClick={remove}>
            {busy ? 'Removing…' : 'Remove'}
          </button>
          <button className="btn-ghost" disabled={busy} onClick={() => setConfirming(false)}>
            Keep
          </button>
        </span>
      ) : (
        <button className="btn-ghost" disabled={importing} title={importing ? 'Wait for the import to finish' : undefined} onClick={() => setConfirming(true)}>
          Remove
        </button>
      )}
    </li>
  )
}

function HumanMovesSettings() {
  const s = useSettings()
  const status = useMaiaStatus()
  const [cached, setCached] = useState<Record<MaiaModel, boolean>>({ small: false, large: false })
  const refresh = () =>
    Promise.all((Object.keys(MAIA_MODELS) as MaiaModel[]).map(async (m) => [m, await isMaiaCached(MAIA_MODELS[m].url)] as const)).then(
      (entries) => setCached(Object.fromEntries(entries) as Record<MaiaModel, boolean>),
    )
  useEffect(() => {
    refresh()
  }, [status.status])
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold">Human moves (Maia-3)</h3>
        <p className="text-sm text-muted">Maia predicts what players of a given rating actually play, not the best move. The model is downloaded once, then runs in your browser.</p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {(Object.keys(MAIA_MODELS) as MaiaModel[]).map((m) => (
          <button
            key={m}
            onClick={() => s.set({ maiaModel: m })}
            className={`rounded-lg p-3 text-left ring-1 ${
              s.maiaModel === m ? 'bg-accent/15 ring-accent' : 'ring-black/10 hover:bg-black/5 dark:ring-white/10 dark:hover:bg-white/5'
            }`}
          >
            <div className="text-sm font-semibold">{MAIA_MODELS[m].label}</div>
            <div className="text-xs text-muted">{MAIA_MODELS[m].detail}</div>
            <div className="mt-1 text-xs text-muted">{cached[m] ? 'Downloaded' : 'Not downloaded yet'}</div>
          </button>
        ))}
      </div>
      <Row label="Default rating" note="Used when a game has no ratings">
        <input
          type="number"
          min={600}
          max={2800}
          step={50}
          className="input w-24 px-2 py-1"
          value={s.maiaRating}
          onChange={(e) => s.set({ maiaRating: Math.max(600, Math.min(2800, Number(e.target.value) || 1500)) })}
        />
      </Row>
      <div className="flex items-center gap-3">
        <button
          className="btn-ghost"
          disabled={!cached.small && !cached.large}
          onClick={async () => {
            await deleteMaiaModels()
            refresh()
          }}
        >
          Delete downloaded models
        </button>
        {status.error && <span className="text-sm text-[var(--ink-blunder)]">{status.error}</span>}
      </div>
    </div>
  )
}

function RemindersSettings() {
  const on = useSettings((s) => s.reminders)
  const set = useSettings((s) => s.set)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const supported = remindersSupported()
  return (
    <Section id="reminders">
      <Row
        label="New games to review"
        note={
          supported
            ? 'A notification when you have new games, checked about twice a day. Needs Eloholic installed as an app.'
            : "This browser can't check for games in the background. Chrome, Edge or Chrome on Android can, with Eloholic installed as an app."
        }
      >
        <input
          type="checkbox"
          checked={on}
          disabled={!supported || busy}
          onChange={async (e) => {
            setMsg(null)
            setBusy(true)
            if (e.target.checked) {
              const problem = await enableReminders()
              if (problem) setMsg(problem)
              else set({ reminders: true })
              track('reminders_changed', { on: !problem })
            } else {
              await disableReminders()
              set({ reminders: false })
              track('reminders_changed', { on: false })
            }
            setBusy(false)
          }}
        />
      </Row>
      {msg && <p className="text-sm text-muted">{msg}</p>}
    </Section>
  )
}
