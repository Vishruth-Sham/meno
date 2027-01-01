/** What a review of the three calls found on 30 Dec 2026: how changes are put in place, and an outline that changes while its lesson is half written. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Gateway, ModelError } from '../../server/learn/gateway.ts'
import { Tutor } from '../../server/learn/tutor.ts'
import { laidOut, parts as onPage, personal } from '../../server/lessons/chapter.ts'
import { change, compose, type Work } from '../../server/lessons/compose.ts'
import type { LessonModels } from '../../server/lessons/models.ts'
import { Store } from '../../server/store.ts'
import { scripted } from '../pretend.ts'
import { isChange, pretendMaker, pretendRun } from '../pretendLessons.ts'

const SUM = 'It says what a tree is, how it splits its rows by one question after another, which letters it uses for them, and what the example with four rows shows.'
const TAIL = `=====SUMMARY=====\n${SUM}\n=====IDEAS=====\nOne | It is true |\nTwo | It is so |\nThree | It is right |\nFour | It is known |\n`
describe('changes are put in their place', () => {
  type Says = { write?: string; final: string; review?: object; pages?: Record<string, string> }
  const work = (s: Says, over: Partial<Work> = {}): { w: Work; calls: string[]; systems: string[] } => {
    const kept = new Map<string, unknown>(), calls: string[] = [], systems: string[] = []
    const models: LessonModels = {
      async ask(a) { calls.push(a.role); return a.shape.parse(s.review ?? { findings: [], backed: [] }) as never },
      async long(a) {
        a.text(); a.turn(); calls.push(a.role); systems.push(a.system)
        for (const url of a.look ? Object.keys(s.pages ?? {}) : []) { a.look!.refuse('trees'); a.look!.found([{ url, title: '' }]); await a.look!.read(url) }
        a.hear(isChange(a.system) ? s.final : s.write ?? '')
      },
      page: (url) => Promise.resolve(s.pages?.[url] ? { url, title: 'P', text: s.pages[url] } : null),
    }
    return { calls, systems, w: { models, writer: 'opus', brief: { topic: 'trees', shown: [], unknown: [], notes: '' }, set: null, right: (id) => id, run: pretendRun, kept: { get: (k) => kept.get(k), put: async (k, v) => { kept.set(k, v) } }, sites: [], sources: [], taken: [], there: [], ideas: [], agreed: ['A', 'B', 'C'].map((title) => ({ title, text: '' })), wrote: async () => {}, on: () => {}, step: async () => {}, ...over } }
  }
  const ABC = '=====SECTION 1: A=====\nA one.\n\nA two.\n=====SECTION 2: B=====\nB one.\n=====SECTION 3: C=====\nC one.\n=====END=====\n'
  const bodies = async (final: string) => (await compose(work({ write: ABC, final: final + TAIL }).w)).parts.map((p) => p.part.body)

  test('new sections stand where they belong, in whatever order they are given', async () => {
    const got = await compose(work({ write: ABC, final: `=====NEW AFTER 3: Z=====\nZ.\n=====NEW AFTER 1: X=====\nX.\n=====NEW AFTER 1: Y=====\nY.\n${TAIL}` }).w)
    expect(got.parts.map((p) => p.part.title)).toEqual(['A', 'X', 'Y', 'B', 'C', 'Z'])
  })
  test('an answer that forgot its last mark is whole, and is not asked for again', async () => {
    const { w, calls } = work({ write: ABC.replace('=====END=====\n', ''), final: TAIL }), got = await compose(w)
    expect([got.summary, got.ideas.map((i) => i.label), calls]).toEqual([SUM, ['One', 'Two', 'Three', 'Four'], ['write', 'review', 'final']])
  })
  test('what is put behind a block that is not there is not lost, and a block goes out only when nothing is given for it', async () => {
    expect((await bodies('=====AFTER 1.9=====\nMore.\n'))[0]).toBe('A one.\n\nA two.\n\nMore.')
    expect((await bodies('=====REPLACE 1.2=====\n# A\n'))[0]).toBe('A one.\n\nA two.')
    expect((await bodies('=====REPLACE 1.2=====\n'))[0]).toBe('A one.')
  })
  test('a wrong line with < in it gets its mark', async () => {
    const line = 'When $p < 0.05$ we always accept it.'
    const got = await compose(work({ write: ABC.replace('A two.', line), final: `=====FINDINGS=====\nF1 | open | | Not sure.\n${TAIL}`, review: { findings: [{ section: 1, kind: 'wrong', line: line.replace('<', '‹'), what: 'Not always.' }], backed: [] } }).w)
    expect(laidOut(got.parts[0]!.part, got.parts[0]!.looked)).toContain('may be wrong')
  })
  test('something is added in blocks of its own, and a new source gets an id of its own', async () => {
    const line = 'New trees are green things indeed.', old = { id: 's1', url: 'https://old.example/a', title: 'Old', text: 'Old.' }
    const { w, systems } = work({ final: `=====AFTER 1.1=====\n${line}\n${TAIL}`, pages: { 'https://new.example/b': `${line} ${'word '.repeat(300)}` }, review: { findings: [], backed: [{ section: 1, line, source: 's2', quote: line }] } }, { there: onPage('## A\n\nA one.').parts, agreed: null, sources: [old], taken: ['s1'] })
    const got = await change(w, 'green trees', null)
    expect(got.sources.map((s) => [s.id, s.url])).toEqual([['s1', old.url], ['s2', 'https://new.example/b']])
    expect(got.proofs.map((p) => p.source)).toEqual(['s2'])
    expect(systems[0]).not.toContain('=====REPLACE')
  })
  test('one that brings nothing is asked again twice and no more', async () => {
    const { w, calls } = work({ write: 'Sorry.', final: '' })
    await expect(compose(w)).rejects.toMatchObject({ why: 'failed', never: true })
    expect(calls).toEqual(['write', 'write', 'write'])
  })
})

test('a name that is known only from the person is not searched for', () => {
  const b = { topic: 'decision trees', parts: [{ title: 'In Python', text: 'with Sklearn' }], who: 'Asha works at Acme Corp in Delft.\nWHO THEY ARE, in short: they know Python. Built one for Globex.' }
  expect(['acme decision trees', 'Globex decision trees', 'Asha trees'].map((q) => personal(q, b))).toEqual([true, true, true])
  expect(['decision trees in Python', 'who wants short trees', 'sklearn trees'].map((q) => personal(q, b))).toEqual([false, false, false])
})

describe('an outline that changes while its lesson is half written', () => {
  let root: string, store: Store, tutor: Tutor, clock: number, most: number, calls: string[]
  /** Writes what is asked for and breaks off after `most` sections. */
  const models = (): LessonModels => ({
    async ask(a) { calls.push(a.role); return a.shape.parse({ findings: [], backed: [] }) as never },
    async long(a) {
      const t = a.text(); a.turn(); calls.push(a.role)
      if (isChange(a.system)) { if (most < 0) throw new ModelError('offline'); a.hear(TAIL); return }
      const all = /every one of them:\n((?:\d+\. .*\n)+)/.exec(t)?.[1] ?? /<sections>([\s\S]*?)<\/sections>/.exec(t)![1]!
      let n = 0
      for (const [, at, title] of all.matchAll(/^(\d+)\. (.+?)(?:: .*)?$/gm)) { if (most >= 0 && n++ >= most) throw new ModelError('offline'); a.hear(`=====SECTION ${at}: ${title}=====\nText of ${title}, as number ${at}.\n`) }
      a.hear('=====END=====\n')
    },
    page: () => Promise.resolve(null),
  })
  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-edits-')); clock = new Date(2026, 5, 1, 9).getTime(); most = 99; calls = []
    vi.spyOn(console, 'error').mockImplementation(() => {})
    store = await Store.open(root, { sync: false }); tutor = new Tutor(store, new Gateway(scripted(), undefined, () => clock), () => clock, { ...pretendMaker({}, 0, []), models })
  })
  afterEach(async () => { await tutor.close(); await store.close(); fs.rmSync(root, { recursive: true, force: true }); vi.restoreAllMocks() })
  const parts = (titles: string[]) => titles.map((title) => ({ title, text: `about ${title}` }))
  const start = async (titles: string[]) => { const p = await tutor.lessons!.start('trees', null, { about: '', field: '', hard: '', chat: '', parts: parts(titles) }); await tutor.lessons!.idle(); return p }
  const text = (p: string) => [...store.read(p).text.matchAll(/^## (.+)\n\nText of (.+), as number (\d)\.$/gm)].map((m) => { expect(m[1]).toBe(m[2]); return `${m[1]} ${m[3]}` })

  test('what is written stays under its own title, and the rest is written', async () => {
    most = 2
    await start(['Alpha', 'Beta', 'Gamma'])
    most = 99; clock += 60_000
    expect(text(await start(['Intro', 'Alpha', 'Beta', 'Gamma']))).toEqual(['Intro 1', 'Alpha 1', 'Beta 3', 'Gamma 4'])
  })
  test('a part that was taken out is gone, and the new list is reviewed again', async () => {
    most = -1
    await start(['Alpha', 'Beta'])
    most = 99; clock += 60_000; calls.length = 0
    expect(text(await start(['Beta', 'Delta']))).toEqual(['Beta 2', 'Delta 2'])
    expect(calls).toEqual(['write', 'review', 'final'])
  })
  test('other pages than those that were stopped are added, and an old lesson without a summary stays known by its page', async () => {
    const p = await start(['Alpha', 'Beta']), L = tutor.lessons!
    await tutor.files.putLesson(p, (l) => ({ ...l, summary: '' }))
    most = 2
    await L.more(p, parts(['Gamma', 'Delta', 'Zeta']), ['Alpha', 'Beta', 'Gamma', 'Delta', 'Zeta']); await L.idle(); await L.halt(p)
    most = 99; clock += 60_000
    await L.more(p, parts(['Epsilon', 'Delta']), ['Alpha', 'Beta', 'Epsilon', 'Delta']); await L.idle()
    expect(text(p)).toEqual(['Alpha 1', 'Beta 2', 'Epsilon 1', 'Delta 2'])
    expect(tutor.files.lesson(p).summary).toBe('')
  })
})
