import { describe, expect, test } from 'vitest'
import { daysBetween, deriveRecord, holdOf } from '../../server/learn/record.ts'
import type { Event, IdeaEvent } from '../../server/learn/types.ts'

const at = (day: number, hour = 9) => new Date(2026, 5, day, hour).toISOString()
const on = (day: number, hour = 9) => new Date(2026, 5, day, hour).getTime()
let n = 0
const test1 = (day: number, label: IdeaEvent['label'] = 'right', more: Partial<IdeaEvent> = {}): IdeaEvent => ({ id: `ev_${++n}`, at: at(day), idea: 'k', where: 'retest', exercise: `x${n}`, checked: true, test: true, page: 'p', thread: 't', session: `s${n}`, entry: `e${n}`, label, hints: 0, cold: label === 'right', ...more })
const of = (...e: Event[]) => deriveRecord(e).get('k')!

describe('how long an idea holds', () => {
  test('days go by the calendar, also over a clock change', () => {
    expect(daysBetween(on(1, 21), on(2, 8))).toBe(1)
    expect(daysBetween(on(1, 0), on(1, 23))).toBe(0)
    expect(daysBetween(new Date(2026, 2, 28, 12).getTime(), new Date(2026, 2, 30, 12).getTime())).toBe(2)
  })
  test('the first pass holds a day, and each one on time holds longer', () => {
    expect(of(test1(1)).step).toBe(1)
    expect(of(test1(1), test1(2)).step).toBe(3)
    expect(of(test1(1), test1(2), test1(5)).step).toBe(7)
    expect(of(test1(1), test1(2), test1(5), test1(12)).step).toBe(14)
    expect(of(test1(1), test1(2), test1(5), test1(12), test1(26)).step).toBe(30)
  })
  test('a late pass goes past the gap, and an early one stays', () => {
    expect(of(test1(1), test1(2), test1(15)).step).toBe(14)
    expect(of(test1(1), test1(2), test1(5), test1(7)).step).toBe(7)
    expect(of(test1(1), test1(1)).step).toBe(1)
  })
  test('a miss starts over, and a right answer that was handed over does nothing', () => {
    expect(of(test1(1), test1(2), test1(5, 'wrong'), test1(6)).step).toBe(1)
    expect(of(test1(1), test1(2), test1(3, 'right', { cold: false })).step).toBe(3)
  })
  test('only the first test in a session moves it', () => {
    expect(of(test1(1), test1(2, 'right', { session: 'same' }), test1(5, 'right', { session: 'same' })).step).toBe(3)
  })
  test('fresh, fading and faded', () => {
    const k = of(test1(1), test1(2))
    expect([5, 6, 11, 12].map((d) => holdOf(k, on(d)))).toEqual(['fresh', 'fading', 'fading', 'faded'])
    expect(holdOf(of(test1(1, 'wrong')), on(1))).toBeNull()
    expect(holdOf(undefined, on(1))).toBeNull()
  })
})
describe('taking something off the record', () => {
  test('gone rusty: shown still, asked first, until it is tested', () => {
    const again: Event = { id: 'r', type: 'recheck', at: at(2, 10), idea: 'k', reason: 'rusty', entry: 'e' }
    const k = of(test1(2), again)
    expect([k.status, k.recheck, holdOf(k, on(2))]).toEqual(['shown', true, 'fading'])
    expect(of(test1(2), again, test1(3)).recheck).toBe(false)
    expect(of(again).status).toBe('none')
  })
  test('a miss or a pass can be cancelled, which never adds a pass', () => {
    const pass = test1(1), miss = test1(2, 'wrong')
    const off = (e: Event): Event => ({ id: `v${e.id}`, type: 'result_void', at: at(3), result: e.id, reason: 'misread', entry: 'e' })
    expect(of(pass, miss).status).toBe('slipped')
    expect(of(pass, miss, off(miss)).status).toBe('shown')
    expect(deriveRecord([miss, off(miss)]).get('k')).toBeUndefined()
    expect(deriveRecord([pass, off(pass)]).get('k')).toBeUndefined()
  })
})
