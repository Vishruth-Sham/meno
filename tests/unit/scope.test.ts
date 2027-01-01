/** What each place where they can type may do, and that a model which reads a line wrongly cannot get past it. */
import { describe, expect, test } from 'vitest'
import { ABOUT_TOOLS, BOARD_TOOLS, CHAT_TOOLS, PLACES } from '../../server/scope.ts'
import { firstLesson } from '../../server/learn/samples.ts'
import type { Scene } from '../../shared/board/ask.ts'
import { notebook, parts } from './notebook.ts'
import { Session, text } from './board/helpers.ts'

const b = notebook()
const reads = (r: object) => { b.script.router = () => JSON.stringify({ confidence: 0.99, ...r }) }
const everything = () => JSON.stringify([b.store.all().map((p) => [p.id, p.title, p.text]), b.store.plan(), b.store.view()?.groups, b.tutor.study.rows()])
const lesson = async () => { await firstLesson(b.store, b.tutor.files, () => b.clock); return b.named('Scaling')! }

test('the lists are what was decided', () => {
  expect(Object.fromEntries(Object.entries(PLACES).map(([k, v]) => [k, [...v].sort()]))).toEqual({
    map: ['notes', 'organise', 'plan', 'teach', 'test', 'you'],
    page: ['draw', 'notes', 'organise', 'teach', 'test', 'you'],
    lesson: ['draw', 'notes', 'teach', 'test', 'upkeep', 'you'],
    board: ['draw', 'files', 'notes', 'teach', 'test', 'this_page', 'you'],
  })
  expect([...ABOUT_TOOLS].sort()).toEqual(['about_them', 'progress', 'set_about', 'suggest_change'])
  expect([...BOARD_TOOLS].sort()).toEqual(['list_folder', 'read_file', 'search_folder'])
})

test('Chat has every tool, and a goal changed by hand in Settings only what it needs', async () => {
  const got: Record<string, string[]> = {}
  b.script.talk = (_, tools = {}) => { got.talk = Object.keys(tools); return 'So.' }
  b.script.you = (_, tools = {}) => { got.you = Object.keys(tools); return 'So.' }
  await b.say('hm', await b.tutor.chatNow(true))
  await b.say('hm', await b.tutor.notes.aboutPage())
  expect(got.talk!.filter((x) => x !== 'say').sort()).toEqual([...CHAT_TOOLS].sort())
  expect(got.you!.filter((x) => x !== 'say').sort()).toEqual([...ABOUT_TOOLS].sort())
})

describe('asked for where it cannot be done, nothing changes', () => {
  const ORDERS = [{ intent: 'lesson', topic: 'trees' }, { intent: 'command', do: 'plan' }] as const
  test('in a lesson', async () => {
    const on = await lesson(), was = everything()
    for (const r of ORDERS) { reads(r); expect(parts(await b.say('banana, do it', on)).join()).toMatch(/in Chat/) }
    for (const o of [{ do: 'rename', pages: [1], title: 'X' }, { do: 'trash', pages: [1] }, { do: 'new_page', title: 'X' }, { do: 'folders' }]) {
      reads({ intent: 'command', do: 'organise' }); b.script.order = () => JSON.stringify({ pages: [], sure: 1, ...o })
      expect(parts(await b.say('do that', on))).toEqual(['I can’t do that from here. Ask me in Chat.'])
    }
    expect(everything()).toBe(was)
    expect(b.count('planner')).toBe(0)
  })
  test('in a lesson with a drawing open, which is still a lesson', async () => {
    const on = await lesson(), other = await b.page('Bread', 'x'), was = everything()
    const scene: Scene = { board: 'b_scopetest', items: [], omitted: 0, view: { x: 0, y: 0, w: 1000, h: 600 }, pointed: [], meant: false, pointer: null, ring: null, recent: [], free: [], image: null }
    b.script.sorter = () => JSON.stringify({ as: 'other', about: null, confidence: 0.9 })
    reads({ intent: 'command', do: 'organise' })
    const n = (id: string) => b.store.all().filter((p) => !p.role).findIndex((p) => p.id === id) + 1
    for (const o of [{ do: 'rename', pages: [n(on)], title: 'X' }, { do: 'trash', pages: [n(on)] }, { do: 'merge', pages: [n(on), n(other)] }]) {
      b.script.order = () => JSON.stringify({ sure: 1, ...o })
      const out: Parameters<Parameters<typeof b.tutor.box>[2]>[0][] = []
      await b.tutor.box(on, 'do that', (e) => out.push(e), scene); await b.tutor.idle()
      expect(parts(out)).toEqual(['I can’t do that from here. Ask me in Chat.'])
    }
    expect(everything()).toBe(was)
  })
  test('on a page', async () => {
    const on = await b.page('Bread', 'x'), was = everything()
    for (const r of ORDERS) { reads(r); expect(parts(await b.say('do it', on)).join()).toMatch(/in Chat/) }
    reads({ intent: 'command', do: 'approve' })
    expect(parts(await b.say('do it', on))).toEqual(['There is no lesson here to do that with.'])
    // An exam they mention is kept as something about them, and sets nothing else.
    reads({ intent: 'goal' })
    expect(everything()).toBe(was)
    const plan = JSON.stringify(b.store.plan())
    expect(parts(await b.say('the exam is on friday', on))).toEqual([])
    expect(b.tutor.you.rows().map((r) => [r.what, r.text])).toEqual([['line', 'the exam is on friday']])
    expect(JSON.stringify(b.store.plan())).toBe(plan)
    expect(b.count('planner')).toBe(0)
  })
  test('on the Map, no lesson', async () => {
    const on = await b.tutor.plans.talk(), was = everything()
    reads(ORDERS[0])
    expect(parts(await b.say('do it', on))).toEqual(['Lessons are made in Chat, so ask me there.'])
    expect(everything()).toBe(was)
  })
  test('on a whiteboard, which can be renamed or thrown away itself but touches no other page', async () => {
    const on = await b.store.createPage('Sketch', null, { board: 'b_scopetest' }), other = await b.page('Bread', 'x')
    const s = new Session('b_scopetest'); s.each([text('t1', 0, 0, 'a box')])
    await b.tutor.boards.save('b_scopetest', on, s.board, 0, 'x')
    const scene: Scene = { board: 'b_scopetest', items: [], omitted: 0, view: { x: 0, y: 0, w: 1000, h: 600 }, pointed: [], meant: false, pointer: null, ring: null, recent: [], free: [], image: null }
    b.script.sorter = () => JSON.stringify({ as: 'other', about: null, confidence: 0.9 })
    const ask = async (x: string) => { const out: Parameters<Parameters<typeof b.tutor.box>[2]>[0][] = []; await b.tutor.box(on, x, (e) => out.push(e), scene); await b.tutor.idle(); b.clock += 60_000; return parts(out) }
    const was = everything()
    for (const r of ORDERS) { reads(r); expect((await ask('do it')).join()).toMatch(/in Chat/) }
    const n = (id: string) => b.store.all().filter((p) => !p.role).findIndex((p) => p.id === id) + 1
    reads({ intent: 'command', do: 'organise' })
    b.script.order = () => JSON.stringify({ do: 'trash', pages: [n(other)], sure: 1 })
    expect(await ask('throw bread away')).toEqual(['I can’t do that from here. Ask me in Chat.'])
    expect(everything()).toBe(was)
    b.script.order = () => JSON.stringify({ do: 'rename', pages: [n(on)], title: 'Boxes', sure: 1 })
    await ask('call this Boxes')
    expect(b.named('Boxes')).toBe(on)
  })
})

describe('words alone do nothing', () => {
  test('“lesson”, “goal”, “test” and “plan” in a line that is a question get an answer and no more', async () => {
    const on = await b.page('Bread', 'x'), was = everything()
    reads({ intent: 'question', lookup: true })
    for (const x of ['make a lesson on trees', 'test me on scaling', 'my goal is one row per user', 'add dropout to my plan', 'next question', 'hint', 'draw a tree']) {
      const out = await b.say(x, on)
      expect(parts(out).at(-1), x).toBe('That is all of it.')
      expect(out.some((e) => e.type === 'open' || e.type === 'drawing'), x).toBe(false)
    }
    expect(everything()).toBe(was)
  })
  test('with a question open, the one who marks says whether it was an answer', async () => {
    await lesson()
    const on = await b.store.createPage('Notes')
    reads({ intent: 'command', do: 'test', topic: 'Scaling' })
    await b.say('test me', on)
    b.script.grader = undefined
    const { marks } = await import('../pretend.ts')
    b.script.grader = (t) => marks(t, { kind: 'attempt' })
    await b.say('next I would fit it on train only', on)
    expect(b.tutor.files.events.findLast((e) => e.type === 'step')).toMatchObject({ verdict: expect.stringMatching(/right|wrong|partial/) })
  })
})
