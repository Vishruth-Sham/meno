import { describe, expect, test, vi } from 'vitest'
import { ModelError } from '../../server/learn/gateway.ts'
import { notebook, parts } from './notebook.ts'

const b = notebook()
const fresh = () => b.tutor.notes.fresh
const subject = async (name: string) => (await b.tutor.notes.side.create(name)).id
const put = (id: string, text: string) => b.store.save(id, text, b.store.read(id).hash)
/** A new note with words on it, and everything Meno does with it done. */
const note = async (text: string, at: { folder?: string; on?: string } = {}) => { const id = await fresh().begin(at); if (text) await put(id, text); await b.tutor.idle(); return id }
const at = (id: string) => b.tutor.notes.side.folderOf(id)?.name ?? null
const title = (id: string) => b.store.read(id).title
const row = (id: string) => b.store.tree().find((n) => n.id === id)

describe('new notes', () => {
  test('a note gets a name and goes in its subject whole, and no other page is touched', async () => {
    await subject('Trees')
    const cuts = await b.page('Tree cuts', 'Cuts.')
    const id = await note('a tree only asks above or below\n\nand never about two columns')
    expect([title(id), at(id)]).toEqual(['A tree only asks', 'Trees'])
    expect(b.text(id)).toBe('a tree only asks above or below\n\nand never about two columns')
    expect(b.text(cuts)).toBe('Cuts.')
  })
  test('one that Meno is not sure about gets a name and stays with the notes that are in no subject', async () => {
    await subject('Trees')
    const id = await note('ask Priya about the rota')
    expect([title(id), at(id)]).toEqual(['Ask priya about the', null])
    expect(row(id)).toBeTruthy()
  })
  test('begun in a subject, or on a page or a lesson in one, it stays there and only gets a name', async () => {
    const trees = await subject('Trees'), bread = await subject('Bread'), page = await b.page('Crust')
    await b.tutor.notes.side.move(page, { folder: bread })
    const under = await b.page('Under', '', page)
    const one = await note('bread is baked hot', { folder: trees }), two = await note('trees are green', { on: page }), three = await note('trees are tall', { on: under })
    expect([one, two, three].map(at)).toEqual(['Trees', 'Bread', 'Bread'])
    expect(title(two)).toBe('Trees are green')
    await put(two, 'trees are green, all of them')
    await b.tutor.idle()
    expect(at(two)).toBe('Bread')
  })
  test('begun on a page that is in no subject, its place is found', async () => {
    await subject('Trees')
    expect(at(await note('trees are green', { on: b.home }))).toBe('Trees')
  })
  test('a name or a place of theirs is never changed', async () => {
    await subject('Trees')
    const bread = await subject('Bread')
    const id = await fresh().begin({})
    await b.store.rename(id, 'Mine')
    await b.tutor.notes.side.move(id, { folder: bread })
    await put(id, 'trees are green')
    await b.tutor.idle()
    expect([title(id), at(id)]).toEqual(['Mine', 'Bread'])
    expect(b.count('filer')).toBe(0)
    const top = await fresh().begin({})
    await b.tutor.notes.side.move(top, { before: null })
    await put(top, 'trees are tall')
    await b.tutor.idle()
    expect([title(top), at(top)]).toEqual(['Trees are tall', null])
  })
  test('a name alone is enough to find its place', async () => {
    await subject('Trees')
    const id = await fresh().begin({})
    await b.store.rename(id, 'Trees to plant')
    await b.tutor.idle()
    b.store.tabs.onLeft(id)
    await b.tutor.idle()
    expect([title(id), at(id)]).toEqual(['Trees to plant', 'Trees'])
  })
  test('nothing is done while they are typing, and what they typed meanwhile is read too', async () => {
    await subject('Trees')
    const id = await fresh().begin({})
    b.store.tabs.add('tab', () => {})
    b.store.tabs.update('tab', { page: id, dirty: true })
    await put(id, 'trees')
    await b.tutor.idle()
    expect(b.count('filer')).toBe(0)
    b.store.tabs.update('tab', { dirty: false })
    b.script.filer = async (t) => { delete b.script.filer; await put(id, 'trees and more of them'); return JSON.stringify({ name: 'Old', subject: 1, confidence: t ? 1 : 0 }) }
    await b.tutor.idle()
    expect(title(id)).toBe('')
    await b.tutor.idle()
    expect([title(id), at(id)]).toEqual(['Trees and more of', 'Trees'])
  })
  test('no two notes have one name, and none has the name of a lesson', async () => {
    const { firstLesson } = await import('../../server/learn/samples.ts')
    await firstLesson(b.store, b.tutor.files, () => b.clock)
    b.script.filer = () => JSON.stringify({ name: '“Scaling.”', subject: null, confidence: 0.9 })
    expect([title(await note('one')), title(await note('two'))]).toEqual(['Scaling notes', 'Scaling notes 2'])
  })
  test('an empty one is not in the way, is used again, and moves to where the next is begun', async () => {
    const trees = await subject('Trees')
    const id = await fresh().begin({ folder: trees })
    await b.tutor.idle()
    expect(b.store.isBlank(id)).toBe(true)
    expect(row(id)?.blank).toBe(true)
    expect(b.count('filer')).toBe(0)
    expect(await Promise.all([fresh().begin({}), fresh().begin({})])).toEqual([id, id])
    expect(at(id)).toBe(null)
    await put(id, 'x')
    expect(row(id)?.blank).toBeUndefined()
    expect(await fresh().begin({})).not.toBe(id)
  })
  test('one that is open in another window is not used again there', async () => {
    const id = await fresh().begin({ tab: 'one' })
    b.store.tabs.add('one', () => {})
    b.store.tabs.update('one', { page: id })
    expect(await fresh().begin({ tab: 'one' })).toBe(id)
    expect(await fresh().begin({ tab: 'two' })).not.toBe(id)
  })
  test('back from the trash it is looked at after all', async () => {
    const trees = await subject('Trees')
    const id = await fresh().begin({})
    await put(id, 'trees are green')
    await b.store.trash(id)
    await b.tutor.idle()
    await b.store.restore(id)
    await b.tutor.idle()
    expect(title(id)).toBeTruthy()
    expect(at(id)).toBe('Trees')
    expect(trees).toBeTruthy()
  })
  test('only a drawing on it: it has a name, and no model is asked', async () => {
    await subject('Trees')
    const id = await note('![Whiteboard](board:b_0123456789abcdef)')
    expect(title(id)).toBe('Drawing')
    expect(at(id)).toBe(null)
    expect(b.count('filer')).toBe(0)
  })
  test('begun on a lesson in no subject it is not placed', async () => {
    const { firstLesson } = await import('../../server/learn/samples.ts')
    await firstLesson(b.store, b.tutor.files, () => b.clock)
    await subject('Trees')
    const on = b.store.all().find((p) => p.kind === 'lesson')!.id
    expect(at(await note('trees are green', { on }))).toBe(null)
  })
  test('what Meno does by itself is no step of theirs', async () => {
    await subject('Trees')
    const other = await b.page('Other')
    const id = await fresh().begin({})
    await put(id, 'trees are green')
    await b.store.rename(other, 'Another', true)
    await b.tutor.idle()
    expect(at(id)).toBe('Trees')
    await b.store.undo()
    expect([title(other), title(id), at(id)]).toEqual(['Other', 'Trees are green', 'Trees'])
  })
  test('with no model it waits, and is done at the next launch', async () => {
    await subject('Trees')
    b.script.filer = () => new ModelError('offline')
    const id = await note('trees are green')
    expect([title(id), at(id)]).toEqual(['', null])
    b.script = {}
    await b.again()
    await b.tutor.idle()
    expect([title(id), at(id)]).toEqual(['Trees are green', 'Trees'])
  })
  test('one for which nothing ever comes back is tried four times, and then called by its first words', async () => {
    b.tutor.notes.fresh.slow = [0, 0, 0]
    // A model that fails three times within a minute rests, so time goes on in between.
    b.script.filer = () => { b.clock += 61_000; return new ModelError('timeout') }
    const id = await note('trees are green')
    await vi.waitFor(async () => { await b.tutor.idle(); expect(title(id)).toBe('trees are green') })
    expect(b.count('filer')).toBe(4)
  })
  test('one that no model can read is called by its first words', async () => {
    b.script.filer = () => 'no json'
    expect(title(await note('# Things to buy for the long trip to the north of Norway'))).toBe('Things to buy for the long trip to the')
  })
  test('one that has no place is looked at again only when there is more on it, five times at most', async () => {
    await subject('Trees')
    const id = await note('buy milk')
    b.store.tabs.onLeft(id)
    await b.tutor.idle()
    expect(b.count('filer')).toBe(1)
    for (let i = 0; i < 8; i++) { await put(id, `buy milk ${i}`); await b.tutor.idle() }
    expect(b.count('filer')).toBe(5)
    expect(title(id)).toBe('Buy milk')
  })
})

describe('the box under a page', () => {
  test('a thought is replied to, stays there, and is put on no page', async () => {
    const trees = await b.page('Trees', 'Cuts.'), n = b.store.all().length
    const out = await b.say('a tree only asks above or below')
    expect(out.map((e) => e.type)).toContain('reply')
    expect(b.text(trees)).toBe('Cuts.')
    expect(b.store.all()).toHaveLength(n)
    expect(b.beside()[0]).toBe('me: a tree only asks above or below')
  })
  test('“note: …” makes a note of its own, where the page is', async () => {
    const trees = await subject('Trees'), page = await b.page('Cuts', 'x')
    await b.tutor.notes.side.move(page, { folder: trees })
    expect(parts(await b.say('Note: Bread needs salt', page))).toEqual(['Saved as “Bread needs salt” in Trees.'])
    expect(b.text(b.named('Bread needs salt')!)).toBe('Bread needs salt')
    expect(parts(await b.say('make a note: trees need rain'))).toEqual(['Saved as “Trees need rain” in Trees.'])
    expect(b.text(page)).toBe('x')
  })
  test('“that was a note” makes one, says where, and leaves the reply to be removed', async () => {
    await subject('Trees')
    b.script.router = () => JSON.stringify({ intent: 'question', lookup: true, confidence: 0.9 })
    await b.say('trees and order, hm?')
    b.script = {}
    expect(parts(await b.say('that was a note, not a question'))).toEqual(['Got it. It is a note now, “Trees and order, hm?” in Trees, and you can remove my reply above.'])
    expect(b.text(b.named('Trees and order, hm?')!)).toBe('trees and order, hm?')
    expect(b.beside()[0]).toBe('me: trees and order, hm?')
  })
  test('with no model it stays where it was typed, and becomes nothing later', async () => {
    b.script.router = () => new ModelError('offline')
    await b.say('trees overfit when deep')
    const n = b.store.all().length
    b.script = {}
    b.clock += 3600_000
    await b.again()
    await b.tutor.idle()
    expect(b.beside()).toEqual(['me: trees overfit when deep'])
    expect(b.store.all()).toHaveLength(n)
  })
  test('what cannot be sorted is tried three times, also when nothing comes back, and stays where it was typed', async () => {
    b.tutor.notes.waits = [1]
    b.script.router = () => { b.clock += 61_000; return new ModelError('timeout') }
    await b.say('trees overfit when deep')
    const e = [...b.tutor.files.entries.values()].at(-1)!
    b.calls = []
    await b.tutor.notes.keep(e.id, 'read')
    await vi.waitFor(() => expect(b.tutor.files.entries.get(e.id)?.waits ?? null).toBeNull())
    await new Promise((r) => setTimeout(r, 30))
    expect(b.count('router')).toBe(3)
    expect(b.beside()[0]).toBe('me: trees overfit when deep')
  })
  test('stopped between making the note and saying so, it is not made twice', async () => {
    await b.say('note: trees split on order')
    const n = b.store.all().length, made = b.store.all().at(-1)!.id
    b.script.router = () => new ModelError('offline')
    await b.say('trees split')
    const e = [...b.tutor.files.entries.values()].at(-1)!
    await b.tutor.files.took(e.id, { waits: 'note', filing: made })
    b.script = {}
    await b.again()
    await b.tutor.idle()
    expect(b.store.all()).toHaveLength(n)
  })
})

describe('corrections', () => {
  test('the whole note is moved, the next one like it knows, and it can be undone', async () => {
    await subject('Trees')
    const bread = await subject('Bread')
    const id = await note('bread does nothing for a forest')
    expect(at(id)).toBe('Bread')
    expect(parts(await b.say('the forest note belongs in Trees'))).toEqual(['Moved Bread does nothing for to Trees. I’ll put notes like that there from now on.'])
    expect([at(id), b.text(id)]).toEqual(['Trees', 'bread does nothing for a forest'])
    await note('another one on bread')
    expect(b.calls.findLast((c) => c.role === 'filer')!.text).toContain('belongs in <name>Trees</name> and not in <name>Bread</name>')
    await b.store.undo()
    expect(b.tutor.notes.side.folderOf(id)?.id).toBe(bread)
    await note('and one more on bread')
    expect(b.calls.findLast((c) => c.role === 'filer')!.text).not.toContain('CORRECTIONS')
  })
  test('“that belongs in” means the note they have open, or else the newest', async () => {
    await subject('Trees')
    const one = await note('one'), two = await note('two')
    await b.say('that belongs in trees', one)
    expect([at(one), at(two)]).toEqual(['Trees', null])
    await b.say('that belongs in trees')
    expect(at(two)).toBe('Trees')
  })
  test('with a page named, the note goes to stand in its subject, and never on that page', async () => {
    const trees = await subject('Trees'), cuts = await b.page('Cuts', 'x')
    await b.tutor.notes.side.move(cuts, { folder: trees })
    const id = await note('the forest is dark')
    await b.say('the forest note belongs in Cuts')
    expect([at(id), b.text(cuts)]).toEqual(['Trees', 'x'])
  })
  test('a paragraph put on a page in earlier days can still be moved from it', async () => {
    const scaling = await b.page('Scaling', 'scaling does nothing for a forest'), trees = await b.page('Trees')
    await b.say('the forest note belongs in Trees, not Scaling')
    expect([b.text(scaling), b.text(trees)]).toEqual(['', 'scaling does nothing for a forest'])
  })
  test('a sentence that only sounds like one is left alone', async () => {
    await b.page('Trees')
    const n = b.store.all().length
    await b.say('the scaler belongs in the pipeline')
    expect(b.store.all()).toHaveLength(n)
  })
})
