import { ArrowUp, Check, ClipboardCopy, Loader2, RotateCcw, Square, Terminal, Unplug } from 'lucide-react'
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { ask, pair, resetThread, retry, setLive, stop, unpair, useCoach, useCoachLink, type ChatMsg } from '../coach/client'
import type { BoardToolName } from '../coach/protocol'
import { scrollWithin } from '../lib/scroll'

const TOOL_NOTE: Partial<Record<BoardToolName, string>> = {
  draw: 'drew on the board',
  play_line: 'showed a line',
  goto_ply: 'moved the board',
  analyse: 'asked Stockfish',
  human_moves: 'checked human moves',
}

const NO_MSGS: ChatMsg[] = []
const AGENT_SETUP_URL = 'https://github.com/isharghura/eloholic/blob/main/docs/coach.md#use-your-own-agent'

const QUICK = ['Why was this move bad?', 'What’s the plan here?', 'What should I have played?', 'What should I study from this game?', 'What’s my playstyle?']

export function CoachPanel(props: {
  thread: string
  /** The [Board] block sent with each question. */
  context: () => string
  /** Short label of the position, e.g. "after 12. Nxe5". */
  where: string
  /** The game as a prompt to paste into any AI chat. */
  prompt: () => string
}) {
  useCoachLink()
  const status = useCoach((s) => s.status)
  const error = useCoach((s) => s.error)
  const msgs = useCoach((s) => s.threads[props.thread] ?? NO_MSGS)
  const busy = useCoach((s) => s.busy)
  const live = useCoach((s) => s.live)
  const chat = useCoach((s) => s.chat)
  const mcp = useCoach((s) => s.mcp)
  /** Connected to the user's own agent: it talks in its own chat, not here. */
  const agentMode = status === 'ready' && !chat
  const [text, setText] = useState('')
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    scrollWithin(end.current, 'end')
  }, [msgs])

  if (status === 'unpaired' || status === 'denied') return <PairCard error={status === 'denied' ? error : null} prompt={props.prompt} />

  const send = (q: string) => {
    if (!q.trim()) return
    ask(props.thread, q.trim(), { context: props.context() })
    setText('')
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative flex items-center gap-2 border-b border-black/5 px-4 py-2 text-xs dark:border-white/5">
        <span
          className={`h-2 w-2 rounded-full ${status === 'ready' ? 'bg-[var(--win)]' : status === 'connecting' ? 'animate-pulse bg-amber-500' : 'bg-[var(--loss)]'}`}
          aria-hidden
        />
        <span className="text-stone-500">
          {agentMode ? 'Your agent is connected' : status === 'ready' ? 'Coach connected' : status === 'connecting' ? 'Connecting…' : 'Coach offline'}
        </span>
        <span className="ml-auto" />
        {!agentMode && (
          <label className="mr-1 flex cursor-pointer items-center gap-1.5" title="Comment on important moves as you step through the game">
            <input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} className="accent-accent" />
            Live coaching
          </label>
        )}
        <CopyForAi prompt={props.prompt} compact />
        {msgs.length > 0 && (
          <button className="text-stone-500 hover:text-stone-900 dark:hover:text-stone-100" title="New conversation" onClick={() => resetThread(props.thread)}>
            <RotateCcw size={14} />
          </button>
        )}
      </div>

      {status === 'offline' ? (
        <div className="m-4 space-y-3 rounded-lg bg-black/5 p-4 text-sm dark:bg-white/5">
          <div className="flex items-center gap-2 font-semibold">
            <Unplug size={16} /> Can’t reach the coach
          </div>
          <p className="text-stone-600 dark:text-stone-300">
            Start <code className="font-mono">npm run coach</code> in the app's folder, or open your agent with the Eloholic MCP server. This page reconnects on its
            own.
          </p>
          <div className="flex gap-2">
            <button className="btn-primary" onClick={retry}>
              Retry
            </button>
            <button className="btn-ghost" onClick={unpair}>
              Use another pairing code
            </button>
          </div>
          <div className="space-y-2 border-t border-black/5 pt-3 dark:border-white/5">
            <p className="text-stone-600 dark:text-stone-300">Or ask ChatGPT, Gemini or any AI chat instead:</p>
            <CopyForAi prompt={props.prompt} />
          </div>
        </div>
      ) : (
        <div className="no-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          {msgs.length === 0 && agentMode && (
            <p className="text-sm text-stone-500">
              Ask your agent in its own chat. It can find your games, open them, read their reviews and draw on this board. Notes it leaves for you show up here.
            </p>
          )}
          {msgs.length === 0 && !agentMode && (
            <p className="text-sm text-stone-500">
              Ask me about any move. I’ll explain it and draw on the board. Turn on <b>Live coaching</b> and I’ll comment on the important moves as you step
              through the game.
            </p>
          )}
          {msgs.map((m) => (
            <Message key={m.id} m={m} />
          ))}
          <div ref={end} />
        </div>
      )}

      {agentMode ? (
        <div className="space-y-1.5 border-t border-black/5 p-3 text-xs text-stone-500 dark:border-white/5">
          <div>
            Chatting here needs Claude Code and <code className="font-mono">npm run coach</code>. To connect another agent, add this MCP server to it:
          </div>
          {mcp && (
            <input className="input w-full font-mono text-[11px]" readOnly value={mcp} onFocus={(e) => e.currentTarget.select()} aria-label="MCP server command" />
          )}
        </div>
      ) : (
      <div className="border-t border-black/5 p-3 dark:border-white/5">
        <div className="mb-2 flex flex-wrap gap-1">
          {QUICK.map((q) => (
            <button key={q} disabled={status !== 'ready'} onClick={() => send(q)} className="chip bg-black/5 hover:bg-black/10 disabled:opacity-40 dark:bg-white/5 dark:hover:bg-white/10">
              {q}
            </button>
          ))}
        </div>
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            send(text)
          }}
        >
          <textarea
            value={text}
            rows={1}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                send(text)
              }
            }}
            placeholder={`Ask about the position ${props.where}`}
            disabled={status !== 'ready'}
            className="max-h-32 min-h-[38px] flex-1 resize-none rounded-lg border border-black/10 bg-transparent px-3 py-2 text-sm outline-none focus:border-accent dark:border-white/10"
          />
          {busy ? (
            <button type="button" onClick={stop} className="btn-ghost h-[38px] w-[38px] !p-0" title="Stop">
              <Square size={14} className="mx-auto" />
            </button>
          ) : (
            <button type="submit" disabled={!text.trim() || status !== 'ready'} className="btn-primary h-[38px] w-[38px] !p-0 disabled:opacity-40" title="Send">
              <ArrowUp size={16} className="mx-auto" />
            </button>
          )}
        </form>
      </div>
      )}
    </div>
  )
}

function Message({ m }: { m: ChatMsg }) {
  if (m.role === 'user')
    return m.live ? (
      <div className="flex items-center gap-2 text-xs text-stone-500">
        <span className="h-px flex-1 bg-black/10 dark:bg-white/10" />
        {m.text}
        <span className="h-px flex-1 bg-black/10 dark:bg-white/10" />
      </div>
    ) : (
      <div className="ml-8 rounded-lg bg-black/5 px-3 py-2 text-sm dark:bg-white/5">{m.text}</div>
    )
  const notes = m.tools.map((t) => TOOL_NOTE[t]).filter(Boolean)
  return (
    <div className="space-y-1.5 text-sm">
      {notes.length > 0 && <div className="text-xs italic text-stone-500">Coach {notes.join(', ')}</div>}
      <div className="min-w-0 space-y-1.5">
        {m.text ? <Markdown text={m.text} /> : m.pending ? <Loader2 size={16} className="animate-spin text-stone-400" /> : null}
        {m.pending && m.text && <span className="inline-block h-3.5 w-1.5 animate-pulse bg-stone-400 align-middle" />}
        {m.error && <div className="rounded-md bg-[var(--loss)]/10 px-2 py-1 text-xs text-[var(--loss)]">{m.error}</div>}
      </div>
    </div>
  )
}

/** Just enough Markdown for coach replies: paragraphs, bullets, bold, italics, code. */
function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = []
  let list: string[] = []
  const flush = () => {
    if (list.length) blocks.push(<ul key={blocks.length} className="list-disc space-y-0.5 pl-5">{list.map((l, i) => <li key={i}>{inline(l)}</li>)}</ul>)
    list = []
  }
  for (const line of text.split('\n')) {
    const bullet = line.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)$/)
    if (bullet) list.push(bullet[1])
    else {
      flush()
      if (line.trim()) blocks.push(<p key={blocks.length}>{inline(line.replace(/^#+\s*/, ''))}</p>)
    }
  }
  flush()
  return <div className="space-y-2 leading-relaxed">{blocks}</div>
}

function inline(s: string): ReactNode {
  const parts = s.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g)
  return parts.map((p, i) =>
    p.startsWith('**') && p.endsWith('**') ? (
      <strong key={i}>{p.slice(2, -2)}</strong>
    ) : p.startsWith('`') && p.endsWith('`') ? (
      <code key={i} className="rounded bg-black/5 px-1 font-mono text-[12px] dark:bg-white/10">
        {p.slice(1, -1)}
      </code>
    ) : p.startsWith('*') && p.endsWith('*') && p.length > 2 ? (
      <em key={i}>{p.slice(1, -1)}</em>
    ) : (
      <Fragment key={i}>{p}</Fragment>
    ),
  )
}

/**
 * Copies the game as a prompt for ChatGPT, Gemini or any other chat app: the
 * coach for people without a coding agent.
 */
function CopyForAi({ prompt, compact }: { prompt: () => string; compact?: boolean }) {
  const [state, setState] = useState<{ copied: true } | { text: string } | null>(null)
  useEffect(() => {
    if (!state || !('copied' in state)) return
    const t = setTimeout(() => setState(null), 2000)
    return () => clearTimeout(t)
  }, [state])
  const copy = async () => {
    const text = prompt()
    try {
      await navigator.clipboard.writeText(text)
      setState({ copied: true })
    } catch {
      // Clipboard blocked: show the text to copy by hand.
      setState({ text })
    }
  }
  const copied = state !== null && 'copied' in state
  const Icon = copied ? Check : ClipboardCopy
  return (
    <>
      {compact ? (
        <button className="text-stone-500 hover:text-stone-900 dark:hover:text-stone-100" title="Copy this game for ChatGPT, Gemini or any AI chat" onClick={copy}>
          <Icon size={14} />
        </button>
      ) : (
        <button className="btn-ghost flex w-full items-center justify-center gap-2" onClick={copy}>
          <Icon size={15} aria-hidden /> {copied ? 'Copied: paste it into your AI chat' : 'Copy this game for any AI chat'}
        </button>
      )}
      {state && 'text' in state && (
        <div className={compact ? 'absolute inset-x-3 top-10 z-20 space-y-2 rounded-lg bg-white p-3 shadow-lg ring-1 ring-black/10 dark:bg-[#2b2926] dark:ring-white/10' : 'space-y-2'}>
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold">Copy this and paste it into your AI chat</span>
            <button className="text-stone-500" onClick={() => setState(null)} aria-label="Close">
              ✕
            </button>
          </div>
          <textarea
            readOnly
            value={state.text}
            data-testid="ai-prompt"
            rows={6}
            className="input w-full resize-none font-mono text-[11px]"
            onFocus={(e) => e.currentTarget.select()}
          />
        </div>
      )}
    </>
  )
}

function PairCard({ error, prompt }: { error: string | null; prompt: () => string }) {
  const [code, setCode] = useState('')
  return (
    <div className="space-y-4 overflow-y-auto p-4 text-sm">
      <div className="space-y-2 rounded-lg bg-black/5 p-3 dark:bg-white/5">
        <div>
          <span className="font-semibold">Use ChatGPT, Gemini or any AI chat?</span>{' '}
          <span className="text-stone-600 dark:text-stone-300">Copy this game with its review and paste it in. No setup.</span>
        </div>
        <CopyForAi prompt={prompt} />
      </div>
      <div>
        <div className="font-semibold">Your own chess coach</div>
        <div className="text-xs text-stone-500">Runs on your computer with your own AI. No API key.</div>
      </div>

      <section className="space-y-2">
        <div className="font-semibold">With your own agent</div>
        <p className="text-stone-600 dark:text-stone-300">
          Codex, Gemini CLI, OpenCode, Cursor, Claude Code or any agent with MCP. Talk to it and it uses this app for you: it finds your games, opens them and
          draws on the board.
        </p>
        <ol className="space-y-2">
          <li className="flex gap-2">
            <Step n={1} />
            <div className="min-w-0 flex-1 space-y-1.5">
              <div>
                Add this MCP server to your agent (
                <a className="text-accent underline" href={AGENT_SETUP_URL} target="_blank" rel="noreferrer">
                  setup for each agent
                </a>
                ):
              </div>
              <pre className="overflow-x-auto rounded bg-black/80 px-3 py-2 font-mono text-xs text-stone-100">node /path/to/eloholic/coach/board-mcp.ts</pre>
            </div>
          </li>
          <li className="flex gap-2">
            <Step n={2} />
            <div className="min-w-0 flex-1">Ask it something, like “open my last loss and show me where it went wrong”. The first time, it gives you a pairing code.</div>
          </li>
        </ol>
      </section>

      <section className="space-y-2">
        <div className="font-semibold">Or chat right here with Claude Code</div>
        <ol className="space-y-2">
          <li className="flex gap-2">
            <Step n={1} />
            <div className="min-w-0 flex-1">
              Install <a className="text-accent underline" href="https://claude.com/claude-code" target="_blank" rel="noreferrer">Claude Code</a> and log in (skip if you have it).
            </div>
          </li>
          <li className="flex gap-2">
            <Step n={2} />
            <div className="min-w-0 flex-1 space-y-1.5">
              <div>In the app's folder, run this. It prints a pairing code.</div>
              <pre className="flex items-center gap-2 rounded bg-black/80 px-3 py-2 font-mono text-xs text-stone-100">
                <Terminal size={12} aria-hidden /> npm run coach
              </pre>
            </div>
          </li>
        </ol>
        <p className="text-xs text-stone-500">This coach uses your Claude plan. It can only look at and draw on this board: it has no access to your files or terminal.</p>
      </section>

      <form
        className="space-y-1.5"
        onSubmit={(e) => {
          e.preventDefault()
          if (code.trim()) pair(code)
        }}
      >
        <div className="font-semibold">Pairing code</div>
        <div className="flex gap-2">
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="ABCD-EFGH-JKLM"
            className="min-w-0 flex-1 rounded-lg border border-black/10 bg-transparent px-3 py-1.5 font-mono uppercase tracking-wider outline-none focus:border-accent dark:border-white/10"
          />
          <button className="btn-primary" disabled={!code.trim()}>
            Connect
          </button>
        </div>
      </form>
      {error && <div className="rounded-md bg-[var(--loss)]/10 p-2 text-xs text-[var(--loss)]">{error}</div>}
      <p className="text-xs text-stone-500">
        Safari may block the connection to your computer; use Chrome or Firefox. This works on the official site too. On your own hosted copy, start
        the coach (or your agent) with <code className="font-mono">COACH_ORIGINS=https://your-copy.pages.dev</code>.
      </p>
    </div>
  )
}

function Step({ n }: { n: number }) {
  return <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-black/10 text-[11px] font-bold dark:bg-white/10">{n}</span>
}
