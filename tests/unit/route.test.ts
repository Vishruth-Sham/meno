import { describe, expect, test } from 'vitest'
import type { Known } from '../../server/learn/record.ts'
import { CROWD, due, map, plusDays, readiness, rechecks, route, standingOf, topicHold, type Around, type Topic } from '../../server/plan/route.ts'

// A Monday.
const now = new Date(2026, 5, 1, 9).getTime()
const ago = (d: number) => new Date(2026, 5, 1 - d, 9).toISOString()
const k = (status: Known['status'], days = 0, step = 1, more: Partial<Known> = {}): Known => { const e = { at: ago(days) } as Known['newest']; return { status, slips: [], newest: e, lastPass: status === 'shown' ? e : null, step, coldRights: 1, recheck: false, ...more } }
const topic = (name: string, more: Partial<Topic> = {}): Topic => ({ key: name, page: `p_${name}`, title: name, area: '', ideas: [{ id: `k_${name}`, label: name, prereqs: [] }], left: 5, testable: [`k_${name}`], claimed: false, ...more })
const around = (topics: Topic[], record: Record<string, Known> = {}, plan: Around['plan'] = {}): Around => ({ topics, record: new Map(Object.entries(record)), plan, now })

describe('what a topic is', () => {
  const t = topic('a', { ideas: [{ id: 'x', label: '', prereqs: [] }, { id: 'y', label: '', prereqs: [] }] })
  test('solid only when every idea is, and as faded as the worst', () => {
    const r = (x: Known | undefined, y: Known | undefined, claimed = false) => standingOf({ ...t, claimed }, new Map([['x', x], ['y', y]].filter((e): e is [string, Known] => !!e[1])))
    expect(r(k('shown'), k('shown'))).toBe('shown')
    expect(r(k('shown'), undefined)).toBe('part')
    expect(r(k('tried'), undefined)).toBe('none')
    expect(r(undefined, undefined, true)).toBe('claimed')
    expect(r(k('tried'), undefined, true)).toBe('none')
    expect(topicHold(t, new Map([['x', k('shown', 0)], ['y', k('shown', 2)]]), now)).toBe('fading')
    expect(topicHold(t, new Map([['x', k('shown', 9)], ['y', k('shown', 2)]]), now)).toBe('faded')
  })
})
describe('the route', () => {
  test('what comes first goes first, then a slip, then their own order', () => {
    const c = topic('c', { ideas: [{ id: 'k_c', label: '', prereqs: ['k_b'] }] })
    expect(route(around([c, topic('a'), topic('b')])).map((t) => t.key)).toEqual(['b', 'c', 'a'])
    expect(route(around([topic('a'), topic('b')], { k_b: k('tried', 1, 0, { slips: [{ text: 's', at: '' }] }) })).map((t) => t.key)).toEqual(['b', 'a'])
    expect(route(around([topic('a'), topic('b')], {}, { 'order:b': -1 })).map((t) => t.key)).toEqual(['b', 'a'])
    expect(route(around([topic('a'), topic('b'), topic('d'), topic('e', { claimed: true })], { k_a: k('shown') }, { 'off:b': 1 })).map((t) => t.key)).toEqual(['d'])
  })
  test('two that name each other do not go round for ever', () => {
    const x = topic('x', { ideas: [{ id: 'k_x', label: '', prereqs: ['k_y'] }] }), y = topic('y', { ideas: [{ id: 'k_y', label: '', prereqs: ['k_x'] }] })
    expect(route(around([x, y])).length).toBe(2)
  })
})
describe('what is due', () => {
  test('in the order it is worth', () => {
    const names = ['fresh', 'fading', 'led', 'told', 'faded', 'slipped', 'rusty', 'new']
    const r = { k_fresh: k('shown', 0), k_fading: k('shown', 2), k_led: k('led', 1), k_told: k('told', 1), k_faded: k('shown', 9), k_slipped: k('slipped', 1), k_rusty: k('shown', 0, 7, { recheck: true }) }
    expect(due(around(names.map((n) => topic(n)), r)).map((d) => d.topic.key)).toEqual(['rusty', 'slipped', 'faded', 'told', 'led', 'fading'])
    expect(due(around(names.map((n) => topic(n)), r), { untouched: true }).at(-1)!.why).toBe('none')
  })
  test('nothing that has no question left', () => { expect(due(around([topic('a', { testable: [] })], { k_a: k('led') }))).toEqual([]) })
  test('before the date, one that would not hold is checked while a pass still carries it over', () => {
    const plan = { 'goal.date': '2026-06-07' }
    expect(due(around([topic('a')], { k_a: k('shown', 2, 3) }, plan)).map((d) => d.why)).toEqual(['goal'])
    expect(due(around([topic('a')], { k_a: k('shown', 2, 3) }))).toEqual([])
    expect(due(around([topic('a')], { k_a: k('shown', 0, 14) }, plan))).toEqual([])
    // Too early: a pass today would not hold until then either.
    expect(due(around([topic('a')], { k_a: k('shown', 0, 1) }, plan))).toEqual([])
  })
  test('for a recheck is only what was shown before', () => {
    const names = ['fading', 'led', 'told', 'faded', 'slipped', 'rusty', 'new', 'claimed', 'light']
    const r = { k_fading: k('shown', 2), k_led: k('led', 1), k_told: k('told', 1), k_faded: k('shown', 9), k_slipped: k('slipped', 1), k_rusty: k('shown', 0, 7, { recheck: true }) }
    const a = around(names.map((n) => topic(n, { claimed: n === 'claimed' })), r, { 'light:light': 1 })
    expect(rechecks(a).map((d) => d.topic.key)).toEqual(['rusty', 'slipped', 'faded', 'fading'])
    expect(map(a, {}).nodes.filter((n) => n.due).map((n) => n.key).sort()).toEqual(['faded', 'fading', 'rusty', 'slipped'])
    // What they want no lesson on is asked about in a test, last of all.
    expect(due(a).at(-1)!.topic.key).toBe('light')
  })
})
test('the study plan goes before their other order, and what builds on something still comes after it', () => {
  const t = [topic('a', { rank: 2 }), topic('b'), topic('c', { rank: 0 }), topic('d', { rank: 1, ideas: [{ id: 'k_d', label: '', prereqs: ['k_b'] }] })]
  expect(route(around(t, {}, { 'order:a': -5 })).map((x) => x.key)).toEqual(['c', 'b', 'd', 'a'])
})
test('the goal is no bubble on the map', () => {
  const m = map(around([topic('a')], {}, { 'goal.date': '2026-06-05', 'goal.text': 'Chemistry exam' }), {})
  expect(m.nodes.map((n) => n.key)).toEqual(['a'])
  expect(m.route).toEqual(['a'])
})
test('what belongs only to goals that were put away is not asked about', () => {
  const a = around([topic('a', { away: true }), topic('b')], { k_a: k('shown', 0, 30) })
  expect(due(a).map((d) => d.topic.key)).not.toContain('a')
  expect(rechecks(a)).toEqual([])
})
test('will I make it', () => {
  const a = around([topic('a', { left: 0 }), topic('b', { left: 0 }), topic('c', { left: 0 }), topic('d'), topic('e', { claimed: true, left: 0 })], { k_a: k('shown', 0, 30), k_b: k('shown', 0, 1), k_c: k('led') }, { 'goal.date': '2026-06-11' })
  expect(readiness(a)).toMatchObject({ holds: 1, once: 1, taught: 1, untouched: 1, claimed: 1, all: 5, days: 10 })
})
describe('the map', () => {
  test('nothing moves when something is added, and nothing is drawn on top of something else', () => {
    const first = map(around([topic('a'), topic('b')]), {})
    const then = map(around([topic('z'), topic('a'), topic('b')], {}, { 'goal.date': '2026-06-09' }), first.placed)
    for (const n of first.nodes) expect(then.nodes.find((m) => m.key === n.key)).toMatchObject({ x: n.x, y: n.y })
    expect(new Set(then.nodes.map((n) => `${n.x} ${n.y}`)).size).toBe(3)
    expect(then.nodes.filter((n) => n.next).length).toBe(1)
  })
  test('a crowd is dots, except what they have touched or come to next', () => {
    const many = Array.from({ length: CROWD + 10 }, (_, i) => topic(`t${i}`))
    const m = map(around(many, { k_t20: k('shown') }), {})
    expect(m.nodes.filter((n) => !n.dot).map((n) => n.key)).toEqual(['t0', 't1', 't2', 't3', 't4', 't20'])
  })
})
test('subjects of the plan without a page are drawn in its order, and are given no place for good', () => {
  const t = (...names: string[]) => names.map((n, rank) => topic(`plan:${n}`, { page: null, ideas: [], testable: [], left: 0, rank }))
  const m = map(around([...t('a', 'b', 'c')]), {}), n = map(around([...t('c', 'a', 'b')]), m.placed)
  expect(m.placed).toEqual({})
  const xs = (x: typeof m) => x.route.map((key) => x.nodes.find((q) => q.key === key)!.x)
  expect(n.route).toEqual(['plan:c', 'plan:a', 'plan:b'])
  expect(xs(n)).toEqual(xs(m))
  expect(xs(m)).toEqual([...xs(m)].sort((a, b) => a - b))
})
test('days', () => { expect(plusDays('2026-12-31', 1)).toBe('2027-01-01') })
