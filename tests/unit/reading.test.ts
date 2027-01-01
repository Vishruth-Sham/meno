import { describe, expect, test } from 'vitest'
import type { BoxEvent } from '../../shared/api.ts'
import { ModelError } from '../../server/learn/gateway.ts'
import { leansOn, once } from '../../server/reading/books.ts'
import { usual } from '../pretend.ts'
import { notebook } from './notebook.ts'

const b = notebook()
const AT = '/Users/nobody/Secret folder/Statistics.pdf'
const TOPICS = ['bias', 'variance', 'kernels', 'forests', 'boosting', 'margins', 'splines', 'lasso', 'ridge', 'trees', 'bagging', 'folds']
/** Twelve pages, each about one thing of its own. */
const book = (kind = '') => TOPICS.map((t, i) => ({ n: i + 1, text: `${t} ${kind}is what page ${i + 1} is about, and it says so at some length, so that ${t} is well known afterwards. The end of ${t}.` }))
let asked: string[] = []
const reads = (pages = book(), of = pages.length) => { asked = []; b.tutor.pdfs.from = async (at) => { asked.push(at); return { read: true, of, to: of, pages } } }
const light = async (page: number | null, quote: string, more: object = {}, pages = book()) => {
  const events: BoxEvent[] = []
  await b.tutor.highlighted({ quote, name: 'Statistics.pdf', path: AT, page, near: page === null ? [] : pages.slice(Math.max(0, page - 2), page + 1), ...more }, (e) => events.push(e))
  await b.tutor.idle()
  b.clock += 60_000
  const chat = events.flatMap((e) => (e.type === 'chat' ? [e.page] : []))[0]!, turns = b.tutor.talk(chat).threads.flatMap((t) => t.turns)
  return { chat, events, reply: turns.at(-1)!, mine: turns.at(-2)! }
}
const last = (role: string) => b.calls.filter((c) => c.role === role).at(-1)?.text ?? ''
/** The chat is read without waiting until the sitting is over. */
const settle = async () => { for (let i = 0; i < 3; i++) { await new Promise((r) => setTimeout(r, 20)); await b.tutor.idle() } }
const on = async () => { reads(); await b.tutor.books.use(true); b.tutor.jots.sitting = 0 }
const only = () => { const { books } = b.tutor.books.list(); expect(books).toHaveLength(1); return b.tutor.books.view(books[0]!.id) }
const later = () => { b.clock += 3 * 3600_000 }

describe('reading notes', () => {
  test('are off at first: nothing is read, kept or used, and chats are not gathered', async () => {
    reads()
    const { chat } = await light(5, 'boosting is what page 5')
    await settle()
    expect(asked).toEqual([])
    expect(b.tutor.books.list()).toEqual({ on: false, books: [] })
    expect(b.tutor.chats().find((c) => c.id === chat)).not.toHaveProperty('pdf')
    expect(b.count('sitting')).toBe(0)
  })
  test('are written after the answer, and only on the page they asked about', async () => {
    await on()
    const order: string[] = []
    b.script.reader = () => { order.push('answer'); return 'It adds up.' }
    b.tutor.pdfs.from = async () => { if (order.at(-1) !== 'read') order.push('read'); return { read: true, of: 12, to: 12, pages: book() } }
    const { chat } = await light(5, 'boosting is what page 5')
    await settle()
    expect(order).toEqual(['answer', 'read'])
    expect(last('reader')).not.toContain('YOUR NOTES')
    const v = only()
    expect(v).toEqual({ id: v.id, name: 'Statistics.pdf', pages: 12, on: true, lines: expect.any(Array) })
    expect(v.lines.map((l) => [l.kind, l.page, l.line])).toEqual([['book', 5, 'Page 5 says boosting is what page 5'], ['asked', 5, 'what boosting is what page means']])
    // No model is shown another page for it.
    expect([...last('sitting').matchAll(/^Page (\d+):/gm)].map((m) => m[1])).toEqual(['5'])
    expect(v.lines.at(-1)).toMatchObject({ chat: { id: chat } })
    expect(b.tutor.chats().find((c) => c.id === chat)?.pdf).toEqual({ name: 'Statistics.pdf', book: v.id })
    // Nowhere is the PDF itself, and no model is told where it is.
    expect(JSON.stringify(['book', 'book_page', 'book_line'].map((t) => b.store.db.all(`select * from ${t}`)))).not.toContain('well known afterwards')
    expect(b.calls.filter((c) => c.text.includes('Secret folder'))).toEqual([])
  })
  test('go with the next highlight, and what the answer leans on stands under it and leads to its page', async () => {
    await on()
    await light(5, 'boosting is what page 5')
    await settle()
    later()
    const shown: string[] = []
    b.script.reader = () => 'Like bias before.\n\nNOTES: 1, 2, 99'
    const { reply, events } = await light(8, 'lasso is what page 8')
    expect(last('reader')).toMatch(/YOUR NOTES ON THIS PDF[\s\S]*1\. p\. 5, <note>Page 5 says boosting/)
    expect(reply.text).toEqual(['Like bias before.'])
    for (const e of events) if (e.type === 'text' || e.type === 'reply') shown.push(...e.parts)
    expect(shown.join()).not.toContain('NOTES')
    expect(reply.bits).toEqual([{ kind: 'used', notes: [{ id: expect.any(String), label: 'p. 5' }, { id: expect.any(String), label: 'You asked · p. 5' }] }])
    const [first, second] = (reply.bits![0] as { notes: { id: string }[] }).notes
    expect(await b.tutor.books.spot(first!.id)).toMatchObject({ path: AT, page: 5, words: 'boosting is what' })
    expect(await b.tutor.books.spot(second!.id)).toMatchObject({ page: 5, words: 'boosting is what' })
    await b.tutor.books.forget(first!.id)
    expect(b.tutor.talk(b.store.chats()[0]!.id).threads[0]!.turns.at(-1)!.bits).toEqual([{ kind: 'used', notes: [second] }])
  })
  test('a follow-up has them too', async () => {
    await on()
    const { chat } = await light(5, 'boosting is what page 5')
    await settle()
    b.script.talk = () => 'From page 5.\nNOTES: 1'
    await b.say('and before that?', chat)
    expect(last('talk')).toContain('YOUR NOTES ON THIS PDF')
    expect(b.tutor.talk(chat).threads[0]!.turns.at(-1)).toMatchObject({ text: ['From page 5.'], bits: [{ kind: 'used', notes: [{ label: 'p. 5' }] }] })
  })
  test('another PDF, and Chat itself, get none of them', async () => {
    await on()
    await light(5, 'boosting is what page 5')
    await settle()
    const other = book('here ')
    reads(other)
    await light(5, 'boosting here is', { path: '/Users/nobody/Other.pdf', name: 'Other.pdf' }, other)
    expect(last('reader')).not.toContain('YOUR NOTES')
    await b.say('what did I read?', await b.tutor.chatNow())
    expect(last('talk')).not.toContain('Page 5 says')
    await settle()
    expect(b.tutor.books.list().books.map((x) => x.name).sort()).toEqual(['Other.pdf', 'Statistics.pdf'])
  })
  test('a PDF that was renamed or moved is the same one, and another one in its place is not', async () => {
    await on()
    await light(5, 'boosting is what page 5')
    await settle()
    await light(6, 'margins is what page 6', { path: '/Users/nobody/Books/ISL.pdf', name: 'ISL.pdf' })
    expect(last('reader')).toContain('YOUR NOTES')
    await settle()
    expect(only()).toMatchObject({ name: 'ISL.pdf' })
    const other = book('here ')
    reads(other)
    Object.assign(b.tutor.pdfs, { last: null })
    await light(6, 'margins here is', { path: '/Users/nobody/Books/ISL.pdf', name: 'ISL.pdf' }, other)
    expect(last('reader')).not.toContain('YOUR NOTES')
    await settle()
    expect(b.tutor.books.list().books).toHaveLength(2)
  })
  test('on the same spot again it says what was asked there, and the very same words get the answer of then at once', async () => {
    await on()
    b.script.reader = () => 'The first answer.'
    const first = await light(5, 'boosting is what page 5 is about')
    await settle()
    later()
    b.script.reader = () => 'Another answer.'
    const near = await light(5, 'at some length')
    expect(near.chat).not.toBe(first.chat)
    expect(near.events).toContainEqual({ type: 'before', chat: first.chat, at: first.mine && expect.any(String), line: 'what boosting is what page means' })
    expect(near.reply.bits).toEqual([{ kind: 'before', chat: first.chat, at: expect.any(String), line: 'what boosting is what page means' }])
    await settle()
    later()
    const n = b.count('reader'), same = await light(5, 'boosting is what page 5 is about,')
    expect(b.count('reader')).toBe(n)
    expect(same.reply).toMatchObject({ text: ['The first answer.'], bits: [{ kind: 'before', chat: first.chat, saved: true }] })
    // What is asked next knows what was explained.
    await b.say('why?', same.chat)
    expect(last('talk')).toContain('The first answer.')
    const anew = await light(5, 'boosting is what page 5 is about', { again: true })
    expect(b.count('reader')).toBe(n + 1)
    expect(anew.reply.text).toEqual(['Another answer.'])
    await settle()
    // On its page the question stands once.
    const asks = () => only().lines.filter((l) => l.kind === 'asked').map((l) => l.chat!.id)
    expect(asks()).toEqual([near.chat, anew.chat])
    // The same words elsewhere are another question.
    b.script.reader = () => 'A third.'
    expect((await light(6, 'boosting is what page 5 is about')).reply.text).toEqual(['Another answer.'])
    expect((await light(9, 'boosting is what page 5 is about')).reply.text).toEqual(['A third.'])
  })
  test('a word or two is another question on another page, and what stands right above in the same chat is not told', async () => {
    await on()
    b.script.reader = () => 'One.'
    await light(5, 'it says so')
    await settle()
    const next = await light(5, 'boosting is well known')
    expect(next.events.filter((e) => e.type === 'before')).toEqual([])
    later()
    b.script.reader = () => 'Two.'
    expect((await light(6, 'it says so')).reply.text).toEqual(['Two.'])
    expect((await light(5, 'it')).reply.text).toEqual(['Two.'])
  })
  test('pages that come after the answer: no notes go by the place of the PDF alone, and the answer can still be given again', async () => {
    await on()
    await light(5, 'boosting is what page 5')
    await settle()
    later()
    b.script.reader = () => 'Without pages.'
    const { chat, events } = await light(null, 'margins is what page 6 is about')
    expect(last('reader')).not.toContain('YOUR NOTES')
    const entry = events.flatMap((e) => (e.type === 'entry' ? [e.entry] : []))[0]!
    await b.tutor.pagesOf(chat, entry, 6, book().slice(4, 7))
    b.tutor.books.heard(chat)
    await settle()
    later()
    const n = b.count('reader')
    expect((await light(6, 'margins is what page 6 is about')).reply.text).toEqual(['Without pages.'])
    expect(b.count('reader')).toBe(n)
  })
  test('an answer that broke off is not given again', async () => {
    await on()
    b.script.reader = () => new ModelError('offline')
    await light(5, 'boosting is what page 5')
    await settle()
    later()
    b.script.reader = () => 'Now it works.'
    expect((await light(5, 'boosting is what page 5')).reply.text).toEqual(['Now it works.'])
  })
  test('what they were stuck on rests on their own words, and is over once it clicked', async () => {
    await on()
    const { chat } = await light(5, 'boosting is what page 5')
    // The highlight is read by itself, so then there is only what follows.
    b.script.sitting = () => JSON.stringify({ notes: [], pdf: { asked: [], lines: [{ kind: 'stuck', line: 'From the PDF', message: 1, quote: 'boosting is what' }] } })
    await settle()
    expect(only().lines.map((l) => l.kind)).toEqual(['asked'])
    b.script.sitting = () => JSON.stringify({ notes: [], pdf: { asked: [{ message: 1, line: 'whether more trees overfit' }], lines: [{ kind: 'stuck', line: 'They take boosting for bagging', message: 1, quote: 'the same as bagging', clears: [] }, { kind: 'stuck', line: 'Made up', message: 1, quote: 'never said this', clears: [] }, { kind: 'book', line: 'On a page nobody asked about', page: 9, quote: 'ridge is what page 9' }] } })
    await b.say('is it not the same as bagging?', chat)
    await settle()
    const lines = () => only().lines.filter((l) => l.kind !== 'book').map((l) => [l.kind, l.line, l.page])
    expect(lines()).toContainEqual(['stuck', 'They take boosting for bagging', 5])
    expect(lines()).toContainEqual(['asked', 'whether more trees overfit', 5])
    expect(lines().flat()).not.toContain('Made up')
    expect(only().lines.map((l) => l.page)).not.toContain(9)
    b.script.sitting = (t) => { expect(t).toContain('They take boosting for bagging'); return JSON.stringify({ notes: [], pdf: { asked: [], lines: [{ kind: 'clicked', line: 'Each tree mends the last one', message: 1, quote: 'each tree mends', clears: [1] }] } }) }
    await b.say('ah, each tree mends the last one', chat)
    await settle()
    expect(lines()).toContainEqual(['clicked', 'Each tree mends the last one', 5])
    expect(lines().flat()).not.toContain('They take boosting for bagging')
  })
  test('a line can be put right or forgotten, and so can the whole book, and each is taken back with undo', async () => {
    await on()
    await light(3, 'kernels is what page 3')
    await settle()
    const id = only().lines[0]!.id, now = () => only().lines.find((l) => l.id === id)?.line
    const { action } = await b.tutor.books.fix(id, 'Bias is the part no model removes')
    expect(now()).toBe('Bias is the part no model removes')
    await b.store.undo(action)
    expect(now()).toMatch(/^Page 3 says/)
    const gone = await b.tutor.books.forget(id)
    expect(now()).toBeUndefined()
    // Asked about again it is not written again.
    await light(3, 'it says so at some length')
    await settle()
    expect(only().lines.filter((l) => l.kind === 'book')).toEqual([])
    await b.store.undo(gone.action)
    expect(now()).toMatch(/^Page 3 says/)
    const book_ = only().id, book = await b.tutor.books.forgetBook(book_)
    expect(b.tutor.books.list().books).toEqual([])
    await light(3, 'kernels is what page 3 is about, and it says')
    expect(last('reader')).not.toContain('YOUR NOTES')
    await settle()
    expect(only().lines.filter((l) => l.line.startsWith('Page 3 '))).toHaveLength(1)
    // It comes back as one book, with what was asked in between.
    await b.store.undo(book.action)
    await b.tutor.books.mend()
    expect(only()).toMatchObject({ id: book_ })
    const all = only().lines
    expect(all.filter((l) => l.line.startsWith('Page 3 '))).toHaveLength(1)
    expect(all.filter((l) => l.kind === 'asked').map((l) => l.page)).toEqual([3, 3, 3])
  })
  test('what was asked goes with its chat, and comes back with it', async () => {
    await on()
    const { chat, reply } = await light(5, 'boosting is what page 5')
    await settle()
    const asks = () => only().lines.filter((l) => l.kind === 'asked').length
    expect(asks()).toBe(1)
    await b.tutor.notes.side.trash(chat)
    expect(asks()).toBe(0)
    await b.store.restore(chat)
    expect(asks()).toBe(1)
    // An answer they took away is not given again.
    await b.tutor.remove(chat, reply.id)
    b.script.reader = () => 'A new one.'
    expect((await light(5, 'boosting is what page 5')).reply.text).toEqual(['A new one.'])
  })
  test('off again nothing is used or added, and the notes are still there to be looked at', async () => {
    await on()
    await light(5, 'boosting is what page 5')
    await settle()
    await b.tutor.books.use(false)
    const n = only().lines.length
    await light(12, 'folds is what page 12')
    await settle()
    expect(last('reader')).not.toContain('YOUR NOTES')
    expect(b.count('sitting')).toBe(1)
    expect(b.count('jotter')).toBe(1)
    expect(only().lines).toHaveLength(n)
  })
  test('a scan has no notes, and one that fails is tried again', async () => {
    await on()
    reads([], 4)
    await light(null, 'boosting')
    await settle()
    expect(b.tutor.books.list().books).toEqual([])
    reads()
    b.tutor.jots.waits = [0, 0, 0]
    // An answer that is no JSON is asked for once more in the same try.
    let n = 0
    b.script.sitting = () => (++n < 3 ? 'nothing to read' : JSON.stringify({ notes: [], pdf: { asked: [], lines: [{ kind: 'term', line: 'variance: how much it moves', page: 2, quote: 'variance is what page 2' }] } }))
    await light(2, 'variance is what page 2')
    await settle()
    expect(only().lines.filter((l) => l.kind === 'term')).toHaveLength(1)
  })
  test('what was not written before Meno was closed is written after it is opened', async () => {
    await on()
    b.script.sitting = () => new ModelError('offline')
    await light(5, 'boosting is what page 5')
    b.script = {}
    await b.again()
    reads()
    b.tutor.jots.sitting = 0
    await b.tutor.jots.settle()
    await settle()
    expect(only().lines.map((l) => l.kind)).toEqual(['book', 'asked'])
  })
  test('a whole sitting is one call, however many highlights, and moving on in Meno does not cut it in two', async () => {
    await on()
    b.tutor.jots.sitting = 40
    b.script.sitting = (t) => { const { pdf } = JSON.parse(usual.sitting(t, {}) as string) as { pdf: object }; return JSON.stringify({ notes: [{ topic: null, name: 'Trees', kind: 'covered', line: 'What boosting does was explained', from: [{ message: 2, quote: 'Pretend meaning of' }] }], pdf }) }
    for (const n of [2, 4, 5, 7, 9]) await light(n, `${TOPICS[n - 1]} is what page ${n}`)
    await b.tutor.chatNow(true)
    await b.tutor.idle()
    expect(b.count('sitting')).toBe(0)
    await expect.poll(async () => { await b.tutor.idle(); return b.count('sitting') }).toBe(1)
    await settle()
    // Main memory and the notes on the PDF both come out of it.
    expect(only().lines.filter((l) => l.kind === 'book').map((l) => l.page)).toEqual([2, 4, 5, 7, 9])
    expect(b.tutor.jots.view().topics.flatMap((t) => t.lines.map((l) => l.line))).toEqual(['What boosting does was explained'])
    // The third puts the new topic with a subject.
    expect(b.calls.filter((c) => c.role !== 'reader').map((c) => c.role)).toEqual(['namer', 'sitting', 'gather'])
  })
  test('what keeps failing is given up after a few tries, until something is asked again', async () => {
    await on()
    b.tutor.jots.waits = [0, 0, 0]
    b.script.sitting = () => 'nothing to read'
    await light(5, 'boosting is what page 5')
    for (let i = 0; i < 6; i++) await settle()
    // Four tries, each asked once more for an answer that can be read.
    expect(b.count('sitting')).toBe(8)
    b.script.sitting = () => JSON.stringify({ notes: [{ topic: null, name: 'Trees', kind: 'covered', line: 'What boosting does was explained', from: [{ message: 2, quote: 'Pretend meaning of' }] }], pdf: 'broken' })
    await light(6, 'margins is what page 6')
    await settle()
    // Notes on the PDF that cannot be read cost main memory nothing.
    expect(b.count('sitting')).toBe(9)
    expect(b.tutor.jots.view().topics).toHaveLength(1)
  })
})

test('the line with the numbers is taken off, also while it is still being written', () => {
  expect(leansOn('Yes.\nNOTES: 3, 7')).toEqual({ text: 'Yes.', notes: [3, 7] })
  expect(leansOn('Yes.\n\n**NOTES: [2]**')).toEqual({ text: 'Yes.', notes: [2] })
  for (const end of ['NOTES: none', 'NOTES: -', 'Notes: none.', 'NOTES:', 'NOTES: it leans on none']) expect(leansOn(`Yes.\n\n${end}`)).toEqual({ text: 'Yes.', notes: [] })
  for (const end of ['NOTES: 3 (the trade-off, p. 61)', 'Notes: 3', '(NOTES: 3)', 'NOTES: 3\n']) expect(leansOn(`Yes.\n\n${end}`)).toEqual({ text: 'Yes.', notes: [3] })
  expect(leansOn('Yes.\n\nNOTES: 3, 7\n\nAnd more.')).toEqual({ text: 'Yes.\n\nAnd more.', notes: [3, 7] })
  expect(leansOn('Yes.\nNotes: 3 of them are flat').text).toBe('Yes.\nNotes: 3 of them are flat')
  for (const part of ['N', 'NOT', 'NOTES', 'NOTES:', 'NOTES: 3,']) expect(leansOn(`Yes.\n${part}`).text).toBe('Yes.')
  expect(leansOn('Yes.\nNow then').text).toBe('Yes.\nNow then')
  expect(leansOn('Take NOTES: 3')).toEqual({ text: 'Take NOTES: 3', notes: [] })
})
test('the words to look for in Preview stand there only once', () => {
  const whole = { of: 2, to: 2, pages: [{ n: 1, text: 'the cat sat on the mat and the cat sat still' }, { n: 2, text: 'here the cat sat\non a chair' }] }
  expect(once(whole, 'the cat sat on a chair', 2)).toBe('on a chair')
  expect(once(whole, 'nowhere to be found', 2)).toBe('here the cat')
  expect(once(whole, 'sat', 2)).toBe('here the cat')
  expect(once(null, 'one two three four five six seven', 2)).toBe('one two three four five six')
})
