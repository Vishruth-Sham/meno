import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { Gateway } from '../../server/learn/gateway.ts'
import { deriveRecord } from '../../server/learn/record.ts'
import { Tutor } from '../../server/learn/tutor.ts'
import type { IdeaEvent, StepEvent } from '../../server/learn/types.ts'
import { Store } from '../../server/store.ts'
import type { BoxEvent } from '../../shared/api.ts'
import { scripted, usual, type Script } from '../pretend.ts'
import { ideaId, world } from '../world.ts'

const DAY = 86_400_000
let root: string, store: Store, tutor: Tutor, home: string, pages: Record<string, string>, clock: number
let calls: unknown[] = []
const sent: { role: string; text: string }[] = []
const script: Script = Object.fromEntries((Object.keys(usual) as (keyof typeof usual)[]).map((r) => [r, (t: string) => { sent.push({ role: r, text: t }); return r === 'planner' ? JSON.stringify({ calls }) : usual[r](t) }]))
const open = async () => { store = await Store.open(root, { sync: false }); tutor = new Tutor(store, new Gateway(scripted(script), undefined, () => clock), () => clock); await tutor.settle() }
const listen = async (go: (emit: (e: BoxEvent) => void) => Promise<void>) => { const out: BoxEvent[] = []; await go((e) => out.push(e)); clock += 60_000; return out }
const say = (text: string, on = home) => listen((emit) => tutor.box(on, text, emit))
const parts = (e: BoxEvent[]) => { const r = e.findLast((x) => x.type === 'reply'); return r?.type === 'reply' ? r.parts : [] }
const status = (label: string) => deriveRecord(tutor.files.events).get(ideaId(label))?.status ?? 'none'
const lines = () => tutor.files.events.filter((e): e is IdeaEvent => e.type === undefined && !e.exercise?.endsWith('_past'))
const steps = () => tutor.files.events.filter((e): e is StepEvent => e.type === 'step')
const way = async () => { const m = await tutor.plans.map(); return m.route.map((k) => m.nodes.find((n) => n.key === k)!.title) }
/** What the planner is told is number n is looked up in what it was sent. */
const topic = (title: string) => tutor.plans.around().topics.findIndex((t) => t.title === title) + 1
/** One line that the small model reads as these calls. */
const plan = async (text: string, ...c: unknown[]) => { calls = c; return parts(await say(text, await tutor.plans.talk())).join(' ') }

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-plans-'))
  calls = []; sent.length = 0
  // A Monday.
  clock = new Date(2026, 5, 1, 9).getTime()
  await open()
  home = await store.createPage('Home')
  pages = await world(store, tutor.files, () => clock, (t) => { clock = t })
})
afterEach(async () => { await tutor.close(); await store.close(); fs.rmSync(root, { recursive: true, force: true }) })

describe('a test on anything', () => {
  test('on a page of notes it asks what is most worth checking, whatever lesson it is from', async () => {
    const [lead, ask] = parts(await say('test me'))
    expect(ask).toBe('Case 1 of fit on train?')
    expect(lead).toContain('A question on Scaling.')
    expect(status('Fit on train')).toBe('shown')
    await say('right, this')
    expect(lines().at(-1)).toMatchObject({ idea: ideaId('Fit on train'), exercise: `${pages.Scaling}/x_k_fit_on_train_1`, page: home, label: 'right', cold: true, where: 'retest' })
    // Then the next, and never one they have just had.
    expect(parts(await say('next question'))[1]).toBe('Case 1 of why it is missing?')
    await say('right, that')
    expect(parts(await say('next'))[1]).toBe('Case 1 of fill after the split?')
    await say('right, too')
    expect(status('Fill after the split')).toBe('shown')
  })
  test('on the page of a lesson it opens Practice, and by name it goes to that topic', async () => {
    expect(parts(await say('test me', pages.Trees))).toEqual(['Trees is open in Practice.'])
    expect(parts(await say('test me on joins'))[1]).toBe('Case 1 of rows that match nothing?')
    expect(parts(await say('test me on knitting'))).toEqual(['I have no test questions on knitting yet, because there is no lesson on it. Say “teach me” and we go through it here.'])
  })
  test('with no new question left an old one comes back after a week, and says so', async () => {
    for (const n of [1, 2, 3]) { expect(parts(await say('test me on step size'))[1]).toBe(`Case ${n} of step size?`); await say('wrong') }
    expect(parts(await say('test me on step size')).join()).not.toContain('Case')
    clock += 8 * DAY
    const again = parts(await say('test me on step size'))
    expect(again[0]).toContain('You have had this one before.')
    expect(again[1]).toBe('Case 1 of step size?')
  })
  test('missed twice, it goes one step down, and then back', async () => {
    await say('test me on depth')
    await say('wrong', home)
    expect(steps().at(-1)!.move).toBe('hint_1')
    expect(parts(await say('wrong again'))).toEqual(['Let’s go one step down first.', 'Case 1 of what a cut asks?'])
    const back = parts(await say('right, the cut'))
    expect(status('What a cut asks')).toBe('shown')
    expect(back.slice(-2)).toEqual(['Back to the one from before.', 'Case 1 of depth and overfitting?'])
    // Missed again it is not a circle.
    await say('wrong'); await say('wrong')
    expect(steps().at(-1)!.move).toBe('hint_2')
    expect(steps().filter((s) => s.move === 'drop')).toHaveLength(1)
  })
  test('a question from another lesson can be taken out', async () => {
    await say('test me')
    if (!tutor.lessons) return
    await say('that question is wrong')
    expect(tutor.files.lesson(pages.Scaling!).exercises.x_k_fit_on_train_1!.disputed).toBeTruthy()
  })
})

describe('what is not there any more', () => {
  test('time to spare, a review and teaching Meno each get a normal reply', async () => {
    script.router = () => JSON.stringify({ intent: 'chat', confidence: 0.9 })
    try { for (const x of ['I have 20 minutes', 'give me something to review', 'let me teach you scaling']) expect([x, parts(await say(x))]).toEqual([x, ['Pretend: reply.', 'That is all of it.']]) } finally { delete script.router }
    expect(lines()).toHaveLength(0)
    expect(tutor.talk(home).open).toBe(false)
  })
  test('what was answered in an old kind of session still counts, and one that was left open is over', async () => {
    await say('test me'); await say('right, this')
    const last = steps().at(-1)!, [done] = lines(), ex = last.exercise
    const left = { ...last.next, id: 's_mock', mode: 'mock' as const, now: ex, chain: [ex!] }
    await tutor.files.record({ ...done!, session: 's_mock', where: 'mock' }, { type: 'session', next: left, entry: done!.entry }, { type: 'step', page: home, thread: last.thread, entry: done!.entry, exercise: ex, verdict: 'right', move: 'next', misconception: '', met: [], skipped: [], next: left })
    const had = lines().length
    await tutor.close(); await store.close(); await open()
    expect(lines().filter((e) => e.where === 'mock')).toHaveLength(1)
    expect(tutor.talk(home).open).toBe(false)
    // It is replied to like any other thought.
    expect(parts(await say('right, that'))[0]).toBe('Pretend: answer.')
    expect(lines()).toHaveLength(had)
  })
  test('with a question out of sight, what is typed is not an answer to it, and it is still there to go back to', async () => {
    const [, ask] = parts(await say('test me')), had = lines().length
    const hidden = (text: string) => listen((emit) => tutor.box(home, text, emit, null, 'typed', null, { unseen: true }))
    for (const t of ['right, that', 'just tell me', 'yes', 'milk on friday']) await hidden(t)
    expect(lines()).toHaveLength(had)
    expect(tutor.talk(home).open).toBe(true)
    expect(ask).toContain('Case 1')
    await say('right, that')
    expect(lines()).toHaveLength(had + 1)
  })
})

describe('corrections', () => {
  test('a miss they misread is taken off, is no pass, and comes back with undo', async () => {
    await say('test me'); await say('wrong')
    expect(status('Fit on train')).toBe('slipped')
    expect(parts(await say('that wasn’t fair, I misread it'))[0]).toBe('Taken off. That miss on “Fit on train” no longer counts. It is not a pass either.')
    expect(status('Fit on train')).toBe('shown')
    expect(tutor.plans.pick(home, null)!.idea).toBe(ideaId('Fit on train'))
    await store.undo()
    expect(status('Fit on train')).toBe('slipped')
  })
  test('a lucky pass is taken off', async () => {
    await say('test me on step size'); await say('right, small')
    expect(status('Step size')).toBe('shown')
    await say('I got lucky on that one')
    expect(status('Step size')).toBe('none')
  })
  test('gone rusty comes first, and changes no result', async () => {
    expect(await plan('plan: the exam moved to later', { do: 'rusty', topics: [topic('Scaling')] })).toContain('Scaling comes first in the next test.')
    expect(status('Trees and order')).toBe('shown')
    expect(tutor.plans.around().record.get(ideaId('Trees and order'))!.recheck).toBe(true)
    await store.undo()
    expect(tutor.plans.around().record.get(ideaId('Trees and order'))!.recheck).toBe(false)
  })
})

describe('the plan', () => {
  const LINE = 'plan: the exam moved to later'
  test('add and remove, each taken back alone', async () => {
    const was = await way()
    expect(await plan(LINE, { do: 'add', name: 'dropout' })).toBe('Dropout is on your route.')
    expect(await way()).toEqual([...was, 'Dropout'])
    expect(await plan(LINE, { do: 'remove', topics: [topic('Dropout'), topic('Trees')] })).toBe('Dropout and Trees are off your route.')
    expect(await way()).toEqual(was.filter((t) => t !== 'Trees'))
    await store.undo(); await store.undo()
    expect(await way()).toEqual(was)
  })
  test('nothing is put on a day, left out for a while or cut down to what is urgent', async () => {
    const was = store.plan()
    for (const c of [{ do: 'busy', date: '2026-06-01' }, { do: 'skip', topics: [1] }, { do: 'move', item: 1, date: '2026-06-06' }, { do: 'panic', date: '2026-06-02' }]) expect(await plan(LINE, c)).toBe('I could not tell what to change in your plan.')
    expect(store.plan()).toEqual(was)
  })
  test('what was once put on a day, skipped or cut down changes nothing now', async () => {
    const was = await way()
    await store.act('Before', null, [{ op: 'plan', page: '', set: Object.entries({ panic: '2026-06-09', [`skip:${pages.Trees}`]: '2026-06-09', [`move:lesson:${pages.Trees}`]: '2026-06-05', 'time:mon': 0 }).map(([key, to]) => ({ key, from: null, to })) }], null)
    expect(await way()).toEqual(was)
    expect(tutor.plans.facts().join()).toContain('Due for a recheck now: Scaling')
  })
  test('one topic before another, and the rest as it was', async () => {
    const was = (await tutor.plans.map()).route
    expect(await plan(LINE, { do: 'add', name: 'dropout', before: topic('Gradient descent') })).toBe('Dropout is on your route, before Gradient descent.')
    const now = (await tutor.plans.map()).route
    expect(now.indexOf('add:dropout')).toBe(now.indexOf(pages['Gradient descent']!) - 1)
    expect(now.filter((k) => k !== 'add:dropout')).toEqual(was)
    await plan(LINE, { do: 'first', topics: [topic('Gradient descent')], before: topic('Trees') })
    const then = (await tutor.plans.map()).route
    expect(then.indexOf(pages['Gradient descent']!)).toBe(then.indexOf(pages.Trees!) - 1)
  })
  test('a goal with a date is a date, and nothing is said about whether there is time', async () => {
    expect(await plan(LINE, { do: 'goal', text: 'ML exam', date: '2026-06-03' })).toBe('ML exam, Wednesday.')
    expect(store.plan()).toMatchObject({ 'goal.text': 'ML exam', 'goal.date': '2026-06-03' })
  })
  test('nothing understood changes nothing', async () => {
    const was = store.plan()
    expect(await plan(LINE)).toBe('I could not tell what to change in your plan.')
    expect(await plan(LINE, { do: 'remove', topics: [99] }, { do: 'nonsense' }, { do: 'goal', date: 'soon' })).toBe('I could not tell what to change in your plan.')
    expect(store.plan()).toEqual(was)
  })
})

describe('while a study plan runs', () => {
  const LINE = 'plan: the exam moved to later'
  const start = async (...names: string[]) => { await tutor.study.make(names.map((name) => ({ name, reason: '' })), null); await tutor.study.start(null); await tutor.goals.show(tutor.study.goal) }
  test('the map follows it, also for what has no page yet', async () => {
    const before = await way()
    await tutor.study.make([{ name: 'SQL', reason: '' }], null)
    expect(await way()).toEqual(before)
    await tutor.study.start(null)
    // Among everything there is no one way. The goal has one.
    expect(await way()).toEqual([])
    await tutor.goals.show(tutor.study.goal)
    await tutor.study.edit({ do: 'add', subject: { name: 'Statistics', reason: '' } }, null)
    await tutor.study.edit({ do: 'add', subject: { name: 'Gradient descent', reason: '' } }, null)
    expect((await way()).slice(0, 3)).toEqual(['SQL joins', 'Statistics', 'Gradient descent'])
    expect(store.all().filter((p) => p.title === 'Statistics')).toEqual([])
    await tutor.study.edit({ do: 'move', subject: 'Gradient descent', before: 'SQL' }, null)
    expect((await way())[0]).toBe('Gradient descent')
    // Put away, what is only in it is left alone. The rest of the Map is as it was.
    await tutor.study.aside(null)
    expect(await way()).toEqual(before.filter((t) => !['SQL joins', 'Gradient descent'].includes(t)))
  })
  test('what is said on the map changes the plan itself, and is taken back as one', async () => {
    await start('Statistics', 'SQL')
    const names = () => tutor.study.rows().map((r) => r.name)
    expect(await plan(LINE, { do: 'first', topics: [topic('SQL joins')] })).toBe('SQL joins comes first.')
    expect(names()).toEqual(['SQL', 'Statistics'])
    expect((await way())[0]).toBe('SQL joins')
    await store.undo()
    expect(names()).toEqual(['Statistics', 'SQL'])
    expect(await plan(LINE, { do: 'add', name: 'dropout', before: topic('SQL joins') })).toBe('Dropout is in your plan now, before SQL joins.')
    expect(names()).toEqual(['Statistics', 'Dropout', 'SQL'])
    expect(await plan(LINE, { do: 'add', name: 'PCA' })).toBe('PCA is in your plan now.')
    expect(names().at(-1)).toBe('PCA')
    expect(await plan(LINE, { do: 'remove', topics: [topic('Dropout')] })).toBe('Dropout is off your route.')
    expect(names()).toEqual(['Statistics', 'SQL', 'PCA'])
    expect(await plan(LINE, { do: 'first', topics: [topic('Gradient descent')] })).toBe('Gradient descent comes first.')
    expect((await way())[0]).toBe('Gradient descent')
    expect(await plan(LINE, { do: 'know', topics: [topic('Statistics')] })).toContain('Statistics counts')
    expect(await way()).not.toContain('Statistics')
  })
})

describe('what they ask about it', () => {
  test('progress is answered from the record, also with a question open', async () => {
    for (const q of ['how am I doing?', 'will I make it?', 'what is my weakest topic?', 'what should I learn next?', 'why is scaling fading?']) {
      sent.length = 0
      await say(q)
      const told = sent.findLast((x) => x.role === 'teacher')!.text
      expect(told).toContain('Of 8 ideas: 0 hold now, 3 shown but need one more check')
      expect(told).toContain('"Fit on train", was last shown on 12 May')
      expect(told).toContain('Next on their route')
      expect(told).toContain('Still to learn, in this order')
      expect(told).not.toMatch(/\d+ (minutes|hours)/)
    }
    await say('test me')
    sent.length = 0
    await say('how am I doing?')
    expect(sent.findLast((x) => x.role === 'draft')!.text).toContain('Of 8 ideas')
    expect(tutor.talk(home).open).toBe(true)
  })
  test('what is due for a recheck is told when asked, and marked on the map', async () => {
    await say('what should I recheck?')
    const told = sent.findLast((x) => x.role === 'teacher')!.text
    expect(told).toContain('Due for a recheck now: Scaling ("Fit on train", "Trees and order"); Missing values ("Why it is missing"). “Test me on” with its name asks it')
    expect((await tutor.plans.map()).nodes.filter((n) => n.due).map((n) => n.title)).toEqual(['Scaling', 'Missing values'])
    for (const [on, answer] of [['fit on train', 'right, a'], ['trees and order', 'right, b'], ['why it is missing', 'right, c']] as const) { await say(`test me on ${on}`); await say(answer) }
    expect(tutor.plans.facts()).toContain('Nothing is due for a recheck now')
    expect((await tutor.plans.map()).nodes.some((n) => n.due)).toBe(false)
  })
  test('what is said on the map is kept on a page nobody sees, which goes by that name', async () => {
    const on = await tutor.plans.talk()
    await say('milk on friday', on)
    expect(store.tree().some((p) => p.id === on)).toBe(false)
    store.db.run("update page set title = 'This week' where id = ?", on)
    await tutor.close(); await store.close(); await open()
    expect(await tutor.plans.talk()).toBe(on)
    expect(store.all().find((p) => p.id === on)!.title).toBe('Map')
  })
  test('a drawing is not put on the page nobody sees', async () => {
    const on = await tutor.plans.talk()
    expect(parts(await say('draw a tree', on))).toEqual(['A drawing needs a page. Open one and ask me there.'])
    expect(store.read(on).text).not.toContain('board:')
  })
  test('the map keeps its places', async () => {
    const one = await tutor.plans.map()
    expect(one.nodes.map((n) => [n.title, n.look])).toEqual([['Scaling', 'faded'], ['Missing values', 'part'], ['Trees', 'part'], ['SQL joins', 'none'], ['Gradient descent', 'none']])
    await plan('plan: the exam moved to later', { do: 'add', name: 'Dropout' })
    const two = await tutor.plans.map()
    for (const n of one.nodes) expect(two.nodes.find((x) => x.key === n.key)).toMatchObject({ x: n.x, y: n.y })
    expect(two.nodes).toHaveLength(6)
  })
})

describe('what the review found', () => {
  const LINE = 'plan: the exam moved to later'
  test('misread after two tries takes off both, and never an old miss from elsewhere', async () => {
    await say('test me on trees and order'); await say('wrong'); await say('wrong')
    await say('I misread it')
    expect(status('Trees and order')).toBe('shown')
    const other = await store.createPage('Other')
    await say('test me on step size', other); await say('wrong', other)
    expect(parts(await say('I misread it'))).toEqual(['There is no miss to take off.'])
    expect(status('Step size')).toBe('tried')
  })
  test('what is said about the route is what happened to it', async () => {
    const way = async () => (await tutor.plans.map()).route
    await plan(LINE, { do: 'first', topics: [topic('Gradient descent')], before: topic('Scaling') })
    expect((await way())[0]).toBe(pages['Gradient descent'])
    await store.undo()
    await plan(LINE, { do: 'remove', topics: [topic('Trees')] })
    expect(await way()).not.toContain(pages.Trees)
    expect(await plan(LINE, { do: 'add', name: 'trees' })).toBe('Trees is back on your route.')
    expect(await way()).toContain(pages.Trees)
    expect(await plan(LINE, { do: 'add', name: 'scaling' })).toBe('Scaling is shown already, so it is not on your route.')
  })
  test('a day that does not exist is not taken', async () => {
    for (const date of ['2026-13-45', '9999-99-99', '9999-12-31']) await plan(LINE, { do: 'goal', text: 'x', date })
    expect(store.plan()['goal.date']).toBeUndefined()
  })
})
