import { describe, expect, it } from 'vitest'
import { PROFILES, permits, type Known, type Profile } from '../../../shared/board/ask.ts'
import { LiveOpSchema, OpParser, type LiveOp } from '../../../shared/board/ops.ts'

const op = (o: object) => LiveOpSchema.parse(o)
const known = (more: Partial<Known> = {}): Known => ({ marks: 0, mine: (id) => (id === 'mine' ? true : id === 'theirs' ? false : null), pointed: new Set(), ...more })
const ADD: Record<string, LiveOp> = {
  box: op({ op: 'box', x: 0, y: 0, w: 10, h: 10 }), text: op({ op: 'text', x: 0, y: 0, text: 'a' }), arrow: op({ op: 'arrow', from: [0, 0], to: [1, 1] }),
  path: op({ op: 'path', points: [0, 0, 1, 1] }), svg: op({ op: 'svg', d: 'M0 0L1 1' }), circle: op({ op: 'circle', ids: ['theirs'] }), number: op({ op: 'number', id: 'theirs', n: 1 }),
  table: op({ op: 'table', x: 0, y: 0, cols: ['a'], rows: [['b']] }), plot: op({ op: 'plot', x: 0, y: 0, w: 10, h: 10, fn: 'x', xMin: 0, xMax: 1 }), graph: op({ op: 'graph', nodes: [{ id: 'n', text: 'N' }] }),
}
const PLACE = { frame: op({ op: 'frame', w: 10, h: 10 }), look: op({ op: 'look', x: 0, y: 0, w: 10, h: 10 }) }
const change = (id: string) => [op({ op: 'edit', id, text: 'z' }), op({ op: 'move', id, dx: 1, dy: 1 }), op({ op: 'delete', id })]

describe('what each kind of ask may do', () => {
  const adds: Record<Profile, string[]> = {
    answer: [], draw: Object.keys(ADD), holes: ['circle'], trace: ['number'], edit: ['box', 'text', 'arrow'],
  }
  for (const p of PROFILES) {
    it(`${p}: every operation, allowed or not`, () => {
      expect(permits(p, op({ op: 'say', text: 'x' }), known())).toBe(true)
      expect(Object.keys(ADD).filter((k) => permits(p, ADD[k]!, known())).sort()).toEqual([...adds[p]].sort())
      for (const o of Object.values(PLACE)) expect(permits(p, o, known())).toBe(p === 'draw')
      for (const o of change('theirs')) expect(permits(p, o, known())).toBe(p === 'edit')
      for (const o of change('mine')) expect(permits(p, o, known())).toBe(p === 'edit' || p === 'draw')
      for (const o of change('nothing')) expect(permits(p, o, known())).toBe(false)
    })
  }
  it('a hole gets one circle, and an edit keeps to what was pointed at', () => {
    expect(permits('holes', ADD.circle!, known({ marks: 1 }))).toBe(false)
    const pointed = new Set(['other'])
    for (const o of change('theirs')) expect(permits('edit', o, known({ pointed }))).toBe(false)
    for (const o of change('mine')) expect(permits('edit', o, known({ pointed }))).toBe(true)
  })
})

it('words are heard while their line is still coming, up to the last whole one', () => {
  const p = new OpParser(() => {})
  p.push('{"op":"say","text":"It is \\"so')
  expect(p.saying()).toBe('It is')
  p.push('rted\\" by')
  expect(p.saying()).toBe('It is "sorted"')
  p.push(' size"}\n')
  expect(p.saying()).toBeNull()
})
