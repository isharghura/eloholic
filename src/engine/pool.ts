import { Engine, resolveFlavor, type SearchOptions } from './engine'
import type { EngineLine } from './types'

/** Anything that can run a search: one engine, or a pool of them. */
export interface Searcher {
  readonly flavor: string
  search(opts: SearchOptions): Promise<EngineLine[]>
}

interface PoolMember {
  search(opts: SearchOptions): Promise<EngineLine[]>
  stop(): void
  terminate(): void
}

interface Job {
  opts: SearchOptions
  resolve: (lines: EngineLine[]) => void
  reject: (e: Error) => void
}

/**
 * Several single-threaded engines searching different positions at once. For the
 * many short searches of a batch review this is much faster than one multi-threaded
 * engine, which spends a large share of a shallow search starting its threads.
 *
 * The engines are `repeatable`: which one gets a position, and after which others, depends on
 * timing, and must not change the score. Without that, reviewing a game twice changed 17% of
 * its labels (16 club games at depth 16, 2026-12-24). Clearing the hash isn't slower either.
 */
export class EnginePool implements Searcher {
  readonly flavor: string
  readonly size: number
  private members: PoolMember[] = []
  private idle: PoolMember[] = []
  private urgent: Job[] = []
  private queue: Job[] = []
  private factory: () => PoolMember

  constructor(size: number, opts: { flavor?: string; factory?: () => PoolMember } = {}) {
    this.size = Math.max(1, size)
    this.flavor = opts.flavor ?? 'lite-single'
    this.factory = opts.factory ?? (() => new Engine('lite-single', { hash: 16, repeatable: true }))
  }

  /** Queue a search; `urgent` searches go ahead of everything already waiting. */
  search(opts: SearchOptions, urgent = false): Promise<EngineLine[]> {
    return new Promise((resolve, reject) => {
      ;(urgent ? this.urgent : this.queue).push({ opts, resolve, reject })
      this.pump()
    })
  }

  /** A view of the pool whose searches are all urgent. */
  urgentView(): Searcher {
    return { flavor: this.flavor, search: (o) => this.search(o, true) }
  }

  get pending() {
    return this.urgent.length + this.queue.length
  }

  private pump() {
    while (this.urgent.length + this.queue.length > 0) {
      let member = this.idle.pop()
      if (!member && this.members.length < this.size) {
        member = this.factory()
        this.members.push(member)
      }
      if (!member) return
      const job = (this.urgent.shift() ?? this.queue.shift())!
      if (job.opts.signal?.aborted) {
        // Its review was cancelled while it waited: don't spend an engine on it.
        this.idle.push(member)
        job.reject(new DOMException('Search cancelled', 'AbortError'))
        continue
      }
      const m = member
      m.search(job.opts)
        .then(job.resolve, job.reject)
        .finally(() => {
          this.idle.push(m)
          this.pump()
        })
    }
  }

  /** Drop waiting searches (they resolve empty) and stop the running ones early. */
  stop() {
    for (const j of [...this.urgent, ...this.queue]) j.resolve([])
    this.urgent = []
    this.queue = []
    for (const m of this.members) m.stop()
  }

  terminate() {
    this.stop()
    for (const m of this.members) m.terminate()
    this.members = []
    this.idle = []
  }
}

let shared: EnginePool | null = null

/** The shared pool for background reviews and puzzle generation. */
export function getPool(): EnginePool {
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2
  shared ??= new EnginePool(Math.min(6, Math.max(1, cores - 1)))
  return shared
}

let full: EnginePool | null = null

/**
 * A pool of full-NNUE engines, one thread each, for reviewing a game with the full
 * engine. Built from the same file as the threaded engine, so nothing more is
 * downloaded. Each copy holds its own ~350 MB, so the pool is sized by the
 * device's memory (4 engines review about as fast as 6), and `releaseFullPool`
 * frees it once the review is done.
 */
export function getFullPool(): EnginePool {
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2
  // Chrome reports memory in GB, capped at 8; other browsers don't report it.
  const memory = typeof navigator !== 'undefined' ? (navigator as { deviceMemory?: number }).deviceMemory : undefined
  const size = Math.min(memory !== undefined && memory >= 8 ? 4 : 2, Math.max(1, cores - 1))
  const flavor = resolveFlavor('full')
  full ??= new EnginePool(size, { flavor, factory: () => new Engine('full', { threads: 1, hash: 16, repeatable: true }) })
  return full
}

/** Shut the full-engine pool's workers down and give their memory back. */
export function releaseFullPool() {
  full?.terminate()
  full = null
}
