import Dexie, { type EntityTable } from 'dexie'
import type { PositionEval } from '../engine/types'
import { fixPuzzleCastling, fixReviewCastling } from '../analysis/fixCastling'
import { demoteStaleBrilliants, refreshAccuracy } from '../analysis/fixStaleReview'
import type { MoveReview, ReviewSummary } from '../analysis/types'
import { digestOf, type ReviewDigest } from '../stats/digest'

export type Platform = 'chesscom' | 'lichess' | 'pgn'
export type TimeClass = 'bullet' | 'blitz' | 'rapid' | 'classical' | 'daily' | 'unknown'

export interface Player {
  name: string
  rating?: number
}

export interface GameRecord {
  id: string // `${platform}:${platformId}`
  platform: Platform
  /** `${platform}:${username}` of the imported account this game belongs to, or '' for pasted PGNs. */
  owner: string
  url?: string
  white: Player
  black: Player
  result: '1-0' | '0-1' | '1/2-1/2' | '*'
  userColor?: 'white' | 'black'
  userResult?: 'win' | 'loss' | 'draw'
  termination?: string
  timeClass: TimeClass
  timeControl?: string
  rated?: boolean
  date: number // ms since epoch (game end, or start if unknown)
  eco?: string
  opening?: string
  pgn: string
  plies: number
  /** Accuracies reported by the platform, if it already analysed the game. */
  platformAccuracy?: { white?: number; black?: number }
}

export interface AnalysisRecord {
  gameId: string
  engine: string
  depth: number
  createdAt: number
  positions: PositionEval[]
  moves: MoveReview[]
  summary: ReviewSummary
  /** Which rules wrote the moves' notes (NOTES_VERSION). Older ones are rewritten when the review opens. */
  notes?: number
}

export interface EvalCacheRecord {
  key: string
  eval: PositionEval
}

/** One opening position, evaluated for the opening report. */
export interface OpeningEvalRecord {
  /** The moves that lead to it, in SAN: "e4 e5 Nf3". */
  line: string
  /** White's winning chances there, in percent. */
  win: number
  /** The engine's move there (UCI), and how deep it looked. */
  best?: string
  depth?: number
}

/** chess.com: what one sync leaves for the next, to tell which answers would only be repeats. See "Late games" in import/chesscom.ts. */
export interface LateLookups {
  /** When the newest game in the player's own list ended. */
  listNewest?: number
  /** When their stats, and the month's PGN, were last asked for. */
  statsAsked?: number
  pgnAsked?: number
  /** When a game ended that chess.com has told us of, but that is neither listed nor saved yet. */
  missing?: number
}

export interface SyncState {
  key: string // owner
  platform: Platform
  username: string
  /** chess.com: archive URLs already fully fetched. */
  doneArchives?: string[]
  /** chess.com: the player has finished a game that chess.com's game lists don't show yet. */
  behind?: boolean
  late?: LateLookups
  /** lichess: timestamp of the newest game imported. */
  lastTimestamp?: number
  lastSync: number
}

export interface PuzzleRecord {
  id: string
  source: 'mine' | 'opening'
  /** 'tactic' = a missed tactic from your games; 'drill' = an opening-phase inaccuracy. */
  kind?: 'tactic' | 'drill' | 'lichess'
  gameId?: string
  /** Position before the opponent's last move, so it can be animated in. */
  prevFen?: string
  lastMove?: string
  fen: string
  /** Solution in UCI, starting with the solver's first move. */
  solution: string[]
  /** Other acceptable first moves (nearly as good as the solution). */
  accept?: string[]
  /** What was played in the game instead, for context. */
  playedSan?: string
  rating?: number
  themes?: string[]
  opening?: string
  /** Spaced repetition: next review time, and when it was last attempted. */
  due: number
  lastAttempt?: number
  streak: number
  createdAt: number
}

export interface PuzzleAttempt {
  id?: number
  puzzleId: string
  at: number
  success: boolean
}

class ChessDb extends Dexie {
  games!: EntityTable<GameRecord, 'id'>
  analyses!: EntityTable<AnalysisRecord, 'gameId'>
  /** What stats need from each review. Rebuilt from `analyses` when missing (see library.ts). */
  digests!: EntityTable<ReviewDigest, 'gameId'>
  evalCache!: EntityTable<EvalCacheRecord, 'key'>
  openingEvals!: EntityTable<OpeningEvalRecord, 'line'>
  sync!: EntityTable<SyncState, 'key'>
  puzzles!: EntityTable<PuzzleRecord, 'id'>
  puzzleAttempts!: EntityTable<PuzzleAttempt, 'id'>

  constructor() {
    super('chess-analysis')
    this.version(1).stores({
      games: 'id, platform, owner, date, timeClass, [owner+date]',
      analyses: 'gameId, createdAt',
      evalCache: 'key',
      sync: 'key',
      puzzles: 'id, source, due, gameId',
      puzzleAttempts: '++id, puzzleId, at',
    })
    // v2: promotions are no longer "brilliant sacrifices"; fix saved reviews.
    this.version(2).stores({}).upgrade((tx) =>
      tx
        .table<AnalysisRecord, 'gameId'>('analyses')
        .toCollection()
        .modify((a) => {
          demoteStaleBrilliants(a)
        }),
    )
    // v3: game accuracy is fitted to chess.com's; recompute it from the saved evals.
    this.version(3).stores({}).upgrade((tx) =>
      tx
        .table<AnalysisRecord, 'gameId'>('analyses')
        .toCollection()
        .modify((a) => {
          refreshAccuracy(a)
        }),
    )
    // v4: positions evaluated for the opening report.
    this.version(4).stores({ openingEvals: 'line' })
    // v5: game accuracy was refitted to chess.com's; recompute it again.
    this.version(5).stores({}).upgrade((tx) =>
      tx
        .table<AnalysisRecord, 'gameId'>('analyses')
        .toCollection()
        .modify((a) => {
          refreshAccuracy(a)
        }),
    )
    // v6: game accuracy follows chess.com's own formula; recompute it once more.
    this.version(6).stores({}).upgrade((tx) =>
      tx
        .table<AnalysisRecord, 'gameId'>('analyses')
        .toCollection()
        .modify((a) => {
          refreshAccuracy(a)
        }),
    )
    // v7: digests of reviews, so stats don't have to read whole ones.
    this.version(7).stores({ digests: 'gameId, v' })
    // v8: castling from lichess's cloud evals was saved as e1h1, which no board here can play.
    this.version(8).stores({}).upgrade(async (tx) => {
      const repaired: string[] = []
      await tx
        .table<AnalysisRecord, 'gameId'>('analyses')
        .toCollection()
        .modify((a) => {
          if (!fixReviewCastling(a)) return false // nothing to write back
          repaired.push(a.gameId)
        })
      // Rebuilt from the repaired reviews when stats next need them.
      await tx.table('digests').bulkDelete(repaired)
      await tx.table<PuzzleRecord, 'id'>('puzzles').toCollection().modify((p) => (fixPuzzleCastling(p) ? undefined : false))
    })
    // v9: engine scores now come out the same every time. Drop the ones saved before, some of
    // them from searches stopped partway, so reviews don't mix the two. Saved reviews keep theirs.
    this.version(9).stores({}).upgrade((tx) => tx.table('evalCache').clear())
    // v10: endgames are scored by the engine alone. Drop the tablebase scores saved before, so a
    // new review doesn't mix the two. Saved reviews keep theirs.
    this.version(10).stores({}).upgrade((tx) =>
      tx
        .table<EvalCacheRecord, 'key'>('evalCache')
        .filter((r) => r.eval.source === 'tablebase')
        .delete(),
    )
    // v11: game accuracy is worked out from the last move back, as chess.com's is. Recompute it, in the digests too.
    this.version(11).stores({}).upgrade(async (tx) => {
      const fresh = new Map<string, ReviewSummary['accuracy']>()
      await tx
        .table<AnalysisRecord, 'gameId'>('analyses')
        .toCollection()
        .modify((a) => {
          refreshAccuracy(a)
          fresh.set(a.gameId, a.summary.accuracy)
        })
      await tx
        .table<ReviewDigest, 'gameId'>('digests')
        .toCollection()
        .modify((d) => {
          d.accuracy = fresh.get(d.gameId) ?? d.accuracy
        })
    })
    // v12: reviews also keep the accuracy that game ratings go by.
    this.version(12).stores({}).upgrade((tx) => tx.table<AnalysisRecord, 'gameId'>('analyses').toCollection().modify(refreshAccuracy))
    // v13: openings are scored by the engine alone too. Drop the scores lichess gave, so a new
    // review doesn't mix the two. Saved reviews keep theirs.
    this.version(13).stores({}).upgrade((tx) =>
      tx
        .table<EvalCacheRecord, 'key'>('evalCache')
        .filter((r) => r.eval.source === 'cloud')
        .delete(),
    )
  }
}

export const db = new ChessDb()

/** Save reviews, each with its digest for the stats. */
export async function saveReviews(reviews: AnalysisRecord[]) {
  await db.transaction('rw', [db.analyses, db.digests], async () => {
    await db.analyses.bulkPut(reviews)
    await db.digests.bulkPut(reviews.map(digestOf))
  })
}

/** Export everything except the eval caches and digests (they can be rebuilt). */
export async function exportData(): Promise<Blob> {
  const data = {
    version: 1,
    exportedAt: Date.now(),
    games: await db.games.toArray(),
    analyses: await db.analyses.toArray(),
    sync: await db.sync.toArray(),
    puzzles: await db.puzzles.toArray(),
    puzzleAttempts: await db.puzzleAttempts.toArray(),
  }
  return new Blob([JSON.stringify(data)], { type: 'application/json' })
}

export async function importData(file: File) {
  const data = JSON.parse(await file.text())
  if (data.version !== 1) throw new Error('Unrecognised backup file')
  await db.transaction('rw', [db.games, db.analyses, db.digests, db.sync, db.puzzles, db.puzzleAttempts], async () => {
    await db.games.bulkPut(data.games ?? [])
    const analyses: AnalysisRecord[] = data.analyses ?? []
    for (const a of analyses) {
      demoteStaleBrilliants(a) // backups made before v2
      refreshAccuracy(a) // and before v12
      fixReviewCastling(a) // and before v8
    }
    await saveReviews(analyses)
    await db.sync.bulkPut(data.sync ?? [])
    const puzzles: PuzzleRecord[] = data.puzzles ?? []
    puzzles.forEach(fixPuzzleCastling)
    await db.puzzles.bulkPut(puzzles)
    await db.puzzleAttempts.bulkPut(data.puzzleAttempts ?? [])
  })
}

export async function clearAll() {
  await Promise.all(db.tables.map((t) => t.clear()))
}

/**
 * Delete everything stored for one owner (an account of yours or a friend):
 * their games, the reviews of those games, puzzles made from them with their
 * attempts, and the sync state, so a later import starts fresh.
 */
export async function deleteOwnerData(owner: string) {
  await db.transaction('rw', [db.games, db.analyses, db.digests, db.sync, db.puzzles, db.puzzleAttempts], async () => {
    const ids = await db.games.where('owner').equals(owner).primaryKeys()
    const puzzleIds = ids.length ? await db.puzzles.where('gameId').anyOf(ids).primaryKeys() : []
    if (puzzleIds.length) await db.puzzleAttempts.where('puzzleId').anyOf(puzzleIds).delete()
    await db.puzzles.bulkDelete(puzzleIds)
    await db.analyses.bulkDelete(ids)
    await db.digests.bulkDelete(ids)
    await db.games.bulkDelete(ids)
    await db.sync.delete(owner)
  })
}
