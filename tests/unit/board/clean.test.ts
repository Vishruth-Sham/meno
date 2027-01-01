import { describe, expect, it } from 'vitest'
import type { Board, Point } from '../../../shared/board/types.ts'
import { mergeBoards } from '../../../shared/board/merge.ts'
import { cleaned } from '../../../src/board/clean.ts'
import { withWords } from '../../../src/board/commands.ts'
import { applyEdit } from '../../../src/board/commands.ts'
import { M, Session, arrow, bound, box, circle, ink, line, rng, text } from './helpers.ts'

/** A box as a hand draws it. */
const rough = (x: number, y: number, w: number, h: number, seed: number): Point[] => {
  const r = rng(seed), j = () => (r() - 0.5) * 4
  return [...line(x, y, x + w, y, 14), ...line(x + w, y, x + w, y + h, 10), ...line(x + w, y + h, x, y + h, 14), ...line(x, y + h, x, y + 2, 10)].map((p) => ({ x: p.x + j(), y: p.y + j() }))
}
const meta = { actorId: 'human:local' as const, label: 'Clean' }
const after = (b: Board): Board => {
  const c = cleaned(b, b.order, M)
  if (!c) return b
  const one = c.first.length ? applyEdit(b, c.first, meta)!.board : b
  return c.then.length ? applyEdit(one, c.then, meta)!.board : one
}
const kinds = (b: Board) => b.order.map((id) => b.items[id]!.kind).sort()

describe('clean this', () => {
  it('rough boxes and a line with a head become boxes and an arrow that joins them', () => {
    const s = new Session()
    s.each([ink('a', rough(0, 0, 160, 80, 1)), ink('b', rough(300, 9, 160, 80, 2)), ink('l', line(170, 42, 288, 46)), ink('h', [{ x: 272, y: 34 }, { x: 288, y: 46 }, { x: 271, y: 56 }])])
    const b = after(s.board)
    expect(kinds(b)).toEqual(['arrow', 'rect', 'rect'])
    const a = Object.values(b.items).find((i) => i.kind === 'arrow')!
    expect(a.kind === 'arrow' && [a.from.type, a.to.type]).toEqual(['bound', 'bound'])
    const ys = Object.values(b.items).flatMap((i) => (i.kind === 'rect' ? [i.box.y + i.box.h / 2] : []))
    expect(Math.abs(ys[0]! - ys[1]!)).toBeLessThan(0.5)
  })
  it('keeps every word and every connection, and leaves handwriting as it is', () => {
    const s = new Session()
    s.each([box('p', 0, 0, 150, 70), box('q', 260, 7, 150, 70), text('t', 30, 20, 'Scaler'), arrow('pq', bound('p'), bound('q'), { label: 'fit' }), ink('w', circle(320, 40, 9, 12, 20)), ink('round', circle(600, 40, 60, 40))])
    const b = after(s.board)
    expect(Object.values(b.items).flatMap((i) => (i.kind === 'text' ? [i.source] : i.kind === 'arrow' ? [i.label] : []))).toEqual(expect.arrayContaining(['Scaler', 'fit']))
    expect(b.items.pq).toMatchObject({ from: { itemId: 'p' }, to: { itemId: 'q' } })
    expect(b.items.w!.kind).toBe('ink')
    expect(Object.values(b.items).filter((i) => i.kind === 'ellipse')).toHaveLength(1)
  })
  it('an arrow kept as its corners is still an arrow, and a straight line is left alone the second time', () => {
    const s = new Session()
    s.each([box('p', 0, 0, 150, 70), box('q', 300, 0, 150, 70), ink('l', [{ x: 160, y: 36 }, { x: 290, y: 34 }]), ink('h', [{ x: 276, y: 24 }, { x: 292, y: 35 }, { x: 278, y: 46 }]), ink('under', [{ x: 0, y: 300 }, { x: 200, y: 306 }])])
    const b = after(s.board)
    expect(kinds(b)).toEqual(['arrow', 'ink', 'rect', 'rect'])
    expect(cleaned(b, b.order, M)?.first ?? []).toEqual([])
  })
  it('letters by the end of a line are not a head, and stay', () => {
    const letters: Point[][][] = [
      [[{ x: 206, y: 90 }, { x: 220, y: 112 }], [{ x: 220, y: 90 }, { x: 206, y: 112 }]], // x
      [[{ x: 204, y: 80 }, { x: 204, y: 112 }, { x: 214, y: 112 }, { x: 218, y: 104 }, { x: 212, y: 97 }, { x: 204, y: 100 }]], // b
      [[{ x: 208, y: 88 }, { x: 208, y: 112 }], [{ x: 200, y: 96 }, { x: 216, y: 96 }]], // t
      [[{ x: 204, y: 90 }, { x: 212, y: 112 }, { x: 220, y: 90 }]], // v
    ]
    letters.forEach((strokes, n) => {
      const s = new Session()
      s.each([ink('l', [{ x: 20, y: 100 }, { x: 200, y: 101 }]), ...strokes.map((p, i) => ink(`s${i}`, p))])
      const b = after(s.board)
      strokes.forEach((_p, i) => expect(b.items[`s${i}`], `letter ${n}`).toBeDefined())
      expect(Object.values(b.items).some((i) => i.kind === 'arrow'), `letter ${n}`).toBe(false)
    })
  })
  it('a head in two strokes, or at the start, is still a head', () => {
    const s = new Session()
    s.each([ink('l', [{ x: 20, y: 100 }, { x: 200, y: 100 }]), ink('a', [{ x: 186, y: 90 }, { x: 201, y: 100 }]), ink('b', [{ x: 200, y: 101 }, { x: 187, y: 111 }]), ink('m', [{ x: 20, y: 300 }, { x: 200, y: 300 }]), ink('c', [{ x: 34, y: 290 }, { x: 19, y: 300 }, { x: 33, y: 311 }])])
    expect(kinds(after(s.board))).toEqual(['arrow', 'arrow'])
  })
  it('boxes that are only roughly in rows are put in rows, and none is lost', () => {
    const s = new Session()
    s.each([box('a', 0, 20, 100, 60), box('b', 155, 63, 136, 88), box('c', 340, 0, 60, 110), box('d', 30, 220, 80, 70), box('e', 310, 240, 150, 50)])
    const b = after(s.board), y = (id: string) => { const i = b.items[id]!; return i.kind === 'rect' ? i.box.y + i.box.h / 2 : NaN }, bottom = (id: string) => { const i = b.items[id]!; return i.kind === 'rect' ? i.box.y + i.box.h : NaN }
    const level = (...ids: string[]) => [y, bottom, (id: string) => 2 * y(id) - bottom(id)].some((f) => ids.every((id) => Math.abs(f(id) - f(ids[0]!)) < 1))
    expect(level('a', 'b', 'c')).toBe(true)
    expect(level('d', 'e')).toBe(true)
    expect(b.order).toHaveLength(5)
  })
  it('does nothing to a board that is already straight', () => {
    const s = new Session()
    s.each([box('p', 0, 0, 150, 70), box('q', 260, 0, 150, 70)])
    expect(after(after(s.board)).items).toEqual(after(s.board).items)
  })
})

describe('the words of a box', () => {
  const label = (id: string, x: number, y: number) => text(id, x - 40, y - 12, 'Model', { width: 80, align: 'center' })
  it('go with that box, and not with what is around or across it', () => {
    const s = new Session()
    s.each([box('frame', -100, -100, 500, 300), box('b', 0, 0, 160, 80), label('l', 80, 40), ink('stroke', line(-20, 20, 200, 60))])
    expect(withWords(s.board, ['b'], M)).toEqual(['b', 'l'])
    expect(withWords(s.board, ['frame'], M)).toEqual(['frame'])
    expect(withWords(s.board, ['stroke'], M)).toEqual(['stroke'])
  })
})
describe('two tabs on one board', () => {
  it('keep what each of them added, and what one took away', () => {
    const s = new Session()
    s.each([box('p', 0, 0, 100, 50), box('q', 200, 0, 100, 50)])
    const base = s.board
    const mine = applyEdit(base, [{ id: 'm', after: { ...base.items.p!, id: 'm' }, action: 'create' }], meta)!.board
    const theirs = applyEdit(base, [{ id: 'q', after: null, action: 'delete' }], meta)!.board
    const both = mergeBoards(base, mine, theirs)
    expect(Object.keys(both.items).sort()).toEqual(['m', 'p'])
    expect(both.revision).toBeGreaterThan(Math.max(mine.revision, theirs.revision) - 1)
  })
})
