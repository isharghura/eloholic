import { parseInfo } from './uci'
import type { EngineFlavor, EngineLine } from './types'

const FULL_WASM_URL = 'https://unpkg.com/stockfish@19.0.2/bin/stockfish-19.wasm'

export const ENGINE_INFO: Record<EngineFlavor, { label: string; detail: string; threads: boolean }> = {
  lite: { label: 'Stockfish 19 Lite', detail: 'Fast, ~1.7 MB, multi-threaded', threads: true },
  'lite-single': { label: 'Stockfish 19 Lite (single thread)', detail: 'Works everywhere, ~1.8 MB', threads: false },
  full: { label: 'Stockfish 19 Full NNUE', detail: 'Strongest, ~94 MB download, multi-threaded', threads: true },
  'full-single': { label: 'Stockfish 19 Full (single thread)', detail: 'Strongest without threads, ~94 MB', threads: false },
}

export const canUseThreads = () => typeof SharedArrayBuffer !== 'undefined' && globalThis.crossOriginIsolated === true

/** Fall back to the single-threaded build when the page isn't cross-origin isolated. */
export function resolveFlavor(flavor: EngineFlavor): EngineFlavor {
  if (ENGINE_INFO[flavor].threads && !canUseThreads()) return flavor === 'full' ? 'full-single' : 'lite-single'
  return flavor
}

/** The small engines, which background reviews run on whatever the setting. */
export const isLite = (flavor: EngineFlavor) => flavor === 'lite' || flavor === 'lite-single'

function workerUrl(flavor: EngineFlavor) {
  switch (flavor) {
    case 'lite':
      return '/engines/stockfish-19-lite.js'
    case 'lite-single':
      return '/engines/stockfish-19-lite-single.js'
    case 'full':
      return '/engines/stockfish-19.js#' + encodeURIComponent(FULL_WASM_URL)
    case 'full-single':
      return '/engines/stockfish-19-single.js#' + encodeURIComponent(FULL_WASM_URL.replace('19.wasm', '19-single.wasm'))
  }
}

export interface SearchOptions {
  fen: string
  depth?: number
  movetime?: number
  infinite?: boolean
  multiPv?: number
  onInfo?: (lines: EngineLine[]) => void
  /** A pool drops a queued search once this aborts. */
  signal?: AbortSignal
}

interface Job extends SearchOptions {
  resolve: (lines: EngineLine[]) => void
  reject: (err: Error) => void
  lines: EngineLine[]
  cancelled: boolean
}

/**
 * One Stockfish worker speaking UCI. Searches are queued; `stop()` ends the
 * current search early and resolves it with whatever lines it has so far.
 */
export class Engine {
  readonly flavor: EngineFlavor
  private worker: Worker
  private ready: Promise<void>
  private current: Job | null = null
  private queue: Job[] = []
  private options = { threads: 1, hash: 32, multiPv: 1 }
  private dead = false
  private repeatable: boolean

  /**
   * `repeatable` empties the engine's hash before every search. Left in, what earlier searches
   * put there nudges the scores, so the same position scores differently from one time to the
   * next. With it (and one thread), a search to a given depth always gives the same answer.
   */
  constructor(flavor: EngineFlavor, opts: { threads?: number; hash?: number; repeatable?: boolean } = {}) {
    this.flavor = resolveFlavor(flavor)
    this.repeatable = opts.repeatable ?? false
    this.worker = new Worker(workerUrl(this.flavor))
    this.worker.onmessage = (e) => this.onLine(String(e.data))
    let readyResolve!: () => void
    let readyReject!: (e: Error) => void
    this.ready = new Promise((res, rej) => {
      readyResolve = res
      readyReject = rej
    })
    this.readyHandlers = { resolve: readyResolve }
    this.worker.onerror = (e) => {
      this.dead = true
      const err = new Error(`Engine failed to load: ${e.message || 'unknown error'}`)
      readyReject(err)
      this.current?.reject(err)
      this.queue.forEach((j) => j.reject(err))
      this.queue = []
    }
    this.send('uci')
    if (ENGINE_INFO[this.flavor].threads && opts.threads) {
      this.options.threads = opts.threads
      this.send(`setoption name Threads value ${opts.threads}`)
    }
    if (opts.hash) {
      this.options.hash = opts.hash
      this.send(`setoption name Hash value ${opts.hash}`)
    }
    this.send('isready')
  }

  private readyHandlers: { resolve: () => void }

  private send(cmd: string) {
    this.worker.postMessage(cmd)
  }

  private onLine(line: string) {
    if (line === 'readyok') {
      this.readyHandlers.resolve()
      return
    }
    const job = this.current
    if (!job) return
    const info = parseInfo(line)
    if (info) {
      // A new depth for multipv 1 restarts the set of lines.
      const lines = job.lines.filter((l) => l.multipv !== info.multipv)
      lines.push(info)
      lines.sort((a, b) => a.multipv - b.multipv)
      job.lines = lines
      if (!job.cancelled) job.onInfo?.(lines)
      return
    }
    if (line.startsWith('bestmove')) {
      this.current = null
      job.resolve(job.lines)
      this.next()
    }
  }

  private async next() {
    if (this.current || this.dead) return
    const job = this.queue.shift()
    if (!job) return
    this.current = job
    await this.ready
    if (this.repeatable) this.send('ucinewgame')
    const multiPv = job.multiPv ?? 1
    if (multiPv !== this.options.multiPv) {
      this.options.multiPv = multiPv
      this.send(`setoption name MultiPV value ${multiPv}`)
    }
    this.send(`position fen ${job.fen}`)
    if (job.infinite) this.send('go infinite')
    else if (job.movetime) this.send(`go movetime ${job.movetime}`)
    else this.send(`go depth ${job.depth ?? 16}`)
  }

  search(opts: SearchOptions): Promise<EngineLine[]> {
    return new Promise((resolve, reject) => {
      this.queue.push({ ...opts, resolve, reject, lines: [], cancelled: false })
      this.next()
    })
  }

  /** Stop the running search and drop queued ones. */
  stop() {
    for (const j of this.queue) j.resolve([])
    this.queue = []
    if (this.current) {
      this.current.cancelled = true
      this.send('stop')
    }
  }

  async waitReady() {
    await this.ready
  }

  terminate() {
    this.dead = true
    this.stop()
    this.worker.terminate()
  }
}
