import { describe, expect, it } from 'vitest'
import { towards } from '../../server/plan/study.ts'
import type { Bit, StudyPlan } from '../../shared/api.ts'
import { notebook, type Book } from './notebook.ts'

const b = notebook()
const names = () => b.tutor.study.rows().map((r) => r.name)
const bits = (page: string): Bit[][] => b.tutor.talk(page).threads.flatMap((t) => t.turns.filter((u) => u.by === 'meno').map((u) => u.bits ?? []))
const last = (page: string): Bit[] => bits(page).at(-1)!
const card = (page: string): StudyPlan | undefined => bits(page).flat().flatMap((x) => (x.kind === 'plan' ? [x.plan] : [])).at(-1)
const did = (x: Bit[]) => x.flatMap((y) => (y.kind === 'did' ? [y.text] : []))
const undo = async (x: Bit | undefined) => { if (x?.kind !== 'did' || !x.undo || !('action' in x.undo)) throw new Error('nothing to undo'); const r = await b.store.undo(x.undo.action); expect(r).toMatchObject({ failed: [] }) }
const planned = async (book: Book): Promise<string> => { const chat = await book.tutor.chatNow(true); await book.say('plan Statistics, Classical ML, SQL', chat); return chat }

it('what they once said about their time is still there in words, and a length they set is a day', () => {
  expect(towards({ 'time:mon': 60, 'time:sun': 0 }).time).toBeNull()
  expect(towards({ 'time.words': 'an hour on weekdays', 'time:mon': 60 }).time).toBe('An hour on weekdays')
  expect(towards({ 'study.weeks': 4, 'study.begun': '2026-06-01' }).by).toBe('By 29 June')
  expect(towards({ 'study.weeks': 4, 'study.begun': '2026-06-01', 'goal.date': '2026-07-01' }).by).toBe('1 July')
})

describe('a plan in a chat', () => {
  it('is a card, and each change is a line of its own that can be taken back in any order', async () => {
    const chat = await planned(b)
    expect(card(chat)).toMatchObject({ on: false, end: 'Explain Statistics, Classical ML, SQL', rows: [{ name: 'Statistics', on: [] }, { name: 'Classical ML', able: 'Explain Classical ML', on: ['Statistics'] }, { name: 'SQL', learn: [{ text: 'what SQL is for' }, { text: 'where SQL goes wrong' }] }] })
    expect(b.store.all().filter((p) => p.kind === 'lesson')).toHaveLength(0)
    await b.say('plan: end Sort a table and drop SQL', chat)
    const said = last(chat)
    expect(did(said)).toEqual(['Changed where the plan ends', 'Took SQL off the plan'])
    expect(card(chat)).toMatchObject({ end: 'Sort a table', rows: [{ name: 'Statistics' }, { name: 'Classical ML' }] })
    // The plan stands once, with the newest reply about it.
    expect(bits(chat).flat().filter((x) => x.kind === 'plan')).toHaveLength(1)
    await undo(said[0])
    expect(names()).toEqual(['Statistics', 'Classical ML'])
    expect(card(chat)!.end).toContain('Explain')
    await undo(said[1])
    expect(names()).toEqual(['Statistics', 'Classical ML', 'SQL'])
    expect(card(chat)!.rows[2]!.learn).toHaveLength(2)
    expect(last(chat).filter((x) => x.kind === 'did')).toMatchObject([{ done: true, undo: null }, { done: true, undo: null }])
    // What has an undo of its own has no second one for the whole reply.
    expect(b.tutor.talk(chat).threads[0]!.turns.every((u) => !u.undo)).toBe(true)
  })
  it('adding and moving keep everything else, and what cannot be done is said', async () => {
    const chat = await planned(b)
    await b.say('plan: SQL before Statistics and add Linear algebra and drop Chess', chat)
    expect(names()).toEqual(['SQL', 'Statistics', 'Classical ML', 'Linear algebra'])
    expect(did(last(chat))).toEqual(['Moved SQL before Statistics', 'Added Linear algebra to the plan'])
    await undo(last(chat)[0])
    expect(names()).toEqual(['Statistics', 'Classical ML', 'SQL', 'Linear algebra'])
  })
  it('follows the date at once', async () => {
    const chat = await planned(b)
    await b.say('date 2026-08-10', chat)
    expect(did(last(chat))).toEqual(['Changed the date: Exams on 2026-08-10'])
    expect(card(chat)).toMatchObject({ goal: 'Exams on 2026-08-10' })
    expect(b.store.plan()['goal.date']).toBe('2026-08-10')
    await undo(last(chat)[0])
    expect(b.store.plan()['goal.date']).toBeUndefined()
  })
  it('one thing to learn is changed by itself, and nothing else moves', async () => {
    const chat = await planned(b), sql = () => card(chat)!.rows[2]!.learn.map((l) => l.text)
    await b.say('plan: drop what SQL is for from SQL and put how a join works in SQL', chat)
    expect(did(last(chat))).toEqual(['Took “what SQL is for” out of SQL', 'Added “how a join works” to SQL'])
    expect(sql()).toEqual(['where SQL goes wrong', 'how a join works'])
    await undo(last(chat)[0])
    expect(sql()).toEqual(['what SQL is for', 'where SQL goes wrong', 'how a join works'])
    const row = card(chat)!.rows[2]!
    await b.tutor.pressPlan(chat, { do: 'remove', row: row.id, idea: row.learn[1]!.id })
    expect(sql()).toEqual(['what SQL is for', 'how a join works'])
    expect(card(chat)!.rows).toHaveLength(3)
    await undo(last(chat).findLast((x) => x.kind === 'did'))
    expect(sql()).toEqual(['what SQL is for', 'where SQL goes wrong', 'how a join works'])
  })
  it('a subject is not put back into a plan that is gone', async () => {
    const chat = await planned(b)
    await b.tutor.pressPlan(chat, { do: 'remove', row: card(chat)!.rows[2]!.id })
    await undo(bits(chat).flat().find((x) => x.kind === 'did' && x.text === 'Made a plan'))
    expect(card(chat)).toBeUndefined()
    expect(bits(chat).flat().some((x) => x.kind === 'did' && !!x.undo)).toBe(false)
  })
  it('a subject has one chat to learn it in, where Meno begins and nothing is kept as a note', async () => {
    await planned(b)
    await b.tutor.study.start(null)
    const one = await b.tutor.learnIn('SQL'), pages = b.store.all().filter((p) => p.role !== 'chat').length
    expect(one.had).toBe(false)
    await b.tutor.learn(one.id, 'SQL', () => {})
    await b.tutor.idle()
    expect(await b.tutor.learnIn('SQL')).toEqual({ id: one.id, had: true })
    expect((await b.tutor.learnIn('Statistics')).id).not.toBe(one.id)
    expect(b.store.all().filter((p) => p.role !== 'chat')).toHaveLength(pages)
  })
  it('a plan from before is read, and gets its detail without losing anything', async () => {
    const set = { 'study.state': 'draft', 'study.weeks': 5, 'study.s:s_a': '{"name":"Trees","hours":3,"reason":"asked for"}', 'study.at:s_a': 0, 'study.s:s_b': '{"name":"PCA","hours":2,"reason":""}', 'study.at:s_b': 1 }
    await b.store.act('x', null, [{ op: 'plan', page: '', set: Object.entries(set).map(([key, to]) => ({ goal: 'g_old', key, from: null, to })) }])
    const chat = await b.tutor.chatNow(true)
    await b.say('more detail', chat)
    expect(did(last(chat))).toEqual(['Added detail to the plan'])
    expect(card(chat)).toMatchObject({ end: 'Explain all of it', rows: [{ name: 'Trees', reason: 'asked for', able: 'Do it', learn: [{ text: 'one more thing' }] }, { name: 'PCA', able: 'Do it' }] })
    // Asked again, it has all of that.
    await b.say('more detail', chat)
    expect(did(last(chat))).toEqual([])
    expect(card(chat)!.rows[0]!.learn).toHaveLength(1)
  })
  it('another goal changes nothing until it is applied, and then all of it as one', async () => {
    await b.tutor.you.setGoal('ML in practice', null)
    const chat = await planned(b), was = b.store.plan()
    await b.say('instead data science roles', chat)
    expect(last(chat)).toMatchObject([{ kind: 'would', goal: 'data science roles', rows: [{ do: 'add', name: 'Experiments' }, { do: 'up', name: 'SQL' }, { do: 'off', name: 'Classical ML' }] }])
    expect(b.store.plan()).toEqual(was)
    const turn = b.tutor.talk(chat).threads[0]!.turns.at(-1)!.id
    await b.tutor.pressPlan(chat, { do: 'apply', turn })
    expect(names()).toEqual(['SQL', 'Statistics', 'Experiments'])
    expect(b.store.plan()['goal.text']).toBe('data science roles')
    expect(did(last(chat))).toEqual(['Changed the plan to data science roles'])
    await undo(last(chat)[0])
    expect(b.store.plan()).toEqual(was)
    await expect(b.tutor.pressPlan(chat, { do: 'apply', turn })).rejects.toThrow('not on offer')
  })
  it('Not now leaves everything as it is', async () => {
    const chat = await planned(b), was = b.store.plan()
    await b.say('instead data science roles', chat)
    await b.tutor.pressPlan(chat, { do: 'not', turn: b.tutor.talk(chat).threads[0]!.turns.at(-1)!.id })
    expect(b.store.plan()).toEqual(was)
    expect(bits(chat).flat().some((x) => x.kind === 'would')).toBe(false)
  })
  it('Start runs it and begins nothing by itself, and makes no page and no lesson', async () => {
    const chat = await planned(b), pages = b.store.pageIds().length
    await b.tutor.startPlan(chat, () => {})
    expect(b.tutor.study.state()).toBe('on')
    expect(bits(chat).flatMap(did)).toContain('Statistics and more is a goal now')
    expect(b.calls.at(-1)?.text ?? '').not.toContain('THEY PRESSED START')
    expect(b.beside(chat).at(-1)).toBe('meno: ')
    expect(b.store.pageIds()).toHaveLength(pages)
    expect(b.tutor.you.all().plans).toMatchObject([{ on: true }])
  })
  it('the button on a row, the last row, and putting it aside and back', async () => {
    const chat = await planned(b)
    for (const row of b.tutor.study.rows().slice(1)) await b.tutor.pressPlan(chat, { do: 'remove', row: row.id })
    expect(did(last(chat))).toEqual(['Made a plan', 'Took Classical ML off the plan', 'Took SQL off the plan'])
    await expect(b.tutor.pressPlan(chat, { do: 'remove', row: b.tutor.study.rows()[0]!.id })).rejects.toThrow('only subject')
    await b.tutor.pressPlan(chat, { do: 'aside' })
    expect(card(chat)).toBeUndefined()
    await b.tutor.study.back(null)
    expect(names()).toEqual(['Statistics'])
  })
  it('is there after a restart', async () => {
    const chat = await planned(b), was = card(chat)
    await b.again()
    expect(card(chat)).toEqual(was)
  })
})

describe('what Meno goes by, by hand', () => {
  it('a level is used from the next reply on, and can be taken back', async () => {
    const chat = await b.tutor.chatNow(true)
    await b.say('Linear algebra is rusty', chat)
    expect(b.tutor.you.rows()).toMatchObject([{ what: 'subject', text: 'Linear algebra', level: 'rusty', words: 'Linear algebra is rusty' }])
    const id = b.tutor.you.rows()[0]!.id
    const { action } = await b.tutor.you.change(id, { level: 'solid' })
    let got = ''
    b.script.talk = async (_, tools = {}) => { got = await tools.about_them!({}); return 'Right.' }
    await b.say('what is next?', chat)
    expect(got).toContain('<name>Linear algebra</name>: solid')
    await b.store.undo(action)
    expect(b.tutor.you.rows()[0]).toMatchObject({ level: 'rusty' })
  })
  it('taking a subject off takes it off a running plan too, as one thing, and leaves its folder and pages', async () => {
    const { id: folder } = await b.tutor.notes.side.create('SQL', b.home)
    await b.tutor.you.setSubject('SQL', { level: 'solid' }, null)
    const chat = await planned(b)
    await b.tutor.startPlan(chat, () => {})
    const { action, text } = await b.tutor.you.remove(b.tutor.you.rows().find((r) => r.text === 'SQL')!.id)
    expect(text).toBe('Removed SQL, also from the plan')
    expect(names()).toEqual(['Statistics', 'Classical ML'])
    expect(b.store.view()!.groups).toMatchObject([{ id: folder, pages: [b.home] }])
    await b.store.undo(action)
    expect(names()).toContain('SQL')
    expect(b.tutor.you.rows().map((r) => r.text)).toContain('SQL')
  })
  it('a line that is typed over is read again, and every other line keeps every word', async () => {
    const page = await b.tutor.notes.aboutPage()
    await b.store.save(page, '## You said\n\n- I am a baker\n- Show me pictures\n\nSomething else, quite long.', b.store.read(page).hash)
    await b.tutor.idle()
    const was = b.text(page), row = b.tutor.you.rows().find((r) => r.text === 'Show me pictures')!
    expect(b.tutor.notes.pictures()).toBe('on')
    const { action } = await b.tutor.you.change(row.id, { text: 'No pictures please' })
    expect(b.tutor.notes.pictures()).toBe('off')
    expect(b.tutor.you.rows().map((r) => r.text)).toEqual(['I am a baker', 'No pictures please', 'Something else, quite long.'])
    await b.tutor.idle()
    await b.store.undo(action)
    expect(b.text(page)).toBe(was)
  })
  it('the date typed by hand moves the plan', async () => {
    b.script.planner = () => JSON.stringify({ calls: [{ do: 'goal', date: '2026-07-20' }] })
    await b.tutor.you.setBy('June', null, null)
    await b.tutor.you.change('by', { text: 'Exam on 20 July' })
    expect(b.store.plan()).toMatchObject({ 'by.words': 'Exam on 20 July', 'goal.date': '2026-07-20' })
    // One changed elsewhere does not keep the old words.
    b.script.planner = () => JSON.stringify({ calls: [{ do: 'goal', text: 'Exam', date: '2026-08-01' }] })
    await b.say('my exam is in august', await b.tutor.plans.talk())
    expect(b.tutor.you.rows().find((r) => r.id === 'by')!.text).toBe('1 August')
  })
  it('two undos of the same line: the older one says that it was changed since', async () => {
    await b.tutor.you.setSubject('SQL', { level: 'new' }, null)
    const one = await b.tutor.you.change(b.tutor.you.rows()[0]!.id, { level: 'some' })
    await b.tutor.you.change(b.tutor.you.rows()[0]!.id, { level: 'solid' })
    expect(await b.store.undo(one.action)).toMatchObject({ failed: [expect.any(String)] })
    expect(b.tutor.you.rows()[0]).toMatchObject({ level: 'solid' })
  })
  it('something about them said in a chat is kept once, as what it is, and kept all the same when the reply does not', async () => {
    b.script.router = () => JSON.stringify({ intent: 'about_me', confidence: 0.9 })
    const chat = await b.tutor.chatNow(true)
    await b.say('Linear algebra is rusty', chat)
    await b.tutor.idle()
    expect(b.tutor.you.rows()).toMatchObject([{ what: 'subject', text: 'Linear algebra' }])
    b.script.talk = () => new Error('down')
    await b.say('I am a baker', chat)
    await b.tutor.idle()
    expect(b.tutor.you.rows().map((r) => r.text)).toEqual(expect.arrayContaining(['I am a baker']))
    expect(b.tutor.you.rows()).toHaveLength(2)
  })
})
