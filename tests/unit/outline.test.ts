import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { Gateway } from '../../server/learn/gateway.ts'
import { Tutor } from '../../server/learn/tutor.ts'
import { Store } from '../../server/store.ts'
import type { BoxEvent } from '../../shared/api.ts'
import type { OutlineRow } from '../../shared/outline.ts'
import { scripted, type Script } from '../pretend.ts'
import { FACT, pretendMaker, type Script as LessonScript } from '../pretendLessons.ts'

let root: string, store: Store, tutor: Tutor, chat: string, clock: number, script: Script, lessonsSay: LessonScript, seen: { role: string; text: string }[], route: 'login' | 'api'
const open = async (slow = 0) => {
  const maker = pretendMaker(lessonsSay, slow, seen)
  tutor = new Tutor(store, new Gateway(scripted(new Proxy(script, { get: (t, k) => t[k as keyof Script] })), undefined, () => clock), () => clock, { ...maker, settings: () => ({ ...maker.settings(), route }) })
}
const again = async (slow = 0) => { await tutor.close(); await open(slow) }
beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-outline-')); clock = new Date(2026, 5, 1, 9).getTime(); script = {}; lessonsSay = {}; seen = []; route = 'login'
  store = await Store.open(root, { sync: false })
  await open()
  chat = await tutor.chatNow()
})
afterEach(async () => { await tutor.close(); await store.close(); fs.rmSync(root, { recursive: true, force: true }) })
async function say(text: string, beside?: string): Promise<string> { const out: BoxEvent[] = []; await tutor.box(chat, text, (e) => out.push(e), beside ? { beside } as never : undefined); clock += 60_000; const r = out.findLast((x) => x.type === 'reply'); return r?.type === 'reply' ? r.parts.join(' ') : '' }
const cards = () => (tutor.talk(chat).threads.flatMap((t) => t.turns).flatMap((t) => t.bits ?? [])).flatMap((b) => (b.kind === 'page' ? [b] : []))
const id = () => cards().at(-1)!.page.slice(8)
const view = () => tutor.outlines.view(id())
const names = (all: { name: string }[] = view().rows) => all.map((r) => r.name)
const row = (name: string): OutlineRow => view().rows.find((r) => r.name === name)!
const lessons = () => store.all().filter((p) => p.kind === 'lesson').map((p) => p.title)
const page = (title: string) => store.all().find((p) => p.title === title)!.id
const heads = (p: string) => [...store.read(p).text.matchAll(/^## (.*)$/gm)].map((m) => m[1])
const until = async (ok: () => boolean) => { for (let i = 0; !ok() && i < 600; i++) await new Promise((r) => setTimeout(r, 5)); expect(ok()).toBe(true) }
const done = async () => { await tutor.lessons!.idle(); await tutor.idle() }
const SET = 'lessons Basics, Trees, Clustering in Machine learning besides Forests'

describe('an outline', () => {
  test('is made first, for several and for one, and nothing is written', async () => {
    expect(await say(SET)).toBe('Here they are.')
    expect(cards()).toMatchObject([{ kind: 'page', title: 'Machine learning exercises', made: true, outline: '3 exercises' }])
    expect(view()).toMatchObject({ one: false, kind: 'exercise', parts: [{ name: 'Requirements' }, { name: 'Scaling' }, { name: 'Trade-offs' }], out: [{ name: 'Forests' }], written: null, going: false, can: true, chat })
    expect(row('Trees').cells.map(({ part, text }) => ({ part, text }))).toEqual([{ part: 'Requirements', text: 'Requirements of Trees' }, { part: 'Scaling', text: 'Scaling of Trees' }, { part: 'Trade-offs', text: 'Trade-offs of Trees' }])
    // What does not apply says so, and the basics have parts of their own.
    expect(row('Clustering').cells[1]).toEqual({ part: 'Scaling', text: 'Nothing to scale', none: true })
    expect(row('Basics').cells.map((c) => c.part)).toEqual(['Words', 'Measures'])
    expect(await say('write a lesson on hash maps')).toBe('Here it is.')
    expect(view()).toMatchObject({ one: true, title: 'hash maps', parts: [], rows: [{ name: 'The idea', line: 'What The idea says' }, { name: 'Where people trip' }, { name: 'In real work' }] })
    expect(cards().at(-1)).toMatchObject({ outline: '3 parts' })
    expect([lessons(), seen]).toEqual([[], []])
  })
  test('has as many as they asked for, and what is over is on offer', async () => {
    await say('2: lessons A one, B two, C three in Maths')
    expect([names(), names(view().out)]).toEqual([['A one', 'B two'], ['C three']])
  })
  test('is kept: after a restart it stands as it was, with what was changed by hand', async () => {
    await say(SET)
    const o = id()
    await tutor.outlines.takeOut(o, row('Trees').id)
    await tutor.outlines.putBack(o, view().out.find((r) => r.name === 'Forests')!.id)
    await again()
    expect([names(), names(view().out)]).toEqual([['Basics', 'Clustering', 'Forests'], ['Trees']])
    // It comes back where it was.
    await tutor.outlines.putBack(o, view().out[0]!.id)
    expect([names(), view().out]).toEqual([['Basics', 'Trees', 'Clustering', 'Forests'], []])
  })
  test('the last row cannot be taken out', async () => {
    await say('lessons A one, B two in Maths')
    await tutor.outlines.takeOut(id(), row('A one').id)
    expect(row('B two').off).toBe(false)
    await expect(tutor.outlines.takeOut(id(), row('B two').id)).rejects.toThrow('cannot be taken out')
  })
})

describe('changing it by talking', () => {
  test('a part for all of them is new in each, and says where it does not fit', async () => {
    await say(SET)
    expect(await say('in the outline, add Monitoring to all', `outline:${id()}`)).toContain('Monitoring does not apply to Clustering')
    expect(view().parts.at(-1)).toEqual({ name: 'Monitoring', fresh: true })
    expect(view().parts.slice(0, 3).some((p) => p.fresh)).toBe(false)
    expect(row('Trees').cells.at(-1)).toEqual({ part: 'Monitoring', text: 'Monitoring of Trees', fresh: true })
    expect(row('Clustering').cells.at(-1)).toMatchObject({ none: true, fresh: true })
    expect(row('Basics').cells).toHaveLength(2)
    // The next change takes the marks along, and nothing has begun.
    await say('in the outline, deeper on Trees')
    expect(view().parts.some((p) => p.fresh)).toBe(false)
    expect([row('Trees').line, row('Trees').fresh]).toEqual(['More on Trees', 'changed'])
    expect([lessons(), seen]).toEqual([[], []])
    // One card for it, however often it changes.
    expect(cards().filter((b) => b.made)).toHaveLength(1)
  })
  test('one instead of another stands in its place, and the change can be taken back', async () => {
    await say('lessons A one, B two, C three in Maths')
    await say('in the outline, D four instead of B two')
    expect([names(), row('D four').fresh, names(view().out)]).toEqual([['A one', 'D four', 'C three'], 'new', ['B two']])
    expect(await say('take that back')).toContain('taken back')
    expect([names(), view().out]).toEqual([['A one', 'B two', 'C three'], []])
  })
  test('when nothing comes of it, it stays as it was and that is said', async () => {
    await say(SET)
    const was = view()
    await say('in the outline, sing')
    expect(view()).toEqual(was)
  })
})

describe('Write', () => {
  test('writes every one from its parts, in their order, in one folder, and says how far it is', async () => {
    await again(8)
    await say('lessons A one, B two, C three in Maths')
    const o = id()
    await tutor.outlines.write(o)
    expect(view()).toMatchObject({ going: true, can: false, out: [], written: { done: 0, of: 3 } })
    expect(view().rows.every((r) => !r.off)).toBe(true)
    await until(() => view().written?.done === 1)
    expect([row('A one').state, row('A one').page]).toEqual(['ready', page('A one')])
    await done()
    expect(view()).toMatchObject({ going: false, can: false, written: null })
    for (const t of lessons()) expect(heads(page(t))).toEqual(['Requirements', 'Scaling', 'Trade-offs'])
    expect(store.view()?.groups.map((g) => [g.name, g.pages.length])).toEqual([['Maths', 3]])
    expect(seen.filter((x) => x.role === 'write').map((x) => /TOPIC: (.*)/.exec(x.text)?.[1])).toEqual(['A one, in Maths', 'B two, in Maths', 'C three, in Maths'])
  })
  test('what they have already stands in the list and is not written again', async () => {
    await say('write a lesson on Trees'); await tutor.outlines.write(id()); await done()
    const was = store.read(page('Trees')).text, n = seen.length
    await say('lessons Trees, Forests in Machine learning')
    expect(row('Trees')).toMatchObject({ state: 'have', page: page('Trees') })
    await tutor.outlines.write(id())
    expect(view().written).toEqual({ done: 0, of: 1 })
    await done()
    expect(store.read(page('Trees')).text).toBe(was)
    expect(seen.slice(n).filter((x) => x.role === 'write')).toHaveLength(1)
  })
  test('a change that gives a row with empty fields leaves its goal and the rest of it', async () => {
    await say('lessons A one, B two in Maths')
    const was = view().rows[0]!.plan
    script.reviser = () => JSON.stringify({ rows: [{ name: 'A one', group: '', line: 'A sharper line', goal: '', depth: '', example: '', builds: '', leaves: '', points: [], covers: {}, have: null }] })
    await tutor.outlines.change(id(), 'sharpen it', new AbortController().signal)
    expect([view().rows[0]!.line, view().rows[0]!.plan]).toEqual(['A sharper line', was])
  })
  test('a lesson is written from its goal, its example and every point, and a review holds it against them', async () => {
    await say('lessons A one, B two in Maths')
    expect(view().rows[0]).toMatchObject({ plan: { goal: 'Can explain A one', example: 'Four rows of A one' }, cells: [{ part: 'Requirements', points: ['First of Requirements of A one', 'Then the rest of Requirements'] }, {}, {}] })
    await tutor.outlines.write(id()); await done()
    for (const role of ['write', 'review', 'final']) {
      const { text } = seen.find((x) => x.role === role && x.text.includes('TOPIC: B two'))!
      for (const x of ['Goal: Can explain B two', 'Main example: Four rows of B two', 'Leaves to others: Nothing of B two', '1. Requirements: Requirements of B two\n   - First of Requirements of B two\n   - Then the rest of Requirements', '1. A one (written): What sets A one apart. Can explain A one']) expect(text).toContain(x)
      // What the other one is made of in detail is its own.
      expect(text).not.toContain('First of Requirements of A one')
    }
  })
  test('a part that does not apply gets no page, and a lesson knows the ones it leans on', async () => {
    await say(SET); await tutor.outlines.write(id()); await done()
    expect(heads(page('Clustering'))).toEqual(['Requirements', 'Trade-offs'])
    expect(heads(page('Basics'))).toEqual(['Words', 'Measures'])
    const asked = seen.filter((x) => x.role === 'write' && x.text.includes('TOPIC: Trees'))
    expect(asked[0]!.text).toContain(`[Basics](page:${page('Basics')})`)
  })
  test('stopped, it says so and goes on with the same button, and nothing is written twice', async () => {
    await again(15)
    await say('lessons A one, B two in Maths')
    await tutor.outlines.write(id())
    await until(() => heads(page('A one')).length >= 2)
    await tutor.outlines.stop(id())
    expect(view()).toMatchObject({ going: false, can: true, written: { done: 0, of: 2 }, rows: [{ state: 'stopped' }, { state: 'stopped' }] })
    const n = seen.length
    await again(); tutor.lessons!.resume(); await done()
    expect(seen).toHaveLength(n)
    await tutor.outlines.write(id()); await done()
    expect(view().rows.map((r) => r.state)).toEqual(['ready', 'ready'])
    expect(seen.findLast((x) => x.role === 'write' && x.text.includes('TOPIC: A one'))!.text).toMatch(/Go on with these, and with every one of them:\n[23]\. /)
  })
  test('carrying on in its chat leaves lessons of another chat that were stopped as they are', async () => {
    await again(15)
    await say('lessons A one, B two in Maths')
    const old = id()
    await tutor.outlines.write(old); await tutor.outlines.stop(old); await done()
    chat = await tutor.chatNow(true)
    await say('lessons C three, D four in Maths')
    await tutor.outlines.write(id())
    // Already on their way: nothing is to be done, and the old ones do not jump the line.
    const none = await say('carry on with the lessons')
    expect(none).toContain('No lesson of this chat stands still')
    expect(tutor.outlines.view(old).rows.map((r) => r.state)).toEqual(['stopped', 'stopped'])
    await tutor.outlines.stop(id())
    const some = await say('carry on with the lessons')
    expect(some).toMatch(/Being written: .*C three.*left so: .*A one/s)
    expect(tutor.outlines.view(old).rows.map((r) => r.state)).toEqual(['stopped', 'stopped'])
    await done()
    expect(view().rows.map((r) => r.state)).toEqual(['ready', 'ready'])
    expect(tutor.outlines.view(old).rows.map((r) => r.state)).toEqual(['stopped', 'stopped'])
  })
  test('while it is written, a change reaches the ones that wait, and one that was taken out is not written', async () => {
    await again(15)
    await say('lessons A one, B two, C three in Maths')
    await tutor.outlines.write(id())
    await until(() => row('A one').state === 'writing')
    await say('in the outline, add Monitoring to all')
    await say('in the outline, out C three')
    await done()
    expect(heads(page('B two'))).toContain('Monitoring')
    expect(heads(page('A one'))).not.toContain('Monitoring')
    expect(lessons()).toEqual(['A one', 'B two'])
  })
  test('one lesson: its parts are its pages, and one that is added later is the only one written', async () => {
    await say('lesson hash maps in Data structures besides Resizing')
    await say('write a lesson on hash maps')
    const o = id()
    await tutor.outlines.write(o); await done()
    const p = page('Hash maps')
    expect(heads(p)).toEqual(['The idea', 'Where people trip', 'In real work'])
    expect(view()).toMatchObject({ can: false, written: null, page: p })
    await say('in the outline, deeper on Resizing')
    expect(row('Resizing').state).toBe('plan')
    const was = store.read(p).text.replace(/v=\d+/, ''), n = seen.length
    await tutor.outlines.write(o)
    expect(view().written).toEqual({ done: 0, of: 1 })
    await done()
    expect(heads(p)).toEqual(['The idea', 'Where people trip', 'In real work', 'Resizing'])
    for (const block of was.split('\n\n').filter((b) => !b.includes('meno:'))) expect(store.read(p).text).toContain(block)
    expect(seen.slice(n).filter((x) => x.role === 'write').map((x) => /<sections>1\. (.*?)[:<]/.exec(x.text)![1])).toEqual(['Resizing'])
    // Asked for again, that is the one they get.
    await say('write a lesson on hash maps')
    expect(id()).toBe(o)
  })
  test('is ready once it is on the page, and opens there', async () => {
    await say('write a lesson on hash maps')
    const o = id()
    await tutor.outlines.takeOut(o, row('Where people trip').id)
    await tutor.outlines.write(o); await done()
    await tutor.outlines.putBack(o, view().out[0]!.id)
    await again(15)
    const early: string[] = []
    const look = setInterval(() => { const p = lessons().includes('Hash maps') ? heads(page('Hash maps')) : []; for (const r of tutor.outlines.view(o).rows) if (r.state === 'ready' && p[r.at!] !== r.name) early.push(r.name) }, 1)
    await tutor.outlines.write(o); await done()
    clearInterval(look)
    expect(early).toEqual([])
    expect(view().rows.map((r) => [r.name, r.state, r.at])).toEqual([['The idea', 'ready', 0], ['Where people trip', 'ready', 1], ['In real work', 'ready', 2]])
  })
  test('a change that is taken back leaves what is written since where it stands', async () => {
    await say('write a lesson on hash maps')
    const o = id()
    await tutor.outlines.write(o); await done()
    await say('in the outline, deeper on Resizing')
    await tutor.outlines.write(o); await done()
    const was = names()
    expect(await say('take that back')).toContain('Resizing')
    expect([names(), names(view().out)]).toEqual([was, []])
    expect(view()).toMatchObject({ can: false, written: null })
  })
  test('stopped, and Write pressed again: all of it is still written after a restart', async () => {
    await again(15)
    await say('lessons A one, B two, C three in Maths')
    await tutor.outlines.write(id())
    await until(() => row('A one').state === 'writing')
    await tutor.outlines.stop(id())
    await tutor.outlines.write(id())
    await again(); tutor.lessons!.resume(); await done()
    expect(view().rows.map((r) => r.state)).toEqual(['ready', 'ready', 'ready'])
  })
  test('one that is swapped while it waits is written in its place, and one that only comes in is not', async () => {
    await again(15)
    await say('lessons A one, B two, C three in Maths')
    await tutor.outlines.write(id())
    await until(() => row('A one').state === 'writing')
    await say('in the outline, D four instead of B two')
    expect(row('D four').state).toBe('waiting')
    await done()
    expect(view().rows.map((r) => [r.name, r.state])).toEqual([['A one', 'ready'], ['D four', 'ready'], ['C three', 'ready']])
    expect(lessons()).toEqual(['A one', 'C three', 'D four'])
    // The empty page went by itself, so there is nothing of it to undo.
    expect(store.did(/outline/)).toEqual([])
  })
  test('the same name in another subject is another lesson', async () => {
    await say('lessons Basics, Trees in Machine learning'); await tutor.outlines.write(id()); await done()
    await say('lessons Basics, Queues in Systems')
    expect(row('Basics').state).toBe('plan')
    await tutor.outlines.write(id()); await done()
    expect(view().rows.map((r) => r.state)).toEqual(['ready', 'ready'])
    expect(lessons()).toEqual(['Basics', 'Trees', 'Basics (Systems)', 'Queues'])
  })
  test('lessons that nothing is on yet stand in their outline and not among the notes', async () => {
    await again(15)
    await say('lessons A one, B two, C three in Maths')
    await tutor.outlines.write(id())
    const ahead = () => tutor.madeIn(store.tree()).flatMap((n) => (n.ahead ? [n.title] : []))
    await until(() => heads(page('A one')).length > 0)
    expect(ahead()).toEqual(['B two', 'C three'])
    await tutor.outlines.stop(id())
    expect(ahead()).toEqual(['B two', 'C three'])
    await tutor.outlines.write(id()); await done()
    expect(ahead()).toEqual([])
  })
  test('when it could not be made, there is none and one can be made after that', async () => {
    script.outliner = () => 'no'
    await say(SET)
    expect(cards()).toEqual([])
    delete script.outliner
    await say(SET)
    expect(names()).toEqual(['Basics', 'Trees', 'Clustering'])
  })
  test('said outright in the chat it begins, but never where it costs money', async () => {
    await say('lessons A one, B two in Maths')
    expect(await say('write them')).toContain('2 lessons are being written')
    await done()
    route = 'api'; await again()
    await say('lessons C three, D four in Maths')
    expect(view().costs).toBe(true)
    expect(await say('write them')).toContain('costs money')
    expect(lessons()).toEqual(['A one', 'B two'])
  })
})

describe('a lesson from before there were outlines', () => {
  const NAMES = ['What it is', 'Deep theory', 'How it works', 'History', 'Limits', 'What people ask'], WRITTEN = [0, 2, 4, 5]
  /** As such a one was left: six pages planned, the four of its core written, and the other two on offer. */
  const old = async (): Promise<string> => {
    lessonsSay.write = (title) => `${FACT[0]} Page ${title}.`
    lessonsSay.sections = NAMES
    const p = await tutor.lessons!.start('trees', null); await done()
    await (tutor.lessons as unknown as { publish: (p: string, t: string) => Promise<void> }).publish(p, String(tutor.files.lesson(p).markdown).split(/\n\n(?=## )/).filter((_, i) => WRITTEN.includes(i)).join('\n\n'))
    const [j] = store.db.all<{ id: string; data: string }>('select id, data from job'), was = JSON.parse(j!.data) as { pages: { title: string }[] }
    await store.change((db) => db.run('update job set data = ? where id = ?', JSON.stringify({ ...was, size: 'core', pages: NAMES.map((title, i) => ({ title, core: WRITTEN.includes(i) })) }), j!.id))
    seen.length = 0
    delete lessonsSay.sections
    await again()
    return p
  }
  test('is finished as it is, its outline says what was left out, and only that is written when they add it', async () => {
    const p = await old(), was = store.read(p).text
    expect(heads(p)).toEqual(WRITTEN.map((i) => NAMES[i]))
    // Nothing under its pages, and nothing going on.
    expect(tutor.talk(p).making).toBeNull()
    tutor.lessons!.resume(); await done()
    const o = await tutor.outlines.of(p), look = () => tutor.outlines.view(o)
    expect(look()).toMatchObject({ one: true, title: 'Trees', written: null, can: false, going: false, chat: '' })
    expect(look().rows.map((r) => [r.name, r.state, r.off])).toEqual(WRITTEN.map((i) => [NAMES[i], 'ready', false]))
    expect(names(look().out)).toEqual(['Deep theory', 'History'])
    expect(await tutor.outlines.of(p)).toBe(o)
    expect([store.read(p).text, seen]).toEqual([was, []])
    await tutor.outlines.putBack(o, look().out[1]!.id)
    expect(look().rows.map((r) => r.name)).toEqual(['What it is', 'How it works', 'History', 'Limits', 'What people ask'])
    expect([look().can, look().written, seen]).toEqual([true, null, []])
    await tutor.outlines.write(o)
    expect(look().written).toEqual({ done: 0, of: 1 })
    await done()
    expect(heads(p)).toEqual(['What it is', 'How it works', 'History', 'Limits', 'What people ask'])
    expect(seen.filter((x) => x.role === 'write').map((x) => /<sections>1\. (.*?)[:<]/.exec(x.text)![1])).toEqual(['History'])
    // Every word that was there is there.
    const now = store.read(p).text
    for (const block of was.split('\n\n').filter((b) => !b.includes('meno:'))) expect(now).toContain(block)
    expect(names(look().out)).toEqual(['Deep theory'])
    expect(tutor.talk(p).making).toBeNull()
  })
  test('can be shown and added to from a chat', async () => {
    const p = await old()
    expect(await say('show the outline of Trees')).toBe('There it is.')
    expect(id()).toBe(await tutor.outlines.of(p))
  })
  test('one that was stopped in the middle goes on with all of it', async () => {
    lessonsSay.sections = NAMES
    await again(15)
    const p = await tutor.lessons!.start('trees', null)
    await until(() => heads(p).length >= 2)
    await tutor.lessons!.halt(p)
    const o = await tutor.outlines.of(p), look = () => tutor.outlines.view(o)
    // Nobody has said yet what more there will be, so only what is written stands in it.
    expect([names(look().rows), look().out, look().can]).toEqual([heads(p), [], false])
    await tutor.lessons!.goOn(p); await done()
    expect(heads(p)).toEqual(NAMES)
    expect([names(look().rows).length >= 2, look().written]).toEqual([true, null])
  })
})

describe('each thing is taught in one place', () => {
  const made = (over: object) => { script.outliner = () => JSON.stringify({ title: 'Set', one: false, kind: 'lesson', field: 'Maths', hard: '', parts: ['Idea', 'Key maths'], notation: ['n: rows in the table'], left_out: [], ...over }) }
  const r = (name: string, over: object = {}) => ({ name, group: '', line: `About ${name}`, goal: `Can explain ${name}`, depth: 'All', example: 'Four rows', builds: '', leaves: '', covers: { Idea: { text: `Idea of ${name}`, points: ['One'] } }, ...over })
  test('a part that only one of them has stays, in its place, also beside the common ones', async () => {
    made({ rows: [r('A one', { covers: { Idea: { text: 'i', points: ['One'] }, 'How it fails': { text: 'f', points: ['Two'] }, Keymaths: { text: 'm', points: ['Three'] } } }), r('B two', { covers: { 'Key maths': { text: 'm', points: ['Four'] }, Idea: { text: 'i', points: ['Five'] } } })] })
    await say('lessons A one, B two in Maths')
    expect(row('A one').cells.map((c) => c.part)).toEqual(['Idea', 'How it fails', 'Key maths'])
    // With the common ones alone it is in their order.
    expect(row('B two').cells.map((c) => c.part)).toEqual(['Idea', 'Key maths'])
    script.reviser = () => JSON.stringify({ rows: [{ name: 'B two', covers: { 'In the news': { text: 'n', points: ['Six'] } } }] })
    await tutor.outlines.change(id(), 'add it', new AbortController().signal)
    expect(row('B two').cells.map((c) => c.part)).toEqual(['Idea', 'Key maths', 'In the news'])
    await tutor.outlines.write(id()); await done()
    expect(heads(page('A one'))).toEqual(['Idea', 'How it fails', 'Key maths'])
  })
  test('what two of them claim is left to the first, and every lesson is told who teaches what and which letters they share', async () => {
    made({ rows: [r('A one', { owns: 'Memory of the cache; Paging' }), r('B two', { owns: 'memory of the cache; Batching' })] })
    await say('lessons A one, B two in Maths')
    expect([row('A one').plan!.owns, row('B two').plan!.owns, row('B two').plan!.leaves]).toEqual(['Memory of the cache; Paging', 'Batching', 'memory of the cache (in A one)'])
    await tutor.outlines.write(id()); await done()
    for (const role of ['write', 'review', 'final']) {
      const { text } = seen.find((x) => x.role === role && x.text.includes('TOPIC: B two'))!
      for (const x of ['n: rows in the table', 'Memory of the cache; Paging', 'Batching']) expect(text).toContain(x)
    }
  })
  test('one that is written keeps what it teaches when a change gives it to another', async () => {
    made({ rows: [r('A one', { owns: 'Paging' }), r('B two', { owns: 'Batching' })] })
    await say('lessons A one, B two in Maths')
    await tutor.outlines.write(id()); await done()
    script.reviser = () => JSON.stringify({ order: ['C three', 'A one', 'B two'], rows: [r('C three', { owns: 'Paging; Sharding' })] })
    await tutor.outlines.change(id(), 'one more', new AbortController().signal)
    const was = tutor.outlines.setOf(page('A one'))!.notation
    script.reviser = () => JSON.stringify({ notation: [], rows: [{ name: 'C three', line: 'New line' }] })
    await tutor.outlines.change(id(), 'x', new AbortController().signal)
    expect([was, tutor.outlines.setOf(page('A one'))!.notation]).toEqual([['n: rows in the table'], ['n: rows in the table']])
    expect([row('C three').plan!.owns, row('A one').plan!.owns]).toEqual(['Sharding', 'Paging'])
  })
})
