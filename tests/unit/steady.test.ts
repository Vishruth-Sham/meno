/** What happens to lessons and chats when Claude, the API or the connection fails for a while. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { z } from 'zod'
import { Gateway, ModelError, loginLine, type Backend } from '../../server/learn/gateway.ts'
import { Tutor } from '../../server/learn/tutor.ts'
import { readPage } from '../../server/lessons/login.ts'
import { maker, type Maker } from '../../server/lessons/jobs.ts'
import { AGAIN, ApiModels } from '../../server/lessons/models.ts'
import { Spend } from '../../server/lessons/spend.ts'
import { Store } from '../../server/store.ts'
import { scripted } from '../pretend.ts'
import { pretendApi, pretendPlan, type Api, type Mood } from '../pretendCredits.ts'
import { PAGES, pretendRun, settings, type Script } from '../pretendLessons.ts'

let dir: string, store: Store, tutor: Tutor, api: Api, now: number, mood: (n: number) => Mood, script: Script
/** What the plan answers with, while something is wrong with it. */
let trouble: () => ModelError | null
let plan: { role: string; text: string }[], refused: number
async function open() {
  store = await Store.open(path.join(dir, 'notes'), { sync: false })
  const inner = (signal: AbortSignal) => { const m = pretendPlan(() => false, plan, script, signal), may = () => { const e = trouble(); if (e) { refused++; throw e } }; return { ask: async (a: never) => { may(); return m.ask(a) }, long: async (a: never) => { may(); return m.long(a) }, page: (u: string) => m.page(u) } }
  const made: Maker = { ...maker(new Spend(path.join(dir, 'spend'), () => now), api.client, inner as never), settings: () => ({ ...settings(), route: 'login' }), ready: () => true, run: pretendRun }
  tutor = new Tutor(store, new Gateway(scripted(), undefined, () => now), () => now, made)
}
const credits = () => fs.writeFileSync(path.join(dir, 'spend', 'credits.json'), JSON.stringify({ amount: 50 }))
beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-steady-')); fs.mkdirSync(path.join(dir, 'spend'))
  now = Date.UTC(2026, 5, 20); mood = () => 'fine'; script = {}; plan = []; trouble = () => null; refused = 0
  vi.spyOn(console, 'error').mockImplementation(() => {}); vi.stubEnv('MENO_LESSONS', '')
  api = await pretendApi((n) => mood(n), script); await open()
})
afterEach(async () => { vi.useRealTimers(); await tutor.close(); await store.close(); await api.close(); vi.restoreAllMocks(); vi.unstubAllEnvs(); fs.rmSync(dir, { recursive: true, force: true }) })
const SET = ['trees', 'forests', 'boosting', 'bagging']
async function set() { const all: string[] = []; for (const t of SET) all.push(await tutor.lessons!.start(t)); await tutor.lessons!.idle(); return all }
const step = (p: string) => tutor.lessons!.making(p)?.step ?? null
const written = (p: string) => tutor.files.lesson(p).status === 'review' && Object.keys(PAGES).every((t) => store.read(p).text.split(`## ${t}\n`).length === 2)

test('while Claude is overloaded lessons wait, and none is given up', async () => {
  trouble = () => new ModelError('failed', 'server_error')
  const all = await set()
  expect(all.map(step)).toEqual(SET.map(() => 'Paused. Claude cannot answer just now.'))
  trouble = () => null
  tutor.lessons!.resume(); await tutor.lessons!.idle()
  expect(all.every(written)).toBe(true)
})
test('at the limit one lesson finds out, and the others do not ask as well', async () => {
  trouble = () => new ModelError('limit', undefined, now + 3600_000)
  const all = await set()
  refused = 0; tutor.lessons!.resume(); await tutor.lessons!.idle()
  expect(all.map(step)).toEqual(SET.map(() => 'Paused. Claude is at its limit for now.'))
  expect(refused).toBe(1)
})
test('a lesson that waits is not shown as one that is being written', async () => {
  trouble = () => new ModelError('limit', undefined, now + 3600_000)
  await set()
  expect(tutor.lessons!.all()).toEqual([])
})
test('they go on within a minute of the time the limit ends', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  await tutor.close(); await store.close(); await open()
  trouble = () => new ModelError('limit', undefined, now + 20 * 60_000)
  const p = await tutor.lessons!.start('trees'); await tutor.lessons!.idle()
  trouble = () => null
  for (let i = 0; i < 19; i++) { now += 60_000; vi.advanceTimersByTime(60_000); await tutor.lessons!.idle() }
  expect(written(p)).toBe(false)
  for (let i = 0; i < 2; i++) { now += 60_000; vi.advanceTimersByTime(60_000); await tutor.lessons!.idle() }
  expect(written(p)).toBe(true)
})
test('a lesson that gets further each time is not given up for failing twice', async () => {
  let n = 0, late = 0
  // Now and then a question is not answered in time, which passes when it is asked again.
  trouble = () => (++n % 2 === 0 && ++late ? new ModelError('timeout') : null)
  const p = await tutor.lessons!.start('trees'); await tutor.lessons!.idle()
  expect([step(p), written(p)]).toEqual([null, true])
  expect(late).toBeGreaterThan(0)
})
test('a section that never comes stops the lesson, and what came before it is kept', async () => {
  script.write = (title) => (title === 'In real work' ? new ModelError('timeout') : PAGES[title]!)
  const p = await tutor.lessons!.start('trees'); await tutor.lessons!.idle()
  expect(step(p)).toBe('Meno could not finish this lesson.')
  expect(store.read(p).text).toContain('## The idea')
  expect(plan.filter((x) => x.role === 'write').length).toBeLessThanOrEqual(3)
})
test('one that gets nowhere is given up after two tries', async () => {
  trouble = () => new ModelError('timeout')
  const p = await tutor.lessons!.start('trees'); await tutor.lessons!.idle()
  expect(step(p)).toBe('Meno could not finish this lesson.')
})
/** An API that turns everything away and says how long to wait. */
const turned = (seconds: number, signal?: AbortSignal) => { const x = { n: 0 }; return { x, m: new ApiModels(new Spend(path.join(dir, 'spend'), () => now), 'j', signal, () => Object.assign(api.client(), { fetch: async () => { x.n++; return new Response(JSON.stringify({ type: 'error', error: { type: 'rate_limit_error', message: 'x' } }), { status: 429, headers: { 'content-type': 'application/json', 'retry-after': `${seconds}` } }) } })) } }
test('stopping does not wait for the next try', async () => {
  credits()
  const stop = new AbortController(), { x, m } = turned(20, stop.signal), p = m.ask({ role: 'review', writer: 'opus', system: 's', turns: [{ by: 'us', text: 'x' }], shape: z.object({}) }).then(() => 'ok', (e: ModelError) => e.why)
  await vi.waitFor(() => expect(x.n).toBe(1))
  await new Promise((r) => setTimeout(r, 50))
  stop.abort()
  expect(await Promise.race([p, new Promise((r) => setTimeout(() => r('still waiting'), 1000))])).toBe('cancelled')
  expect(x.n).toBe(1)
})
test('one connection that drops does not take lessons off the credits', async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5); const { first } = AGAIN; AGAIN.first = 5
  credits(); mood = (n) => (n === 5 ? 'shut' : 'fine')
  const p = await tutor.lessons!.start('trees'); await tutor.lessons!.idle()
  expect(written(p)).toBe(true)
  AGAIN.first = first
  expect(plan.filter((x) => x.role !== 'fetch')).toEqual([])
})
test('back after a drop, a lesson is written on the credits', async () => {
  const { first } = AGAIN; AGAIN.first = 5
  credits(); mood = () => 'shut'; trouble = () => new ModelError('offline')
  const p = await tutor.lessons!.start('trees'); await tutor.lessons!.idle()
  expect(step(p)).toBe('Paused. There is no connection.')
  mood = () => 'fine'; trouble = () => null; plan.length = 0
  tutor.lessons!.resume(); await tutor.lessons!.idle(); AGAIN.first = first
  expect([written(p), plan.filter((x) => x.role !== 'fetch')]).toEqual([true, []])
})
test('with the plan at its limit for hours, lessons go on as soon as the API is back', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  await tutor.close(); await store.close(); await open()
  credits(); mood = () => 'overloaded'; const end = now + 5 * 3600_000
  trouble = () => new ModelError('limit', undefined, end)
  const p = await tutor.lessons!.start('trees'); await tutor.lessons!.idle()
  mood = () => 'fine'
  for (let i = 0; i < 12; i++) { now += 60_000; vi.advanceTimersByTime(60_000); await tutor.lessons!.idle() }
  expect(written(p)).toBe(true)
})
test('once one lesson gets through, the others go on at once', async () => {
  trouble = () => new ModelError('limit', undefined, now + 3600_000)
  const all = await set()
  trouble = () => null
  await tutor.lessons!.goOn(all[3]!); await tutor.lessons!.idle()
  expect(all.every(written)).toBe(true)
})
test('one that never gets past a busy Claude is given up in the end, and says why', async () => {
  trouble = () => new ModelError('failed', 'server_error')
  const p = await tutor.lessons!.start('trees'); await tutor.lessons!.idle()
  for (let i = 0; i < 12; i++) { tutor.lessons!.resume(); await tutor.lessons!.idle() }
  expect(step(p)).toBe('Stopped. Claude could not answer for hours.')
})
test('offline is said each time, and an old answer does not end a limit', async () => {
  let answer: (t: string) => Promise<string> = async () => { throw new ModelError('offline') }
  const back: Backend = () => ({ ask: (t) => answer(t), clear: async () => {}, close: () => {} }), g = new Gateway(back, undefined, () => now)
  const ask = (text: string) => g.run({ role: 'talk', system: 's', text }).catch((e: ModelError) => e.why)
  for (let i = 0; i < 5; i++) expect(await ask('x')).toBe('offline')
  let free = () => {}
  answer = (t) => (t === 'old' ? new Promise((r) => { free = () => r('done') }) : Promise.reject(new ModelError('limit', undefined, now + 3600_000)))
  const old = ask('old')
  expect(await ask('x')).toBe('limit')
  free()
  expect([await old, g.limit('talk')]).toEqual(['done', { until: now + 3600_000 }])
  g.close()
})
test('told to wait for an hour, it does not ask again a minute later', async () => {
  credits()
  const { x, m } = turned(3600)
  const p = m.ask({ role: 'review', writer: 'opus', system: 's', turns: [{ by: 'us', text: 'x' }], shape: z.object({}) }).then(() => 'ok', (e: ModelError) => e.why)
  expect(await Promise.race([p, new Promise((r) => setTimeout(() => r('still waiting'), 1500))])).toBe('limit')
  expect(x.n).toBe(1)
})
test('a page that could not be read for want of a connection is not taken for one that has nothing', async () => {
  const dns = await import('node:dns')
  vi.spyOn(dns.default, 'lookup').mockImplementation(((...a: unknown[]) => (a.at(-1) as (e: Error) => void)(Object.assign(new Error('x'), { code: 'ENOTFOUND' }))) as never)
  expect(await readPage('https://example.com/a').then((x) => x, (e: ModelError) => e.why)).toBe('offline')
})
test('somebody who asks finds out that the limit is over before it was to end', async () => {
  let answer: () => string = () => { throw new ModelError('limit', undefined, now + 86_400_000) }
  const back: Backend = () => ({ ask: async () => answer(), clear: async () => {}, close: () => {} }), g = new Gateway(back, undefined, () => now)
  const ask = (behind = false) => g.run({ role: 'talk', system: 's', text: 'x', behind }).catch((e: ModelError) => e.why)
  expect(await ask()).toBe('limit')
  answer = () => 'yes'
  now += 6 * 60_000
  expect([await ask(true), await ask(), await ask(true)]).toEqual(['limit', 'yes', 'yes'])
  g.close()
})
test('without a connection a chat says so in seconds', async () => {
  const env = { PATH: process.env.PATH!, HOME: dir, TMPDIR: os.tmpdir(), ANTHROPIC_API_KEY: 'pretend', ANTHROPIC_BASE_URL: 'http://127.0.0.1:1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }
  const g = new Gateway((m, s, r, t) => loginLine(m, s, r, t, undefined, env), undefined, undefined, async () => null), from = performance.now()
  expect(await g.run({ role: 'talk', system: 's', text: 'x' }).catch((e: ModelError) => e.why)).toBe('offline')
  expect(performance.now() - from).toBeLessThan(20_000)
  g.close()
}, 30_000)
