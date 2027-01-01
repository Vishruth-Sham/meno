import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { Gateway } from '../../server/learn/gateway.ts'
import { Tutor } from '../../server/learn/tutor.ts'
import { Store } from '../../server/store.ts'
import type { BoxEvent } from '../../shared/api.ts'
import { personal } from '../../server/lessons/chapter.ts'
import { scripted, type Script } from '../pretend.ts'
import { pretendMaker } from '../pretendLessons.ts'

let root: string, store: Store, tutor: Tutor, chat: string, clock: number, script: Script, seen: { role: string; text: string }[], route: 'login' | 'api'
beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-sets-')); clock = new Date(2026, 5, 1, 9).getTime(); script = {}; seen = []; route = 'login'
  store = await Store.open(root, { sync: false })
  const maker = pretendMaker({}, 0, seen)
  tutor = new Tutor(store, new Gateway(scripted(new Proxy(script, { get: (t, k) => t[k as keyof Script] })), undefined, () => clock), () => clock, { ...maker, settings: () => ({ ...maker.settings(), route }) })
  chat = await tutor.chatNow()
})
afterEach(async () => { await tutor.close(); await store.close(); fs.rmSync(root, { recursive: true, force: true }) })
/** Asks for them, and presses Write. */
async function write(text: string): Promise<string> { await say(text); const id = beside(); await tutor.outlines.write(id); await tutor.idle(); return id }
const beside = (): string => { const b = bits().find((x) => x.kind === 'page'); return b?.kind === 'page' ? b.page.slice(8) : '' }
async function say(text: string): Promise<string[]> { const out: BoxEvent[] = []; await tutor.box(chat, text, (e) => out.push(e)); clock += 60_000; const r = out.findLast((x) => x.type === 'reply'); return r?.type === 'reply' ? r.parts : [] }
const folders = () => (store.view()?.groups ?? []).map((g) => ({ name: g.name, pages: g.pages.map((p) => tutor.notes.title(p)) }))
const bits = () => tutor.talk(chat).threads.at(-1)!.turns.at(-1)!.bits ?? []
const told = () => seen.filter((x) => x.role === 'write').map((x) => x.text)

describe('where they go', () => {
  const one = 'write a lesson on Rate limiter'
  test('never in a folder that only happens to be there', async () => {
    await tutor.notes.side.create('hi')
    script.shelf = () => JSON.stringify({ subject: 1, name: null, confidence: 0.3 })
    await write(one)
    expect(folders()).toEqual([{ name: 'hi', pages: [] }, { name: 'Machine learning', pages: ['Rate limiter'] }])
  })
  test('nor in one that is on nothing, however sure the model is', async () => {
    await tutor.notes.side.create('hi')
    script.shelf = () => JSON.stringify({ on: [null], subject: 1, name: null, confidence: 0.95 })
    await write(one)
    expect(folders()[1]).toEqual({ name: 'Machine learning', pages: ['Rate limiter'] })
  })
  test('in the folder on that field, also when it has another name', async () => {
    await tutor.notes.side.create('ML prep')
    script.shelf = () => JSON.stringify({ subject: 1, name: null, confidence: 0.9 })
    await write(one)
    expect(folders()).toEqual([{ name: 'ML prep', pages: ['Rate limiter'] }])
  })
  test('in one called after the field when no model answers', async () => {
    await tutor.notes.side.create('hi')
    script.shelf = () => new Error('no')
    await write(one)
    expect(folders()[1]).toEqual({ name: 'Machine learning', pages: ['Rate limiter'] })
  })
})

test('what is known about them, what was agreed and the chat reach whoever writes', async () => {
  await tutor.you.setGoal('Running them at scale', null)
  await tutor.you.setSubject('Databases', { level: 'solid', words: 'I run them at work' }, null)
  await say('why do queues help?')
  await write('lessons URL shortener, Rate limiter in Distributed systems')
  await tutor.lessons!.idle()
  const [t] = told()
  for (const x of ['TOPIC: URL shortener, in Distributed systems', 'Scaling: Scaling of URL shortener', 'What sets URL shortener apart', 'Running them at scale', 'I run them at work', 'As hard as an exam.', 'why do queues help?']) expect(t).toContain(x)
  // Nothing of it goes to a search.
  expect(seen.filter((x) => x.role === 'search').map((x) => x.text).join()).not.toContain('Exams')
})

describe('stopping', () => {
  const page = (title: string) => store.all().find((p) => p.title === title)!.id
  const making = (title: string) => tutor.talk(page(title)).making
  const slow = async () => {
    await tutor.close()
    const maker = pretendMaker({}, 25, seen)
    tutor = new Tutor(store, new Gateway(scripted(script), undefined, () => clock), () => clock, { ...maker, settings: () => ({ ...maker.settings(), route }) })
  }
  const until = async (ok: () => boolean) => { for (let i = 0; !ok() && i < 400; i++) await new Promise((r) => setTimeout(r, 5)); expect(ok()).toBe(true) }
  test('from Chat: all of them, what is written can be read, a restart begins none, and they go on from there', async () => {
    await slow()
    await write('lessons URL shortener, Rate limiter in Distributed systems')
    await until(() => store.read(page('URL shortener')).text.includes('## Scaling'))
    const text = () => store.read(page('URL shortener')).text
    expect(text()).toMatch(/\*Not checked yet\. [23] of 3 pages of this lesson are written\.\*/)
    expect(making('URL shortener')?.can).toBe('stop')
    expect((await say('stop the lessons')).join(' ')).toContain('Stopped: URL shortener, Rate limiter.')
    expect(making('URL shortener')).toMatchObject({ step: 'Stopped before it was finished.', of: 0, can: 'go' })
    expect(making('Rate limiter')).toMatchObject({ step: 'Stopped before it was finished.', can: 'go' })
    expect(tutor.lessons!.all()).toEqual([])
    const asked = seen.length, was = text()
    tutor.lessons!.resume(); await tutor.lessons!.idle()
    expect([seen.length, text()]).toEqual([asked, was])
    expect((await say('stop the lessons')).join(' ')).not.toContain('Stopped:')
    await say('carry on with the lessons')
    await tutor.lessons!.idle()
    for (const t of ['URL shortener', 'Rate limiter']) { expect(tutor.files.lesson(page(t)).status).toBe('review'); expect(making(t)).toBeNull(); expect(store.read(page(t)).text).not.toContain('Not checked yet') }
    expect(text().match(/## Requirements/g)).toHaveLength(1)
    // The part that was there already was not written again.
    const again = seen.filter((x) => x.role === 'write' && x.text.includes('TOPIC: URL shortener'))
    expect(again).toHaveLength(2)
    expect(again[1]!.text.split('Go on with these')[1]!.split('=====')[0]).not.toContain('Requirements')
  })
  test('one that is stopped lets the next one begin, and never loses pages when it goes on', async () => {
    await slow()
    await write('lessons URL shortener, Rate limiter in Distributed systems')
    await until(() => store.read(page('URL shortener')).text.includes('## Scaling'))
    expect(await tutor.lessons!.halt(page('URL shortener'))).toBe(true)
    await tutor.lessons!.idle()
    expect(tutor.files.lesson(page('Rate limiter')).status).toBe('review')
    let least = 9
    const off = setInterval(() => { least = Math.min(least, store.read(page('URL shortener')).text.match(/^## /gm)?.length ?? 0) }, 2)
    expect(await tutor.lessons!.goOn(page('URL shortener'))).toBe(true)
    await tutor.lessons!.idle(); clearInterval(off)
    expect(least).toBeGreaterThanOrEqual(2)
    expect(await tutor.lessons!.halt(page('URL shortener'))).toBe(false)
  })
  test('adding to a finished lesson can be stopped, and the lesson stays as it was', async () => {
    await slow()
    await write('write a lesson on trees'); await tutor.lessons!.idle()
    const [p] = store.all().filter((x) => x.kind === 'lesson').map((x) => x.id), was = store.read(p!).text
    expect(await tutor.lessons!.patch(p!, 'pruning')).toBe('started')
    await until(() => tutor.talk(p!).making?.can === 'stop')
    expect(await tutor.lessons!.halt(p!)).toBe(true)
    expect([store.read(p!).text, tutor.talk(p!).making, tutor.files.lesson(p!).status]).toEqual([was, null, 'review'])
  })
})

test('what is searched for never holds what is known of the person', () => {
  const b = { topic: 'Rate limiter, in Distributed systems', shown: [], unknown: [], notes: '', about: 'Hold 1 million users to 100 requests a minute.', who: 'They work at a small bank in Delft and have an exam on 3 June.\nHold 1 million users to 100 requests a minute.' }
  expect(['token bucket algorithm refill rate', 'limiter for 100 requests a minute'].map((q) => personal(q, b))).toEqual([false, false])
  expect(['rate limiter for a small bank in Delft', 'exam June 3 rate limiter'].map((q) => personal(q, b))).toEqual([true, true])
})
test('all of them are stopped at once, and none begins in between', async () => {
  await tutor.close()
  const maker = pretendMaker({}, 25, seen)
  tutor = new Tutor(store, new Gateway(scripted(script), undefined, () => clock), () => clock, { ...maker, settings: () => ({ ...maker.settings(), route }) })
  await write('lessons URL shortener, Rate limiter, Chat app in Distributed systems')
  const [first] = store.all().filter((p) => p.kind === 'lesson')
  expect(tutor.talk(first!.id).making?.all).toBe(3)
  await tutor.lessons!.haltAll(); await tutor.lessons!.idle()
  expect(tutor.lessons!.going().map((x) => [x.stop, x.go])).toEqual([[false, true], [false, true], [false, true]])
  // Asked to go on while it is being stopped, it is stopped first and then goes on.
  await tutor.lessons!.goOn(first!.id)
  const both = await Promise.all([tutor.lessons!.halt(first!.id), tutor.lessons!.goOn(first!.id)])
  expect(both).toEqual([true, true])
  await tutor.lessons!.idle()
  expect(tutor.files.lesson(first!.id).status).toBe('review')
})
