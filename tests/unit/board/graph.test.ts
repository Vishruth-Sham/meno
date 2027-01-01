import { describe, expect, it } from 'vitest'
import type { LiveOp } from '../../../shared/board/ops.ts'
import { expandGraph } from '../../../src/board/graph.ts'
import { M } from './helpers.ts'

type G = Extract<LiveOp, { op: 'graph' }>
const graph = (g: Partial<G>): G => ({ op: 'graph', nodes: [], ...g }) as G

describe('graph layout', () => {
  it('lays a chain out top to bottom with every arrow after both its ends', () => {
    const { ops, size } = expandGraph(graph({ nodes: [{ id: 'a', text: 'Boil water' }, { id: 'b', text: 'Steep' }, { id: 'c', text: 'Pour' }], edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }] }), M)
    const boxes = ops.filter((o) => o.op === 'box') as Extract<LiveOp, { op: 'box' }>[]
    expect(boxes.map((b) => b.id)).toEqual(['a', 'b', 'c'])
    expect(boxes[0]!.y).toBeLessThan(boxes[1]!.y)
    expect(boxes.every((b) => b.x >= 0 && b.y >= 0 && b.x + b.w <= size.w + 1 && b.y + b.h <= size.h + 1)).toBe(true)
    const seen = new Set<string>()
    for (const o of ops) {
      if (o.op === 'box') seen.add(o.id!)
      if (o.op === 'arrow') expect(seen.has(o.from as string) && seen.has(o.to as string)).toBe(true)
    }
  })
  it('goes left to right when asked, and drops edges to unknown nodes', () => {
    const { ops } = expandGraph(graph({ dir: 'right', nodes: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }], edges: [{ from: 'a', to: 'b' }, { from: 'a', to: 'zz' }] }), M)
    const [a, b] = ops.filter((o) => o.op === 'box') as Extract<LiveOp, { op: 'box' }>[]
    expect(a!.x).toBeLessThan(b!.x)
    expect(ops.filter((o) => o.op === 'arrow')).toHaveLength(1)
  })
  it('routes an edge that skips a rank around the box in between', () => {
    const { ops } = expandGraph(graph({ nodes: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }, { id: 'c', text: 'C' }], edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'a', to: 'c' }] }), M)
    const skip = ops.find((o) => o.op === 'arrow' && o.from === 'a' && o.to === 'c') as Extract<LiveOp, { op: 'arrow' }>
    expect(skip.via?.length).toBeGreaterThan(0)
  })
  it('children of a tree stand in the order they were named', () => {
    const { ops } = expandGraph(graph({ nodes: ['r', 'left', 'right', 'll', 'lr', 'rl'].map((id) => ({ id, text: id })), edges: [['r', 'left'], ['r', 'right'], ['left', 'll'], ['left', 'lr'], ['right', 'rl']].map(([from, to]) => ({ from: from!, to: to! })) }), M)
    const x = Object.fromEntries(ops.flatMap((o) => (o.op === 'box' ? [[o.id!, o.x]] : [])))
    expect(x.left).toBeLessThan(x.right!)
    expect(x.ll).toBeLessThan(x.lr!)
    expect(x.lr).toBeLessThan(x.rl!)
  })
})
