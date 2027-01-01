import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { Db } from '../../server/db.ts'
import { Goals } from '../../server/plan/goals.ts'
import { Store } from '../../server/store.ts'
import { notebook, parts } from './notebook.ts'

const b = notebook()
const goals = () => b.tutor.goals
/** A goal, made and started the way a chat does it. */
const start = async (towards: string, names: string[], date?: string): Promise<string> => {
  const { goal } = await b.tutor.study.make(names.map((name) => ({ name, reason: '' })), null, '', { 'goal.text': towards, ...(date && { 'goal.date': date }) })
  await b.tutor.study.of(goal).start(null)
  await goals().show(goal)
  return goal
}
const names = (g: string) => b.tutor.study.of(g).rows().map((r) => r.name)
const titles = async () => (await b.tutor.plans.map()).nodes.map((n) => n.title).sort()
const tool = async (name: string, args: Record<string, unknown>, chat?: string): Promise<string> => {
  let got = ''
  b.script.talk = async (_, tools = {}) => { got = String(await tools[name]!(args)); return 'Right.' }
  await b.say('do it', chat ?? await b.tutor.chatNow(true))
  return got
}

describe('goals', () => {
  it('nothing exists until Start, and Undo takes it back', async () => {
    await start('Exams', ['SQL'], '2026-06-20')
    const chat = await b.tutor.chatNow(true)
    await tool('make_plan', { towards: 'Deep learning, in depth', end: 'Rebuild a paper', subjects: [{ name: 'Backpropagation', reason: 'first', learn: ['the chain rule'], able: 'Do it', builds_on: [] }] }, chat)
    expect(goals().all().map((g) => g.name)).toEqual(['Exams'])
    await b.tutor.startPlan(chat, () => {})
    expect(goals().all().map((g) => g.name)).toEqual(['Exams', 'Deep learning, in depth'])
    expect(goals().shown()!.name).toBe('Deep learning, in depth')
    const bit = b.tutor.talk(chat).threads.flatMap((t) => t.turns).flatMap((u) => u.bits ?? []).find((x) => x.kind === 'did' && x.text === 'Deep learning, in depth is a goal now')
    expect(bit).toMatchObject({ open: 'map' })
    if (bit?.kind !== 'did' || !bit.undo || !('action' in bit.undo)) throw new Error('no undo')
    await b.store.undo(bit.undo.action)
    expect(goals().all().map((g) => g.name)).toEqual(['Exams'])
    expect(goals().shown()).toBeNull()
  })
  it('a change goes to the one they look at, or the one that is named, and the other stays', async () => {
    const one = await start('Exams', ['SQL', 'Statistics']), two = await start('Deep learning', ['Backpropagation', 'Statistics'])
    await tool('edit_plan', { edits: [{ do: 'add', subject: 'Probability', reason: 'x', learn: ['y'], able: 'z' }] })
    expect(names(two)).toEqual(['Backpropagation', 'Statistics', 'Probability'])
    expect(names(one)).toEqual(['SQL', 'Statistics'])
    await tool('edit_plan', { goal: 'Exams', edits: [{ do: 'remove', subject: 'Statistics' }] })
    expect(names(one)).toEqual(['SQL'])
    expect(names(two)).toContain('Statistics')
    // Among all of them it is said that there are several, and nothing is guessed.
    await goals().show(null)
    expect(await tool('edit_plan', { edits: [{ do: 'remove', subject: 'SQL' }] })).toContain('several goals')
    expect(names(one)).toEqual(['SQL'])
  })
  it('in the chat where the plan of one stands, a change goes to that one', async () => {
    const make = (towards: string, name: string) => ({ towards, end: 'x', subjects: [{ name, reason: 'x', learn: ['y'], able: 'z' }] })
    const chat = await b.tutor.chatNow(true)
    await tool('make_plan', make('ML exams', 'Trees'), chat)
    await b.tutor.startPlan(chat, () => {})
    const [one] = goals().all(), other = await b.tutor.chatNow(true)
    await tool('make_plan', make('Algorithms', 'Graphs'), other)
    await b.tutor.startPlan(other, () => {})
    expect(goals().shown()!.name).toBe('Algorithms')
    await tool('edit_plan', { edits: [{ do: 'add', subject: 'Probability', reason: 'x', learn: ['y'], able: 'z' }] }, chat)
    expect(names(one!.id)).toEqual(['Trees', 'Probability'])
    expect(await tool('about_them', {}, chat)).toMatch(/shown last in this chat is that of <goal>ML exams/)
  })
  it('on the Map, a date said of something else is not put on the goal it shows', async () => {
    const g = await start('Algorithms', ['Graphs'])
    b.script.planner = () => JSON.stringify({ calls: [{ do: 'goal', text: 'ML exam', date: '2026-06-20' }] })
    expect(parts(await b.say('my exam is on 20 June', await b.tutor.plans.talk())).join(' ')).toBe('Noted. The date for Algorithms stays as it is.')
    expect(b.store.plan(g)['goal.date']).toBeUndefined()
    b.script.planner = () => JSON.stringify({ calls: [{ do: 'goal', date: '2026-06-20' }] })
    await b.say('my exam is on 20 June', await b.tutor.plans.talk())
    expect(b.store.plan(g)['goal.date']).toBe('2026-06-20')
  })
  it('what they said they work towards before the first goal is not lost by it', async () => {
    await b.store.change((db) => { for (const [k, v] of [['goal.text', 'Speak better Spanish'], ['goal.date', '2027-09-01'], ['off:x', 1]] as const) db.run("insert into plan_value(goal, key, value) values ('', ?, ?)", k, JSON.stringify(v)) })
    const g = await start('Data exams', ['Kafka'])
    expect(goals().rows().map((r) => [r.name, !!r.by])).toEqual([['Speak better Spanish', true], ['Data exams', false]])
    expect(b.store.plan(g)['off:x']).toBe(1)
    expect(b.store.plan()).toEqual({})
  })
  it('the same words in other letters are the same goal, and its date goes along', async () => {
    await b.store.change((db) => { for (const [k, v] of [['goal.text', 'data exams'], ['goal.date', '2027-09-01']] as const) db.run("insert into plan_value(goal, key, value) values ('', ?, ?)", k, JSON.stringify(v)) })
    const g = await start('Data exams', ['Kafka'])
    expect([goals().all().length, b.store.plan(g)['goal.date']]).toEqual([1, '2027-09-01'])
  })
  it('the Map shows everything, or only what is in the chosen one', async () => {
    const one = await start('Exams', ['SQL']), two = await start('Deep learning', ['Backpropagation'])
    expect(await titles()).toEqual(['Backpropagation'])
    await goals().show(null)
    const all = await b.tutor.plans.map()
    expect(all.nodes.map((n) => n.title).sort()).toEqual(['Backpropagation', 'SQL'])
    expect([all.route, all.nodes.some((n) => n.next), all.shown]).toEqual([[], false, null])
    await goals().show(one)
    const m = await b.tutor.plans.map()
    expect([m.nodes.map((n) => n.title), m.route.length, m.shown]).toEqual([['SQL'], 1, one])
    await goals().putAway(two, null)
    await goals().show(null)
    expect(await titles()).toEqual(['SQL'])
  })
  it('put away, brought back, renamed and deleted, each with its Undo', async () => {
    // This year, because a date in another one is shown with its year.
    const one = await start('Exams', ['SQL'], `${new Date().getFullYear()}-06-20`), was = b.store.plan(one)
    const away = await goals().putAway(one, null)
    expect([goals().live(), goals().shown(), b.tutor.you.all().plans]).toEqual([[], null, []])
    await goals().bringBack(one, null)
    expect(b.store.plan(one)).toEqual(was)
    expect(away.text).toBe('Put Exams away')
    const named = await goals().rename(one, 'Data exams', null)
    expect(goals().all()[0]!.name).toBe('Data exams')
    await b.store.undo(named.action)
    const gone = await goals().remove(one, null)
    expect(goals().all()).toEqual([])
    expect(b.store.plan(one)).toEqual({})
    await b.store.undo(gone.action)
    expect(b.store.plan(one)).toEqual(was)
    expect(goals().rows()).toEqual([{ id: one, name: 'Exams', by: '20 June', short: '20 Jun', away: false }])
  })
  it('what they said they work towards is no goal by itself, and is what the first plan is for', async () => {
    await tool('set_about', { what: 'goal', words: 'ML in practice' })
    expect(goals().all()).toEqual([])
    expect(b.tutor.you.rows()).toMatchObject([{ id: 'goal', text: 'ML in practice' }])
    const chat = await b.tutor.chatNow(true)
    await tool('make_plan', { towards: 'ML in practice', end: 'x', subjects: [{ name: 'SQL', reason: 'first', learn: ['joins'], able: 'Do it', builds_on: [] }] }, chat)
    await b.tutor.startPlan(chat, () => {})
    expect(b.tutor.you.rows()).toMatchObject([{ id: `goal:${goals().all()[0]!.id}`, text: 'ML in practice' }])
    expect(b.store.plan()).toEqual({})
  })
  it('taken off in About you, a goal is put away and not lost', async () => {
    const one = await start('Exams', ['SQL'])
    await b.tutor.you.remove(`goal:${one}`)
    expect(goals().all()).toMatchObject([{ name: 'Exams', away: true }])
    expect(b.tutor.you.rows()).toEqual([])
  })
  it('the box on the Map asks which one only when it cannot tell', async () => {
    const one = await start('Exams', ['SQL']), two = await start('Deep learning', ['Backpropagation'])
    await goals().show(null)
    const map = await b.tutor.plans.talk()
    b.script.router = () => JSON.stringify({ intent: 'command', do: 'plan', confidence: 0.99 })
    b.script.planner = () => JSON.stringify({ calls: [{ do: 'add', name: 'PCA' }] })
    await b.say('plan: add PCA', map)
    expect(b.beside(map).at(-1)).toContain('Which goal is that for: Exams or Deep learning?')
    b.script.planner = () => JSON.stringify({ calls: [{ do: 'add', name: 'PCA', of: 2 }] })
    await b.say('plan: add PCA to deep learning', map)
    expect([names(one), names(two)]).toEqual([['SQL'], ['Backpropagation', 'PCA']])
  })
})

describe('a notebook from before there were goals', () => {
  const old = async (values: Record<string, unknown>, action?: object): Promise<string> => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-old-'))
    await (await Store.open(root, { sync: false })).close()
    const db = new Db(path.join(root, 'meno.db'), { sync: false })
    db.sql.exec(`drop trigger book_line_gone; drop table book_line; drop table book_page; drop table book; drop trigger find_vec_gone; drop trigger note_source_gone; drop table find_vec; drop table note_source; drop table note; drop table topic; drop table note_read; drop trigger folder_changed; drop trigger folder_gone; alter table folder drop column inside; drop table practice_topic; drop table practice_question; drop table practice_sheet; drop table plan_value; drop table file_text; drop table file_version; drop table file; drop index find_file; alter table find_doc drop column file;
      create table plan_value(key text primary key, value text not null) strict; pragma user_version = 1`)
    for (const [k, v] of Object.entries(values)) db.run('insert into plan_value(key, value) values (?, ?)', k, JSON.stringify(v))
    if (action) db.run('insert into action(id, data) values (?, ?)', 'a_old', JSON.stringify(action))
    db.close()
    return root
  }
  it('what they have becomes the first goal by itself, and what was done before is still taken back', async () => {
    const plan = { 'goal.text': 'ML exams', 'goal.date': '2026-07-01', 'study.state': 'on', 'study.s:s_a': '{"name":"SQL","reason":""}', 'study.at:s_a': 0, 'off:p_x': 1, 'time.words': 'evenings' }
    const root = await old(plan, { id: 'a_old', at: '2026-06-01T09:00:00Z', what: 'Changed the date', entry: null, page: null, undone: false, changed: '2026-06-01T09:00:00Z', times: 0, steps: [{ do: { op: 'plan', page: '', set: [{ key: 'goal.date', from: '2026-06-20', to: '2026-07-01' }] }, undo: { op: 'plan', page: '', set: [{ key: 'goal.date', from: '2026-07-01', to: '2026-06-20' }] } }] })
    const store = await Store.open(root, { sync: false }), g = new Goals(store)
    const { 'time.words': time, ...mine } = plan
    expect(store.plan()).toEqual({ 'time.words': time })
    expect(g.all()).toMatchObject([{ name: 'ML exams', away: false, plan: mine }])
    expect(await store.undo('a_old')).toMatchObject({ failed: [] })
    expect(g.all()[0]!.plan['goal.date']).toBe('2026-06-20')
    await store.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  it('a plan that was never started is still a plan that waits, and nothing is made of nothing', async () => {
    for (const [values, all, waiting] of [[{ 'study.state': 'draft', 'study.s:s_a': '{"name":"SQL","reason":""}' }, 0, true], [{ 'time.words': 'evenings', 'off:p_x': 1 }, 0, false]] as const) {
      const root = await old(values), store = await Store.open(root, { sync: false }), g = new Goals(store)
      expect([g.all().length, !!g.waiting()]).toEqual([all, waiting])
      await store.close()
      fs.rmSync(root, { recursive: true, force: true })
    }
  })
})
