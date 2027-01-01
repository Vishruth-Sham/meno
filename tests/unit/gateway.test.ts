import { afterEach, expect, test, vi } from 'vitest'
import { z } from 'zod'
import { away, errorOf, Gateway, ModelError, type Backend, type Line, cleanEnv } from '../../server/learn/gateway.ts'

const calls: string[] = []
let clock = 0
let answer: (t: string) => Promise<string>
const backend: Backend = (model) => {
  calls.push(`start ${model}`)
  const line: Line = { ask: async (t, on) => { calls.push(t); const a = await answer(t); on(a); return a }, clear: async () => { calls.push('clear') }, close: () => { calls.push('close') } }
  return line
}
let g: Gateway
const make = () => { calls.length = 0; clock = 0; answer = async (t) => t; g = new Gateway(backend, { small: 'S', big: 'b', mid: 'M', top: 'T' }, () => clock); return g }
afterEach(() => { g.close(); vi.useRealTimers() })
const ask = (text: string, more: object = {}) => g.run({ role: 'terms', system: 's', text, ...more })
const why = (p: Promise<unknown>) => p.then(() => 'answered', (e: ModelError) => e.why)

test('one at a time for each role, on one process, which forgets when idle', async () => {
  make()
  expect(await Promise.all([ask('a'), ask('b')])).toEqual(['a', 'b'])
  await new Promise((r) => setTimeout(r, 320))
  await ask('c')
  expect(calls).toEqual(['start S', 'a', 'b', 'clear', 'c'])
})
test('a reply that never comes ends its process, so it cannot turn up later', async () => {
  make()
  answer = () => new Promise(() => {})
  expect(await why(ask('a', { ms: 20 }))).toBe('timeout')
  answer = async (t) => t
  expect(await ask('b')).toBe('b')
  expect(calls).toEqual(['start S', 'a', 'close', 'start S', 'b'])
})
test('three failures in a minute rest that model for a minute, and only that one', async () => {
  make()
  answer = async () => { throw new ModelError('failed') }
  for (let i = 0; i < 3; i++) await why(ask('x'))
  answer = async (t) => t
  calls.length = 0
  expect(await why(ask('y'))).toBe('failed')
  expect(calls).toEqual([])
  expect(await g.run({ role: 'teacher', system: 's', text: 'z' })).toBe('z')
  clock = 61_000
  expect(await ask('y')).toBe('y')
})
test('chats that break off together are one failure, so the next question is asked', async () => {
  make()
  answer = async () => { await new Promise((r) => setTimeout(r, 5)); throw new ModelError('offline') }
  const talk = (text: string) => g.run({ role: 'talk', system: 's', text })
  expect(await Promise.all(['a', 'b', 'c', 'd'].map((t) => why(talk(t))))).toEqual(['offline', 'offline', 'offline', 'offline'])
  answer = async (t) => t
  expect(await talk('e')).toBe('e')
})
test('at the limit nothing is asked until it ends, or for 5, 15 and 30 minutes when that is not known', async () => {
  make()
  answer = async () => { throw new ModelError('limit', undefined, 500_000) }
  expect(await why(ask('x'))).toBe('limit')
  expect(g.limit('terms')).toEqual({ until: 500_000 })
  clock = 499_000
  expect(await why(ask('x'))).toBe('limit')
  clock = 501_000
  answer = async () => { throw new ModelError('limit') }
  for (const minutes of [5, 15, 30, 30]) {
    expect(await why(ask('x'))).toBe('limit')
    clock += minutes * 60_000 - 1
    calls.length = 0
    expect(await why(ask('x'))).toBe('limit')
    expect(calls).toEqual([])
    clock += 2
  }
})
test('Esc is not a failure', async () => {
  make()
  answer = () => new Promise(() => {})
  for (let i = 0; i < 4; i++) { const c = new AbortController(); setTimeout(() => c.abort(), 5); expect(await why(ask('x', { signal: c.signal }))).toBe('cancelled') }
  answer = async (t) => t
  expect(await ask('y')).toBe('y')
})
test('something that is not JSON is asked for once more', async () => {
  make()
  let n = 0
  answer = async () => (n++ ? 'Sure: {"a":1}' : 'no')
  expect(await g.json({ role: 'terms', system: 's', text: 't' }, z.object({ a: z.number() }))).toEqual({ a: 1 })
  answer = async () => 'no'
  expect(await why(g.json({ role: 'terms', system: 's', text: 't' }, z.object({ a: z.number() })))).toBe('failed')
})
test('time spent waiting behind another call counts, and says nothing about the model', async () => {
  make()
  let free = () => {}
  answer = (t) => (t === 'long' ? new Promise((r) => { free = () => r('done') }) : Promise.resolve(t))
  const long = ask('long')
  for (let i = 0; i < 3; i++) expect(await why(ask('late', { ms: 15 }))).toBe('timeout')
  free()
  expect(await long).toBe('done')
  expect(await ask('next')).toBe('next')
  expect(calls).not.toContain('late')
})
test('what is asked in different chats is answered at once, each on a process of its own, and one is used again', async () => {
  make()
  const free: Record<string, () => void> = {}, talk = (text: string, more: object = {}) => g.run({ role: 'talk', system: 's', text, ...more })
  answer = (t) => new Promise((r) => { free[t] = () => r(t) })
  const stop = new AbortController(), a = talk('a'), b = why(talk('b', { signal: stop.signal })), c = talk('c')
  await vi.waitFor(() => expect(Object.keys(free)).toEqual(['a', 'b', 'c']))
  free.c!()
  expect(await c).toBe('c')
  // Stopping one leaves the other alone.
  stop.abort()
  expect(await b).toBe('cancelled')
  expect(calls.filter((x) => x === 'close')).toHaveLength(1)
  free.a!()
  expect(await a).toBe('a')
  answer = async (t) => t
  await talk('d')
  expect(calls.filter((x) => x.startsWith('start'))).toHaveLength(3)
})
test('however many are asked at once, all are answered, and those that were only there for that are closed soon after', async () => {
  vi.useFakeTimers()
  make()
  let on = 0, most = 0
  answer = async (t) => { most = Math.max(most, ++on); await new Promise((r) => setTimeout(r, 50)); on--; return t }
  const all = Promise.all(Array.from({ length: 30 }, (_, i) => g.run({ role: 'talk', system: 's', text: `${i}` })))
  await vi.advanceTimersByTimeAsync(1000)
  expect(await all).toEqual(Array.from({ length: 30 }, (_, i) => `${i}`))
  expect(most).toBe(12)
  expect(calls.filter((x) => x === 'close')).toHaveLength(0)
  clock = 61_000
  await vi.advanceTimersByTimeAsync(60_000)
  expect(calls.filter((x) => x === 'close')).toHaveLength(11)
})
test('opening a chat while another is answered has a process ready for it, and only one', () => {
  make()
  answer = () => new Promise(() => {})
  g.warm({ talk: 's' })
  g.warm({ talk: 's' })
  expect(calls).toEqual(['start M'])
  void g.run({ role: 'talk', system: 's', text: 'a' }).catch(() => {})
  g.warm({ talk: 's' })
  g.warm({ talk: 's' })
  expect(calls.filter((x) => x.startsWith('start'))).toHaveLength(2)
})
test('one that waits its turn and is stopped is never asked, and the next one is', async () => {
  make()
  let free = () => {}
  answer = (t) => (t === 'long' ? new Promise((r) => { free = () => r('done') }) : Promise.resolve(t))
  const long = ask('long'), stop = new AbortController(), gone = why(ask('gone', { signal: stop.signal })), next = ask('next')
  stop.abort()
  expect(await gone).toBe('cancelled')
  free()
  expect(await Promise.all([long, next])).toEqual(['done', 'next'])
  expect(calls).not.toContain('gone')
})
test('Claude keeps no memory of its own, and gets nothing else from where Meno runs', () => {
  expect(cleanEnv()['CLAUDE_CODE_DISABLE_AUTO_MEMORY']).toBe('1')
  expect(Object.keys(cleanEnv()).filter((k) => !['PATH', 'HOME', 'TMPDIR', 'LANG', 'USER', 'LOGNAME', 'CLAUDE_CODE_DISABLE_AUTO_MEMORY'].includes(k))).toEqual([])
})

/** Work that nobody waits for. */
const quiet = (text: string, more: object = {}) => g.run({ role: 'memory', system: 's', text, ...more })
const asked = () => calls.filter((c) => !/^(start|close|clear)/.test(c))
test('signed out, nothing nobody waits for is asked, and it goes on once a question is answered', async () => {
  make()
  answer = async () => { throw new ModelError('login') }
  expect(await why(quiet('a'))).toBe('login')
  const again = vi.fn()
  g.later(new ModelError('login'), again)
  for (let i = 0; i < 5; i++) { clock += 3600_000; expect(await why(quiet('b'))).toBe('login') }
  expect(asked()).toEqual(['a'])
  // What they ask themselves is always asked.
  expect(await why(ask('c'))).toBe('login')
  expect(asked()).toEqual(['a', 'c'])
  expect(again).not.toHaveBeenCalled()
  answer = async (t) => t
  await ask('d')
  expect(again).toHaveBeenCalledTimes(1)
  expect(await quiet('e')).toBe('e')
  await ask('f')
  expect(again).toHaveBeenCalledTimes(1)
})
test('signing in is noticed by itself, and only when they were signed out before', async () => {
  vi.useFakeTimers()
  let is: boolean | null = true
  const looks = vi.fn(async () => is)
  make().close()
  g = new Gateway(backend, { small: 'S', big: 'b', mid: 'M', top: 'T' }, () => clock, looks)
  const again = vi.fn()
  g.signedOut()
  g.later(new ModelError('login'), again)
  // This Mac thinks that they are signed in, and Claude says no: that would be asked for ever.
  await vi.advanceTimersByTimeAsync(3600_000)
  expect(again).not.toHaveBeenCalled()
  is = false
  await vi.advanceTimersByTimeAsync(300_000)
  is = null
  await vi.advanceTimersByTimeAsync(300_000)
  expect(again).not.toHaveBeenCalled()
  is = true
  await vi.advanceTimersByTimeAsync(300_000)
  expect(again).toHaveBeenCalledTimes(1)
  const n = looks.mock.calls.length
  await vi.advanceTimersByTimeAsync(3600_000)
  expect(looks).toHaveBeenCalledTimes(n)
})
test('with no connection it is asked less and less often, and at once when there is one', async () => {
  vi.useFakeTimers()
  make()
  answer = async () => { throw new ModelError('offline') }
  const waits: number[] = []
  for (let i = 0; i < 7; i++) {
    const e = await quiet(`${i}`).then(() => null, (x: ModelError) => x), before = clock
    expect(e?.why).toBe('offline')
    expect((await quiet('no').catch((x: ModelError) => x) as ModelError).why).toBe('offline')
    const again = vi.fn()
    g.later(e!, again)
    while (!again.mock.calls.length) { clock += 30_000; await vi.advanceTimersByTimeAsync(30_000) }
    waits.push((clock - before) / 60_000)
  }
  expect(waits).toEqual([1, 2, 5, 15, 30, 30, 30])
  expect(asked()).toEqual(['0', '1', '2', '3', '4', '5', '6'])
  expect(await why(quiet('7'))).toBe('offline')
  const again = vi.fn()
  g.later(new ModelError('offline'), again)
  answer = async (t) => t
  await ask('hello')
  expect(again).toHaveBeenCalledTimes(1)
  expect(await quiet('8')).toBe('8')
})
test('what waits can be called off, and is when it is closed', async () => {
  vi.useFakeTimers()
  make()
  const a = vi.fn(), b = vi.fn()
  g.later(new ModelError('limit', undefined, 60_000), a)()
  g.later(new ModelError('offline'), b)
  g.close()
  await vi.advanceTimersByTimeAsync(24 * 3600_000)
  expect([a.mock.calls.length, b.mock.calls.length]).toEqual([0, 0])
})
test('what Claude Code says goes wrong is told apart: what passes, what needs them, and what never works', () => {
  const of = (x: Parameters<typeof errorOf>[0], lost = false) => { const e = errorOf(x, null, lost); return [e.why, e.never, away(e)] }
  expect(of('authentication_failed')).toEqual(['login', false, true])
  expect(of('account_on_hold')).toEqual(['login', false, true])
  expect(of('billing_error')).toEqual(['limit', false, true])
  expect(of('invalid_request')).toEqual(['failed', true, false])
  expect(of('model_not_found', true)).toEqual(['failed', true, false])
  expect(of('server_error')).toEqual(['failed', false, false])
  expect(of('server_error', true)).toEqual(['offline', false, true])
})
