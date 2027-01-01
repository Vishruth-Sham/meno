import { beforeAll, describe, expect, it } from 'vitest'
import { env } from '../../../src/board/actions.ts'
import { draftsOf, drewWords } from '../../../src/board/marks.ts'
import { markedBy } from '../../../src/board/scene.ts'
import { M, boardOf, box, circle, ink, line, text } from './helpers.ts'

beforeAll(() => { env.measurer = M })
const board = () => boardOf([box('a', 0, 0, 150, 60, { groupId: 'g' }), text('t', 30, 15, 'Scaler', { groupId: 'g' }), box('b', 300, 0, 150, 60), text('w', 0, 200, 'some words here'), ink('s', line(300, 200, 400, 210))])

describe('what the asking marker is about', () => {
  it('is what a loop goes around', () => expect(markedBy(board(), circle(75, 30, 110, 60))).toEqual(['a', 't']))
  it('is what a line runs under, or crosses', () => {
    expect(markedBy(board(), line(0, 238, 130, 240))).toEqual(['w'])
    expect(markedBy(board(), line(0, 214, 130, 214))).toEqual(['w'])
    expect(markedBy(board(), line(350, 190, 350, 220))).toEqual(['s'])
    expect(markedBy(board(), line(300, 72, 450, 74))).toEqual(['b'])
  })
  it('is the box around a dot, and nothing where there is nothing', () => {
    expect(markedBy(board(), [{ x: 420, y: 30 }, { x: 420, y: 30 }])).toEqual(['b'])
    expect(markedBy(board(), circle(700, 500, 50))).toEqual([])
  })
})
describe('passing marks', () => {
  it('follow what they are about, and are nothing once it is gone', () => {
    const [ring, one, two, gone] = draftsOf(board(), [{ op: 'circle', ids: ['b'] }, { op: 'number', id: 'a', n: 1 }, { op: 'number', id: 't', n: 2 }, { op: 'number', id: 'x', n: 3 }])
    expect(ring).toMatchObject([{ kind: 'ink' }])
    expect(one!.map((d) => d.kind)).toEqual(['ellipse', 'text'])
    // Two numbers over one box stand side by side.
    expect((two![0] as { box: { x: number } }).box.x).toBeGreaterThan((one![0] as { box: { x: number } }).box.x)
    expect(gone).toEqual([])
  })
  it('are counted in words', () => {
    expect(drewWords(board(), 'e1', [{ op: 'circle', ids: ['b'] }])).toBe('1 circle on the board')
    expect(drewWords(board(), 'e1', [])).toBeNull()
  })
})
