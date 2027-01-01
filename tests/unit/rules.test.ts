import { describe, expect, test } from 'vitest'
import { deriveRecord, handedLately, resultWords, sessionOn, standing } from '../../server/learn/record.ts'
import { HOLDS, ROWS, nextMove, type Situation } from '../../server/learn/steps.ts'
import { Exercise, Graded, type Event, type IdeaEvent, type State, type Verdict } from '../../server/learn/types.ts'
import { byIdea, isEcho, verdictOf } from '../../server/learn/verdict.ts'

const pt = (id: string, idea = 'k_a') => ({ id, idea, text: id })
const ex = Exercise.parse({ id: 'x', kind: 'question', prompt: 'p', rubric: { essential: [pt('e1'), pt('e2')], extra: [pt('x1')], wrong: [pt('w1')] }, askBack: 'a', hints: ['h'], answer: 'z' })
const g = (marks: Record<string, string>, more: object = {}): Graded => Graded.parse({ kind: 'attempt', points: Object.entries(marks).map(([id, mark]) => ({ id, mark, evidence: mark === 'met' ? 'scale it with the train scaler' : '' })), confidence: 0.9, ...more })
const said = 'you scale it with the train scaler'

describe('what a reply adds up to', () => {
  const v = (x: Graded, reply = said, shown: string[] = [], had: string[] = []) => verdictOf(ex, x, reply, shown, new Set(had))
  test('right needs every point, and nothing against it', () => {
    expect(v(g({ e1: 'met', e2: 'met' }))).toBe('right')
    expect(v(g({ e1: 'met', e2: 'partly' }))).toBe('partial')
    expect(v(g({ e1: 'met', e2: 'met', x1: 'contradicted' }))).toBe('partial')
    expect(v(g({ e1: 'met', e2: 'met' }, { wrong: 'w1' }))).toBe('partial')
    expect(v(g({ e1: 'met', e2: 'met' }, { false_claim: 'salt is a metal' }))).toBe('partial')
    expect(v(g({ e1: 'met', e2: 'met' }, { wrong: 'not a real one' }))).toBe('right')
  })
  test('nothing met is wrong, unless something true was said', () => {
    expect(v(g({ e1: 'not_met', e2: 'not_met' }))).toBe('wrong')
    expect(v(g({ e1: 'partly', e2: 'not_met' }))).toBe('partial')
    expect(v(g({ e1: 'partly', e2: 'contradicted' }))).toBe('wrong')
  })
  test('the words have to be theirs', () => {
    expect(v(g({ e1: 'met', e2: 'met' }), 'something else entirely')).toBe('partial')
    expect(isEcho('scale it with the train scaler you have', ['You scale it with the train scaler you have.'])).toBe(true)
    expect(v(g({ e1: 'met', e2: 'met' }), 'scale it with the train scaler now', ['Yes, scale it with the train scaler now'])).toBe('partial')
  })
  test('a point made earlier still counts, until they take it back', () => {
    expect(v(g({ e1: 'not_met', e2: 'met' }), said, [], ['e1'])).toBe('right')
    expect(v(g({ e1: 'contradicted', e2: 'met' }), said, [], ['e1'])).toBe('partial')
    expect(v(g({ e1: 'not_met', e2: 'not_met' }), said, [], ['e1', 'e2'])).toBe('wrong')
  })
  test('each idea is judged on its own points', () => {
    const two = { ...ex, rubric: { ...ex.rubric, essential: [pt('e1'), pt('e2', 'k_b')] } }
    expect([...byIdea(two, g({ e1: 'met', e2: 'not_met' }), said, [])]).toEqual([['k_a', 'right'], ['k_b', 'wrong']])
  })
})

test('every situation has one move, and none gives an answer away by mistake', () => {
  const bools = [false, true]
  const seen = new Set<string>()
  for (const verdict of ['right', 'partial', 'wrong', 'no_attempt', 'hint', 'tell_me', 'aside', 'off_topic'] as Verdict[]) for (const assertive of bools) for (const first of bools) for (const test of bools) for (const asked of bools) for (const hints of [0, 1, 2]) for (const noAttempts of [0, 1, 2]) for (const asides of [0, 1, 2, 3]) {
    const s: Situation = { verdict, assertive, first, test, asked, hints, noAttempts, asides }
    seen.add(ROWS.find((r) => r.when(s))!.name)
    const m = nextMove(s)
    // An answer is only given when it was asked for, found, or both hints are gone.
    if (!HOLDS.has(m) && m !== 'aside_fixed' && m !== 'reroute') expect(verdict === 'tell_me' || verdict === 'right' || hints === 2).toBe(true)
    if (verdict === 'hint' && hints < 2) expect(m).toBe(hints ? 'hint_2' : 'hint_1')
    if (m === 'hint_2') expect(hints).toBe(1)
    if (test) expect(m).not.toBe('ask_reason')
    if (verdict === 'right') expect(m).toBe('confirm')
  }
  expect([...seen].sort()).toEqual(ROWS.map((r) => r.name).sort())
})

let n = 0
const at = (day: number, hour = 9) => new Date(2026, 5, day, hour).toISOString()
const line = (label: IdeaEvent['label'], when: string, more: Partial<IdeaEvent> = {}): IdeaEvent => ({ id: `ev${n}`, entry: `e${n++}`, at: when, idea: 'k', where: 'lesson', exercise: 'x', checked: true, test: false, page: 'p', thread: 't', session: 's', label, hints: 0, cold: false, ...more })
const C = { test: true, cold: true }
describe('what the record says', () => {
  const status = (...e: Event[]) => deriveRecord(e).get('k')?.status
  test('only a new case answered cold makes an idea shown', () => {
    expect(status(line('right', at(1)))).toBe('led')
    expect(status(line('right', at(1), C))).toBe('shown')
    expect(status(line('right', at(1), { ...C, checked: false }))).toBe('led')
    expect(status(line('right', at(1), { test: true }))).toBe('led')
  })
  test('the newest test decides, and a chain answer does not undo it', () => {
    expect(status(line('right', at(1), C), line('wrong', at(2), { test: true }))).toBe('slipped')
    expect(status(line('right', at(1), C), line('wrong', at(2)))).toBe('shown')
    expect(status(line('wrong', at(1), { test: true }), line('right', at(2), C))).toBe('shown')
    expect(status(line('told', at(1)))).toBe('told')
    expect(status(line('told', at(1)), line('right', at(2)))).toBe('led')
    expect(status(line('wrong', at(1)))).toBe('tried')
    expect(status(line('right', at(1)), line('no_attempt', at(2), { test: true }))).toBe('tried')
  })
  test('a line said twice counts once, and a note taken back is gone', () => {
    const a = line('right', at(1), C)
    expect(standing([a, { ...a, id: 'again', label: 'wrong' }])).toHaveLength(1)
    expect(status(a, { id: 'v', type: 'void', at: at(2), entry: a.entry, reason: '' })).toBeUndefined()
    const told = line('told', at(1))
    expect(status(told, { id: 'v', type: 'void', at: at(2), entry: told.entry, reason: '' })).toBe('told')
  })
  test('an answer handed over spoils the next twelve hours', () => {
    const e = [line('told', at(1, 9))]
    expect(handedLately(e, 'k', Date.parse(at(1, 20)))).toBe(true)
    expect(handedLately(e, 'k', Date.parse(at(1, 22)))).toBe(false)
  })
  test('the words on a row', () => {
    const now = Date.parse(at(5))
    const say = (...e: IdeaEvent[]) => { const k = deriveRecord(e).get('k')!; return resultWords({ ...k, newest: k.newest! }, now) }
    expect(say(line('wrong', at(5)))).toBe('tried today')
    expect(say(line('right', at(2), C))).toBe('shown on Tuesday, no hint')
    expect(say(line('right', at(4), { hints: 1 }))).toBe('led, with one hint')
    expect(say(line('right', at(4, 23)))).toBe('led yesterday')
    expect(say(line('right', at(1), C), line('wrong', at(5), { test: true }))).toBe('missed today')
  })
  test('a session is the last state that was saved', () => {
    const s = { id: 's', page: 'p', now: 'x' } as State
    const open: Event = { id: '1', type: 'session', at: at(1), next: s, entry: 'e' }
    const now = Date.parse(at(2))
    expect(sessionOn('p', [open], now)?.now).toBe('x')
    expect(sessionOn('q', [open], now)).toBeNull()
    expect(sessionOn('p', [open, { id: '2', type: 'closed', at: at(1), session: 's' }], now)).toBeNull()
    expect(sessionOn('p', [open], Date.parse(at(10)))).toBeNull()
  })
})
