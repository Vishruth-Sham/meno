/** One made-up person goes through Meno, so that the examples in prompts/examples read like the real thing: they have a goal, a plan, a note, a lesson and a chat. `npm run prompts -- examples` takes the calls from here first. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { Gateway } from '../../server/learn/gateway.ts'
import { firstLesson } from '../../server/learn/samples.ts'
import { Tutor } from '../../server/learn/tutor.ts'
import { Store } from '../../server/store.ts'
import type { BoxEvent } from '../../shared/api.ts'
import type { Scene } from '../../shared/board/ask.ts'
import { scripted, usual, type Script } from '../pretend.ts'
import { pretendMaker, type Script as LessonScript } from '../pretendLessons.ts'
import { parts } from './notebook.ts'

let root: string, store: Store, tutor: Tutor, clock: number, script: Script, calls: { role: string; text: string }[], seen: { role: string; text: string }[]
const URL_A = 'https://scikit-learn.org/stable/modules/cross_validation.html', URL_B = 'https://www.stat.example.edu/notes/resampling.html'
const PAGE_A = ['Learning the parameters of a prediction function and testing it on the same data is a methodological mistake.', 'In k-fold cross-validation the training set is split into k smaller sets, and a model is trained on k minus one of them and validated on the remaining part.', 'The performance reported is then the average of the values computed in the loop.'].join('\n')
const PAGE_B = ['With few rows, the score of a single split changes a lot from one split to the next.', 'Rows of the same person have to stay in the same fold, or the score is too good.'].join('\n')
const WHY = 'Take 100 houses and hold back 20 of them. The score on those 20 depends on which houses happened to be among them.\n\nOn a second split the error went from 31 to 44, although nothing about the model had changed. A single split always gives a score that is too low.'
const HOW = 'Cut the rows into 5 parts of 20. Train on 4 parts, score on the fifth, and do that 5 times, so that every row is scored once.\n\n```python\nscores = [31, 44, 36, 39, 35]\nprint(sum(scores) / len(scores))\n```\n\nThe average is the score of the method.'
const lessonsSay: LessonScript = {
  queries: ['k-fold cross-validation explained', 'cross-validation grouped data leakage'],
  look: (q) => (q.includes('grouped') ? [{ url: URL_B, title: 'Resampling' }] : [{ url: URL_A, title: 'Cross-validation: evaluating estimator performance' }]),
  fetch: (url) => ({ url, title: url === URL_A ? 'Cross-validation: evaluating estimator performance' : 'Resampling', text: `${url === URL_A ? PAGE_A : PAGE_B}\n${'The rest of the page goes into details that do not matter here. '.repeat(40)}` }),
  write: (title) => ({ 'Why one split is not enough': WHY, 'How k folds work': HOW })[title] ?? 'When several rows belong to one person, they go into the same fold.',
  review: () => ({
    findings: [
      { section: 1, kind: 'wrong', line: 'A single split always gives a score that is too low.', what: 'It can be too low or too high, depending on the rows that were held back. Say that it varies, and that nobody can tell in which direction.', source: 's2', quote: PAGE_B.split('\n')[0] },
      { section: 3, kind: 'missing', line: '', what: 'The point “What goes wrong when they are split” is only named. Show with two rows of one patient how the model recognises the patient and scores too well.', source: null, quote: null },
    ], backed: [],
  }),
  change: () => '=====REPLACE 1.2=====\nOn a second split the error went from 31 to 44, although nothing about the model had changed. It can come out too low or too high, and from one split nobody can tell which.\n',
  tail: () => '=====SUMMARY=====\nTeaches why the score of one split varies and how k folds average that out. k is the number of folds. The example has 100 houses in 5 folds.\n=====IDEAS=====\nOne split varies | The score of a single split depends on which rows were held back |\nEvery row is scored once | In k folds every row is in the held-out part exactly once |',
}
const OUTLINE = {
  title: 'Cross-validation', one: true, kind: 'lesson', field: 'Machine learning', hard: 'Starts from a plain train and test split, and goes as deep as a data scientist needs to defend a score.', goal: 'Choose and defend a way to split the data for a given problem', depth: 'The idea and one calculation by hand, then the traps', example: '100 houses with their prices', owns: 'Folds, grouped folds', builds: 'A train and test split', leaves: 'Tuning a model', parts: [], notation: [],
  rows: [
    { name: 'Why one split is not enough', line: 'How much a score moves · which direction', points: ['The score of one split depends on the rows that were held back', 'Why nobody can tell from one split whether it came out too high or too low'] },
    { name: 'How k folds work', line: 'Five folds by hand · the average', points: ['Cutting the rows into folds and going round once', 'What the average of the folds stands for'] },
    { name: 'Rows that belong together', line: 'One person, several rows', points: ['When rows are not independent', 'What goes wrong when they are split'] },
  ],
  left_out: [{ name: 'Nested folds', line: 'Choosing settings without fooling yourself', points: ['Why the same folds cannot choose and judge'] }],
}
beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-examples-')); clock = new Date(2026, 5, 1, 9).getTime(); script = {}; calls = []; seen = []
  store = await Store.open(root, { sync: false })
  const all = Object.fromEntries((Object.keys(usual) as (keyof typeof usual)[]).map((r) => [r, (t: string, tools?: never) => { calls.push({ role: r, text: t }); return (script[r] ?? usual[r])(t, tools) }]))
  tutor = new Tutor(store, new Gateway(scripted(all), undefined, () => clock), () => clock, pretendMaker(lessonsSay, 0, seen))
  await tutor.settle()
})
afterEach(async () => { await tutor.close(); await store.close(); fs.rmSync(root, { recursive: true, force: true }) })
const say = async (on: string, text: string, beside?: string, scene: Scene | null = null): Promise<string> => { const out: BoxEvent[] = []; await tutor.box(on, text, (e) => out.push(e), scene, 'typed', null, { beside }); await tutor.idle(); clock += 60_000; return parts(out).join(' ') }
const replies = (text: string) => { script.talk = () => text }
const last = (role: string) => calls.findLast((c) => c.role === role)!.text

test('a person with a goal, a plan, a note and a lesson goes through the whole of Meno', async () => {
  const home = store.tree()[0]!.id
  await firstLesson(store, tutor.files, () => clock)

  // What they say about themselves.
  script.router = () => JSON.stringify({ intent: 'about_me', confidence: 0.95 })
  for (const x of ['I am a backend developer and write Python every day', 'I know basic statistics, but I never learned how models are tested', 'Show me a small example with numbers before the formula']) await say(home, x)
  delete script.router
  expect(last('memory')).toContain('<line>I am a backend developer')

  // A plan, made in a chat and started.
  const plan = await tutor.chatNow(true)
  script.talk = async (_, tools = {}) => { await tools.make_plan!({ towards: 'Move from backend work into a data scientist job', by: { words: 'end of September', date: '2026-09-30' }, end: 'Take a table from a colleague, build a model and defend its score', subjects: [
    { name: 'Testing a model', reason: 'Everything after it is judged this way', learn: ['Why a model is scored on rows it has not seen', 'Cross-validation', 'How a score can fool you'], able: 'Say how far a score can be trusted', builds_on: [] },
    { name: 'Decision trees', reason: 'The first model that is easy to look into', learn: ['How a split is chosen', 'Why a deep tree overfits'], able: 'Train one and explain its splits', builds_on: ['Testing a model'] },
    { name: 'SQL for analysis', reason: 'Close to their work', learn: ['Window functions'], able: 'Answer a question on a table with one query', builds_on: [] },
  ] }); return 'Here is a plan with three subjects.' }
  await say(plan, 'I want to move into a data scientist job by the end of September. Make me a plan.')
  await tutor.startPlan(plan, () => {})
  expect(tutor.goals.all()).toHaveLength(1)

  // A note of their own.
  const note = await store.createPage('House prices, first try')
  await store.save(note, 'Trained a tree on the house prices at work, 100 rows.\n\n- depth 3: error 38 on the test rows\n- depth 12: error 4 on the training rows, 52 on the test rows\n\nWhy is the deeper one worse?', store.read(note).hash)

  // An outline, and the lesson from it: written, reviewed and put right.
  const chat = await tutor.chatNow(true)
  replies('A deep tree keeps asking questions until almost every house has a leaf of its own. At depth 12 yours has learned the 100 houses by heart, with an error of 4, and the noise in their prices along with them. A new house then lands in a leaf that was made for one odd house. At depth 3 every leaf still averages many houses, so the oddities cancel out.')
  await say(chat, 'My tree with depth 12 has an error of 4 in training but 52 on the test rows. Depth 3 gives 38. Why is the deeper one worse?')
  script.outliner = () => JSON.stringify(OUTLINE)
  script.talk = async (_, tools = {}) => { await tools.make_outline!({ what: 'A lesson on cross-validation, with the house prices as the kind of example' }); return 'Here is the outline.' }
  await say(chat, 'Could you write me a lesson on cross-validation?')
  const o = tutor.talk(chat).threads.flatMap((t) => t.turns).flatMap((t) => t.bits ?? []).flatMap((x) => (x.kind === 'page' && x.outline ? [x.page.slice(8)] : [])).at(-1)!
  await tutor.outlines.write(o)
  await tutor.lessons!.idle(); await tutor.idle()
  const lesson = store.all().find((p) => p.title === 'Cross-validation')!
  expect(store.read(lesson.id).text).toContain('from one split nobody can tell which')
  expect(seen.map((s) => s.role)).toEqual(expect.arrayContaining(['write', 'review', 'final']))

  // Chat goes on, beside their note.
  replies('Yes. With 100 rows, 20 test rows are few, so 52 against 38 may partly be luck of the split. Five folds would show whether depth 3 wins each time.')
  await say(chat, 'Could that also just be bad luck with the 20 rows I held back?', note)
  expect(last('talk')).toMatch(/numbers before the formula[\s\S]*Depth 3 gives 38[\s\S]*House prices, first try/)

  // Being taught.
  delete script.talk
  script.explain = () => 'Picture 100 houses.'
  await say(chat, 'teach me decision trees')
  expect(last('explain')).toContain('backend developer')

  // A quiz.
  await tutor.practice.begin({ name: 'Cross-validation' }); await tutor.idle()
  expect(last('maker')).toContain('Cross-validation')

  // A question that they can reason out: a wrong answer, and a hint that holds the rest back.
  const own = await store.createPage('Exam notes')
  script.chain = () => [
    { label: 'Test rows teach nothing', statement: 'The test rows are scaled with numbers that were learned from the training rows', lead: 'Let’s work it out.' },
    { prompt: 'The scaler learns an average and a spread. From which rows may it learn them?', essential: ['only from the training rows'], extra: ['the test rows stand in for data nobody has seen'], wrong: ['from all rows, since more rows give a better average'], askBack: 'What are the test rows there for?', hints: ['Think of a house that is sold next year. What does the scaler know about it today?', 'Take the average out of the scaler. Which rows had a say in it?'], answer: 'Only from the training rows, because the test rows stand in for data that nobody has seen yet.' },
    { prompt: 'So what is done with the test rows before the model sees them?', essential: ['they are scaled with the average and spread of the training rows'], extra: [], wrong: ['nothing'], askBack: 'What did the model see in training, raw or scaled numbers?', hints: ['Look at one salary in the training rows after scaling.', 'Look at what the model was trained on.'], answer: 'They are scaled too, with the average and the spread of the training rows.' },
  ].map((x) => JSON.stringify(x)).join('\n')
  await say(own, 'should I scale the test data?')
  await say(own, 'I would fit the scaler on all the rows, because then the averages are more exact')
  // The hint is written while the answer is still being marked.
  expect(last('draft')).toMatch(/more exact/)
  expect(calls.some((c) => c.role === 'guard')).toBe(true)

  // A whiteboard: something to be drawn, and notes of it.
  const B = 'b_example1', board = await store.createPage('Five folds', null, { board: B })
  const scene: Scene = { board: B, items: [{ id: 'i1', kind: 'rect', b: [40, 40, 160, 60], by: 'you' }, { id: 'i2', kind: 'text', b: [60, 58, 120, 24], text: '100 houses', by: 'you', in: 'i1' }, { id: 'i3', kind: 'rect', b: [320, 40, 160, 60], by: 'you' }, { id: 'i4', kind: 'text', b: [340, 58, 120, 24], text: '80 to train', by: 'you', in: 'i3' }, { id: 'i5', kind: 'arrow', b: [200, 70, 120, 0], by: 'you', from: 'i1', to: 'i3' }],
    omitted: 0, view: { x: 0, y: 0, w: 1000, h: 600 }, pointed: ['i3'], meant: true, pointer: null, ring: null, recent: ['i3', 'i5'], free: [{ x: 0, y: 140, w: 1000, h: 460 }], image: null }
  script.sorter = () => JSON.stringify({ as: 'draw', about: null, confidence: 0.95 })
  script.board = () => '{"op":"box","id":"t","x":320,"y":160,"w":160,"h":60,"text":"20 to test"}\n{"op":"arrow","from":"i1","to":"t"}\n{"op":"say","text":"The other 20 are held back."}'
  await say(board, 'what happens with the other 20? draw it', undefined, scene)
  script.sorter = () => JSON.stringify({ as: 'notes', about: null, confidence: 0.95 })
  await say(board, 'make notes of this board', undefined, scene)
  expect(last('board')).toContain('100 houses')
  expect(last('write')).toContain('80 to train')

  // A highlight in a PDF.
  const pages = [{ n: 41, text: 'So far we have looked at a single tree. A single tree is easy to read, but its predictions change a lot when the training data changes a little.' }, { n: 42, text: 'Bagging reduces the variance of a tree by averaging many trees, each grown on its own bootstrap sample. The bias stays about the same, since each tree is grown deep.' }, { n: 43, text: 'A random forest goes one step further and lets each split choose from only a few of the columns, so that the trees resemble each other less.' }]
  script.reader = () => 'Averaging many trees evens out what is odd about each of them.'
  await tutor.highlighted({ quote: 'Bagging reduces the variance of a tree by averaging many trees', name: 'Introduction to statistical learning.pdf', path: '/Users/nobody/book.pdf', page: 42, near: pages }, () => {})
  await tutor.idle()
  expect(last('reader')).toContain('bootstrap sample')
})
