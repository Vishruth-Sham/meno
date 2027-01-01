/** Practice and Review: what is made on a click, what goes on the record, and when Review is there. */
import { describe, expect, it, test } from 'vitest'
import { Db } from '../../server/db.ts'
import { ModelError } from '../../server/learn/gateway.ts'
import { deriveRecord } from '../../server/learn/record.ts'
import { agrees, blind, markOf, readQuestion } from '../../server/practice/questions.ts'
import { MOST_CALLS } from '../../server/practice/practice.ts'
import { formula } from '../../shared/formula.ts'
import type { Answer, Sheet } from '../../shared/practice.ts'
import { SAMPLES, checker, maker } from '../pretendPractice.ts'
import { world } from '../world.ts'
import { notebook } from './notebook.ts'

const DAY = 86_400_000
/** What is right on a sheet, or wrong, by the words of its questions. */
const right = (s: Sheet): Record<string, Answer> => Object.fromEntries(s.questions.map(({ id, ask }) => [id, ask.form === 'graphs' ? ask.options.findIndex((o) => o.curves[0]!.at) : ask.form === 'chart' ? 4 : ask.form === 'sort' ? ask.rows.map((r) => (r === 'A deeper tree' ? 0 : 1)) : ask.form === 'code' ? 0 : ask.form === 'pick' ? ask.options.findIndex((o) => o.startsWith('With no effect')) : 'right, they differ']))
const wrong = (s: Sheet): Record<string, Answer> => Object.fromEntries(s.questions.map(({ id, ask }) => [id, ask.form === 'graphs' ? ask.options.findIndex((o) => !o.curves[0]!.at) : ask.form === 'chart' ? 9 : ask.form === 'sort' ? ask.rows.map(() => 0) : ask.form === 'code' ? 2 : ask.form === 'pick' ? ask.options.findIndex((o) => o.startsWith('There is')) : 'banana peel']))

describe('a question', () => {
  const read = (form: string, more: object = {}) => readQuestion({ part: 1, form, ...SAMPLES[form], ...more }, () => 0)
  test('of every form is read, and the right answer is right', () => {
    for (const form of ['graphs', 'chart', 'sort', 'code', 'pick']) {
      const q = read(form)!, good = Array.isArray(q.key) && form === 'chart' ? 4 : q.key as Answer
      expect(markOf(q, good), form).toMatchObject({ right: true })
      expect(agrees(q, (JSON.parse(checker(`QUESTIONS:\n${JSON.stringify({ n: 1, ...blind(q) })}`)) as { answers: { answer: unknown; fit: boolean }[] }).answers[0]), form).toBe(true)
    }
    expect(markOf(read('write')!, 'x')).toBeNull()
  })
  test('what is given to the one who checks says nothing about what is right', () => {
    for (const form of Object.keys(SAMPLES)) { const b = JSON.stringify(blind(read(form)!)); for (const k of ['"ok"', '"band"', '"why"', '"key"', '"side"']) expect(b, form).not.toContain(k) }
  })
  test('that cannot be asked is no question', () => {
    expect(read('graphs', { options: [{ curves: [{ f: 'x' }] }, { curves: [{ f: 'x' }] }, { curves: [{ f: '2*x' }] }] })).toBeNull()
    expect(read('graphs', { options: [{ curves: [{ f: 'alert(1)' }] }, { curves: [{ f: 'x' }] }, { curves: [{ f: '2*x' }] }] })).toBeNull()
    expect(read('chart', { band: [0, 10] })).toBeNull()
    expect(read('chart', { band: [8, 12] })).toBeNull()
    expect(read('sort', { rows: [{ text: 'a', side: 1 }, { text: 'b', side: 1 }, { text: 'c', side: 1 }] })).toBeNull()
    expect(read('code', { ok: 9 })).toBeNull()
    expect(read('pick', { options: ['a', 'A', 'b'] })).toBeNull()
    expect(read('write', { points: [] })).toBeNull()
  })
  test('another answer, or one that is not fit, does not agree', () => {
    const q = read('pick')!
    expect(agrees(q, { answer: (q.key as number) + 1, fit: false })).toBe(false)
    expect(agrees(q, { answer: (q.key as number) + 2, fit: true })).toBe(false)
    expect(agrees(q, undefined)).toBe(false)
    expect(agrees(read('chart')!, { answer: null, fit: true })).toBe(false)
  })
  test('a formula is worked out, and nothing else', () => {
    const at = (f: string, x: number) => formula(f)?.(x)
    expect([at('2*x+1', 3), at('-x^2', 3), at('2^-1', 0), at('max(x, 4)', 1), at('exp(0)*pi', 0), at('3 - 2 - 1', 0), at('x**2/2', 4)]).toEqual([7, -9, 0.5, 4, Math.PI, 0, 8])
    for (const bad of ['', 'y', 'x x', '(x', 'constructor(x)', 'x;1', '2x', 'sin x', `${'('.repeat(200)}x`]) expect(formula(bad), bad).toBeNull()
  })
})

describe('Practice', () => {
  const b = notebook(), p = () => b.tutor.practice
  const status = (label: string) => { const i = b.tutor.files.ideas.find((x) => x.label === label); return i && deriveRecord(b.tutor.files.events).get(i.id)?.status }
  const go = async (want: Parameters<ReturnType<typeof p>['begin']>[0]): Promise<Sheet> => { const id = await p().begin(want); await b.tutor.idle(); return p().view(id) }
  const done = async (s: Sheet, a: Record<string, Answer>): Promise<Sheet> => { await p().check(s.id, a); await b.tutor.idle(); return p().view(s.id) }
  const asks = () => b.count('maker') + b.count('checker')
  const topics = () => p().home().groups.flatMap((g) => g.topics.map((t) => t.title))
  const nodes = async () => (await b.tutor.plans.map()).nodes

  it('opening the page asks no model, and one click makes one sheet in three calls', async () => {
    expect(p().home()).toMatchObject({ groups: [], shown: null })
    expect(p().ready()).toBe(false)
    expect(b.calls).toEqual([])
    const s = await go({ name: 'bias and variance' })
    expect(s).toMatchObject({ title: 'Bias and variance', review: false, state: 'open' })
    expect(s.questions.map((q) => q.ask.form)).toEqual(['graphs', 'chart', 'sort', 'code', 'write'])
    expect([b.count('maker'), b.count('checker')]).toEqual([1, 2])
    expect(topics()).toEqual(['Bias and variance'])
    // Nothing on the screen says what is right before it is checked.
    expect(JSON.stringify(s)).not.toMatch(/"key"|"why"|noise included/)
  })
  it('a sheet that was left opens as it was, and nothing is made', async () => {
    const s = await go({ name: 'Trees' }), q = s.questions[0]!.id, was = b.calls.length
    await p().answer(s.id, q, 1)
    expect(b.tutor.files.events).toEqual([])
    await b.again()
    const again = await go({ name: 'trees' })
    expect(again.id).toBe(s.id)
    expect(again.questions[0]!.answer).toBe(1)
    expect(b.calls.length).toBe(was)
    expect(await go({ topic: p().home().groups[0]!.topics[0]!.key })).toEqual(again)
  })
  it('two clicks at once are one sheet', async () => {
    const [x, y] = await Promise.all([p().begin({ name: 'Trees' }), p().begin({ name: 'Trees' })])
    await b.tutor.idle()
    expect(x).toBe(y)
    expect(b.count('maker')).toBe(1)
  })
  it('all of it is marked at the end, what was right stands on the Map, and what they wrote waits for whoever reads it', async () => {
    const s = await go({ name: 'Trees' })
    await expect(p().check(s.id, {})).rejects.toMatchObject({ code: 'CONFLICT' })
    const a = right(s), write = s.questions.at(-1)!.id
    let let_: (v: string) => void = () => {}
    const usual = (await import('../pretend.ts')).usual.grader
    b.script.grader = (t) => new Promise((ok) => { let_ = () => ok(usual(t) as string) })
    await p().check(s.id, a)
    expect(p().view(s.id)).toMatchObject({ state: 'checked', reading: true })
    expect(p().view(s.id).questions.map((q) => q.mark!.right)).toEqual([true, true, true, true, false])
    expect(p().view(s.id).questions.at(-1)!.mark!.points).toBeNull()
    while (!b.count('grader')) await new Promise((r) => setTimeout(r, 1))
    let_('')
    await b.tutor.idle()
    const now = p().view(s.id)
    expect(now.reading).toBe(false)
    expect(now.questions.at(-1)!.mark).toMatchObject({ right: true, points: [{ met: true }, { met: true }] })
    expect(b.count('grader')).toBe(1)
    expect(b.tutor.files.events.filter((e) => e.type === undefined)).toHaveLength(5)
    expect(b.tutor.files.events.every((e) => e.type === undefined && e.where === 'practice' && e.checked && e.test && e.cold)).toBe(true)
    expect((await nodes()).find((n) => n.title === 'Trees')).toMatchObject({ look: 'part', page: null })
    // Checking it twice counts once.
    await p().check(s.id, wrong(s))
    expect(b.tutor.files.events).toHaveLength(5)
    expect(write).toBe(now.questions.at(-1)!.id)
  })
  it('half of what was asked for is a miss that says what is missing', async () => {
    const s = await go({ name: 'Trees' }), done_ = await done(s, { ...right(s), [s.questions.at(-1)!.id]: 'half of it' })
    expect(done_.questions.at(-1)!.mark).toMatchObject({ right: false, points: [{ met: true }, { met: false }] })
  })
  it('the next sheet asks other parts, what was missed comes first the day after, and never the same way twice', async () => {
    const s = await go({ name: 'Trees' }), forms = new Map(s.questions.map((q) => [q.id, q.ask.form]))
    const a = right(s)
    a[s.questions[1]!.id] = 9
    await done(s, a)
    expect(status('Part 2 of Trees')).toBe('tried')
    b.clock += DAY
    const next = await go({ name: 'Trees' })
    const text = b.calls.findLast((c) => c.role === 'maker')!.text
    expect(text.split('PARTS:\n')[1]!.split('\n').slice(0, 3).map((l) => l.split(':')[0])).toEqual(['1. Part 2 of Trees', '2. Part 6 of Trees', '3. Part 7 of Trees'])
    expect(text).not.toContain('KNOWN IDEAS')
    expect(text).toContain('Not "chart".')
    expect(next.questions[0]!.ask.form).not.toBe('chart')
    expect(forms.size).toBe(5)
    expect(b.count('maker')).toBe(2)
  })
  it('somebody who has just read the answer has not shown it', async () => {
    const s = await go({ name: 'Trees' })
    await done(s, wrong(s))
    b.clock += 60_000
    // Two that were never asked, and three that were missed a minute ago.
    const again = await go({ name: 'Trees' })
    await done(again, right(again))
    const lines = b.tutor.files.events.filter((e) => e.type === undefined && e.session === again.id)
    expect(lines.map((e) => e.type === undefined && e.cold)).toEqual([true, true, false, false, false])
    expect(status('Part 1 of Trees')).not.toBe('shown')
  })

  describe('Review', () => {
    /** Everything on a sheet of this topic right, by code. */
    const show = async (name: string) => { const s = await go({ name }); await done(s, right(s)); return s }
    it('is there the day something is due, and gone for the day once it is finished', async () => {
      await show('Trees')
      expect(p().ready()).toBe(false)
      b.clock += 2 * DAY
      const was = b.calls.length
      expect(p().ready()).toBe(true)
      expect(b.calls.length).toBe(was)
      const r = await go({ review: true })
      expect(r).toMatchObject({ title: 'Review', review: true, state: 'open' })
      expect(r.questions).toHaveLength(5)
      expect(b.store.chats()).toEqual([])
      // Left halfway it is still there, and is the same one.
      await p().answer(r.id, r.questions[0]!.id, 0)
      expect(p().ready()).toBe(true)
      expect((await go({ review: true })).id).toBe(r.id)
      await done(r, wrong(r))
      expect(p().ready()).toBe(false)
      expect(status('Part 1 of Trees')).toBe('slipped')
      await b.again()
      expect(p().ready()).toBe(false)
      b.clock += DAY
      expect(p().ready()).toBe(true)
      await expect(p().begin({ review: true })).resolves.not.toBe(r.id)
    })
    it('what was missed on a sheet of a topic comes back tomorrow and not today', async () => {
      await show('Trees')
      b.clock += 3600_000
      const id = b.tutor.files.ideas.find((i) => i.label === 'Part 1 of Trees')!.id
      await b.tutor.files.record({ idea: id, where: 'practice', exercise: 'q_x', checked: true, test: true, page: '', thread: '', session: 'sh_x', entry: 'sh_x', label: 'wrong', hints: 0, cold: false })
      expect(p().ready()).toBe(false)
      b.clock += DAY
      expect(p().ready()).toBe(true)
      const r = await go({ review: true })
      expect(r.questions).toHaveLength(1)
    })
    it('nothing due is no Review, and asking for it anyway says so', async () => {
      await expect(p().begin({ review: true })).rejects.toMatchObject({ code: 'CONFLICT' })
    })
    it('before the long step it has to come from them', async () => {
      const files = b.tutor.files
      await show('Trees')
      const ideas = files.ideas.filter((i) => /^Part [1-5] of Trees$/.test(i.label))
      for (const d of [1, 4]) { b.clock += d * DAY; await files.record(...ideas.map((i) => ({ idea: i.id, where: 'practice' as const, exercise: `q_${d}`, checked: true, test: true, page: '', thread: '', session: `sh_${d}`, entry: `sh_${d}`, label: 'right' as const, hints: 0, cold: true }))) }
      b.clock += 8 * DAY
      const r = await go({ review: true })
      expect(r.questions.map((q) => q.ask.form).sort()).toEqual(['chart', 'write'])
    })
  })

  it('a result can be taken off, and put back', async () => {
    const s = await go({ name: 'Trees' }), now = await done(s, wrong(s)), q = now.questions[0]!.id
    await p().off(s.id, q, 'misread')
    expect(p().view(s.id).questions[0]!.mark!.off).toBe('misread')
    expect(status('Part 1 of Trees')).toBeUndefined()
    await p().off(s.id, q, null)
    expect(p().view(s.id).questions[0]!.mark!.off).toBeUndefined()
    expect(status('Part 1 of Trees')).toBe('tried')
    // "Undo" anywhere takes it back as well.
    await p().off(s.id, q, 'wrong')
    await b.store.undo()
    expect(p().view(s.id).questions[0]!.mark!.off).toBeUndefined()
  })

  describe('what cannot be asked', () => {
    it('a question the second model answers differently is never shown', async () => {
      b.script.checker = (t) => { const a = JSON.parse(checker(t)) as { answers: { answer: unknown }[] }; if (b.count('checker') === 1) a.answers[0]!.answer = 99; return JSON.stringify(a) }
      const s = await go({ name: 'Trees' })
      expect(s.questions.map((q) => q.ask.form)).toEqual(['chart', 'sort', 'code', 'write'])
      expect(asks()).toBe(3)
    })
    it('when none is good enough it says so after one more try, and never makes more calls than it may', async () => {
      b.script.checker = () => '{"answers":[]}'
      const s = await go({ name: 'Trees' })
      expect(s).toMatchObject({ state: 'failed', note: 'The questions could not be made.', questions: [] })
      expect(asks()).toBeLessThanOrEqual(MOST_CALLS)
      delete b.script.checker
      const again = await go({ name: 'Trees' })
      expect(again).toMatchObject({ id: s.id, state: 'open' })
    })
    it('words that are no topic are not kept as one', async () => {
      expect(await go({ name: 'asdf' })).toMatchObject({ state: 'failed', note: 'Meno cannot make questions on “Asdf”. Try another name for it.' })
      expect(topics()).toEqual([])
    })
    it('at the limit it says why, keeps the answers, and reads what they wrote when it can', async () => {
      const s = await go({ name: 'Trees' })
      b.script.grader = () => new ModelError('limit', undefined, b.clock + 3600_000)
      const now = await done(s, right(s))
      expect(now).toMatchObject({ state: 'checked', reading: false })
      expect(now.note).toContain('at its limit')
      delete b.script.grader
      b.clock += 2 * 3600_000
      // The same topic opens that sheet again, and it is read then.
      const later = await go({ name: 'Trees' })
      expect(later).toMatchObject({ id: s.id, note: null })
      expect(later.questions.at(-1)!.mark!.right).toBe(true)
    })
    it('Meno closed while it was being made: what is there can be answered, or it is made again', async () => {
      b.script.maker = () => new Promise(() => {})
      const id = await p().begin({ name: 'Trees' })
      await b.again()
      expect(p().view(id)).toMatchObject({ state: 'failed' })
      // The way back to it is on the page.
      expect(topics()).toEqual(['Trees'])
      delete b.script.maker
      expect(await go({ name: 'Trees' })).toMatchObject({ id, state: 'open' })
    })
    it('one part that is no good leaves the others, each with its own question', async () => {
      b.script.maker = (t) => { const [head, ...rest] = maker(t).split('\n'), { parts } = JSON.parse(head!) as { parts: unknown[] }; return [JSON.stringify({ parts: [parts[0], { label: 7 }, { idea: 900 }, ...parts.slice(3)] }), ...rest].join('\n') }
      const s = await go({ name: 'Trees' })
      expect(s.questions.map((q) => q.ask.form)).toEqual(['graphs', 'code', 'write'])
      expect(b.store.db.all<{ data: string }>('select data from practice_question order by n').map((r) => b.tutor.files.ideas.find((i) => i.id === (JSON.parse(r.data) as { idea: string }).idea)!.label)).toEqual(['Part 1 of Trees', 'Part 4 of Trees', 'Part 5 of Trees'])
    })
    it('what they wrote on a Review and nobody could read is read with the next sheet, and says so until then', async () => {
      const first = await go({ name: 'Trees' })
      await done(first, right(first))
      b.clock += 2 * DAY
      const r = await go({ review: true })
      expect(r.questions.some((q) => q.ask.form === 'write')).toBe(true)
      b.script.grader = () => new ModelError('offline')
      await done(r, right(r))
      delete b.script.grader
      expect(p().view(r.id).questions.some((q) => q.mark!.points === null)).toBe(true)
      expect(p().view(r.id).note).toBeTruthy()
      await go({ name: 'Joins' })
      expect(p().view(r.id).questions.every((q) => q.mark!.points !== null && q.mark!.right)).toBe(true)
    })
    it('somebody who wants no pictures gets none', async () => {
      await b.tutor.notes.aboutPage()
      b.tutor.notes.pictures = () => 'off'
      const s = await go({ name: 'Trees' })
      expect(s.questions.every((q) => q.ask.form !== 'graphs' && q.ask.form !== 'chart')).toBe(true)
    })
    it('an answer that cannot be one is refused', async () => {
      const s = await go({ name: 'Trees' })
      await expect(p().answer(s.id, s.questions[0]!.id, 7)).rejects.toMatchObject({ code: 'BAD_REQUEST' })
      await expect(p().answer(s.id, 'q_no', 0)).rejects.toMatchObject({ code: 'BAD_REQUEST' })
      expect(() => p().view('sh_no')).toThrow('not here')
    })
  })

  describe('with lessons', () => {
    it('a topic that has a lesson also gets the parts the lesson leaves out, and its Map says so', async () => {
      await world(b.store, b.tutor.files, () => b.clock, (t) => { b.clock = t })
      const key = b.named('Trees')!, own = b.tutor.files.lesson(key).ideas
      const s = await go({ topic: key })
      const kept = p().topics().find((t) => t.page === key)!
      expect(kept.parts).toEqual(expect.arrayContaining(own))
      expect(kept.parts.length).toBeGreaterThan(own.length)
      expect(s.questions.length).toBe(5)
      // It is in the list once, before and after.
      expect(topics().filter((t) => t === 'Trees')).toHaveLength(1)
      await done(s, right(s))
      expect(topics().filter((t) => t === 'Trees')).toHaveLength(1)
      expect((await nodes()).filter((n) => n.title === 'Trees')).toHaveLength(1)
    })
    it('a goal shows only what it is made of', async () => {
      await b.page('Reading')
      const s = await go({ name: 'Trees' })
      await done(s, right(s))
      expect(topics()).toEqual(['Trees'])
    })
  })

  it('a topic they named can be removed: it is asked about no more, and Undo or its name brings it back as it was', async () => {
    const s = await go({ name: 'Joins' })
    await done(s, right(s))
    b.clock += 2 * DAY
    expect(p().ready()).toBe(true)
    const { action } = await p().remove('practice:joins')
    expect(topics()).toEqual([])
    expect(p().ready()).toBe(false)
    await expect(p().begin({ topic: 'practice:joins' })).rejects.toThrow('not here')
    await b.store.undo(action!)
    expect(topics()).toEqual(['Joins'])
    expect(p().ready()).toBe(true)
    await p().remove('practice:joins')
    await b.again()
    expect(topics()).toEqual([])
    const ideas = b.tutor.files.ideas.length
    await go({ name: 'joins' })
    expect(topics()).toEqual(['Joins'])
    expect(b.tutor.files.ideas.length).toBe(ideas)
  })
  it('removed while its first questions are being made, it stays removed', async () => {
    const id = await p().begin({ name: 'Joins' })
    await p().remove('practice:joins')
    await b.tutor.idle()
    expect(p().view(id).state).toBe('open')
    expect(topics()).toEqual([])
    await expect(p().remove('practice:joins')).rejects.toThrow('not here')
  })
  it('asked to be tested in Chat, the sheet opens', async () => {
    const id = await b.tutor.chatNow()
    const out = await b.say('test me on trees', id), open = out.find((e) => e.type === 'open')
    expect(open?.type === 'open' && open.page).toMatch(/^sheet:sh_/)
    expect(b.beside(id).at(-1)).toBe('meno: I’m writing a quiz on Trees.')
    expect((await b.say('test me', id)).find((e) => e.type === 'open')).toEqual({ type: 'open', page: 'practice' })
  })
  it('a notebook from before Practice gets what it needs, and keeps what it has', () => {
    const file = `${b.root}/old.db`, old = new Db(file, { sync: false })
    old.sql.exec("drop trigger book_line_gone; drop table book_line; drop table book_page; drop table book; drop trigger find_vec_gone; drop trigger note_source_gone; drop table find_vec; drop table note_source; drop table note; drop table topic; drop table note_read; drop trigger folder_changed; drop trigger folder_gone; alter table folder drop column inside; drop table practice_topic; drop table practice_question; drop table practice_sheet; insert into meta(key, value) values ('kept', 'yes'); pragma user_version = 2")
    old.close()
    const now = new Db(file, { sync: false })
    expect(now.all('select * from practice_sheet')).toEqual([])
    expect(now.get('select value from meta where key = ?', 'kept')).toEqual({ value: 'yes' })
    now.close()
  })
})
