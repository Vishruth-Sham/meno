import { describe, expect, test } from 'vitest'
import { around, listing, readDiagram, spoken } from '../../shared/diagram.ts'
import { paragraphs } from '../../shared/math.ts'
import { bare } from '../../server/search.ts'
import { faults, undrawn } from '../../server/lessons/show.ts'
import { intersects } from '../../src/board/geometry.ts'
import { labelsOf, layOut } from '../../src/board/diagram.ts'
import { fakeMeasurer as M } from '../../src/board/measure.ts'

const graph = (nodes: string[], edges: [number, number, string?][], more = {}) => JSON.stringify({ op: 'graph', nodes: nodes.map((text, i) => ({ id: `n${i}`, text })), edges: edges.map(([a, b, label]) => ({ from: `n${a}`, to: `n${b}`, ...(label && { label }) })), ...more })
const SPLIT = graph(['Rows', 'Training', 'Test'], [[0, 1, '80%'], [0, 2]])
const block = (t: string) => `\`\`\`diagram\n${t}\n\`\`\``
const boxes = (t: string, width?: number) => { const { board } = layOut(t, M, width); return board.order.flatMap((id) => { const i = board.items[id]!; return i.kind === 'rect' || i.kind === 'ellipse' ? [i.box] : [] }) }

describe('reading a diagram', () => {
  test('it is said in words, wherever a text goes that cannot show it', () => {
    expect(listing(SPLIT)).toBe('Diagram of Rows; Training; Test. Arrows: Rows to Training (80%); Rows to Test')
    expect(spoken(`Before.\n\n${block(SPLIT)}\n\nAfter.`)).toBe(`Before.\n\n[${listing(SPLIT)}]\n\nAfter.`)
    for (const t of [`QUESTION: ${block(SPLIT)}`, `<text>${block(SPLIT)}</text>`]) expect(spoken(t)).toContain('[Diagram of Rows')
    for (const t of [`QUESTION: ${block(SPLIT)}`, `<text>${block(SPLIT)}</text>`]) expect(spoken(t)).not.toContain('"op"')
    expect(bare(block(SPLIT))).not.toContain('"op"')
    expect(around(`A\n\n${block(SPLIT)}\n\nB`).map((x) => x.diagram)).toEqual([false, true, false])
    expect(paragraphs(`A\n\n${block(SPLIT)}\n\nB`)).toEqual(['A', block(SPLIT), 'B'])
  })
  test('one object over several lines, a line end in a word and a formula with one backslash are read', () => {
    expect(readDiagram(JSON.stringify(JSON.parse(SPLIT), null, 2)).bad).toEqual([])
    expect(readDiagram('[{"op":"box","x":0,"y":0,"w":90,"h":40,"text":"two\nwords"},]').ops).toMatchObject([{ text: 'two words' }])
    expect(readDiagram('{"op":"box","x":0,"y":0,"w":90,"h":40,"text":"$\\theta \\neq \\\\frac{1}{2}$"}').ops).toMatchObject([{ text: '$\\theta \\neq \\frac{1}{2}$' }])
  })
})

describe('what would be wrong with it', () => {
  test('a good one has no faults', () => { expect(undrawn(SPLIT)).toEqual([]); expect(faults(`Text.\n\n${block(SPLIT)}`)).toEqual([]) })
  test.each([
    ['not JSON', 'nothing here', 'empty'],
    ['a cut off object', SPLIT.slice(0, -5), 'not JSON'],
    ['another operation', '{"op":"plot","x":0,"y":0,"w":10,"h":10,"fn":"x","xMin":0,"xMax":1}', 'cannot be used'],
    ['an arrow to nothing', graph(['a', 'b', 'c'], [[0, 9]]), 'not in it: n9'],
    ['a box no board takes', JSON.stringify({ op: 'box', x: 0, y: 0, w: 2600, h: 50, text: 'A' }), 'too large'],
    ['too few things', graph(['a', 'b'], []), 'fewer than three'],
    ['a formula that cannot be drawn', graph(['$\\\\frac{1$', 'b', 'c'], [[0, 1]]), 'cannot be drawn'],
    ['things on top of each other', ['a', 'b', 'c'].map((id, i) => JSON.stringify({ op: 'box', id, x: i * 20, y: i * 10, w: 200, h: 90, text: id })).join('\n'), 'on top of each other'],
    ['too wide', graph(Array.from({ length: 12 }, (_, i) => `leaf number ${i}`), Array.from({ length: 11 }, (_, i) => [0, i + 1] as [number, number])), 'too wide'],
    ['too tall', graph(Array.from({ length: 12 }, (_, i) => `step ${i}`), Array.from({ length: 11 }, (_, i) => [i, i + 1] as [number, number])), 'too tall'],
  ])('%s', (_, t, why) => { expect(undrawn(t).join('\n')).toContain(why) })
})

describe('laying it out', () => {
  test('layers of a network stand in the order they were named, evenly', () => {
    const net = graph(['a', 'b', 'c', 'd', 'e', 'f', 'g'], [0, 1, 2].flatMap((a) => [3, 4, 5].map((b) => [a, b] as [number, number])).concat([[3, 6], [4, 6], [5, 6]]), { dir: 'right' })
    const b = boxes(net)
    expect(b[0]!.y).toBeLessThan(b[1]!.y)
    expect(b[1]!.y).toBeLessThan(b[2]!.y)
    expect(b[1]!.y - b[0]!.y).toBeCloseTo(b[2]!.y - b[1]!.y)
    expect(new Set(b.slice(0, 3).map((x) => x.x)).size).toBe(1)
  })
  test('steps in a row run down where there is no room for them', () => {
    const row = graph(['one', 'two', 'three', 'four', 'five'], [[0, 1], [1, 2], [2, 3], [3, 4]], { dir: 'right' })
    expect(new Set(boxes(row).map((b) => Math.round(b.y + b.h / 2))).size).toBe(1)
    expect(new Set(boxes(row, 300).map((b) => Math.round(b.x + b.w / 2))).size).toBe(1)
  })
  test('a loop is laid out too', () => { expect(boxes(graph(['a', 'b', 'c'], [[0, 1], [1, 2], [2, 0], [0, 2], [1, 0]]))).toHaveLength(3) })
})
test('the words on an arrow stand off every box and off each other', () => {
  const t = JSON.stringify({ op: 'graph', nodes: ['All rows', 'Training rows', 'Test rows', 'Fitted model', 'Predictions', 'Test score'].map((text, i) => ({ id: `n${i}`, text })), edges: [[0, 1, '80%'], [0, 2, '20%'], [1, 3, 'fit'], [3, 4, 'predict'], [2, 4, 'inputs'], [4, 5, 'compare'], [2, 5, 'true answers']].map(([a, b, label]) => ({ from: `n${a}`, to: `n${b}`, label })) })
  const { board } = layOut(t, M), words = labelsOf(board, M)
  expect(words).toHaveLength(7)
  for (const w of words) {
    for (const b of boxes(t)) expect(intersects(w.at, b)).toBe(false)
    for (const o of words) if (o !== w) expect(intersects(w.at, o.at)).toBe(false)
  }
})
