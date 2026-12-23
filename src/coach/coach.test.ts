import { describe, expect, it } from 'vitest'
import { boardToolOf, parseStreamLine } from './protocol'
import { parseLine, toShapes } from './board'
import { gamePrompt } from './prompt'
import { filterGames, gameSummary } from './games'
import { parseGame } from '../analysis/reviewGame'
import type { MoveReview, ReviewSummary } from '../analysis/types'
import type { GameRecord } from '../db/db'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

describe('parseStreamLine', () => {
  it('reads the session, text deltas, tool starts and the result', () => {
    expect(parseStreamLine(JSON.stringify({ type: 'system', subtype: 'init', session_id: 's1', tools: [] }))).toEqual([{ kind: 'session', sessionId: 's1' }])
    expect(
      parseStreamLine(JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Nf3 ' } } })),
    ).toEqual([{ kind: 'text', text: 'Nf3 ' }])
    expect(
      parseStreamLine(
        JSON.stringify({ type: 'stream_event', event: { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', name: 'mcp__board__draw', input: {} } } }),
      ),
    ).toEqual([{ kind: 'tool', name: 'mcp__board__draw' }])
    expect(parseStreamLine(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'hi', session_id: 's2' }))).toEqual([
      { kind: 'result', ok: true, sessionId: 's2', error: undefined },
    ])
  })
  it('reports errors and ignores everything else', () => {
    const [r] = parseStreamLine(JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: 'Invalid API key' }))
    expect(r).toMatchObject({ kind: 'result', ok: false, error: 'Invalid API key' })
    expect(parseStreamLine(JSON.stringify({ type: 'system', subtype: 'hook_started' }))).toEqual([])
    expect(parseStreamLine(JSON.stringify({ type: 'rate_limit_event' }))).toEqual([])
    expect(parseStreamLine('not json')).toEqual([])
  })
})

describe('boardToolOf', () => {
  it('maps MCP names to board tools', () => {
    expect(boardToolOf('mcp__board__play_line')).toBe('play_line')
    expect(boardToolOf('draw')).toBe('draw')
    expect(boardToolOf('mcp__board__rm_rf')).toBeNull()
    expect(boardToolOf('Bash')).toBeNull()
  })
})

describe('parseLine', () => {
  it('accepts SAN, UCI and move numbers', () => {
    expect(parseLine(START, ['1. e4', 'e7e5', 'Nf3', '2...Nc6'])).toEqual({ uci: ['e2e4', 'e7e5', 'g1f3', 'b8c6'], san: ['e4', 'e5', 'Nf3', 'Nc6'] })
  })
  it('stops at the first illegal move and says why', () => {
    const r = parseLine(START, ['e4', 'Ke7', 'Qh5', 'Qxf7'])
    expect(r.san).toEqual(['e4'])
    expect(r.error).toMatch(/"Ke7" is not legal after e4/)
  })
})

describe('toShapes', () => {
  it('turns arrows and circles into coach brushes, dropping bad squares', () => {
    const shapes = toShapes({
      arrows: [
        { from: 'f3', to: 'e5', color: 'red', label: '1' },
        { from: 'z9', to: 'e5' },
        { from: 'e4', to: 'e4' },
      ],
      circles: [{ square: 'e5', color: 'yellow' }, { square: 'd4' }],
    })
    expect(shapes).toEqual([
      { orig: 'f3', dest: 'e5', brush: 'coach-red', label: { text: '1' } },
      { orig: 'e5', brush: 'coach-yellow', label: undefined },
      { orig: 'd4', brush: 'coach-purple', label: undefined },
    ])
  })
})

describe('gamePrompt', () => {
  const pgn = '[White "alice"]\n[Black "bob"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0'
  const parsed = parseGame(pgn)
  const game = {
    id: 'pgn:1', platform: 'pgn', owner: '', pgn, plies: 7, result: '1-0', timeClass: 'blitz', date: Date.UTC(2026, 11, 1),
    white: { name: 'alice', rating: 1500 }, black: { name: 'bob', rating: 1480 }, userColor: 'black', opening: 'Napoleon Attack',
  } as GameRecord
  const blunder: MoveReview = {
    ply: 6, san: 'Nf6', uci: 'g8f6', color: 'b', fenBefore: parsed.fens[5], fenAfter: parsed.fens[6], cls: 'blunder',
    epBefore: 0.5, epAfter: 0, accuracy: 0, bestUci: 'g7g6', bestSan: 'g6', bestPv: ['g7g6', 'h5f3'], coach: 'Nf6 allows mate in 1. Best was g6.',
  }
  const reviews = parsed.moves.map((m, i) => (i === 5 ? blunder : ({ ...blunder, ply: i + 1, san: m.san, uci: m.lan, color: m.color, cls: 'best', coach: '' }) as MoveReview))
  const positions = parsed.fens.map((_, i) => ({ depth: 18, source: 'engine' as const, lines: [{ move: '', pv: [], ...(i === 6 ? { mate: 1 } : { cp: 30 }) }] }))
  const summary: ReviewSummary = {
    accuracy: { white: 98.2, black: 41.5 },
    counts: { white: {}, black: { blunder: 1 } }, keyMoments: [6],
  }
  const base = { game, parsed, reviews, summary, positions, ply: 6, fen: parsed.fens[6], variation: null }

  it('has the game, the review, the key moment, the position and the PGN', () => {
    const t = gamePrompt(base)
    expect(t).toContain('alice (1500) (White) vs bob (1480) (Black)')
    expect(t).toContain('I played Black.')
    expect(t).toContain('Black: accuracy 41.5%, played this game like ~350; 1 blunder.')
    expect(t).toContain('- 3... Nf6?? (Blunder, Black). Best was g6 (line: g6 Qf3). Eval +0.3 → M1.')
    expect(t).toContain(`after 3... Nf6. FEN: ${parsed.fens[6]}`)
    expect(t).toContain('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#')
    // No date in the PGN: don't present the import time as the game's date. No "?" tags.
    expect(t).toContain('Result 1-0. Blitz. Opening: Napoleon Attack.')
    expect(t).not.toContain('"?"')
  })

  it('asks for a review when there is none, and describes side lines', () => {
    const t = gamePrompt({ ...base, reviews: undefined, summary: undefined, ply: 2, fen: 'x', variation: { basePly: 2, sans: ['Nf3', 'Nc6'], idx: 1 } })
    expect(t).toContain('has not been reviewed yet')
    expect(t).not.toContain('Key moments')
    expect(t).toContain("side line after 1... e5: Nf3. FEN: x")
  })
})

describe('filterGames', () => {
  const g = (id: string, date: number, extra: Partial<GameRecord>) =>
    ({ id, date, owner: 'chesscom:me', platform: 'chesscom', pgn: '', plies: 40, result: '1-0', timeClass: 'blitz', white: { name: 'me' }, black: { name: 'Magnus' }, userColor: 'white', userResult: 'win', ...extra }) as GameRecord
  const games = [
    g('a', 1, { opening: 'Sicilian Defense' }),
    g('b', 3, { userResult: 'loss', result: '0-1', black: { name: 'hikaru', rating: 2800 } }),
    g('c', 2, { timeClass: 'rapid', userColor: 'black', white: { name: 'Magnus' }, black: { name: 'me' }, userResult: 'loss' }),
    g('d', 4, { owner: 'friend:chesscom:pal', userColor: undefined, userResult: undefined, white: { name: 'pal' }, black: { name: 'Magnus' } }),
  ]
  const ids = (f: Parameters<typeof filterGames>[2], reviewed = new Set<string>()) => filterGames(games, reviewed, f).map((x) => x.id)

  it('sorts newest first and filters', () => {
    expect(ids({})).toEqual(['d', 'b', 'c', 'a'])
    expect(ids({ result: 'loss' })).toEqual(['b', 'c'])
    expect(ids({ timeClass: 'rapid' })).toEqual(['c'])
    expect(ids({ opening: 'sicil' })).toEqual(['a'])
    expect(ids({ reviewed: true }, new Set(['a', 'c']))).toEqual(['c', 'a'])
    expect(ids({ reviewed: false }, new Set(['a', 'c']))).toEqual(['d', 'b'])
    expect(ids({ limit: 2 })).toEqual(['d', 'b'])
  })
  it('matches the opponent, not the user', () => {
    expect(ids({ opponent: 'magnus' })).toEqual(['d', 'c', 'a'])
    expect(ids({ opponent: 'me' })).toEqual([])
    expect(ids({ opponent: 'pal' })).toEqual(['d'])
  })
  it('summarises a game for the agent', () => {
    expect(gameSummary(games[1], 81.234)).toMatchObject({ id: 'b', black: 'hikaru (2800)', you: 'white', outcome: 'loss', yourAccuracy: 81.2, reviewed: true, moves: 20 })
    expect(gameSummary(games[3], undefined)).toMatchObject({ reviewed: false, yourAccuracy: null, friendGame: true })
  })
})
