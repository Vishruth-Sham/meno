import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Gateway } from '../../server/learn/gateway.ts'
import { Tutor } from '../../server/learn/tutor.ts'
import { Credits, type LessonsPay } from '../../server/lessons/credits.ts'
import { maker, type Maker } from '../../server/lessons/jobs.ts'
import { AGAIN, SILENT } from '../../server/lessons/models.ts'
import { Spend } from '../../server/lessons/spend.ts'
import { Store } from '../../server/store.ts'
import { scripted } from '../pretend.ts'
import { pretendApi, pretendPlan, type Api, type Mood } from '../pretendCredits.ts'
import { PAGES, pretendRun, settings, type Script } from '../pretendLessons.ts'

let dir: string, store: Store, tutor: Tutor, api: Api, now: number, mood: (n: number) => Mood, full: boolean, script: Script
let plan: { role: string; text: string }[], made: Maker
const credits = (c: object = {}) => fs.writeFileSync(path.join(dir, 'spend', 'credits.json'), JSON.stringify({ amount: 50, ...c }))
const pays = (): LessonsPay => made.pays()
async function open() {
  store = await Store.open(path.join(dir, 'notes'), { sync: false })
  made = { ...maker(new Spend(path.join(dir, 'spend'), () => now), api.client, (signal) => pretendPlan(() => full, plan, script, signal)), settings: () => ({ ...settings(), route: 'login' }), ready: () => true, run: pretendRun }
  tutor = new Tutor(store, new Gateway(scripted()), Date.now, made)
}
const silent = { ...SILENT }, again = { ...AGAIN }
/** A silence that a test can wait for, and that a busy Mac does not fall into by itself. */
const hush = () => Object.assign(SILENT, { first: 800 })
beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-credits-')); fs.mkdirSync(path.join(dir, 'spend'))
  now = Date.UTC(2026, 5, 20); mood = () => 'fine'; full = false; script = {}; plan = []
  vi.spyOn(console, 'error').mockImplementation(() => {}); vi.stubEnv('MENO_LESSONS', '')
  Object.assign(AGAIN, { first: 5 }); credits(); api = await pretendApi((n) => mood(n), script); await open()
})
afterEach(async () => { Object.assign(SILENT, silent); Object.assign(AGAIN, again); await tutor.close(); await store.close(); await api.close(); vi.restoreAllMocks(); vi.unstubAllEnvs(); fs.rmSync(dir, { recursive: true, force: true }) })

async function lesson(topic = 'decision trees'): Promise<string> { const p = await tutor.lessons!.start(topic); await tutor.lessons!.idle(); return p }
/** What was written, by whoever wrote it. */
const wrote = () => [...plan, ...api.answered].filter((x) => x.role === 'final')
/** Every section is there once, and it was finished once, whoever wrote it. */
function whole(p: string) {
  const text = store.read(p).text
  expect(tutor.files.lesson(p).status).toBe('review')
  for (const t of Object.keys(PAGES)) expect(text.split(`## ${t}\n`)).toHaveLength(2)
  expect(wrote().length).toBeGreaterThan(0)
}

test('a lesson is written on the credits, and what it took is counted', async () => {
  whole(await lesson())
  expect(plan.filter((x) => x.role !== 'fetch')).toEqual([])
  const { by, credits: c } = pays()
  expect([by, c!.amount, c!.why, c!.next]).toEqual(['credits', 50, null, '2026-07-01T00:00:00.000Z'])
  expect(c!.used).toBeGreaterThan(0)
  expect(c!.used).toBeCloseTo(made.spend.spent().total)
})
test('without credits that are known to be there, the API is never asked', async () => {
  fs.rmSync(path.join(dir, 'spend', 'credits.json'))
  whole(await lesson())
  expect(api.asked()).toBe(0)
  expect(pays()).toEqual({ by: 'plan', credits: null })
})
test('a copy that is kept off the key never asks it either', async () => {
  vi.stubEnv('MENO_LESSONS', 'login')
  whole(await lesson())
  expect(api.asked()).toBe(0)
  expect(pays().by).toBe('plan')
})
for (const [what, why] of [['empty', 'none'], ['unpaid', 'none'], ['capped', 'none'], ['key', 'key'], ['forbidden', 'key'], ['shut', 'down'], ['hang', 'down'], ['cut', 'down'], ['bad', 'down']] as const) {
  test(`${what}: a lesson that is half written goes on with the plan`, async () => {
    if (what === 'hang') hush()
    mood = (n) => (n < 4 ? 'fine' : what)
    whole(await lesson())
    expect(api.answered.length).toBeGreaterThanOrEqual(4)
    expect(plan.some((x) => x.role !== 'fetch')).toBe(true)
    expect([pays().by, pays().credits!.why]).toEqual(['plan', why])
    // Once it is known, it is left alone.
    const asked = api.asked()
    await lesson('random forests')
    expect(api.asked()).toBe(asked)
  })
}
for (const what of ['busy', 'overloaded', 'broken'] as const) {
  test(`${what}: it is asked twice more, and then the plan goes on`, async () => {
    mood = (n) => (n < 4 ? 'fine' : what)
    whole(await lesson())
    expect(pays().credits!.why).toBe('down')
  })
}
test('one answer that was no use is only that one', async () => {
  mood = (n) => (n === 3 || n === 7 ? 'bad' : 'fine')
  whole(await lesson())
  expect(plan.filter((x) => x.role !== 'fetch')).toHaveLength(2)
  expect(pays().by).toBe('credits')
})
test('they are used again after the trouble, and in the next month', async () => {
  mood = () => 'shut'
  await lesson()
  expect(pays().credits!.why).toBe('down')
  mood = () => 'empty'; now += 11 * 60_000
  await lesson('random forests')
  expect(pays().credits!.why).toBe('none')
  mood = () => 'fine'; now = Date.UTC(2026, 6, 3)
  expect(pays().by).toBe('credits')
  plan.length = 0
  await lesson('boosting')
  expect(plan.filter((x) => x.role !== 'fetch')).toEqual([])
})
test('Meno stops by its own count, and also in the middle of a lesson', async () => {
  credits({ amount: 0.02 })
  whole(await lesson())
  // What was running when it was reached is finished, and nothing more is begun.
  expect(made.spend.spent().total).toBeGreaterThanOrEqual(0.02)
  expect(made.spend.spent().total).toBeLessThan(0.1)
  expect(plan.filter((x) => x.role !== 'fetch').length).toBeGreaterThan(0)
  expect([pays().by, pays().credits!.why]).toEqual(['plan', 'up'])
})
test('a lesson that took its part goes on with the plan, and the next one has the credits', async () => {
  credits({ lesson: 0.02 })
  const c = new Credits(made.spend)
  expect(c.can('a')).toBe(true)
  whole(await lesson())
  expect(pays().by).toBe('credits')
  expect(plan.filter((x) => x.role !== 'fetch').length).toBeGreaterThan(0)
  const before = api.asked()
  await lesson('random forests')
  expect(api.asked()).toBeGreaterThan(before)
})
test('with both used up it waits as it always did, and then goes on where it was', async () => {
  mood = (n) => (n < 5 ? 'fine' : 'empty'); full = true
  const p = await lesson()
  expect(tutor.lessons!.making(p)!.step).toBe('Paused. Claude is at its limit for now.')
  full = false
  tutor.lessons!.resume(); await tutor.lessons!.idle()
  whole(p)
})
test('and after a restart, in the new month, on the credits', async () => {
  mood = (n) => (n < 5 ? 'fine' : 'empty'); full = true
  const p = await lesson()
  await tutor.close(); await store.close()
  mood = () => 'fine'; now = Date.UTC(2026, 6, 3)
  await open(); tutor.lessons!.resume(); await tutor.lessons!.idle()
  whole(p)
  expect(plan.filter((x) => x.role !== 'fetch')).toEqual([])
})
test('stopped by them, nothing is asked of the plan instead', async () => {
  const p = await tutor.lessons!.start('decision trees')
  await vi.waitFor(() => expect(api.asked()).toBeGreaterThan(0), { interval: 1 })
  await tutor.lessons!.halt(p)
  expect(plan.filter((x) => x.role !== 'fetch')).toEqual([])
  expect(tutor.lessons!.making(p)!.can).toBe('go')
})
const SET = Array.from({ length: 6 }, (_, i) => `subject ${i + 1}`)
async function set(): Promise<string[]> { const all: string[] = []; for (const t of SET) all.push(await tutor.lessons!.start(t)); await tutor.lessons!.idle(); return all }
function allWhole(all: string[]) {
  for (const p of all) { expect(tutor.files.lesson(p).status).toBe('review'); for (const t of Object.keys(PAGES)) expect(store.read(p).text.split(`## ${t}\n`)).toHaveLength(2) }
  expect(wrote()).toHaveLength(SET.length)
}
test('a whole set that reaches the limit in the middle is finished by the plan, and takes no more than what was running', async () => {
  credits({ amount: 0.1 })
  allWhole(await set())
  expect(made.spend.spent().total).toBeLessThan(0.2)
  expect([wrote().length > 0, pays().by, pays().credits!.why]).toEqual([true, 'plan', 'up'])
  expect(api.answered.length).toBeGreaterThan(0)
})
test('a whole set with credits and plan both used up in the middle waits, and then goes on where it was', async () => {
  mood = (n) => (n < 14 ? 'fine' : 'empty'); full = true
  const all = await set()
  expect(all.some((p) => tutor.files.lesson(p).status === 'review')).toBe(true)
  expect(all.filter((p) => tutor.lessons!.making(p)?.step === 'Paused. Claude is at its limit for now.').length).toBeGreaterThan(0)
  full = false
  tutor.lessons!.resume(); await tutor.lessons!.idle()
  allWhole(all)
})
test('refused in the last hour of a month, they are tried again in the first of the next', async () => {
  now = Date.UTC(2026, 5, 30, 23); mood = () => 'empty'
  await lesson()
  expect(pays().credits!.why).toBe('none')
  now = Date.UTC(2026, 6, 1, 0, 30)
  expect([pays().by, pays().credits!.next]).toEqual(['credits', '2026-08-01T00:00:00.000Z'])
})
test('when what was spent cannot be read, the plan writes it', async () => {
  fs.rmSync(path.join(dir, 'spend', 'spend.jsonl'), { force: true }); fs.mkdirSync(path.join(dir, 'spend', 'spend.jsonl'))
  whole(await lesson())
  expect(api.asked()).toBe(0)
  expect(pays()).toEqual({ by: 'plan', credits: null })
})
test('an answer that has begun may take longer than that', async () => {
  hush(); mood = (n) => (n === 3 ? 'long' : 'fine')
  whole(await lesson())
  expect(plan.filter((x) => x.role !== 'fetch')).toEqual([])
})
