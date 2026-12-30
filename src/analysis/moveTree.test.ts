import { describe, expect, it } from 'vitest'
import { START_FEN } from '../lib/chess'
import { addLine, addMove, deleteMove, keepMove, lineThrough, mendTree, newTree, onMainLine, parseTree, promote, ROOT, serializeTree, type MoveTree } from './moveTree'
import type { MoveClass, MoveReview } from './types'

const sans = (t: ReturnType<typeof newTree>, ids: string[]) => ids.map((id) => t.nodes.get(id)!.san)

describe('move tree', () => {
  // 1. e4 e5 (1... c5 2. Nf3 (2. Nc3) d6) 2. Nf3
  const build = () => {
    let t = addLine(newTree(START_FEN), ROOT, ['e2e4', 'e7e5', 'g1f3']).tree
    t = addLine(t, 'e2e4', ['c7c5', 'g1f3', 'd7d6']).tree
    t = addMove(t, 'e2e4 c7c5', 'b1c3')!.tree
    return t
  }

  it('adds moves as branches, reusing existing ones and refusing illegal ones', () => {
    const t = build()
    expect(t.nodes.get('e2e4')!.children).toEqual(['e2e4 e7e5', 'e2e4 c7c5'])
    expect(addMove(t, 'e2e4', 'c7c5')).toEqual({ tree: t, id: 'e2e4 c7c5' })
    expect(addMove(t, 'e2e4', 'e2e4')).toBeNull()
    expect(t.nodes.get('e2e4 c7c5 b1c3')!.ply).toBe(3)
  })

  it('follows lines and knows the main line', () => {
    const t = build()
    expect(sans(t, lineThrough(t, 'e2e4'))).toEqual(['e4', 'e5', 'Nf3'])
    expect(sans(t, lineThrough(t, 'e2e4 c7c5'))).toEqual(['e4', 'c5', 'Nf3', 'd6'])
    expect(sans(t, lineThrough(t, 'e2e4 c7c5 b1c3'))).toEqual(['e4', 'c5', 'Nc3'])
    expect(onMainLine(t, 'e2e4 e7e5 g1f3')).toBe(true)
    expect(onMainLine(t, 'e2e4 c7c5 g1f3')).toBe(false)
  })

  it('promotes a branch to the main line and deletes moves with what follows', () => {
    const t = promote(build(), 'e2e4 c7c5 b1c3')
    expect(sans(t, lineThrough(t, ROOT))).toEqual(['e4', 'c5', 'Nc3'])
    expect(t.nodes.get('e2e4 c7c5')!.children).toEqual(['e2e4 c7c5 b1c3', 'e2e4 c7c5 g1f3'])
    const d = deleteMove(t, 'e2e4 c7c5')
    expect([...d.nodes.keys()].filter((k) => k.includes('c7c5'))).toEqual([])
    expect(sans(d, lineThrough(d, ROOT))).toEqual(['e4', 'e5', 'Nf3'])
  })

  it('writes the tree for the URL and reads it back', () => {
    const t = build()
    const text = serializeTree(t)
    expect(text).toBe('e2e4,e7e5,(c7c5,g1f3,(b1c3),d7d6),g1f3')
    const back = parseTree(START_FEN, text)
    expect(serializeTree(back)).toBe(text)
    expect([...back.nodes.keys()].sort()).toEqual([...t.nodes.keys()].sort())
    // Plain lists of moves (the old links) still read as one line.
    expect(sans(back, lineThrough(parseTree(START_FEN, 'e2e4,e7e5'), ROOT))).toEqual(['e4', 'e5'])
    // An illegal move drops the rest of its branch only.
    const bad = parseTree(START_FEN, 'e2e4,e7e5,(e7e4,c7c5,(d7d5)),g1f3')
    expect(serializeTree(bad)).toBe('e2e4,e7e5,g1f3')
  })
})

describe('mending picked engine lines', () => {
  const PICKED = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6']
  /** A line picked from the start position, with its first move on the board. */
  const pick = () => keepMove(addLine(newTree(START_FEN), ROOT, PICKED, PICKED.length).tree, 'e2e4')
  /** Reviews by the last move of each id: its label, and the line its search preferred. */
  const rate = (t: MoveTree, bad: Record<string, [MoveClass, string[]]>) =>
    new Map([...t.nodes.values()].filter((n) => n.id !== ROOT).map((n) => {
      const [cls, bestPv] = bad[n.id] ?? ['best', [n.uci]]
      return [n.id, { uci: n.uci, cls, bestPv, bestUci: bestPv[0] } as MoveReview]
    }))
  const main = (t: MoveTree) => lineThrough(t, ROOT).at(-1)
  const AT = 'e2e4 e7e5 g1f3'
  const WEAK = { [AT]: ['inaccuracy', ['f1c4', 'g8f6', 'd2d3', 'c7c6', 'g1f3', 'd7d5']] as [MoveClass, string[]] }

  it('swaps a weak move and what follows for the better line, no longer than the line was', () => {
    const t = pick()
    const mended = mendTree(t, rate(t, WEAK))
    expect(serializeTree(mended)).toBe('e2e4,e7e5,f1c4,g8f6,d2d3,c7c6')
    // The new moves are a guess as well, and can be swapped in turn.
    const again = mendTree(mended, rate(mended, { 'e2e4 e7e5 f1c4 g8f6 d2d3': ['mistake', ['b1c3', 'f8b4', 'g1f3']] }))
    expect(serializeTree(again)).toBe('e2e4,e7e5,f1c4,g8f6,b1c3,f8b4')
  })

  it('leaves the line alone while nothing in it is weak, or nothing better is known', () => {
    const t = pick()
    expect(mendTree(t, new Map())).toBe(t)
    expect(mendTree(t, rate(t, {}))).toBe(t)
    expect(mendTree(t, rate(t, { [AT]: ['good', ['f1c4']] }))).toBe(t)
    expect(mendTree(t, rate(t, { [AT]: ['mistake', ['g1f3', 'b8c6']] }))).toBe(t)
  })

  it('never swaps the first move, your own moves, or a move you have stepped onto', () => {
    const t = pick()
    expect(mendTree(t, rate(t, { e2e4: ['blunder', ['d2d4']] }))).toBe(t)
    const own = addLine(newTree(START_FEN), ROOT, PICKED).tree
    expect(mendTree(own, rate(own, WEAK))).toBe(own)
    const stepped = keepMove(t, `${AT} b8c6`)
    expect(mendTree(stepped, rate(stepped, WEAK))).toBe(stepped)
    // What's ahead of it can still go.
    const ahead = mendTree(stepped, rate(stepped, { ...WEAK, [`${AT} b8c6 f1b5`]: ['miss', ['f1c4', 'f8c5']] }))
    expect(serializeTree(ahead)).toBe('e2e4,e7e5,g1f3,b8c6,f1c4,f8c5')
  })

  it('keeps moves you branched from, and the order of the branches', () => {
    // Your own 2. Nc3 in place of the line's 2. Nf3, which you then went back past.
    const t = keepMove(addMove(pick(), 'e2e4 e7e5', 'b1c3')!.tree, 'e2e4 e7e5 b1c3')
    const mended = mendTree(t, rate(t, { ...WEAK, 'e2e4 e7e5': ['blunder', ['c7c5']], 'e2e4 e7e5 b1c3': ['mistake', ['f1c4']] }))
    expect(serializeTree(mended)).toBe('e2e4,e7e5,f1c4,(b1c3),g8f6,d2d3,c7c6')
    // The better move is a branch already: it takes over as it stands.
    const known = mendTree(t, rate(t, { [AT]: ['inaccuracy', ['b1c3', 'g8f6']] }))
    expect(serializeTree(known)).toBe('e2e4,e7e5,b1c3')
    expect(main(known)).toBe('e2e4 e7e5 b1c3')
  })
})
