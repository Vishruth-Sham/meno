import { Session, text } from './board/helpers.ts'
import { describe, expect, test } from 'vitest'
import { blocks } from '../../shared/pageOps.ts'
import { ModelError } from '../../server/learn/gateway.ts'
import { jotted } from '../../server/notes/asks.ts'
import { firstLesson } from '../../server/learn/samples.ts'
import { outline } from '../../server/chat/tools.ts'
import { notebook, parts } from './notebook.ts'

const b = notebook()
const order = (o: object, sure = 1) => { b.script.router = () => JSON.stringify({ intent: 'command', do: 'organise', confidence: 0.95 }); b.script.order = () => JSON.stringify({ pages: [], lines: [], sure, ...o }) }

describe('searching with several words', () => {
  test('a page that shares only a word that is nearly everywhere is left out', async () => {
    for (let i = 0; i < 20; i++) await b.page(`Page ${i}`, `There is something about number ${i} there.`)
    const id = await b.page('Greeting', 'Hello there, she said.')
    expect(b.store.find('hello there').map((h) => h.page)).toEqual([id])
    expect(b.store.find('there').length).toBeGreaterThan(20)
    // One that has the words that matter stays, however far it is behind.
    const named = await b.page('Hello she', 'Hello.'), long = await b.page('Journal', `${'Went out and came back in the evening. '.repeat(60)}She said hello today.`)
    expect(new Set(b.store.find('she said hello').map((h) => h.page))).toEqual(new Set([id, named, long]))
  })
  test('the list of their pages does not have About you', async () => {
    await b.tutor.notes.aboutPage(); await b.page('Trees', 'Depth.')
    const all = outline({ store: b.store, notes: b.tutor.notes })
    expect(all).toContain('Trees')
    expect(all).not.toMatch(/About you/)
  })
})
describe('merging', () => {
  test('every paragraph is there once, the originals are kept, and undo brings all of it back', async () => {
    const one = await b.page('Trees 1', '# Cuts\n\nA cut asks above or below.\n\nDepth first.'), two = await b.page('Trees 2', 'Forests average.\n\n```\na\n\nb\n```')
    const under = await b.page('Boosting', 'Next to each other.', two)
    // The model leaves one out, names one twice and makes one up.
    b.script.merge = () => JSON.stringify({ title: 'Trees', order: [4, 2, 2, 99] })
    order({ do: 'merge', pages: [2, 3] })
    const out = await b.say('merge my scrappy notes on trees')
    expect(parts(out)).toEqual(['Done. They are one page now, Trees, with every word kept.', 'The two originals are kept. Say “undo that” to get them back.'])
    const id = b.named('Trees')!
    expect(out).toContainEqual({ type: 'open', page: id })
    expect(blocks(b.text(id)).map((x) => x.text).sort()).toEqual(['A cut asks above or below.', 'Depth first.', 'Forests average.', '```\na\n\nb\n```'].sort())
    expect(b.store.tree()).toMatchObject([{ title: 'Home' }, { title: 'Trees', children: [{ id: under }] }])
    expect(b.store.trashed().map((t) => t.id).sort()).toEqual([one, two].sort())
    expect(await b.store.undo()).toMatchObject({ failed: [] })
    expect(b.store.has(id)).toBe(false)
    expect(b.text(two)).toBe('Forests average.\n\n```\na\n\nb\n```')
    expect(b.store.tree()).toMatchObject([{ title: 'Home' }, { title: 'Trees 1' }, { title: 'Trees 2', children: [{ id: under }] }])
    expect(await b.store.redo()).toMatchObject({ failed: [] })
    expect(b.store.has(id)).toBe(true)
    expect(b.store.has(one)).toBe(false)
  })
  test('a page changed meanwhile stops it', async () => {
    const one = await b.page('A', 'a'), two = await b.page('B', 'b')
    order({ do: 'merge', pages: [2, 3] })
    b.script.merge = async () => { await b.store.save(one, 'a, and more', b.store.read(one).hash); return JSON.stringify({ title: 'AB', order: [1, 2] }) }
    expect(parts(await b.say('merge a and b'))).toEqual(['One of those pages has changed meanwhile, so nothing was done.'])
    expect([b.store.has(one), b.store.has(two), b.named('AB')]).toEqual([true, true, undefined])
  })
  test('loose notes about it come along, and the others stay', async () => {
    await b.page('Forests', 'Many trees.')
    const old = await b.store.ensure('loose', 'Loose notes', { hidden: true })
    await b.store.save(old, 'milk\n\nbagging draws rows', b.store.read(old).hash)
    b.script.merge = () => JSON.stringify({ title: 'Forests', order: [1, 3] })
    order({ do: 'merge', pages: [2] })
    await b.say('merge my notes on forests')
    expect(b.text(b.named('Forests')!)).toBe('Many trees.\n\nbagging draws rows')
    await b.store.undo()
    expect(b.text(old)).toBe('milk\n\nbagging draws rows')
    await b.store.redo()
    expect(b.text(b.store.withRole('loose')!)).toBe('milk')
  })
  test('asked on one of them, the conversation goes along', async () => {
    const one = await b.page('A', 'a')
    await b.page('B', 'b')
    order({ do: 'merge', pages: [2, 3] })
    await b.say('merge these two', one)
    expect(b.beside(b.named('One page')!)).toEqual(['me: merge these two', expect.stringContaining('meno: Done.')])
    expect(await b.store.undo()).toMatchObject({ failed: [] })
    expect(b.beside(one)).toHaveLength(2)
  })
  test('a lesson stays as it is: what was to go in it is one page beside it, also with a drawing', async () => {
    await firstLesson(b.store, b.tutor.files, () => b.clock)
    const lesson = b.named('Scaling')!, was = b.text(lesson)
    const n = await b.page('Scaler notes', 'Fit on train.')
    order({ do: 'merge', pages: [2, 3] })
    expect(parts(await b.say('put my scaler notes in Scaling'))[0]).toBe('Done. They are in Scaling notes, beside the lesson.')
    expect(b.text(b.named('Scaling notes')!)).toBe('Fit on train.')
    expect(b.store.has(n)).toBe(false)
    const d = await b.page('Drawn', '![x](board:b_1234)')
    order({ do: 'merge', pages: [2, 4] })
    await b.say('merge drawn into it')
    const [one, ...more] = b.store.all().filter((p) => p.title === 'Scaling notes')
    expect(more).toEqual([])
    expect(b.text(one!.id)).toMatch(/!\[x\]\(board:b_\w+\)/)
    expect(b.text(one!.id)).toContain('Fit on train.')
    expect(b.store.has(d)).toBe(false)
    expect(b.text(lesson)).toBe(was)
  })
})

describe('folders and other orders', () => {
  test('folders hold every page once, move no page, and can be undone', async () => {
    const files = () => JSON.stringify(b.store.tree())
    const a = await b.page('A'), c = await b.page('C')
    const before = files()
    b.script.folders = () => JSON.stringify({ groups: [{ name: 'One', pages: [2, 2, 77] }, { name: 'Two', pages: [3, 2] }, { name: 'None', pages: [] }] })
    order({ do: 'folders' })
    expect(parts(await b.say('a folder for each'))).toEqual(['Done. Two folders. Every page is still here.'])
    expect(b.tutor.notes.sidebar()).toMatchObject({ groups: [{ name: 'One', pages: [{ id: a }] }, { name: 'Two', pages: [{ id: c }] }], rest: [{ id: b.home }] })
    expect(files()).toEqual(before)
    const late = await b.page('Late')
    expect(b.tutor.notes.sidebar()!.rest.map((n) => n.id)).toEqual([b.home, late])
    await b.store.trash(a)
    // A folder that is empty now is still a folder.
    expect(b.tutor.notes.sidebar()!.groups.map((g) => [g.name, g.pages.length])).toEqual([['One', 0], ['Two', 1]])
    await b.store.undo()
    await b.store.undo()
    expect(b.tutor.notes.sidebar()).toBeNull()
  })
  test('rename, move, a new page, the trash', async () => {
    const a = await b.page('A'), c = await b.page('C')
    order({ do: 'rename', pages: [2], title: 'Alpha' })
    expect(parts(await b.say('call A Alpha'))).toEqual(['Done. It is called Alpha now.'])
    order({ do: 'move', pages: [3], to: 2 })
    await b.say('put C under it')
    expect(b.store.tree()).toMatchObject([{ id: b.home }, { id: a, children: [{ id: c }] }])
    order({ do: 'trash', pages: [2, 3] })
    expect(parts(await b.say('throw both away'))).toEqual(['Done. Alpha is in the trash.'])
    expect(await b.store.undo()).toMatchObject({ failed: [] })
    expect(b.store.has(c)).toBe(true)
    order({ do: 'new_page', title: 'Fresh' })
    expect((await b.say('make a page called Fresh')).at(-1)).toEqual({ type: 'open', page: b.named('Fresh') })
  })
  test('when Meno is not sure, it asks first', async () => {
    await b.page('A')
    order({ do: 'trash', pages: [2] }, 0.4)
    expect(parts(await b.say('A is junk'))).toEqual(['Shall I put A in the trash?'])
    expect(b.named('A')).toBeDefined()
    expect(parts(await b.say('no'))).toEqual(['Nothing was changed.'])
    await b.say('A is junk')
    await b.say('yes')
    expect(b.named('A')).toBeUndefined()
  })
  test('it asks about every order it is not sure of, and about a maybe', async () => {
    await b.page('A', 'a')
    await b.say('a loose one')
    order({ do: 'merge', pages: [2] }, 0.3)
    expect(parts(await b.say('A and stuff'))).toEqual(['Shall I put A together with your loose notes about it?'])
    order({ do: 'trash', pages: [2] }, 0.5)
    expect(parts(await b.say('maybe get rid of A?'))).toEqual(['Shall I put A in the trash?'])
    order({ do: 'rename', pages: [] }, 0.3)
    expect(parts(await b.say('call it something'))).toEqual(['I could not tell what you want done.'])
    expect(b.named('A')).toBeDefined()
  })
  test('pages with drawings can be merged, and each page keeps its own when that is undone', async () => {
    const a = await b.page('A', 'Before.\n\n![](board:b_mergeme1)'), w = await b.page('Sketch', '![Sketch](board:b_mergeme2)')
    const board = (id: string) => { const s = new Session(id); s.each([text(`t${id}`, 0, 0, `words${id.at(-1)}`)]); return s.board }
    await b.tutor.boards.save('b_mergeme1', a, board('b_mergeme1'), 0, 'x')
    await b.tutor.boards.save('b_mergeme2', w, board('b_mergeme2'), 0, 'x')
    b.script.merge = () => JSON.stringify({ title: 'Both', order: [1, 2, 3] })
    order({ do: 'merge', pages: [2, 3] })
    await b.say('merge a and the sketch')
    const both = b.named('Both')!, now = b.store.read(both).text
    const ids = [...now.matchAll(/board:(b_\w+)/g)].map((m) => m[1]!)
    expect(now).toMatch(/^Before\.\n\n!\[\]\(board:b_\w+\)\n\n!\[Sketch\]\(board:b_\w+\)$/)
    expect(ids).not.toContain('b_mergeme1')
    expect(ids.map((x) => b.tutor.boards.read(x)?.board.order)).toEqual([['tb_mergeme1'], ['tb_mergeme2']])
    await b.store.undo()
    expect(b.named('Both')).toBeUndefined()
    expect(b.tutor.boards.read('b_mergeme1')?.page).toBe(a)
    expect(b.tutor.boards.read('b_mergeme2')?.page).toBe(w)
  })
  test('a page made by asking can be undone', async () => {
    order({ do: 'new_page', title: 'Fresh' })
    await b.say('make a page called Fresh')
    await b.store.undo()
    expect(b.named('Fresh')).toBeUndefined()
  })
  test('nothing Meno can do is still answered', async () => {
    order({ do: 'none' })
    expect(parts(await b.say('book me a flight'))[0]).toContain('Pretend: answer')
  })
})

describe('finding', () => {
  test('ask your notes: only their words, and only ones that are there', async () => {
    await firstLesson(b.store, b.tutor.files, () => b.clock)
    await b.page('Splits', 'Fit the scaler on train only.\n\nSomething about cheese.')
    b.script.terms = () => '{"terms":["scaler","train"]}'
    let shown = ''
    b.script.quotes = (t) => { shown = t; const n = (w: string) => Number(new RegExp(`^(\\d+)\\. .*${w}`, 'm').exec(t)?.[1]); return JSON.stringify({ quotes: [{ n: n('Fit the scaler'), quote: 'Fit the scaler on train only.' }, { n: n('Fit the scaler'), quote: 'Leakage is bad.' }, { n: 50, quote: 'x y z' }] }) }
    expect(parts(await b.say('what did I write about leakage?'))).toEqual(['You wrote about it once.', 'In Splits: “Fit the scaler on train only.”'])
    // What Meno wrote in the lesson is not theirs.
    expect(shown).not.toContain('Salaries')
    b.script.terms = () => new ModelError('timeout')
    expect(parts(await b.say('what did I write about zebras?'))).toEqual(['I found nothing you wrote about that.'])
  })
  test('search covers pages and what was said, and says whose words they are', async () => {
    await firstLesson(b.store, b.tutor.files, () => b.clock)
    b.script.router = () => JSON.stringify({ intent: 'question', lookup: true, confidence: 0.9 })
    await b.say('what about quokkas then')
    expect(b.tutor.notes.search('quokkas')).toMatchObject([{ page: b.home, by: 'me', entry: expect.any(String) }])
    expect(b.tutor.notes.search('salaries')[0]).toMatchObject({ title: 'Scaling', by: 'meno' })
    expect(b.tutor.notes.search('')).toEqual([])
    b.script = {}
    expect((await b.say('search for quokkas')).at(-1)).toEqual({ type: 'search', words: 'quokkas' })
    await b.say('what did I write about quokkas?')
    expect(b.tutor.notes.search('quokkas')).toHaveLength(1)
  })
  test('Recent has what they wrote and nothing of Meno, orders or answers', async () => {
    const a = await b.page('A')
    await b.store.save(a, 'typed here', b.store.read(a).hash, [], 'tab-1')
    await b.say('a note')
    await b.say('draw me a plan')
    expect(b.tutor.notes.recent().map((r) => r.text).sort()).toEqual(['a note', 'typed here'])
  })
})

test.each([
  ['Note: buy an abacus', 'buy an abacus'], ['can you make a note: buy an abacus', 'buy an abacus'], ['note to self - ring Ada', 'ring Ada'],
  ['When should I note the base case?', null], ['a note on trees', null], ['did I note that correctly', null], ['note the base case', null],
])('typed as a note on purpose: %s', (text, want) => { expect(jotted(text)).toBe(want) })
