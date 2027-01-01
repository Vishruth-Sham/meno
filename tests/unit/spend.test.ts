import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { CapError, Spend, costOf, type Used } from '../../server/lessons/spend.ts'

const S = 'claude-sonnet-5-6'
let dir: string, now: number, spend: Spend
/** A call that costs this many dollars on the mid-size model. */
const worth = (usd: number): Used => ({ in: 0, write: 0, read: 0, out: Math.round(usd * 1e5), searches: 0 })
const credits = (c: object) => fs.writeFileSync(path.join(dir, 'credits.json'), JSON.stringify({ amount: 50, ...c }))
const refused = (p: Promise<unknown>) => p.then(() => 'made', (e: unknown) => (e instanceof CapError ? e.cap : Promise.reject(e as Error)))
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-spend-')); now = new Date(2026, 5, 15, 12).getTime(); spend = new Spend(dir, () => now); credits({}) })
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

test('prices: cache, searches, and the dearer long prompts of the small model', () => {
  expect(costOf('claude-opus-5-6', { in: 1e6, write: 1e6, read: 1e6, out: 1e6, searches: 3 })).toBeCloseTo(4 + 5 + 0.2 + 20 + 0.03)
  expect(costOf('claude-haiku-5-5', { in: 100_000, write: 0, read: 0, out: 0, searches: 0 })).toBeCloseTo(0.01)
  expect(costOf('claude-haiku-5-5', { in: 60_000, write: 0, read: 60_000, out: 0, searches: 0 })).toBeCloseTo(0.033)
  expect(() => costOf('some-new-model', worth(1))).toThrow('No price')
})
test('a call counts for nothing until the API has said what it used, and then for exactly that', async () => {
  const id = await spend.begin('j1', 'check', S)
  expect(spend.spent('j1')).toEqual({ lesson: 0, month: 0, total: 0, unknown: 1 })
  await spend.settle(id, S, worth(0.25))
  expect(spend.spent('j1')).toEqual({ lesson: 0.25, month: 0.25, total: 0.25, unknown: 0 })
  expect(spend.spent('j2')).toMatchObject({ lesson: 0, total: 0.25 })
  await spend.settle(await spend.begin('j1', 'check', S), S, null)
  expect(spend.spent('j1')).toEqual({ lesson: 0.25, month: 0.25, total: 0.25, unknown: 1 })
})
const pay = async (job: string, usd: number) => spend.settle(await spend.begin(job, 'x', S), S, worth(usd))
test('each limit refuses once that much was really spent, not before, and writes nothing', async () => {
  for (const [cap, c] of [['lesson', { lesson: 1 }], ['month', { amount: 1 }]] as const) {
    fs.rmSync(path.join(dir, 'spend.jsonl'), { force: true })
    credits(c)
    await pay('j', 0.99); await pay('j', 0.01)
    const was = fs.readFileSync(path.join(dir, 'spend.jsonl'), 'utf8')
    expect(await refused(spend.begin('j', 'check', S))).toBe(cap)
    expect(fs.readFileSync(path.join(dir, 'spend.jsonl'), 'utf8')).toBe(was)
  }
})
test('one lesson may take its part, and another begins anew', async () => {
  credits({ lesson: 30 })
  await pay('a', 30)
  expect(await refused(spend.begin('a', 'x', S))).toBe('lesson')
  await pay('b', 20)
  expect(await refused(spend.begin('b', 'x', S))).toBe('month')
})
test('it starts again with the calendar month, as the API counts it', async () => {
  credits({ lesson: 50 })
  now = Date.UTC(2026, 11, 31, 23, 59)
  await pay('a', 50)
  expect(await refused(spend.begin('b', 'x', S))).toBe('month')
  expect(spend.credits()!.next).toBe(Date.UTC(2027, 0, 1))
  now = Date.UTC(2027, 0, 1)
  expect(spend.spent().month).toBe(0)
  expect(await refused(spend.begin('b', 'x', S))).toBe('made')
})
test('a model with no price is never called', () => { expect(() => spend.begin('a', 'x', 'some-new-model')).toThrow('No price') })
test('two copies of Meno count together', async () => {
  const code = `import { Spend } from ${JSON.stringify(path.resolve('server/lessons/spend.ts'))}; const s = new Spend(${JSON.stringify(dir)}); for (let i = 0; i < 12; i++) await s.settle(await s.begin('p' + process.pid, 'x', ${JSON.stringify(S)}), ${JSON.stringify(S)}, { in: 0, write: 0, read: 0, out: 10000, searches: 0 })`
  const f = path.join(dir, 'p.mts')
  fs.writeFileSync(f, code)
  const run = () => new Promise<void>((ok) => { spawn('npx', ['tsx', f]).on('close', () => ok()) })
  now = Date.now()
  await Promise.all([run(), run(), run()])
  expect(spend.spent()).toMatchObject({ unknown: 0 })
  expect(spend.spent().total).toBeCloseTo(3.6)
}, 20_000)
test('a crash in the middle of a call leaves it unknown and counted for nothing, and what older versions guessed can be taken back', async () => {
  const f = path.join(dir, 'spend.jsonl'), at = new Date(now).toISOString()
  fs.writeFileSync(f, `${JSON.stringify({ id: 'c_1', at, do: 'reserve', job: 'j', role: 'write', model: S, cost: 1.4 })}\n`)
  expect(spend.spent('j')).toEqual({ lesson: 0, month: 0, total: 0, unknown: 1 })
  fs.appendFileSync(f, `${JSON.stringify({ id: 'c_1', at, do: 'settle', cost: 1.4 })}\n`)
  expect(spend.spent('j').total).toBeCloseTo(1.4)
  await spend.settle('c_1', S, null)
  expect(spend.spent('j')).toEqual({ lesson: 0, month: 0, total: 0, unknown: 1 })
  fs.appendFileSync(f, '{"id":"c_x","at":"2026-06-1')
  await pay('j', 0.1)
  expect(new Spend(dir, () => now).spent('j').total).toBeCloseTo(0.1)
})
test('a lock left by a crash does not stop spending for good', async () => {
  const lock = path.join(dir, 'lock')
  fs.writeFileSync(lock, '')
  fs.utimesSync(lock, new Date(0), new Date(0))
  expect(await refused(spend.begin('j', 'x', S))).toBe('made')
})
test('without credits that are known to be there, or with a file that cannot be read, no call is made', async () => {
  const f = path.join(dir, 'credits.json')
  for (const text of [null, '{"amount": 50', '{}', '{"amount":"lots"}', '{"amount":-1}']) {
    if (text === null) fs.rmSync(f); else fs.writeFileSync(f, text)
    expect(spend.credits()).toBeNull()
    expect(await refused(spend.begin('j', 'x', S))).toBe('month')
  }
  expect(fs.existsSync(path.join(dir, 'spend.jsonl'))).toBe(false)
})
