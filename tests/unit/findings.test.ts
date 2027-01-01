/** What becomes of everything that a review found, what a final version needs to be whole, and how far one that broke off is. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Gateway } from '../../server/learn/gateway.ts'
import { Tutor } from '../../server/learn/tutor.ts'
import { answersIn, passages, type Finding } from '../../server/lessons/findings.ts'
import { castFor } from '../../server/lessons/jobs.ts'
import { WRITERS, byFor } from '../../server/lessons/models.ts'
import { Store } from '../../server/store.ts'
import { scripted } from '../pretend.ts'
import { FACT, IDEAS, SUMMARY, pretendMaker, type Script, type Seen } from '../pretendLessons.ts'

let root: string, store: Store, tutor: Tutor, clock: number, script: Script, seen: Seen[]
beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-findings-')); clock = new Date(2026, 5, 1, 9).getTime(); script = {}; seen = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
  store = await Store.open(root, { sync: false }); tutor = new Tutor(store, new Gateway(scripted(), undefined, () => clock), () => clock, pretendMaker(script, 0, seen))
})
afterEach(async () => { await tutor.close(); await store.close(); fs.rmSync(root, { recursive: true, force: true }); vi.restoreAllMocks() })
const make = async (topic = 'decision trees') => { const p = await tutor.lessons!.start(topic); await tutor.lessons!.idle(); return p }
const gaps = (p: string) => tutor.files.lesson(p).gaps
const calls = () => seen.filter((x) => !['search', 'fetch'].includes(x.role)).map((x) => x.role)
const found = (...all: Partial<Finding>[]) => { script.review = () => ({ findings: all.map((f) => ({ section: 1, kind: 'wrong', line: '', what: 'Not so.', ...f })), backed: [] }) }
const says = (changes: string, lines: string) => { script.change = () => `${changes}\n=====FINDINGS=====\n${lines}` }

describe('everything that was found is answered for', () => {
  test('one that nothing is said of stays on record, also when it names no line', async () => {
    found({ kind: 'missing', what: 'Say what a leaf is.' }, { kind: 'missing', section: 2, what: 'Say how to stop it.' }, { line: FACT[1]! })
    says('=====AFTER 1.1=====\nA leaf is an end.', 'F1 | fixed | AFTER 1.1 | It is said now.')
    const p = await make()
    expect(gaps(p)).toEqual([`The idea: “${FACT[1]}” Not so. Nothing was said of whether this was put right.`, expect.stringMatching(/^Where people trip: .*Say how to stop it\. Nothing was said of whether/)])
    expect(store.read(p).text).toContain(`${FACT[1]} *(this may be wrong)*`)
  })
  test('put right counts only with a change that was really made', async () => {
    found({ kind: 'missing', what: 'Say what a leaf is.' }, { kind: 'unclear', what: 'What is a row?' })
    says(`=====REPLACE 1.2=====\n${FACT[1]}`, 'F1 | fixed | AFTER 1.9 | Done.\nF2 | fixed | REPLACE 1.2 | Done.')
    expect(gaps(await make())).toEqual([expect.stringContaining('nothing was changed for it'), expect.stringContaining('nothing was changed for it')])
  })
  test('a wrong claim in other words keeps its mark when the writer leaves it open, and what they do not agree with is kept with the reason', async () => {
    found({ line: FACT[1]! }, { section: 3, line: FACT[3]! })
    says('=====REPLACE 1.2=====\nEach question sends rows to two sides, always.', 'F1 | open | REPLACE 1.2 | No page says it.\nF2 | mistaken | | The page says so.')
    const p = await make(), { text } = store.read(p)
    expect(text).toContain('Each question sends rows to two sides, always.\n\n*(this may be wrong)*')
    // It is listed, and the line itself is left alone, because whoever knew of it had a reason.
    expect(text).not.toContain(`${FACT[3]} *(this may be wrong)*`)
    expect(gaps(p)).toEqual([expect.stringContaining('This was left open. No page says it.'), expect.stringContaining('The writer did not agree: The page says so.')])
  })
  test('a line that a page speaks against keeps its mark, also when the writer does not agree', async () => {
    found({ section: 3, line: FACT[3]!, source: 's1', quote: FACT[2]! })
    says('', 'F1 | mistaken | | I know better.')
    expect(store.read(await make()).text).toContain(`${FACT[3]} *(this may be wrong)*`)
  })
  test('a wrong line that went out is wrong no more, whatever is said of it', async () => {
    found({ line: FACT[1]! })
    says('=====REPLACE 1.2=====', 'Nothing to say.')
    const p = await make()
    expect([gaps(p), store.read(p).text.includes(FACT[1]!)]).toEqual([[], false])
  })
  test('the answers are read however they are set', () => {
    const read = (t: string) => Object.fromEntries([...answersIn(t)].map(([id, x]) => [id, [x.did, ...x.at]]))
    expect(read('- F1 | Fixed | REPLACE 2.3, 4.1, NEW AFTER 2: Title | a | b\nF12|mistaken||No.\nx | fixed | 1.1 | y')).toEqual({ F1: ['fixed', 'REPLACE 2.3', '4.1', 'NEW AFTER 2'], F12: ['mistaken'] })
    expect(read('| id | did | changes | why |\n|---|---|---|---|\n| F1 | fixed | REPLACE 1.2 | Now exact. |\n| **F2** | **fixed** | AFTER 1.2–1.4 | It is 0.25 now. |')).toEqual({ F1: ['fixed', 'REPLACE 1.2'], F2: ['fixed', 'AFTER 1.2', 'AFTER 1.3', 'AFTER 1.4'] })
    expect(read('F1: fixed in REPLACE 1.2. It is 0.25 now.\nF2, F3 and F4 | fixed | replace 2.1 | x\nF5 | not fixed | | y\nF6 | partly fixed | REPLACE 1.1 | z\nF7 | fixed in REPLACE 1.2 | text\nF8-F9 | left open | | w')).toEqual({ F1: ['fixed', 'REPLACE 1.2'], F2: ['fixed', 'REPLACE 2.1'], F3: ['fixed', 'REPLACE 2.1'], F4: ['fixed', 'REPLACE 2.1'], F5: ['open'], F6: ['open', 'REPLACE 1.1'], F7: ['fixed', 'REPLACE 1.2'], F8: ['open'], F9: ['open'] })
    expect(answersIn('F1 | fixed | REPLACE 2.3 | a | b').get('F1')!.why).toBe('a|b')
  })
  test('a line that was copied without its marks is still found, and one that is nowhere is not taken as put right', async () => {
    script.write = (t) => (t === 'The idea' ? 'A **tree** asks one `yes` or no question at a [time](https://a.org/x).' : 'Words.')
    found({ line: 'A tree asks one yes or no question at a time.' }, { line: 'A line that stands nowhere at all in it.' })
    says('=====AFTER 2.1=====\nMore.', 'F1 | fixed | AFTER 2.1 | Done.\nF2 | fixed | AFTER 2.1 | Done.')
    const p = await make()
    expect(store.read(p).text).toContain('*(this may be wrong)*')
    expect(gaps(p)).toEqual([expect.stringContaining('The line still stands as it was.'), expect.stringContaining('look at it yourself')])
  })
  test('a review that says null for no page is read, and one call is enough', async () => {
    script.review = () => ({ findings: [{ section: 1, kind: 'missing', line: null, what: 'Say what a leaf is.', source: null, quote: null }], backed: [] })
    script.change = () => '=====AFTER 1.1=====\nA leaf is an end.'
    expect(gaps(await make())).toEqual([])
    expect(calls()).toEqual(['write', 'review', 'final'])
  })
})

describe('whoever makes the final version sees what the pages say', () => {
  const f = (x: Partial<Finding>): Finding => ({ id: 'F1', section: 1, kind: 'wrong', line: '', what: '', source: '', quote: '', ...x })
  test('beside a finding stand the words of its page, with what is around them', async () => {
    found({ line: FACT[2]!, section: 2, source: 's1', quote: FACT[2]! })
    await make()
    const { text } = seen.find((x) => x.role === 'final')!
    expect(text).toMatch(/- F1, section 2, block 2\.1, wrong, “.*”: Not so\.\n {2}What page s1 says there:\n<page>[\s\S]*A tree that grows freely fits every training row\./)
  })
  test('without a quote it is the part of a page that has its words and numbers, and nothing for what is only unclear', () => {
    const page = { id: 's1', title: 'T', text: `${'Nothing of it stands in this line at all, really.\n'.repeat(50)}The Mixtral network keeps 47 billion parameters and uses 13 billion for each token.\n${'And nothing here.\n'.repeat(50)}` }
    const line = 'Mixtral uses 47 billion parameters for each token.'
    expect(passages(f({ line }), [page])).toEqual([{ page: 's1', named: false, text: 'The Mixtral network keeps 47 billion parameters and uses 13 billion for each token.' }])
    expect(passages(f({ line, kind: 'unclear' }), [page])).toEqual([])
    // The page is named another way and the quote was shortened.
    expect(passages(f({ line, source: 'PAGE S1', quote: 'The Mixtral network keeps 47 billion parameters and uses 13 …' }), [page])[0]).toMatchObject({ page: 's1', named: true })
  })
})

describe('a final version is whole, or is asked for the rest', () => {
  test('one that ends after its changes is asked only for its end, and its changes are kept', async () => {
    found({ kind: 'missing', what: 'Say what a leaf is.' })
    let n = 0
    script.change = () => '=====AFTER 1.1=====\nA leaf is an end.\n=====FINDINGS=====\nF1 | fixed | AFTER 1.1 | Done.'
    script.tail = () => (n++ ? `=====SUMMARY=====\n${SUMMARY}\n=====IDEAS=====\n${IDEAS}` : '=====SUMMARY=====')
    const p = await make(), last = seen.findLast((x) => x.role === 'final')!.text
    expect(calls()).toEqual(['write', 'review', 'final', 'final'])
    expect(last).toContain('exactly the form that was asked for: SUMMARY, IDEAS.')
    expect(last).toContain('=====AFTER 1.1=====\nA leaf is an end.')
    expect(store.read(p).text.match(/A leaf is an end\./g)).toHaveLength(1)
    expect([tutor.files.lesson(p).summary, tutor.files.lesson(p).ideas.length]).toEqual([SUMMARY, 2])
  })
  test('marks and lists that are set another way are read, and none of them gets into the page', async () => {
    found({ line: FACT[1]! })
    script.change = () => `=====Replace 1.2=====\nEach question has two sides.\n=====REPLACE 9=====\nLost.\n=====Findings:=====\n| F1 | fixed | REPLACE 1.2 | Exact. |`
    script.tail = () => `=====Summary=====\n${SUMMARY}\n=====IDEAS=====\n| label | sentence | id |\n|---|---|---|\n| Splits | A tree splits rows by questions | |\n- **Growing freely**: A free tree fits its training rows`
    const p = await make(), { text } = store.read(p)
    expect(calls()).toEqual(['write', 'review', 'final'])
    expect(text).toContain('Each question has two sides.')
    for (const x of ['====', 'F1', 'Lost.', 'may be wrong']) expect(text).not.toContain(x)
    expect([tutor.files.lesson(p).ideas.length, gaps(p)]).toEqual([2, []])
  })
  test('what is not answered for is asked for once more, only that, and then it is on record', async () => {
    found({ kind: 'missing', what: 'One.' }, { kind: 'missing', what: 'Two.' })
    let n = 0
    script.change = () => (n++ ? '=====AFTER 1.1=====\nThe same in other words.\n=====FINDINGS=====\nNothing more.' : '=====AFTER 1.1=====\nIt is said.\n=====FINDINGS=====\nF1 | fixed | AFTER 1.1 | Done.')
    const p = await make()
    expect(calls()).toEqual(['write', 'review', 'final', 'final'])
    expect(seen.findLast((x) => x.role === 'final')!.text).toContain('FINDINGS for F2')
    expect(store.read(p).text).toContain('It is said.')
    expect(store.read(p).text).not.toContain('The same in other words.')
    expect(gaps(p)).toEqual([expect.stringMatching(/Two\. Nothing was said/)])
  })
  test('a new section with a title that is there already is put behind that one, and not lost', async () => {
    found({ kind: 'missing', what: 'Say what a leaf is.' })
    script.change = () => '=====NEW AFTER 1: Where people trip=====\nA leaf is an end.'
    const p = await make()
    expect(store.read(p).text).toContain(`${FACT[2]}\n\nA leaf is an end.`)
    expect(gaps(p)).toEqual([])
  })
  test('one that never says what it teaches is not taken as finished', async () => {
    script.tail = () => `=====SUMMARY=====\n${SUMMARY}\n=====IDEAS=====\nnone`
    const p = await make()
    expect(tutor.files.lesson(p).status).toBe('making')
    expect(tutor.lessons!.making(p)).toMatchObject({ can: 'go' })
  })
})

test('a lesson of words alone that gets further each time is not given up', async () => {
  // One more section is finished each time, and then it breaks off.
  const titles = ['One', 'Two', 'Three', 'Four', 'Five'], had = () => (seen.findLast((x) => x.role === 'write')!.text.split('YOU WERE INTERRUPTED')[1]?.match(/^(?:<\w+>)?=====SECTION/gm) ?? []).length
  script.write = (t) => (titles.indexOf(t) > had() + 1 ? new Error('broke off') : `Words of ${t}.`)
  const p = await tutor.lessons!.start('trees', null, { about: '', field: '', hard: '', chat: '', parts: titles.map((title) => ({ title, text: 'it' })) }); await tutor.lessons!.idle()
  expect(tutor.files.lesson(p).status).toBe('review')
  expect(calls()).toEqual(['write', 'write', 'write', 'write', 'review', 'final'])
})

describe('what counts as covered', () => {
  test('a lesson that failed does not, and one that is written is no proof that they know it', async () => {
    const old = await make('old trees'), sad = await make('sad trees')
    await tutor.files.putLesson(sad, (l) => ({ ...l, status: 'failed' }))
    tutor.lessons!.setOf = (page) => (page === old || page === sad ? null : { title: 'All', kind: 'lesson', parts: [], at: 2, notation: ['n: rows in the table'], rows: [{ name: 'Old trees', line: 'l', owns: 'Splits', covers: 'c', page: old }, { name: 'Sad trees', line: 'l', covers: 'c', page: sad }, { name: 'New', line: '', covers: '', page }] })
    seen.length = 0
    await tutor.lessons!.start('new', null, { about: '', field: '', hard: '', chat: '', parts: [{ title: 'The idea', text: 'it' }], known: [{ name: 'Old trees', page: old, teaches: 'how it splits' }, { name: 'Sad trees', page: sad, teaches: 'nothing' }] }); await tutor.lessons!.idle()
    const { text } = seen[0]!
    expect(text).toContain('COVERED BY LESSONS THAT COME BEFORE THIS ONE')
    expect(text).toContain('- Old trees: how it splits')
    expect(text.split('THE LEARNER KNOWS')[1]!.split('COVERED BY')[0]).not.toContain('how it splits')
    expect(text).not.toContain(`[Sad trees](page:${sad})`)
    expect(text).not.toContain('Sad trees: nothing')
    for (const x of ['n: rows in the table', 'Splits']) expect(text).toContain(x)
  })
  test('for a diagram nothing is read again', async () => {
    const p = await make()
    seen.length = 0
    script.change = () => '=====AFTER 1.1=====\n```mermaid\nflowchart TD\n  A --> B\n```'
    await tutor.box(p, 'add a diagram to this lesson', () => {}); await tutor.lessons!.idle()
    expect(calls()[0]).toBe('write')
    expect(seen.filter((x) => ['fetch', 'search'].includes(x.role))).toEqual([])
  })
})

test('each step has a model and an effort of its own, and nobody reviews what they wrote', () => {
  expect(byFor('final', 'mixed')).toEqual({ model: WRITERS.opus.write.model, effort: 'medium' })
  expect([byFor('write', 'mixed'), byFor('review', 'mixed')]).toEqual([{ model: WRITERS.sonnet.write.model, effort: 'high' }, { model: WRITERS.opus.write.model, effort: 'high' }])
})

test('looking at a lesson again clears what is over, and lists nothing twice', async () => {
  found({ kind: 'unclear', line: FACT[0]!, what: 'What is a row?' }, { line: FACT[1]! })
  says('', 'F1 | open | | Not now.\nF2 | open | | Not now.')
  const p = await make()
  expect(gaps(p)).toHaveLength(2)
  found({ line: FACT[1]!, what: 'Still not so.' })
  says('', 'F1 | open | | Not now either.')
  await tutor.box(p, 'improve this lesson', () => {}); await tutor.lessons!.idle()
  expect(seen.findLast((x) => x.role === 'review')!.text).toContain('OPEN SINCE IT WAS WRITTEN')
  expect(gaps(p)).toEqual([expect.stringContaining('Still not so.')])
  // Nothing is found any more. The mark that is on the page keeps its line in the list.
  script.review = () => ({ findings: [], backed: [] })
  clock += 60_000
  await tutor.box(p, 'improve this lesson', () => {}); await tutor.lessons!.idle()
  expect(gaps(p)).toHaveLength(1)
})
test('one step can be set by itself', () => {
  const as = castFor({ writer: 'opus', steps: { write: { model: 'sonnet', effort: 'high' }, final: { effort: 'low' } } })
  expect(as).toEqual({ write: byFor('write', 'mixed'), review: byFor('review', 'opus'), final: { ...byFor('final', 'opus'), effort: 'low' } })
  expect(castFor({ writer: 'opus', steps: {} })).toEqual(WRITERS.opus)
  expect(byFor('final', as)).toEqual(as.final)
})
