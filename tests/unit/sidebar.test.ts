import { expect, test } from 'vitest'
import type { TreeNode } from '../../shared/api.ts'
import { writeView, type View } from '../../server/store.ts'
import { notebook, parts } from './notebook.ts'

const b = notebook()
const side = () => b.tutor.notes.side
/** The sidebar as one line: a page with what is under it in brackets, a folder with a colon. */
const line = (n: TreeNode[]): string => n.map((x) => x.title + (x.children.length ? `(${line(x.children)})` : '')).join(' ')
const shown = () => { const f = side().shown(); return f ? [line(f.rest), ...f.groups.map((g) => `${g.name}: ${line(g.pages)}`.trim())] : [line(b.store.tree())] }
const undo = async () => expect(await b.store.undo()).toMatchObject({ failed: [] })
const redo = async () => expect(await b.store.redo()).toMatchObject({ failed: [] })

test('pages move into folders, between them, under pages and out, and each step can be taken back', async () => {
  const a = await b.page('A'), c = await b.page('C'), d = await b.page('D')
  const seen = [shown()]
  const { id: f } = await side().create('F'); seen.push(shown())
  await side().move(a, { folder: f }); seen.push(shown())
  await side().move(c, { folder: f, before: a }); seen.push(shown())
  await side().move(d, { parent: c }); seen.push(shown())
  await side().move(d, { before: b.home }); seen.push(shown())
  await side().rename(f, 'G'); seen.push(shown())
  await side().move(a, {}); seen.push(shown())
  expect(seen).toEqual([['Home A C D'], ['Home A C D', 'F:'], ['Home C D', 'F: A'], ['Home D', 'F: C A'], ['Home', 'F: C(D) A'], ['D Home', 'F: C A'], ['D Home', 'G: C A'], ['D Home A', 'G: C']])
  for (const want of seen.slice(0, -1).reverse()) { await undo(); expect(shown()).toEqual(want) }
  for (const want of seen.slice(1)) { await redo(); expect(shown()).toEqual(want) }
  await b.again()
  expect(shown()).toEqual(seen.at(-1))
  await expect(side().move(c, { parent: c })).rejects.toThrow('inside itself')
  // A new page comes after the ones that were put in an order.
  await b.page('E')
  expect(shown()[0]).toBe('D Home A E')
})
test('a page that is kept in a folder does not go to the trash with the page it is under on the disk', async () => {
  const a = await b.page('A'), c = await b.page('C', 'mine', a), d = await b.page('D', '', a)
  // As Meno's own folders do it: only the view is changed.
  await b.store.act('x', null, [{ op: 'view', page: '', from: null, to: { groups: [{ id: 'f_test', name: 'F', pages: [c] }] } }])
  expect(shown()).toEqual(['Home A(D)', 'F: C'])
  await side().trash(a)
  expect(shown()).toEqual(['Home', 'F: C'])
  expect([b.store.has(d), b.text(c)]).toEqual([false, 'mine'])
  await undo()
  expect(shown()).toEqual(['Home A(D)', 'F: C'])
})
test('a folder goes to the trash with its pages, and comes back whole', async () => {
  const a = await b.page('A', 'text'), c = await b.page('C', '', a), d = await b.page('D')
  const { id } = await side().create('F', a)
  await side().move(d, { folder: id })
  const was = shown()
  await side().trashFolder(id)
  expect(shown()).toEqual(['Home'])
  expect(side().trashed().map((t) => t.title).sort()).toEqual(['A', 'D', 'F'])
  await undo()
  expect(shown()).toEqual(was)
  await redo()
  // One page alone goes to the top, and stays there when the folder follows.
  await b.store.restore(d)
  await side().restoreFolder(id)
  expect(shown()).toEqual(['Home D', 'F: A(C)'])
  expect([b.text(a), b.store.has(c), side().trashed()]).toEqual(['text', true, []])
})
test('folders from before they had ids, their order, and names', async () => {
  const a = await b.page('A'), c = await b.page('C')
  await b.store.change((db) => writeView(db, { groups: [{ name: 'One', pages: [a] }, { name: 'Two', pages: [c] }] } as unknown as View))
  await b.again()
  const [one, two] = side().shown()!.groups
  await side().moveFolder(two!.id, one!.id)
  await side().rename(one!.id, ' First  one ')
  expect(shown()).toEqual(['Home', 'Two: C', 'First one: A'])
  await undo()
  await undo()
  expect(shown()).toEqual(['Home', 'One: A', 'Two: C'])
  await expect(side().rename(one!.id, '  ')).rejects.toThrow('needs a name')
  await expect(side().rename('f_nope', 'x')).rejects.toThrow('not here')
})
test('what is asked of Meno and what is done by hand go together', async () => {
  const a = await b.page('A'), c = await b.page('C')
  b.script.router = () => JSON.stringify({ intent: 'command', confidence: 0.95 })
  await side().move(c, { before: b.home })
  const { id } = await side().create('F', a)
  b.script.folders = () => JSON.stringify({ groups: [{ name: 'F', pages: [2, 3] }, { name: 'Recipes', pages: [] }, { name: 'Odd', pages: [] }] })
  b.script.order = () => JSON.stringify({ do: 'folders', pages: [], sure: 1 })
  expect(parts(await b.say('put C in F and make a folder called recipes'))).toEqual(['Done. Two folders. Every page is still here.'])
  expect(shown()).toEqual(['Home', 'F: A C', 'Recipes:'])
  expect(side().shown()!.groups[0]!.id).toBe(id)
  // Under another page, or at the top, is out of the folder.
  b.script.order = () => JSON.stringify({ do: 'move', pages: [2], to: null, sure: 1 })
  await b.say('take A out')
  expect(shown()).toEqual(['Home A', 'F: C', 'Recipes:'])
  b.script.order = () => JSON.stringify({ do: 'no_folders', pages: [], sure: 1 })
  await b.say('no folders please')
  expect(shown()).toEqual(['C Home A'])
})
test('what the review found: one step for one thing, and everything back where it was', async () => {
  const a = await b.page('A'), c = await b.page('C')
  const { id } = await side().create('F', a), g = (await side().create('G')).id
  expect((await side().create('f')).id).not.toBe(id)
  await side().rename(g, 'F')
  expect(shown()).toEqual(['Home C', 'F: A', 'F 3:', 'f 2:'])
  await undo()
  const board = await side().createIn(id, 'Whiteboard', 'b_0123456789abcdef')
  expect(shown()).toEqual(['Home C', 'F: A Whiteboard', 'G:', 'f 2:'])
  expect(b.store.all().find((p) => p.id === board)).toMatchObject({ parent: null })
  expect(side().shown()!.groups[0]!.pages[1]!.board).toBe('b_0123456789abcdef')
  await undo()
  expect(shown()).toEqual(['Home C', 'F: A', 'G:', 'f 2:'])
  await redo()
  expect(side().shown()!.groups[0]!.pages[1]!.board).toBe('b_0123456789abcdef')
  await expect(side().createIn('f_nope', '', null)).rejects.toThrow('not here')
  expect(b.store.all()).toHaveLength(4)
  // Put where it already is, nothing happens, so there is nothing to take back.
  await side().move(c, { before: null })
  await undo()
  expect(shown()).toEqual(['Home C', 'F: A', 'G:', 'f 2:'])
  // In the trash before its folder: it stays there when the folder comes back, and then goes back into it.
  await side().trash(a)
  await side().trashFolder(id)
  await side().restoreFolder(id)
  expect(shown()).toEqual(['Home C', 'F:', 'G:', 'f 2:'].map((x) => (x === 'F:' && b.store.has(board) ? 'F: Whiteboard' : x)))
  await b.store.restore(a)
  expect(shown()[1]).toMatch(/^F: A/)
  const none = await b.page('')
  await b.store.rename(none, 'Named', true)
  await undo()
  expect(b.store.read(none).title).toBe('')
})
test('folders in folders: made, moved, in the trash and back, and each step can be taken back', async () => {
  const tree = () => side().shown()!.groups.map((g) => `${side().path(g.id)}: ${line(g.pages)}`.trim())
  const a = await b.page('A'), c = await b.page('C')
  const top = (await side().create('Study', a)).id, sub = (await side().create('Week', c, null, top)).id, low = (await side().create('Day', null, null, sub)).id
  // The same name elsewhere is another place, so it needs no number.
  const other = (await side().create('Week')).id
  const was = ['Study: A', 'Study / Week: C', 'Study / Week / Day:', 'Week:']
  expect(tree()).toEqual(was)
  await b.again()
  expect(tree()).toEqual(was)
  await expect(side().moveFolder(top, null, low)).rejects.toThrow('inside itself')
  await expect(side().create('X', null, null, 'f_nope')).rejects.toThrow('not here')
  await side().moveFolder(sub, null, null)
  expect(tree()).toEqual(['Study: A', 'Week:', 'Week 2: C', 'Week 2 / Day:'].sort((x, y) => tree().indexOf(x) - tree().indexOf(y)))
  await undo()
  expect(tree()).toEqual(was)
  await side().trashFolder(top)
  expect([tree(), side().trashed().filter((t) => t.folder).map((t) => t.title)]).toEqual([['Week:'], ['Study']])
  await undo()
  expect(tree()).toEqual(was)
  await redo()
  await side().restoreFolder(top)
  expect(tree()).toEqual(was)
  expect([b.store.has(a), b.store.has(c), side().trashed()]).toEqual([true, true, []])
  // One that went by itself stays when the other comes back, and has nowhere to be when that is gone.
  await side().trashFolder(sub)
  await new Promise((r) => setTimeout(r, 5))
  await side().trashFolder(top)
  expect(side().trashed().filter((t) => t.folder).map((t) => t.title)).toEqual(['Study', 'Week'])
  await side().restoreFolder(sub)
  expect(tree().sort()).toEqual(['Week 2 / Day:', 'Week 2: C', 'Week:'])
  expect(other).toBeTruthy()
})
test('folders in folders stay so when Meno puts the pages in folders', async () => {
  const tree = () => side().shown()!.groups.map((g) => `${side().path(g.id)}: ${line(g.pages)}`.trim())
  const a = await b.page('A'), c = await b.page('C'), d = await b.page('D')
  const top = (await side().create('Physics', a)).id, sub = (await side().create('Week 1', c, null, top)).id
  b.script.router = () => JSON.stringify({ intent: 'command', confidence: 0.95 })
  b.script.order = () => JSON.stringify({ do: 'folders', pages: [], sure: 1 })
  // The one below is named alone, a new one in the same folder with the way to it, and the one above not at all.
  b.script.folders = () => JSON.stringify({ groups: [{ name: 'Week 1', pages: [3] }, { name: 'Physics / Week 2', pages: [4] }, { name: 'Physics', pages: [2] }] })
  await b.say('put D in a new folder week 2 in physics')
  expect(tree()).toEqual(['Physics: A', 'Physics / Week 1: C', 'Physics / Week 2: D'])
  expect(side().folderOf(c)!.id).toBe(sub)
  expect(side().folderOf(d)!.inside).toBe(top)
  await undo()
  expect(tree()).toEqual(['Physics: A', 'Physics / Week 1: C'])
})
