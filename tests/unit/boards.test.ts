import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { withDrawings } from '../../server/boards/asks.ts'
import { marked } from '../../server/notes/about.ts'
import { Gateway, ModelError } from '../../server/learn/gateway.ts'
import { Tutor } from '../../server/learn/tutor.ts'
import { Store } from '../../server/store.ts'
import type { BoxEvent } from '../../shared/api.ts'
import type { Scene } from '../../shared/board/ask.ts'
import type { Board } from '../../shared/board/types.ts'
import { scripted, usual, type Script } from '../pretend.ts'
import { applyEdit } from '../../src/board/commands.ts'
import { agentStyle, arrow, bound, box, Session, text } from './board/helpers.ts'

let root: string, store: Store, tutor: Tutor, page: string, clock: number
const script: Script = {}
const calls: { role: string; text: string }[] = []
const B = 'b_testboard1'
const drawn = (id = B): Board => {
  const s = new Session(id)
  s.each([box('p', 0, 0, 150, 60, { groupId: 'g' }), text('t', 20, 15, 'Scaler', { groupId: 'g' }), box('q', 260, 0, 150, 60)])
  s.each([arrow('pq', bound('p'), bound('q'), { label: 'fit' })])
  s.agent([text('m', 0, 200, 'by Meno', { style: agentStyle() })])
  return s.board
}
const scene = (more: Partial<Scene> = {}): Scene => ({
  board: B, items: [{ id: 'p', kind: 'rect', b: [0, 0, 150, 60], by: 'you' }, { id: 't', kind: 'text', b: [20, 15, 60, 27], text: 'Scaler', by: 'you' }, { id: 'q', kind: 'rect', b: [260, 0, 150, 60], by: 'you' }, { id: 'm', kind: 'text', b: [0, 200, 80, 27], text: 'by Meno', by: 'me' }],
  omitted: 0, view: { x: 0, y: 0, w: 1000, h: 600 }, pointed: [], meant: false, pointer: null, ring: null, recent: [], free: [], image: null, ...more,
})
async function open() {
  store = await Store.open(root, { sync: false })
  const watched = Object.fromEntries((Object.keys(usual) as (keyof typeof usual)[]).map((r) => [r, (t: string) => { calls.push({ role: r, text: t }); return (script[r] ?? usual[r])(t) }])) as Script
  tutor = new Tutor(store, new Gateway(scripted(watched), undefined, () => clock), () => clock)
  await tutor.settle()
}
async function ask(words: string, on: Scene | null = scene(), where = page): Promise<BoxEvent[]> {
  const out: BoxEvent[] = []
  await tutor.box(where, words, (e) => out.push(e), on)
  clock += 60_000
  return out
}
const said = (e: BoxEvent[]) => e.flatMap((x) => (x.type === 'reply' ? x.parts : [])).join('\n')
const ops = (e: BoxEvent[]) => e.flatMap((x) => (x.type === 'draw' ? [x.op] : []))
const used = () => calls.splice(0).map((c) => c.role)

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-boards-'))
  for (const k of Object.keys(script)) delete script[k as keyof Script]
  clock = new Date(2026, 5, 1, 9).getTime()
  await open()
  page = await store.createPage('Whiteboard', null, { board: B })
  await tutor.boards.save(B, page, drawn(), 0, 'tab')
  calls.length = 0
})
afterEach(async () => { tutor.close(); await store.close(); fs.rmSync(root, { recursive: true, force: true }) })

describe('what they said about themselves', () => {
  test('goes with everything asked at a board, and a question is not drawn for someone who wants no drawings', async () => {
    const about = await tutor.notes.aboutPage()
    await store.save(about, `${marked('Write out each step', '2026-06-01', { kind: 'teach' })}\n\n${marked('No pictures', '2026-06-01', { kind: 'teach', pictures: 'off' })}`, store.read(about).hash)
    script.sorter = (t) => JSON.stringify({ as: /poke/.test(t) ? 'holes' : 'draw', wonders: /<entry>what if/.test(t), about: null, confidence: 0.9 })
    const board = () => calls.findLast((c) => c.role === 'board')!.text
    await ask('what if I do not divide?')
    expect(board()).toContain('MODE: answer')
    expect(board()).toContain('Write out each step')
    await ask('draw the loss under it')
    expect(board()).toContain('MODE: draw')
    await ask('What would the loss look like? Draw it for me.')
    expect(board()).toContain('MODE: draw')
    await ask('a box for the loss here')
    expect(board()).toContain('MODE: draw')
    await ask('poke holes in this')
    expect(calls.findLast((c) => c.role === 'holes')!.text).toContain('Write out each step')
  })
})
describe('the file of a board', () => {
  test('is kept beside its page, read again after a restart, and found by its words', async () => {
    expect(store.boardOf(page)).toBe(B)
    expect(store.tree().find((n) => n.id === page)?.board).toBe(B)
    expect(tutor.boards.read(B)?.board.items.t).toMatchObject({ source: 'Scaler' })
    expect(store.find('scaler').map((h) => h.page)).toContain(page)
    tutor.close(); await store.close(); await open()
    expect(tutor.boards.read(B)?.board.order).toHaveLength(5)
    expect(store.find('scaler').map((h) => h.page)).toContain(page)
    expect(tutor.boards.digest(B)).toContain('Scaler')
  })
  test('a save on top of something newer is refused and told what is there', async () => {
    const now = tutor.boards.read(B)!.board
    const next = applyEdit(now, [{ id: 'm', after: null, action: 'delete' }], { actorId: 'human:local', label: 'x' })!.board
    await expect(tutor.boards.save(B, page, next, now.revision - 1, 'other')).rejects.toMatchObject({ code: 'STALE' })
    await expect(tutor.boards.save(B, page, { nonsense: true }, now.revision, 'other')).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    expect(tutor.boards.read(B)!.board.revision).toBe(now.revision)
  })
  test('merging a whiteboard into a page moves it whole, and one undo puts both back', async () => {
    const target = await store.createPage('Attention')
    const before = tutor.boards.read(B)!.board
    const out = await ask('merge Whiteboard into Attention', null, target)
    expect(out).toContainEqual({ type: 'open', page: target })
    const as = /!\[Whiteboard\]\(board:(b_\w+)\)/.exec(store.read(target).text)![1]!
    expect(as).not.toBe(B)
    expect(store.tree().some((n) => n.id === page)).toBe(false)
    expect(tutor.boards.read(as)).toEqual({ page: target, board: { ...before, id: as } })
    // A tab that still shows the old one cannot make it again beside the one in the trash.
    await expect(tutor.boards.save(B, page, before, before.revision, 'other')).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(store.find('scaler').map((h) => h.page)).toEqual([target])
    await store.undo()
    expect(store.tree().some((n) => n.id === page)).toBe(true)
    expect(store.read(target).text).not.toContain('board:')
    expect(tutor.boards.read(B)).toEqual({ page, board: before })
  })
  test('in a page, a model reads what is on a drawing', () => {
    const got = withDrawings(`Before\n![Flow](board:${B})\nAfter ![x](board:${B})`, tutor.boards)
    expect(got).toContain('Scaler')
    expect(got).toContain('called "Flow"')
    expect(got).toContain('After ![x](board:')
  })
})

describe('asks on a board', () => {
  test('what needs no drawing is done by code, once it is sorted', async () => {
    expect(await ask('erase your marks')).toContainEqual({ type: 'act', act: 'erase' })
    expect(await ask('clean this up')).toContainEqual({ type: 'act', act: 'clean' })
    expect(used()).toEqual(['sorter', 'sorter'])
  })
  test('an answer is words, and what it may not do is never sent', async () => {
    const out = await ask('what goes here?')
    expect(said(out)).toBe('A score on the test set.')
    // The stand-in also tries to delete something of theirs.
    expect(ops(out)).toEqual([])
    expect(used()).toEqual(['sorter', 'board'])
    expect(tutor.talk(page).threads.flatMap((t) => t.turns).map((t) => t.by)).toEqual(['me', 'meno'])
  })
  test('drawing adds and leaves theirs alone, tracing numbers, and an edit keeps to what was pointed at', async () => {
    expect(ops(await ask('what if there were two?')).map((o) => o.op)).toEqual(['frame', 'box', 'box', 'arrow'])
    expect(ops(await ask('walk one row through this')).map((o) => o.op)).toEqual(['number', 'number', 'number'])
    script.board = () => ['p', 't'].map((id) => JSON.stringify({ op: 'delete', id })).join('\n')
    expect(ops(await ask('delete this', scene({ pointed: ['t'], meant: true })))).toEqual([{ op: 'delete', id: 't' }])
  })
  test('anything else is sorted, and what is not about the board goes to the teacher with the board to read', async () => {
    expect(said(await ask('so the scaler does nothing here'))).toBe('A score on the test set.')
    expect(used()).toEqual(['sorter', 'board'])
    await ask('what syntax does a python loop have?')
    const went = calls.splice(0)
    expect(went.map((c) => c.role)).not.toContain('board')
    expect(went.some((c) => c.role === 'teacher' && c.text.includes('Scaler'))).toBe(true)
  })
  test('with no answer from the sorter the board still gets one', async () => {
    script.sorter = () => { throw new ModelError('timeout') }
    expect(said(await ask('so the scaler does nothing here'))).toBe('A score on the test set.')
  })
})

describe('poke holes', () => {
  test('one at a time from a list asked for once, with one circle, and nothing is graded', async () => {
    const first = await ask('poke holes in this')
    expect(said(first)).toBe('One hole. What is the scaler doing?')
    expect(ops(first)).toEqual([{ op: 'circle', ids: ['p'] }])
    expect(said(await ask('it scales'))).toBe('Not quite.')
    expect(said(await ask('nothing at all'))).toBe('Right, it does nothing here.\n\nWhat if a row is empty?'.replace('\n\n', '\n'))
    expect(said(await ask('next'))).toBe('That is all I can find.')
    expect(used()).toEqual(['sorter', 'holes', 'holes', 'holes', 'holes'])
    expect(tutor.files.events.filter((e) => e.type === undefined)).toEqual([])
    // It is over, so words are words again.
    await ask('so the scaler does nothing here')
    expect(used()).toEqual(['sorter', 'board'])
  })
  test('what they answer is about the hole, however it starts, and only an order ends it', async () => {
    for (const words of ['does it leak the test rows?', 'what if the rows are empty', 'move the split first', 'is this about the scaler']) {
      await ask('poke holes in this')
      used()
      await ask(words)
      expect(used()).toEqual(['holes'])
    }
    await ask('poke holes in this')
    expect(ops(await ask('continue'))).toEqual([{ op: 'circle', ids: ['t'] }])
    expect(ops(await ask('draw what comes next')).length).toBeGreaterThan(1)
  })
  test('ends when told to, or when left for long', async () => {
    await ask('poke holes in this')
    expect(said(await ask('stop'))).toBe('')
    await ask('poke holes in this')
    clock += 40 * 60_000
    used()
    await ask('so the scaler does nothing here')
    expect(used()).toEqual(['sorter', 'board'])
  })
})

describe('a drawing asked for on a page', () => {
  test('goes into the page and is drawn on', async () => {
    const other = await store.createPage('Softmax')
    const out = await ask('draw how softmax works', null, other)
    const d = out.find((e) => e.type === 'drawing')
    expect(d).toMatchObject({ page: other })
    expect(store.read(other).text).toContain(`![](board:${d!.type === 'drawing' ? d!.board : ''})`)
    expect(ops(out).map((o) => o.op)).toEqual(['frame', 'box', 'box', 'arrow'])
    expect(said(out)).toBe('The scores go in here.')
  })
  test('an empty one is only read', async () => {
    const other = await store.createPage('Softmax')
    used()
    expect((await ask('add a drawing', null, other)).some((e) => e.type === 'drawing')).toBe(true)
    expect(used()).toEqual(['router'])
  })
})

describe('marks that only help an answer', () => {
  const kept = () => tutor.talk(page).threads.flatMap((t) => t.turns).filter((u) => u.by === 'meno').map((u) => u.marks)
  test('stay with the reply, and are there after a restart', async () => {
    await ask('walk a request through this')
    const numbers = { board: B, ops: [{ op: 'number', id: 'p', n: 1 }, { op: 'number', id: 't', n: 2 }, { op: 'number', id: 'q', n: 3 }] }
    expect(kept()).toEqual([numbers])
    tutor.close(); await store.close(); await open()
    expect(kept()).toEqual([numbers])
    await ask('what goes here?')
    expect(kept().at(-1)).toBeNull()
  })
  test('"keep that" and "put that on the board" do not end the holes', async () => {
    await ask('poke holes in this')
    expect(kept()).toEqual([{ board: B, ops: [{ op: 'circle', ids: ['p'] }] }])
    used()
    expect(await ask('keep that')).toContainEqual({ type: 'act', act: 'keep' })
    expect(await ask('put that on the board')).toContainEqual({ type: 'act', act: 'note' })
    expect(used()).toEqual(['holes', 'sorter', 'holes', 'sorter'])
    expect(said(await ask('nothing'))).toContain('What if a row is empty?')
  })
})
