import { useEffect, useRef, useState } from 'react'
import { LIVE_EXTRA_DEPTH, useSettings } from '../settings'
import { Engine } from './engine'
import type { EngineLine } from './types'

type Role = 'review' | 'live'
const engines: Partial<Record<Role, { key: string; engine: Engine }>> = {}

/** Shared engine for a role, recreated when engine settings change. */
export function getEngine(role: Role): Engine {
  const s = useSettings.getState()
  const key = `${s.engine}|${s.threads}|${s.hash}`
  const existing = engines[role]
  if (existing && existing.key === key) return existing.engine
  existing?.engine.terminate()
  // The live engine gets fewer threads so the UI stays responsive while reviewing.
  const threads = role === 'live' ? Math.max(1, Math.ceil(s.threads / 2)) : s.threads
  const engine = new Engine(s.engine, { threads, hash: s.hash })
  engines[role] = { key, engine }
  return engine
}

export interface LiveLine {
  cp?: number
  mate?: number
  pv: string[]
  depth: number
}

const NO_LINES: LiveLine[] = []

/**
 * Stockfish reports a new line many times a second, most of all in the first
 * depths of a search. Each report re-renders the whole page (board, move list,
 * eval graph), so they are passed on at most this often; the latest one always
 * gets through.
 */
const UPDATE_MS = 100

/**
 * A new search starts this long after the board's move animation, not during it:
 * the piece slide is drawn frame by frame on the main thread, and a starting
 * search floods that thread with lines. Stepping through moves faster than this
 * doesn't start (and stop) a search for every position passed.
 */
const START_AFTER_ANIMATION_MS = 60

/** Continuously analyse `fen` while `enabled`; lines are from White's point of view. */
export function useLiveAnalysis(fen: string | null, enabled: boolean) {
  const liveDepth = useSettings((s) => s.analysisDepth + LIVE_EXTRA_DEPTH)
  const liveLines = useSettings((s) => s.liveLines)
  const engineKey = useSettings((s) => `${s.engine}|${s.threads}|${s.hash}`)
  // Lines are kept with the position they belong to: for one render after `fen`
  // changes, the stored lines are still the old position's.
  const [result, setResult] = useState<{ fen: string | null; lines: LiveLine[] }>({ fen: null, lines: [] })
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const token = useRef(0)

  useEffect(() => {
    if (!fen || !enabled) {
      setResult({ fen: null, lines: [] })
      setRunning(false)
      return
    }
    const my = ++token.current
    let engine: Engine
    try {
      engine = getEngine('live')
    } catch (e) {
      setError((e as Error).message)
      return
    }
    const sign = fen.split(' ')[1] === 'w' ? 1 : -1
    const toWhite = (ls: EngineLine[]): LiveLine[] =>
      ls.map((l) => ({
        cp: l.score.cp === undefined ? undefined : sign * l.score.cp,
        mate: l.score.mate === undefined ? undefined : sign * l.score.mate,
        pv: l.pv,
        depth: l.depth,
      }))
    setResult({ fen, lines: [] })
    setRunning(true)
    engine.stop()
    const startDelay = useSettings.getState().animationMs + START_AFTER_ANIMATION_MS
    let latest: EngineLine[] | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    let lastFlush = 0
    let closed = false
    const flush = () => {
      timer = undefined
      if (closed || token.current !== my || !latest) return
      lastFlush = performance.now()
      setResult({ fen, lines: toWhite(latest) })
      latest = null
    }
    const start = () => engine
      .search({
        fen,
        depth: liveDepth,
        multiPv: liveLines,
        onInfo: (ls) => {
          if (token.current !== my) return
          latest = ls
          if (timer !== undefined) return
          timer = setTimeout(flush, Math.max(0, lastFlush + UPDATE_MS - performance.now()))
        },
      })
      .then(() => {
        clearTimeout(timer)
        flush()
        if (token.current === my) setRunning(false)
      })
      .catch((e: Error) => {
        if (token.current === my) {
          setError(e.message)
          setRunning(false)
        }
      })
    const starter = setTimeout(start, startDelay)
    return () => {
      closed = true
      clearTimeout(starter)
      clearTimeout(timer)
      engine.stop()
    }
  }, [fen, enabled, liveDepth, liveLines, engineKey])

  const lines = result.fen === fen ? result.lines : NO_LINES
  return { lines, running, error, depth: lines[0]?.depth ?? 0 }
}
