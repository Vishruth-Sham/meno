/** What is made in a chat stays with it: it opens beside it, is gone on with from there, and is put away when they say yes. */
import { describe, expect, test } from 'vitest'
import { roughScene } from '../../server/boards/rough.ts'
import { emptyBoard } from '../../shared/board/types.ts'
import type { Bit, BoxEvent, TreeNode } from '../../shared/api.ts'
import { notebook } from './notebook.ts'

const b = notebook()
const last = (id: string) => b.tutor.talk(id).threads.flatMap((t) => t.turns).findLast((u) => u.by === 'meno')!
const bit = (id: string, title: string): Bit | undefined => b.tutor.talk(id).threads.flatMap((t) => t.turns).flatMap((u) => u.bits ?? []).findLast((x) => x.kind === 'page' && x.title === title)
const flat = (n: TreeNode[]): TreeNode[] => n.flatMap((x) => [x, ...flat(x.children)])
const node = (id: string) => flat(b.tutor.madeIn(b.store.tree())).find((n) => n.id === id)
const ask = async (chat: string, text: string, scene: Parameters<typeof b.tutor.box>[3] = null, where: { beside?: string; over?: string } = {}) => {
  const out: BoxEvent[] = []
  await b.tutor.box(chat, text, (e) => out.push(e), scene, 'typed', null, where)
  await b.tutor.idle()
  b.clock += 60_000
  return out
}
const heard = () => b.calls.filter((c) => c.role === 'talk').at(-1)!.text

describe('notes', () => {
  test('lead back to the chat they were made in, and pages made otherwise do not', async () => {
    const id = await b.tutor.chatNow(), other = await b.page('Mine', 'x')
    await ask(id, 'notes called Bread: # Bread\n\nDough **rests**.')
    expect(node(b.named('Bread')!)?.chat).toBe(id)
    expect(node(other)?.chat).toBeUndefined()
    expect(bit(id, 'Bread')).toMatchObject({ made: true, begins: 'Bread Dough rests.' })
  })
  test('are changed by asking, and "undo" gives back the words', async () => {
    const id = await b.tutor.chatNow()
    await ask(id, 'notes called Bread: Dough rests.\n\nBake it hot.')
    const page = b.named('Bread')!, was = b.text(page)
    await ask(id, 'in Bread put Bake it cool. for Bake it hot.', null, { beside: page })
    expect(b.text(page)).toContain('Bake it cool.')
    expect(b.text(page)).not.toContain('hot')
    await ask(id, 'add to Bread: Eat it.', null, { beside: page })
    expect(b.text(page).trim().endsWith('Eat it.')).toBe(true)
    await b.tutor.undoHere(id)
    await b.tutor.undoHere(id)
    expect(b.text(page).trim()).toBe(was.trim())
  })
  test('what is open beside the chat goes along, and only then', async () => {
    const id = await b.tutor.chatNow(), on = await b.page('Trees', 'Depth is a lever.')
    await ask(id, 'why is that?', null, { beside: on })
    expect(heard()).toContain('Depth is a lever.')
    await ask(id, 'and why is this?')
    expect(heard()).not.toContain('Depth is a lever.')
  })
  test('a page that has nothing to do with the chat keeps its words', async () => {
    const id = await b.tutor.chatNow(), on = await b.page('Trees', 'Depth is a lever.')
    await ask(id, 'add to Trees: More.')
    expect(b.text(on)).toBe('Depth is a lever.')
  })
  test('taken back and done again, it still belongs to the chat', async () => {
    const id = await b.tutor.chatNow()
    await ask(id, 'notes called Bread: Dough rests.')
    const page = b.named('Bread')!
    for (let n = 0; n < 2; n++) { await b.store.undo(); expect(b.store.has(page)).toBe(false); await b.store.redo() }
    expect(node(page)?.chat).toBe(id)
    expect(bit(id, 'Bread')).toMatchObject({ made: true })
    await ask(id, 'add to Bread: More.')
    expect(b.text(page)).toContain('More.')
  })
  test('one that was put in the trash says so', async () => {
    const id = await b.tutor.chatNow()
    await ask(id, 'notes called Bread: Dough rests.')
    await b.store.trash(b.named('Bread')!)
    expect(bit(id, 'Bread')).toMatchObject({ gone: true })
  })
})
describe('a place in the folders', () => {
  test('is proposed once, and nothing moves before the yes', async () => {
    const id = await b.tutor.chatNow(), g = await b.tutor.notes.side.create('Baking', null, null)
    void g
    await ask(id, 'notes called Bread: Dough rests.')
    const page = b.named('Bread')!
    await ask(id, 'find a place for Bread: Baking')
    expect(last(id).text.join(' ')).toBe('Shall I put Bread in Baking?')
    expect(last(id).bits?.some((x) => x.kind === 'choose')).toBe(true)
    expect(b.tutor.notes.side.folderOf(page)).toBeFalsy()
    await ask(id, 'Yes')
    expect(b.tutor.notes.side.folderOf(page)?.name).toBe('Baking')
    await b.tutor.undoHere(id)
    expect(b.tutor.notes.side.folderOf(page)).toBeFalsy()
  })
  test('a new folder is made only after the yes, and a no leaves all as it is', async () => {
    const id = await b.tutor.chatNow()
    await ask(id, 'notes called Bread: Dough rests.')
    await ask(id, 'find a place for Bread: new Baking')
    expect(last(id).text.join(' ')).toBe('Shall I make a folder called Baking and put Bread in it?')
    await ask(id, 'No')
    expect(b.store.view()?.groups ?? []).toHaveLength(0)
    await ask(id, 'find a place for Bread: new Baking')
    await ask(id, 'Yes')
    expect(b.tutor.notes.side.folderOf(b.named('Bread')!)?.name).toBe('Baking')
  })
})
describe('a whiteboard', () => {
  const boards = () => b.store.pageIds().filter((p) => b.store.boardOf(p))
  const board = async () => {
    const id = await b.tutor.chatNow()
    await ask(id, 'draw how softmax works')
    const page = boards()[0]!
    return { id, page, board: b.store.boardOf(page)! }
  }
  test('has its picture under the reply and leads back', async () => {
    const at = await board()
    expect(last(at.id).bits).toContainEqual(expect.objectContaining({ kind: 'page', page: at.page, board: at.board, made: true }))
    expect(node(at.page)?.chat).toBe(at.id)
  })
  test('open beside the chat it is drawn on from there, and what is said is said once, in the chat', async () => {
    const at = await board(), before = b.tutor.talk(at.id).threads.flatMap((t) => t.turns).length
    const out = await ask(at.id, 'on the board: draw the next step', roughScene({ ...emptyBoard(), id: at.board }), { beside: at.page })
    expect(out.some((e) => e.type === 'draw')).toBe(true)
    expect(b.tutor.talk(at.id).threads.flatMap((t) => t.turns)).toHaveLength(before + 2)
    expect(b.tutor.talk(at.page).threads.flatMap((t) => t.turns)).toHaveLength(0)
    expect(boards()).toHaveLength(1)
  })
  test('over the whole screen what is asked still goes into the chat', async () => {
    const at = await board(), before = b.tutor.talk(at.id).threads.flatMap((t) => t.turns).length
    await ask(at.id, 'draw the next step', roughScene({ ...emptyBoard(), id: at.board }), { over: at.page })
    expect(last(at.id).text.join('')).not.toBe('')
    expect(b.tutor.talk(at.id).threads.flatMap((t) => t.turns)).toHaveLength(before + 2)
    expect(b.tutor.talk(at.page).threads.flatMap((t) => t.turns)).toHaveLength(0)
  })
})

describe('a quiz', () => {
  const p = () => b.tutor.practice
  const quiz = async (chat: string, on = 'Trees') => { const out = await ask(chat, `test me on ${on}`), e = out.find((x) => x.type === 'open'); if (e?.type !== 'open') throw new Error('no quiz'); return { page: e.page, id: e.page.slice(6), made: e.made } }
  const fill = async (id: string) => { for (const q of p().view(id).questions) await p().answer(id, q.id, q.ask.form === 'sort' ? q.ask.rows.map(() => 0) : q.ask.form === 'write' ? 'They cancel' : q.ask.form === 'chart' ? 9 : 0) }
  test('opens beside the chat it was asked for in, and stands under the reply', async () => {
    const id = await b.tutor.chatNow(), q = await quiz(id)
    expect(q.made).toBe(true)
    expect(p().view(q.id).chat).toBe(id)
    expect(bit(id, 'Trees')).toMatchObject({ made: true, page: q.page, quiz: '5 questions' })
    await fill(q.id)
    // Asked for again, it is the same one with what they put.
    expect((await quiz(id)).id).toBe(q.id)
    expect(last(id).text.join(' ')).toContain('as you left it')
    await p().check(q.id, {})
    await b.tutor.idle()
    expect(bit(id, 'Trees')).toMatchObject({ quiz: expect.stringMatching(/^\d of 5 right$/) as string })
  })
  test('one that was begun on the Practice page belongs to no chat', async () => {
    const id = await p().begin({ name: 'Joins' })
    await b.tutor.idle()
    expect(p().view(id).chat).toBeUndefined()
  })
  test('Meno sees what they put, and what is right only once it is checked', async () => {
    const id = await b.tutor.chatNow(), q = await quiz(id)
    await fill(q.id)
    await ask(id, 'what does question 2 mean?', null, { beside: q.page })
    expect(heard()).toContain('OPEN BESIDE THIS CHAT')
    expect(heard()).toContain('THEIR ANSWER: ')
    for (const no of ['RIGHT IS', 'WHY:', 'MARK:', 'Their errors', 'each tree is wrong in the same direction']) expect(heard().toLowerCase()).not.toContain(no.toLowerCase())
    await p().check(q.id, {})
    await b.tutor.idle()
    // Closed, it is still known.
    await ask(id, 'why is 3 wrong?')
    expect(heard()).toContain('A QUIZ MADE IN THIS CHAT')
    expect(heard()).toContain('of 5 right')
    expect(heard()).not.toContain('RIGHT IS: ')
    await ask(id, 'why is 3 wrong?', null, { beside: q.page })
    expect(heard()).toContain('RIGHT IS: ')
    expect(heard()).toContain('WHY: ')
  })
  test('an answer that Meno told shows nothing about what they know', async () => {
    const id = await b.tutor.chatNow(), q = await quiz(id), n = p().view(q.id).questions.findIndex((x) => x.ask.form === 'code') + 1
    await ask(id, `tell me the answer to ${n}`, null, { beside: q.page })
    expect(last(id).text.join(' ')).toContain('RIGHT IS: line 1')
    await fill(q.id)
    await p().check(q.id, {})
    await b.tutor.idle()
    const line = b.tutor.files.events.findLast((e) => 'exercise' in e && e.exercise === p().view(q.id).questions[n - 1]!.id)
    expect(line).toMatchObject({ label: 'right', cold: false })
  })
  test('a question they call wrong does not count, until it does again', async () => {
    const id = await b.tutor.chatNow(), q = await quiz(id)
    await fill(q.id)
    await p().check(q.id, {})
    await b.tutor.idle()
    await ask(id, 'question 1 is wrong', null, { beside: q.page })
    expect(p().view(q.id).questions[0]!.mark?.off).toBe('wrong')
    await ask(id, 'count 1 after all', null, { beside: q.page })
    expect(p().view(q.id).questions[0]!.mark?.off).toBeUndefined()
  })
  test('"undo" after that counts it again, and leaves alone what was made before', async () => {
    const id = await b.tutor.chatNow()
    await ask(id, 'notes called Bread: Dough rests.')
    const q = await quiz(id)
    await fill(q.id)
    await p().check(q.id, {})
    await b.tutor.idle()
    await ask(id, 'question 1 is wrong', null, { beside: q.page })
    await b.tutor.undoHere(id)
    expect(p().view(q.id).questions[0]!.mark?.off).toBeUndefined()
    expect(b.named('Bread')).toBeDefined()
  })
  test('asked for twice it has one card, and one that cannot be made says so', async () => {
    const id = await b.tutor.chatNow(), cards = () => b.tutor.talk(id).threads.flatMap((t) => t.turns).flatMap((u) => u.bits ?? []).filter((x) => x.kind === 'page' && x.made)
    await quiz(id)
    await quiz(id)
    expect(cards()).toHaveLength(1)
    await quiz(id, 'asdf things')
    expect(cards().at(-1)).toMatchObject({ quiz: 'Could not be made' })
    expect(last(id).text.join(' ')).toBe('I’m writing a quiz on Asdf things.')
  })
})
