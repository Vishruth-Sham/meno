import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { Gateway, ModelError } from '../../server/learn/gateway.ts'
import type { Event, IdeaEvent, StepEvent } from '../../server/learn/types.ts'
import { deriveRecord } from '../../server/learn/record.ts'
import { firstLesson } from '../../server/learn/samples.ts'
import { Tutor, wholeSentences } from '../../server/learn/tutor.ts'
import { Store } from '../../server/store.ts'
import type { BoxEvent } from '../../shared/api.ts'
import { marks, scripted, usual, type Say, type Script } from '../pretend.ts'

let root: string, store: Store, tutor: Tutor, page: string, clock: number
const script: Script = {}
const calls: { role: string; text: string }[] = []
const watched = (): Script => Object.fromEntries((Object.keys(usual) as (keyof typeof usual)[]).map((r): [string, Say] => [r, (t: string, tools) => { calls.push({ role: r, text: t }); return (script[r] ?? usual[r])(t, tools) }]))
/** The marking is tried on the questions of the lesson that is there from the start. Outside of these tests a lesson asks none. */
async function open() {
  store = await Store.open(root, { sync: false })
  tutor = new Tutor(store, new Gateway(scripted(watched()), undefined, () => clock), () => clock)
  tutor.asksInLessons = true
  await tutor.settle()
}
async function say(text: string, on = page): Promise<BoxEvent[]> {
  const out: BoxEvent[] = []
  await tutor.box(on, text, (e) => out.push(e))
  clock += 60_000
  return out
}
const parts = (e: BoxEvent[]) => { const r = e.findLast((x) => x.type === 'reply'); return r?.type === 'reply' ? r.parts : [] }
const lineIn = (e: BoxEvent[]) => { const r = e.find((x) => x.type === 'line'); return r?.type === 'line' ? r.text : null }
const events = (): Event[] => tutor.files.events
const ideas = () => events().filter((e): e is IdeaEvent => e.type === undefined)
const steps = () => events().filter((e): e is StepEvent => e.type === 'step')
const result = (label: string) => tutor.talk(page).tested.find((t) => t.label === label)?.result
const FIT = 'Fitting on train and test', ORDER = 'Scaling and trees'
const turns = () => tutor.talk(page).threads.flatMap((t) => t.turns)
const status = (idea: string) => deriveRecord(events()).get(idea)?.status

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-tutor-'))
  for (const k of Object.keys(script)) delete script[k as keyof Script]
  calls.length = 0
  clock = new Date(2026, 5, 1, 9).getTime()
  await open()
  await store.createPage('Home')
  await firstLesson(store, tutor.files, () => clock)
  page = store.tree().find((n) => n.title === 'Scaling')!.id
})
afterEach(async () => { tutor.close(); await store.close(); fs.rmSync(root, { recursive: true, force: true }) })

describe('the lesson', () => {
  test('from the first question to an idea shown', async () => {
    expect(store.read(page).text).not.toContain('Your notes')
    expect(result(FIT)).toBeUndefined()
    expect(parts(await say('should I scale the test data?')).at(-1)).toContain('which scaler?')
    expect(parts(await say('no idea'))[0]).toContain('ask back')
    expect(parts(await say('leave it alone'))[0]).toContain('first hint')
    const next = parts(await say('right, the train scaler'))
    expect(next[0]).toContain('confirm and explain')
    expect(next.at(-1)).toContain('decision tree')
    expect(result(FIT)).toBe('led, with one hint')
    // The chain ends in new cases, the least secure idea first.
    const cases = parts(await say('right, the order stays'))
    expect(cases).toContain('Here is a new case on the same idea.')
    expect(cases.at(-1)).toContain('ages are missing')
    expect(parts(await say('right, train rows only')).at(-1)).toContain('logarithm')
    expect(result(FIT)).toBe('shown today, no hint')
    expect(parts(await say('right, same order')).at(-1)).toBe('That is all of it.')
    expect(result(ORDER)).toBe('shown today, no hint')
    expect(tutor.talk(page).open).toBe(false)
    expect(steps().map((e) => e.move)).toEqual(['ask_back', 'hint_1', 'confirm', 'confirm', 'confirm', 'confirm'])
  })
  test('two hints, then the answer, which is told and not known', async () => {
    await say('should I scale the test data?')
    for (const x of ['wrong', 'wrong again', 'wrong still']) await say(x)
    expect(steps().map((e) => e.move)).toEqual(['hint_1', 'hint_2', 'ladder_tell'])
    expect(result(FIT)).toBe('told today')
    // The case that follows within twelve hours cannot count as known, even when it is right.
    await say('right, order')
    await say('right, train')
    expect(ideas().at(-1)).toMatchObject({ test: true, label: 'right', cold: false })
    expect(result(FIT)).toBe('led today')
  })
  test('just tell me', async () => {
    await say('should I scale the test data?')
    expect(parts(await say('Just tell me.'))[0]).toContain('give the answer')
    expect(result(FIT)).toBe('told today')
    // The lesson goes on with its next question.
    expect(tutor.talk(page).open).toBe(true)
    expect(steps().at(-1)!.next.now).toBe('x_scale_tree')
    expect(parts(await say('just tell me')).at(-1)).toContain('ages are missing')
  })
  test('with Claude out of reach the hints, the answer and the next question are still there', async () => {
    await say('should I scale the test data?')
    script.grader = script.teacher = () => new ModelError('offline')
    await say('hint')
    expect(steps().at(-1)).toMatchObject({ verdict: 'hint', move: 'hint_1' })
    await say('just tell me')
    expect(steps().at(-1)).toMatchObject({ move: 'tell' })
    const at = steps().length
    await say('the same scaler').catch(() => {})
    expect(steps()).toHaveLength(at)
  })
  test('asking for a hint gets hints, and the answer only after two', async () => {
    await say('should I scale the test data?')
    expect(parts(await say('hint please'))[0]).toContain('first hint')
    expect(ideas()).toEqual([])
    expect(parts(await say('can I have a hint?'))[0]).toContain('second hint')
    expect(parts(await say('hint')).at(-1)).toContain('decision tree')
    expect(steps().map((e) => e.move)).toEqual(['hint_1', 'hint_2', 'ladder_tell'])
  })
  test('a hint asked for in other words is one too, and counts as a miss in a test', async () => {
    script.grader = (t) => marks(t, { kind: 'hint', points: [] })
    await say('test me')
    await say('could you nudge me a bit')
    expect(steps().at(-1)!.move).toBe('hint_1')
    expect(ideas().at(-1)).toMatchObject({ test: true, label: 'no_attempt' })
  })
  test('next question starts the lesson, moves on, and never goes quiet', async () => {
    expect(parts(await say('ok im ready')).at(-1)).toContain('which scaler?')
    expect(parts(await say('next question')).at(-1)).toContain('decision tree')
    const seen = new Set<string>()
    for (let i = 0; i < 4; i++) seen.add(parts(await say('next question')).at(-1)!)
    expect(seen.size).toBe(4)
    // None was answered, so they come round again, the one passed over longest ago first.
    expect(parts(await say('whats next'))).toEqual(['You skipped this one earlier.', expect.stringContaining('which scaler?')])
    expect(parts(await say('next question')).at(-1)).toContain('decision tree')
    expect(tutor.talk(page).open).toBe(true)
    expect(ideas()).toEqual([])
  })
  test('next question or a hint, sent while the next question is on its way, does not skip it', async () => {
    for (const x of ['next question', 'hint please']) {
      await say('should I scale the test data?')
      await Promise.all([say('right, train'), say(x)])
      expect(steps().at(-1)!.next.now).toBe('x_scale_tree')
      expect(tutor.files.asked(page)).not.toContain('x_fill_ages')
      clock += 9 * 24 * 3600_000
    }
  })
  test('asking for the lesson from another page opens it with its first question ready', async () => {
    const home = store.tree().find((n) => n.title === 'Home')!.id
    for (const x of ['teach me scaling', 'start the lesson']) expect(await say(x, home)).toEqual([expect.objectContaining({ type: 'entry' }), { type: 'open', page }])
    expect(turns().map((u) => u.text.at(-1))).toEqual([expect.stringContaining('which scaler?')])
    await say('right, train')
    expect(steps().at(-1)).toMatchObject({ move: 'confirm', exercise: 'x_scale_test' })
  })
  test('start asks the open question again and passes nothing over', async () => {
    const first = parts(await say('start')).at(-1)!
    for (const x of ['start', 'ready', 'begin', 'teach me scaling']) expect(parts(await say(x))).toEqual([first])
    await say('right, train')
    expect(steps().at(-1)).toMatchObject({ move: 'confirm', exercise: 'x_scale_test' })
  })
  test('a case passed over after a hint cannot be shown when it comes back, one passed over untouched can', async () => {
    await say('test me')
    await say('hint')
    for (let i = 0; i < 20 && !tutor.files.turns(page).at(-1)!.text.includes('You skipped this one earlier.'); i++) await say('next question')
    const s = () => events().findLast((e) => e.type === 'session')!
    for (let i = 0; i < 8; i++) { const e = s(); if (e.type === 'session' && e.next.now === 'x_fill_ages') break; await say('next question') }
    await say('right, train')
    expect(ideas().at(-1)).toMatchObject({ exercise: 'x_fill_ages', label: 'right', cold: false })
  })
  test('when everything was answered it says so in the conversation', async () => {
    await say('start')
    for (let i = 0; i < 9 && tutor.talk(page).open; i++) await say('just tell me')
    for (let i = 0; i < 9; i++) { await say('test me'); if (!tutor.talk(page).open) break; await say('just tell me') }
    expect(parts(await say('next question'))).toEqual(['You have been through every question on this page.'])
  })
  test('talk that is no answer uses up no hints', async () => {
    script.grader = (t) => marks(t, { kind: 'off_topic', points: [] })
    await say('start')
    for (const x of ['lol ok', 'hi', 'thanks', 'cool']) expect(parts(await say(x)).length).toBeGreaterThan(0)
    expect(steps().every((e) => e.move === 'aside')).toBe(true)
    expect(steps().at(-1)!.next).toMatchObject({ now: 'x_scale_test', hints: 0 })
  })
  test('the lesson is there from the start, once', async () => {
    const titles = () => store.tree().map((n) => n.title)
    await firstLesson(store, tutor.files)
    expect(titles().filter((x) => x === 'Scaling')).toHaveLength(1)
    await store.trash(page)
    await firstLesson(store, tutor.files)
    expect(titles()).not.toContain('Scaling')
  })
  test('certain and wrong is asked why, once', async () => {
    await say('should I scale the test data?')
    await say('certainly leave it')
    await say('certainly leave it')
    expect(steps().map((e) => e.move)).toEqual(['ask_reason', 'hint_1'])
  })
  test('a side question, and something else entirely, leave the question open', async () => {
    await say('should I scale the test data?')
    for (const x of ['aside one', 'aside two', 'aside three']) await say(x)
    expect(steps().map((e) => e.move)).toEqual(['aside', 'aside', 'aside'])
    await say('banana bread needs four eggs')
    expect(steps().at(-1)!.move).toBe('aside')
    expect(tutor.talk(page).open).toBe(true)
    expect(ideas()).toEqual([])
  })
  test('test me asks a case that was not seen, until there are none', async () => {
    const seen = new Set<string>()
    for (let i = 0; i < 4; i++) { seen.add(parts(await say('test me')).at(-1)!); await say('wrong'); await say('just tell me') }
    expect(seen.size).toBe(4)
    expect(parts(await say('test me'))).toEqual(['You have been through every question on this page.'])
  })
  test('a no-try at a test is recorded, and answered with a hint', async () => {
    await say('test me')
    await say('no idea')
    expect(ideas().at(-1)).toMatchObject({ test: true, label: 'no_attempt' })
    expect(steps().at(-1)!.move).toBe('hint_1')
    await say('right, train')
    expect(ideas().at(-1)).toMatchObject({ test: false, label: 'right', cold: false })
  })
  test('asking for the lesson on its own page asks its question', async () => {
    expect(parts(await say('teach me scaling')).at(-1)).toContain('which scaler?')
  })
})

describe('a lesson is there to be read', () => {
  const again = async () => { await tutor.close(); await store.close(); store = await Store.open(root, { sync: false }); tutor = new Tutor(store, new Gateway(scripted(watched()), undefined, () => clock), () => clock); await tutor.settle() }
  test('a question that stood under it by itself is gone, and what is typed is not taken for an answer to it', async () => {
    // It was put there when they were sent to it from another page.
    const other = await store.createPage('Notes')
    await say('teach me scaling', other)
    expect(turns().at(-1)!.text.join(' ')).toContain('which scaler?')
    const was = events().length
    await again()
    expect(turns()).toEqual([])
    expect(tutor.talk(page)).toMatchObject({ open: false, waitable: null })
    expect(events()).toHaveLength(was)
    calls.length = 0
    const e = await say('what does a scaler do?')
    expect(parts(e).join(' ')).not.toContain('which scaler?')
    expect(calls.some((c) => c.role === 'grader')).toBe(false)
    expect(turns()).toHaveLength(2)
  })
  test('it is gone too when all they did was ask for it in other words', async () => {
    await say('teach me scaling', await store.createPage('Notes'))
    await tutor.waitWhat(page, tutor.talk(page).waitable!, () => {})
    expect(steps().at(-1)).toMatchObject({ move: 'smaller', verdict: null })
    const was = events().length
    await again()
    expect(turns().filter((u) => u.by === 'meno')).toEqual([])
    expect(turns()).toEqual([])
    expect(events()).toHaveLength(was)
  })
  test('one they asked for stays, with its other words', async () => {
    await say('should I scale the test data?')
    await tutor.waitWhat(page, tutor.talk(page).waitable!, () => {})
    const had = turns().length
    await again()
    expect(turns()).toHaveLength(had)
  })
  test('what was answered stays with its result, without the question that came next', async () => {
    await say('should I scale the test data?')
    await say('right, the train scaler')
    expect(turns().at(-1)!.text.at(-1)).toContain('decision tree')
    const had = turns(), n = ideas().length
    await again()
    expect(turns()).toHaveLength(had.length)
    expect(turns().at(-1)!.text).toEqual(had.at(-1)!.text.slice(0, -1))
    expect(result(FIT)).toBe('led today')
    expect(ideas()).toHaveLength(n)
    expect(tutor.talk(page).open).toBe(false)
  })
  test('a question gets its answer there, and being tested happens in Practice', async () => {
    await again()
    for (const x of ['should I scale the test data?', 'why does the order stay the same?', 'trees need scaling too']) await say(x)
    expect(events().filter((e) => e.type === 'session')).toEqual([])
    expect(turns().filter((u) => u.by === 'meno')).toHaveLength(3)
    const e = await say('test me')
    expect(parts(e)).toEqual(['Scaling is open in Practice.'])
    expect(e.find((x) => x.type === 'open')).toMatchObject({ page: expect.stringMatching(/^sheet:/) })
    expect(parts(await say('next question'))).toEqual(['Scaling is open in Practice.'])
    expect(parts(await say('ok im ready'))[0]).toContain('The lesson is on this page')
    await tutor.idle()
  })
  test('wait, what puts it more simply and asks nothing back', async () => {
    await again()
    await say('what does a scaler do?')
    const { waitable } = tutor.talk(page)
    await tutor.waitWhat(page, waitable!, () => {})
    expect(tutor.talk(page).open).toBe(false)
    expect(turns().at(-1)!.text.join(' ')).not.toContain('Which two?')
    expect(calls.at(-1)!.text).toContain('MOVE: START AGAIN')
    expect(calls.at(-1)!.text).not.toContain('End with one small question')
  })
})
describe('holding an answer back', () => {
  beforeEach(() => say('should I scale the test data?'))
  test('a hint that gives it away is written again, and then not shown at all', async () => {
    let n = 0
    script.draft = script.teacher = () => (n++ ? 'What is it for?' : 'LEAK')
    expect(parts(await say('wrong'))).toEqual(['What is it for?'])
    script.draft = script.teacher = () => 'HANDS it over'
    const p = parts(await say('wrong'))
    expect(p[0]).toContain('A scaler holds two numbers')
    expect(JSON.stringify(tutor.talk(page))).not.toContain('HANDS')
  })
  test('a hint written ahead is dropped when the answer turns out right', async () => {
    script.draft = () => 'AHEAD'
    expect(parts(await say('right, train'))[0]).toContain('confirm')
    expect(parts(await say('half right'))[0]).not.toContain('AHEAD')
    expect(JSON.stringify(tutor.talk(page))).not.toContain('AHEAD')
  })
  test('an unchecked hint is never shown', async () => {
    script.guard = () => new ModelError('failed')
    expect(parts(await say('wrong'))[0]).toContain('What did a salary look like')
  })
  test('the teacher is told what to hold back, but not what they already said', async () => {
    await say('half of it')
    const t = calls.findLast((c) => c.role === 'draft')!.text
    expect(t.split('WITHHELD:')[1]).not.toContain('must be scaled too')
    expect(t.split('WITHHELD:')[1]).toContain('same scaler that was fitted')
    expect(t.split('WITHHELD:')[1]).toContain('keeps the order')
    expect(t.split('ALREADY SAID:')[1]).toContain('must be scaled too')
  })
  test('an explanation stops before a sentence that answers the next question', async () => {
    script.teacher = () => 'That holds. LEAK about trees. And more.'
    const out = await say('right, train')
    expect(out.filter((e) => e.type === 'text').map((e) => (e.type === 'text' ? e.parts.join(' ') : '')).join()).not.toContain('LEAK')
    expect(parts(out)[0]).toBe("That's right.")
    expect(parts(out)[1]).toContain('Scale the test data with the scaler')
  })
  test('praise is dropped', async () => {
    script.teacher = () => 'Great job! It holds. Well done.'
    expect(parts(await say('right, train'))[0]).toBe('It holds.')
  })
  test('nothing the screen gets says what a right answer would be', async () => {
    const t = JSON.stringify(tutor.talk(page))
    for (const x of ['rubric', 'essential', 'must be scaled too', 'hints']) expect(t).not.toContain(x)
    // The rows stand above questions that are still open.
    await say('no idea')
    await say('wrong')
    const rows = tutor.talk(page).tested
    expect(rows).toEqual([expect.objectContaining({ label: FIT, result: 'tried today' })])
    const lesson = tutor.files.lesson(page)
    for (const l of tutor.files.ideas.map((i) => i.label)) for (const x of Object.values(lesson.exercises)) for (const p of x.rubric.essential) expect(p.text.toLowerCase()).not.toContain(l.toLowerCase())
  })
})

describe('when something goes wrong', () => {
  beforeEach(() => say('should I scale the test data?'))
  test('a grader that fails records nothing, and the question stays open', async () => {
    script.grader = () => new ModelError('offline')
    expect(lineIn(await say('right, train'))).toBe('Offline. Your notes still save.')
    expect(ideas()).toEqual([])
    delete script.grader
    await say('right, train')
    expect(ideas()).toHaveLength(1)
  })
  test('a teacher that fails leaves the prepared words', async () => {
    script.teacher = () => new ModelError('failed')
    const p = parts(await say('right, train'))
    expect(p[0]).toBe("That's right.")
    expect(p.at(-1)).toContain('decision tree')
  })
  test('a doubtful right is read again', async () => {
    script.grader = (t) => marks(t, { confidence: 0.5 })
    script.second = (t) => marks(t.replace('right, train', 'wrong'))
    await say('right, train')
    expect(steps().at(-1)!.verdict).toBe('wrong')
    script.second = () => new ModelError('failed')
    await say('right, train')
    expect(steps().at(-1)!.verdict).toBe('partial')
  })
  test('an answer that was graded is answered after a crash, without grading it again', async () => {
    script.teacher = () => { store.abandon(); return new ModelError('failed') }
    await say('right, train').catch(() => {})
    const graded = calls.filter((c) => c.role === 'grader').length
    tutor.close()
    delete script.teacher
    await open()
    const turns = tutor.talk(page).threads.flatMap((t) => t.turns)
    expect(turns.at(-1)!.by).toBe('meno')
    expect(turns.at(-1)!.text.at(-1)).toContain('decision tree')
    expect(calls.filter((c) => c.role === 'grader')).toHaveLength(graded)
    expect(ideas()).toHaveLength(1)
    await say('right, order')
    expect(steps().at(-1)!.exercise).toBe('x_scale_tree')
  })
  test('Esc before the grading keeps the entry and records nothing', async () => {
    script.grader = () => new Promise(() => {})
    const out: BoxEvent[] = []
    await tutor.box(page, 'right, train', (e) => { out.push(e); if (e.type === 'entry') setTimeout(() => tutor.cancel(e.entry), 5) })
    expect(out.map((e) => e.type)).toEqual(['entry'])
    expect(ideas()).toEqual([])
    expect(tutor.talk(page).threads.at(-1)!.turns.at(-1)).toMatchObject({ by: 'me', text: ['right, train'] })
  })
  test('at the limit of the login, hints and answers still come from the lesson', async () => {
    const until = clock + 3600_000
    script.grader = script.teacher = () => new ModelError('limit', undefined, until)
    expect(lineIn(await say('right, train'))).toMatch(/^Meno can’t read answers until 10:\d\d\. The hints/)
    expect(parts(await say('hint'))[0]).toContain('What did a salary look like')
    expect(ideas()).toEqual([])
    expect(parts(await say('just tell me'))[0]).toContain('Scale the test data with the scaler')
    expect(ideas().map((e) => e.label)).toEqual(['told'])
  })
})

describe('the other ways in', () => {
  test('a question no lesson covers becomes a small chain, which cannot show anything', async () => {
    expect(parts(await say('what does dropout do?'))).toEqual(['Let’s work it out.', 'What does a unit learn to lean on?'])
    expect(parts(await say('right, its neighbours')).at(-1)).toBe('So what does switching some off do?')
    await say('right, it stops that')
    expect(ideas().every((e) => !e.checked && !e.cold && e.label === 'right')).toBe(true)
    expect(tutor.files.ideas.map((i) => i.label)).toContain('Dropout')
    expect(tutor.talk(page).open).toBe(false)
  })
  test('a lookup is answered straight away', async () => {
    expect(parts(await say('what is the syntax for a scaler?'))[0]).toBe('Pretend: answer.')
    expect(tutor.talk(page).open).toBe(false)
  })
  test('a why is worked out together', async () => {
    script.router = () => JSON.stringify({ intent: 'question', lookup: false, about: null, confidence: 0.9 })
    expect(parts(await say('why does dropout help?')).at(-1)).toBe('What does a unit learn to lean on?')
  })
  test('what the router calls a follow-up is answered, knowing what was said', async () => {
    script.router = (t) => JSON.stringify({ intent: 'note', follows: t.includes('JUST BEFORE'), lookup: false, own: true, confidence: 0.9 })
    expect(parts(await say('tell me about transformers'))[0]).toBe('Pretend: answer.')
    script.router = (t) => JSON.stringify({ intent: 'question', follows: t.includes('JUST BEFORE'), lookup: false, own: t.includes('JUST BEFORE'), confidence: 0.9 })
    expect(parts(await say('tell me about transformers'))[0]).toBe('Pretend: answer.')
    for (const x of ['explain that more simply', 'and why is it better', 'continue', 'so it is a weighted average']) {
      expect(parts(await say(x))[0]).toBe('Pretend: answer.')
      expect(calls.findLast((c) => c.role === 'teacher')!.text).toContain('tell me about transformers')
    }
    expect(tutor.talk(page).open).toBe(false)
    // Without a reader it is still answered.
    script.router = () => new ModelError('failed')
    expect(parts(await say('hm and then'))[0]).toBe('Pretend: answer.')
  })
  test('short casual lines are answered, also the very first', async () => {
    for (const x of ['hi', 'ok', 'thx', '?']) expect(parts(await say(x))[0]).toBe('Pretend: reply.')
  })
  test('two lines sent quickly on a fresh page are one conversation', async () => {
    script.router = () => JSON.stringify({ intent: 'question', follows: true, lookup: true, confidence: 0.9 })
    const one = say('tell me about transformers')
    await new Promise((r) => setTimeout(r, 30))
    await Promise.all([one, say('the ai one')])
    expect(tutor.talk(page).threads).toHaveLength(1)
    expect(calls.findLast((c) => c.role === 'router')!.text).toContain('Meno: Pretend: answer.')
  })
  test('what Meno can do is said plainly', async () => {
    for (const x of ['what can you do', 'how do i use this', 'help']) expect(parts(await say(x))[0]).toBe('Pretend: answer.')
  })
  test('a long conversation keeps how it began', async () => {
    script.router = () => JSON.stringify({ intent: 'question', follows: true, lookup: true, confidence: 0.9 })
    await say('tell me about transformers')
    for (let i = 0; i < 13; i++) await say(`line ${i}`)
    const seen = calls.findLast((c) => c.role === 'teacher')!.text
    expect(seen).toContain('tell me about transformers')
    expect(seen).toContain('left out here')
  })
  test('nothing goes in the record on a guess at what a line is about', async () => {
    script.router = () => JSON.stringify({ intent: 'question', lookup: true, about: 'k_fit_on_train', confidence: 0.5 })
    await say('how long does it take')
    expect(ideas()).toEqual([])
  })
  test('a question made up on the way gives one nudge, then the answer to what was asked', async () => {
    await say('what does dropout do?')
    await say('wrong')
    expect(parts(await say('wrong again'))[0]).toContain('give the answer')
    expect(tutor.talk(page).open).toBe(false)
  })
  test('asking something else ends a question made up on the way', async () => {
    await say('what does dropout do?')
    expect(parts(await say('aside what is a unit'))[0]).toBe('Pretend: answer.')
    expect(tutor.talk(page).open).toBe(false)
  })
  test('a thought is replied to in a sentence, and stays where it is', async () => {
    const out = await say('ask Sam about the scaler tomorrow')
    expect(parts(out)[0]).toBe('Pretend: answer.')
    expect(calls.findLast((c) => c.role === 'teacher')!.text).toContain('This is a thought of theirs')
    expect(tutor.talk(page).threads.at(-1)!.turns[0]!.text).toEqual(['ask Sam about the scaler tomorrow'])
  })
  test('a claim that is a usual mistake is asked about, and any other is left alone', async () => {
    script.router = () => JSON.stringify({ intent: 'assertion', about: 'k_fit_on_train', confidence: 0.9 })
    script.grader = (t) => marks(t, { wrong: 'w1' })
    expect(parts(await say('you never scale the test data'))).toEqual(['Before I respond, what makes that feel right?'])
    expect(ideas()).toEqual([])
  })
  test('that was a note takes the reading back', async () => {
    await say('should I scale the test data?')
    await say('right, train')
    expect(result(FIT)).toBe('led today')
    await say('that was a note')
    expect(result(FIT)).toBeUndefined()
  })
  test('wait, what: an explanation starts again smaller, and comes back to where it was', async () => {
    await say('should I scale the test data?')
    await say('right, train')
    const out: BoxEvent[] = []
    await tutor.waitWhat(page, tutor.talk(page).waitable!, (e) => out.push(e))
    expect(parts(out)).toEqual(['A scaler holds two numbers.', 'Which two?'])
    expect(parts(await say('right, mean and spread')).at(-1)).toContain('decision tree')
    expect(events().filter((e) => e.type === 'wait_what')).toHaveLength(1)
  })
  test('wait, what: a question is asked more simply', async () => {
    await say('should I scale the test data?')
    await tutor.waitWhat(page, tutor.talk(page).waitable!, () => {})
    expect(steps().at(-1)!.move).toBe('smaller')
    expect(ideas()).toEqual([])
  })
  test('removing the open question ends it, and the record stays', async () => {
    await say('should I scale the test data?')
    await say('right, train')
    await tutor.remove(page, tutor.talk(page).waitable!)
    expect(tutor.talk(page).open).toBe(false)
    expect(result(FIT)).toBe('led today')
  })
})

describe('what the review found: the record', () => {
  const right = 'right, train rows only'
  test('a note does not undo having read the answer', async () => {
    await say('test me')
    await say('just tell me')
    await say('that was a note')
    await say(right)
    expect(status('k_fit_on_train')).toBe('told')
    await say('test me')
    await say(right)
    expect(status('k_fit_on_train')).not.toBe('shown')
  })
  test('a note does not undo a hint, nor a first try', async () => {
    await say('test me')
    await say('wrong')
    await say('that was a note')
    await say(right)
    expect(ideas().at(-1)).toMatchObject({ label: 'right', test: false, cold: false })
  })
  test('after a note, an answer is still graded against the question on the screen', async () => {
    await say('should I scale the test data?')
    await say('right, train')
    await say('that was a note')
    await say('right, the order')
    expect(steps().at(-1)!.exercise).toBe('x_scale_tree')
  })
  test('a note takes back the newest line that something was made of, and says no more than that', async () => {
    await say('should I scale the test data?')
    await say('that wasn’t fair')
    await say('right, train')
    expect(parts(await say('that was a note'))).toEqual(['Got it. It is a note now, “Right, train”, and you can remove my reply above.'])
    expect(result(FIT)).toBeUndefined()
    // The question that began it all: taking that back ends it.
    clock += 9 * 24 * 3600_000
    await say('should I scale the test data?')
    expect(tutor.talk(page).open).toBe(true)
    await say('that was a note')
    expect(tutor.talk(page).open).toBe(false)
  })
  test('listing every option does not get the right one confirmed', async () => {
    await say('should I scale the test data?')
    script.grader = (t) => marks(t, { wrong: 'w2' })
    await say('the train scaler, or a new one, or skip it?')
    expect(steps().at(-1)).toMatchObject({ verdict: 'partial', met: [] })
    delete script.grader
    await say('wrong')
    const t = calls.findLast((c) => c.role === 'guard')!.text
    expect(t.split('WITHHELD:')[1]).toContain('same scaler that was fitted')
  })
  test('evidence that is not in the reply, or a grader that is not sure, is not remembered', async () => {
    await say('should I scale the test data?')
    script.grader = (t) => marks(t, { points: [{ id: 'e1', mark: 'met', evidence: 'something else' }] })
    await say('hm')
    script.grader = (t) => marks(t, { points: [{ id: 'e1', mark: 'met', evidence: 'maybe scale' }], confidence: 0.3 })
    await say('maybe scale')
    expect(steps().map((e) => e.met)).toEqual([[], []])
  })
  test('a line typed while Meno is still answering is not graded against a question nobody has seen', async () => {
    await say('should I scale the test data?')
    await say('right, train')
    const a = tutor.box(page, 'right, the order stays', () => {})
    const b = tutor.box(page, 'I mean nothing changes', () => {})
    await Promise.all([a, b])
    expect(steps().filter((e) => e.move !== 'aside').at(-1)!.exercise).toBe('x_scale_tree')
    expect(ideas().filter((e) => e.test)).toEqual([])
    await say(right)
    expect(ideas().at(-1)).toMatchObject({ exercise: 'x_fill_ages', test: true, cold: true })
  })
  test('both are kept and shown at once, each with its own reply after it', async () => {
    await say('should I scale the test data?')
    let free = () => {}
    script.grader = async (t) => { await new Promise<void>((r) => { free = r }); return marks(t) }
    const a = tutor.box(page, 'wrong', () => {})
    const b = tutor.box(page, 'buy milk on the way home', () => {})
    await new Promise((r) => setTimeout(r, 60))
    expect(turns().slice(-2).map((u) => u.text[0])).toEqual(['wrong', 'buy milk on the way home'])
    script.grader = (t) => marks(t)
    free()
    await Promise.all([a, b])
    expect(turns().slice(2, 5).map((u) => u.by)).toEqual(['me', 'meno', 'me'])
    const t = calls.filter((c) => c.role === 'draft')[0]!.text
    expect(t).not.toContain('buy milk')
  })
  test('an answer that was stopped halfway still counts as read', async () => {
    script.router = () => JSON.stringify({ intent: 'question', lookup: true, about: 'k_fit_on_train', confidence: 0.9 })
    const then: number[] = []
    await tutor.box(page, 'what is the syntax for a scaler?', (e) => { if (e.type === 'text') then.push(ideas().length) })
    expect(then[0]).toBe(1)
    expect(ideas().map((e) => e.label)).toEqual(['told'])
  })
  test('a test left open since yesterday gives way to a question', async () => {
    await say('test me')
    clock += 13 * 3600_000
    script.router = () => JSON.stringify({ intent: 'question', lookup: true, about: 'k_fit_on_train', confidence: 0.9 })
    await say('which rows give the average?')
    expect(tutor.talk(page).open).toBe(false)
    expect(status('k_fit_on_train')).toBe('told')
  })
  test('a side question about another idea counts that one as told', async () => {
    await say('test me')
    script.grader = (t) => marks(t, { kind: 'aside', points: [] })
    script.router = () => JSON.stringify({ intent: 'question', about: 'k_scaling_keeps_order', confidence: 0.9 })
    await say('do trees need scaling?')
    expect(status('k_scaling_keeps_order')).toBe('told')
    expect(status('k_fit_on_train')).toBeUndefined()
  })
  test('wait, what on a test: a miss after it still counts, and a right answer is led', async () => {
    await say('test me')
    await tutor.waitWhat(page, tutor.talk(page).waitable!, () => {})
    clock += 60_000
    await say('wrong')
    expect(ideas().at(-1)).toMatchObject({ test: true, label: 'wrong' })
    await say('just tell me')
    await say('test me')
    await tutor.waitWhat(page, tutor.talk(page).waitable!, () => {})
    clock += 60_000
    await say('right, train and order')
    expect(ideas().at(-1)).toMatchObject({ test: true, label: 'right', cold: false })
  })
  test('just tell me on the small question goes back to the one that was left', async () => {
    await say('should I scale the test data?')
    await say('right, train')
    await tutor.waitWhat(page, tutor.talk(page).waitable!, () => {})
    clock += 60_000
    expect(parts(await say('just tell me')).at(-1)).toContain('decision tree')
    expect(tutor.talk(page).open).toBe(true)
  })
  test('removing a hint leaves the question open', async () => {
    await say('should I scale the test data?')
    await say('wrong')
    await tutor.remove(page, turns().at(-1)!.id)
    expect(tutor.talk(page).open).toBe(true)
    await tutor.remove(page, turns()[1]!.id)
    expect(tutor.talk(page).open).toBe(false)
  })
  test('a question that was never shown before a crash is shown at launch', async () => {
    const real = tutor.files.say.bind(tutor.files)
    tutor.files.say = async () => { throw new Error('gone') }
    await say('test me').catch(() => {})
    tutor.files.say = real
    expect(turns().filter((u) => u.by === 'meno')).toEqual([])
    tutor.close()
    await store.close()
    await open()
    expect(turns().at(-1)).toMatchObject({ by: 'meno', text: [expect.stringContaining('ages are missing')] })
    await say(right)
    expect(ideas().at(-1)).toMatchObject({ test: true, cold: true })
  })
})

describe('what the review found: what is shown', () => {
  test('the line for the teacher alone never shows, wherever it is', async () => {
    script.teacher = script.draft = (t) => { const x = usual.teacher(t) as string; return `First.\n\nEXPECT: they say the point. Yes.\n\n${x}\n` }
    await say('should I scale the test data?')
    const seen: string[] = []
    for (const x of ['wrong', 'right, train']) for (const e of await say(x)) seen.push(JSON.stringify(e))
    await tutor.waitWhat(page, tutor.talk(page).waitable!, (e) => seen.push(JSON.stringify(e)))
    expect(seen.join()).toContain('Which two?')
    expect(seen.join() + JSON.stringify(tutor.talk(page))).not.toMatch(/EXPECT|they say the point/)
  })
  test('a hint in the words of a point is refused, whatever the guard says', async () => {
    script.draft = script.teacher = () => 'What if you use the same scaler that was fitted on the training data?'
    script.guard = () => '{"gives":false}'
    await say('should I scale the test data?')
    expect(parts(await say('wrong'))[0]).toContain('What did a salary look like')
  })
  test('the hints of a chain made on the spot are only used once they were read', async () => {
    script.teacher = script.draft = () => 'LEAK'
    script.proof = () => new ModelError('failed')
    await say('what does dropout do?')
    await tutor.idle()
    expect(parts(await say('wrong'))).toEqual(['Which part of this can you already explain?'])
    await say('just tell me')
    script.proof = () => '{"gives":[3]}'
    await say('what does dropout do?')
    await tutor.idle()
    expect(parts(await say('wrong'))).toEqual(['Look at the others.'])
  })
  test('a question that gives itself away is skipped', async () => {
    script.proof = (t) => (t.includes('So what does') ? '{"gives":[1]}' : '{"gives":[]}')
    await say('what does dropout do?')
    await tutor.idle()
    await say('right, its neighbours')
    expect(tutor.talk(page).open).toBe(false)
  })
  test('a slow draft gives way to the prepared hint after eight seconds', async () => {
    await say('should I scale the test data?')
    const after = (ms: number, x: string) => () => new Promise<string>((r) => setTimeout(() => r(x), ms))
    script.draft = after(6500, 'Late.')
    script.guard = after(3500, '{"gives":false}')
    const t = performance.now()
    expect(parts(await say('wrong'))[0]).toContain('What did a salary look like')
    expect(performance.now() - t).toBeLessThan(8500)
  }, 15_000)
  test('off topic is read again by the rules too', async () => {
    await say('should I scale the test data?')
    script.grader = (t) => marks(t, { kind: 'off_topic', points: [] })
    expect(parts(await say('i want to learn transformers')).at(-1)).toBe('Pretend: transformers, explained.')
  })
})

describe('teaching in the conversation', () => {
  const chat = () => tutor.chatNow(true), home = () => store.tree().find((n) => n.title === 'Home')!.id
  const at = () => tutor.files.events.findLast((e): e is StepEvent => e.type === 'step')!
  const pages = () => store.all().filter((p) => tutor.files.lesson(p.id).ideas.length).length
  test('it begins at once, in a chat and on a page, by the words and by the meaning, and writes no lesson', async () => {
    const had = pages()
    for (const x of ['teach me hashing', 'I want to learn hashing']) for (const on of [await chat(), await store.createPage('Notes')]) {
      expect(parts(await say(x, on))).toEqual(['Starting with what hashing rests on.', 'Pretend: hashing, explained.'])
      // Nothing is asked, so nothing waits for an answer and nothing is recorded.
      expect(tutor.talk(on).open).toBe(false)
    }
    expect(calls.some((c) => c.role === 'scope' || c.role === 'course')).toBe(false)
    expect(tutor.files.events.filter((e) => e.type === 'step' || e.type === 'session')).toHaveLength(0)
    expect(pages()).toBe(had)
  })
  test('it knows them, and goes on from what was said when they steer it', async () => {
    const on = await chat()
    await say('teach me hashing', on)
    for (const x of ['i know what a bucket is already', 'the next part']) {
      expect(parts(await say(x, on))).toEqual(['Pretend: the next part of hashing.'])
      const got = calls.findLast((c) => c.role === 'explain')!.text
      expect(got).toContain('Meno: Starting with what hashing rests on.')
      expect(got).toContain(x)
    }
    // A question in between is just answered.
    expect(parts(await say('what is a table?', on))[0]).toContain('Pretend answer')
  })
  test('told to stop asking and just explain, the steps end and it explains', async () => {
    const on = await chat()
    await say('teach me hashing by asking', on)
    script.grader = (t) => marks(t, { kind: 'explain', points: [] })
    expect(parts(await say('stop asking me stuff, just explain it', on)).at(-1)).toContain('explained')
    expect(tutor.talk(on).open).toBe(false)
  })
  test('on a page, going on goes on with what was explained', async () => {
    await say('teach me hashing', home())
    for (const x of ['go on', 'wait, what?', 'next']) expect([x, parts(await say(x, home()))]).toEqual([x, ['Pretend: the next part of this.']])
    expect(tutor.talk(home()).open).toBe(false)
  })
  test('what is written on the way to going on is not kept', async () => {
    const on = await chat()
    await say('teach me hashing', on)
    script.talk = async (_t, tools) => { await tools!.say!({ text: 'They steer it, so further.' }); await tools!.teach!({ topic: 'hashing', further: true }); return '' }
    await say('deeper', on)
    expect(JSON.stringify(tutor.talk(on).threads)).not.toContain('They steer it')
  })
  test('steps with a question open give way when they want another subject explained', async () => {
    const on = await chat()
    await say('teach me hashing by asking', on)
    expect(tutor.talk(on).open).toBe(true)
    await say('teach me fractions', on)
    expect(tutor.talk(on).open).toBe(false)
  })
  test('asked to be asked, the steps are those of a lesson, and more follow when they go on', async () => {
    {
      const on = await chat()
      await say('teach me hashing by asking', on)
      for (const [x, move] of [['no idea', 'ask_back'], ['wrong', 'hint_1'], ['wrong', 'hint_2'], ['wrong', 'ladder_tell']] as const) { await say(x, on); expect(at().move).toBe(move) }
      expect(tutor.talk(on).threads.at(-1)!.turns.at(-1)!.text.at(-1)).toBe('Picture hashing. Step 2 of hashing?')
      // Something beside it is answered, and the question stays.
      await say('aside what is a table', on)
      expect(at()).toMatchObject({ move: 'aside' })
      expect(tutor.talk(on).open).toBe(true)
      expect(parts(await say('right, that', on)).at(-1)).toContain('Say “go on”')
      expect(tutor.talk(on).open).toBe(false)
      expect(parts(await say('go on', on)).at(-1)).toBe('Picture Teach me hashing. Step 3 of Teach me hashing?')
      expect(calls.findLast((c) => c.role === 'course')!.text).toContain('- Picture hashing. Step 2 of hashing?')
      await say('right, that', on); await say('right, that', on)
      expect(parts(await say('continue', on)).at(-1)).toContain('Step 5')
    }
  })
  test('what they say while the later steps are still being written is taken, and the steps go on from there', { timeout: 20_000 }, async () => {
    await tutor.close()
    // The course comes slowly, and the rest at once.
    const quick = scripted(watched()), slow = scripted(watched(), 3)
    tutor = new Tutor(store, new Gateway((m, s, role, tools) => (role === 'course' ? slow : quick)(m, s, role, tools), undefined, () => clock), () => clock)
    for (const on of [await chat(), await chat()]) for (const [x, move] of [['right, that', 'confirm'], ['wrong', 'hint_1'], ['no idea', 'ask_back']] as const) {
      let answered: Promise<BoxEvent[]> | null = null
      await tutor.box(on, 'teach me hashing by asking', (e) => { if (e.type === 'text' && e.parts.at(-1)?.includes('Step 1 of hashing?')) answered ??= say(x, on) })
      expect(answered, x).not.toBeNull()
      const got = parts(await answered!)
      expect(at().move, x).toBe(move)
      if (move === 'confirm') expect(got.at(-1)).toBe('Picture hashing. Step 2 of hashing?')
      else expect(parts(await say('right, that', on)).at(-1)).toBe('Picture hashing. Step 2 of hashing?')
      expect(parts(await say('right, that', on)).at(-1)).toContain('Say “go on”')
      // Something else is answered before the steps are written.
      await say('teach me hashing by asking', on)
      const n = tutor.files.lesson(on).adhoc
      expect(Object.values(n).at(-1)).toHaveLength(1)
      expect(parts(await say('aside what is a table', on)).length).toBeGreaterThan(0)
      await tutor.idle()
      expect(parts(await say('right, that', on)).at(-1)).toBe('Picture hashing. Step 2 of hashing?')
      await say('right, that', on)
    }
  })
  test('what Meno said before it began to teach stays', async () => {
    script.talk = async (_t, tools) => { await tools!.say!({ text: 'Salt lowers the point at which water freezes.' }); await tools!.teach!({ topic: 'fractions' }); return '' }
    const c = await chat()
    await say('first tell me why salt melts ice, then teach me fractions', c)
    expect(tutor.talk(c).threads.flatMap((t) => t.turns).filter((u) => u.by === 'meno').map((u) => u.text)).toEqual([['Salt lowers the point at which water freezes.'], ['Starting with what fractions rests on.', 'Pretend: fractions, explained.']])
  })
  test('nothing in it counts as shown', async () => {
    const c = await chat()
    await say('teach me hashing by asking', c); await say('right, one', c); await say('right, two', c)
    const last = ideas().filter((e) => e.where === 'teach')
    expect(last).toHaveLength(2)
    expect(last.every((e) => !e.test && !e.checked && !e.cold)).toBe(true)
    expect(status(last[0]!.idea)).toBe('led')
    expect((await tutor.plans.map()).nodes.map((n) => n.title)).toEqual(['Scaling'])
  })
  test('a lesson that is there is used, also under another name', async () => {
    script.match = (t) => JSON.stringify({ lesson: /<topic>putting features on one range/.test(t) ? 1 : null })
    expect((await say('teach me scaling', home())).at(-1)).toEqual({ type: 'open', page })
    expect((await say('I want to learn putting features on one range', home())).at(-1)).toEqual({ type: 'open', page })
    const c = await chat(), e = await say('teach me scaling', c)
    expect(parts(e)).toEqual(['There is a lesson on that, called Scaling.'])
    expect(e.at(-1)).toEqual({ type: 'open', page })
  })
  test('it ends when they want to stop, and a longer line in a chat is still for the chat', async () => {
    const c = await chat()
    await say('teach me hashing by asking', c)
    expect(parts(await say('banana enough of that', c))[0]).toContain('Pretend answer')
    expect(tutor.talk(c).open).toBe(true)
    expect(parts(await say('banana, enough for today', c))).toEqual(['We stop here.'])
    expect(tutor.talk(c).open).toBe(false)
    for (const x of ['that’s enough for now', 'let’s stop here', 'ok stop', 'that’s enough', 'I’m done for today']) {
      await say('teach me hashing by asking', c)
      expect([x, parts(await say(x, c))]).toEqual([x, ['We stop here.']])
    }
  })
  test('a lesson can be stopped too, and its question is there when they are back', async () => {
    await say('start')
    script.router = () => JSON.stringify({ intent: 'chat', stop: true, confidence: 0.9 })
    script.grader = (t) => marks(t, { kind: 'stop', points: [] })
    expect(parts(await say('let’s leave it here for tonight'))).toEqual(['We stop here. The question waits until you are back.'])
    expect(tutor.talk(page).open).toBe(true)
  })
  test('stopping is understood also when it is put in the wrong place, and a step that asks for that very word takes it', async () => {
    const c = await chat()
    await say('teach me hashing by asking', c)
    script.grader = (t) => marks(t, { kind: 'stop', points: [] })
    expect(parts(await say('banana honestly that is plenty', c))).toEqual(['We stop here.'])
    script.grader = (t) => marks(t, { kind: 'attempt' })
    script.course = () => ['{"label":"Recursion","statement":"It ends somewhere","lead":"We begin."}', '{"prompt":"What does it do at the base case?","essential":["It must stop calling itself."],"extra":[],"wrong":[],"askBack":"What is left?","hints":["a","b"],"answer":"It stops."}'].join('\n')
    await say('teach me recursion by asking', c)
    expect(parts(await say('stop', c))).not.toEqual(['We stop here.'])
  })
  test('“teach me this” is about the page they are on, and without anything there it asks', async () => {
    const on = await store.createPage('')
    expect(parts(await say('I want to learn this', on))).toEqual(['What would you like to learn?'])
    await store.act('Wrote', on, [{ op: 'edit', page: on, edit: { kind: 'append_note', text: 'Bloom filters say maybe or no.' } }])
    clock += 24 * 3600_000
    expect(parts(await say('I want to learn this', on)).at(-1)).toContain('explained')
    expect(calls.findLast((c) => c.role === 'explain')!.text).toContain('Bloom filters say maybe or no.')
  })
  test('the one who answers in a chat can begin it too', async () => {
    script.talk = async (_, tools) => { await tools!.teach!({ topic: 'hashing' }); return '' }
    expect(parts(await say('hashing please?', await chat())).at(-1)).toBe('Pretend: hashing, explained.')
  })
  test('next leaves a step out, and the last one stays', async () => {
    const c = await chat()
    await say('teach me hashing by asking', c)
    expect(parts(await say('next question', c)).at(-1)).toContain('Step 2')
    expect(parts(await say('next question', c))).toEqual(['This is the last one left.', 'Picture hashing. Step 2 of hashing?'])
  })
})

test('a sentence is whole only once something follows it', () => {
  expect(wholeSentences('It is 0.5 now')).toBe(0)
  expect(wholeSentences('One. Two')).toBe(4)
  expect(wholeSentences('He said “yes.” Then')).toBe(14)
  expect(wholeSentences('So \\(a. b')).toBe(0)
  expect(wholeSentences('Here:\n\\[\nx = 1.\n y')).toBe(6)
})

describe('a diagram in a reply', () => {
  const asked = async () => parts(await say('what is the syntax for how rows split?', store.tree().find((n) => n.title === 'Home')!.id))
  const teacher = () => calls.filter((c) => c.role === 'teacher').at(-1)!.text
  test('it comes whole, under the sentence it helps, and is only offered where Meno explains', async () => {
    const p = await asked()
    expect(p[0]).toBe('Rows go two ways.')
    expect(p[1]).toMatch(/^```diagram\n\{.*\}\n```$/)
    expect(p[2]).toBe('The test rows wait.')
    expect(teacher()).toContain('You may put one diagram')
    // What was said before is read in words.
    await asked()
    expect(teacher()).toContain('[Diagram of Rows; Training; Test. Arrows: Rows to Training (80%); Rows to Test]')
    await say('should I scale the test data?'); await say('no idea'); calls.length = 0
    await say('leave it alone')
    expect(calls.filter((c) => c.role === 'teacher' || c.role === 'draft').every((c) => !c.text.includes('You may put one diagram'))).toBe(true)
  })
  test('one that cannot be drawn is left out', async () => {
    script.teacher = () => 'One.\n\n```diagram\n{"op":"graph","nodes":[{"id":"a","text":"Alone"}]}\n```\n\nTwo.'
    expect(await asked()).toEqual(['One.', 'Two.'])
  })
  test('a hint never holds one, and praise in a label does not break one', async () => {
    const one = (label: string) => `\`\`\`diagram\n${JSON.stringify({ op: 'graph', nodes: ['Rows', label, 'Test'].map((text, i) => ({ id: `n${i}`, text })) })}\n\`\`\``
    script.teacher = script.draft = () => `One.\n\n${one('Left')}\n\nTwo?`
    for (const x of ['should I scale the test data?', 'no idea', 'leave it alone']) expect(parts(await say(x)).join()).not.toContain('```')
    script.teacher = () => `One.\n\n${one('Good. Great job here')}\n\nGreat job! Two.`
    expect(await asked()).toEqual(['One.', one('Good. Great job here'), 'Two.'])
  })
  test('nobody who wants no pictures gets one', async () => {
    tutor.notes.pictures = () => 'off'
    expect(await asked()).toEqual(['Rows go two ways.', 'The test rows wait.'])
    expect(teacher()).not.toContain('You may put one diagram')
  })
})
