import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ServerEvent } from '../../shared/api.ts'
import { applyOp, type PageOp } from '../../shared/pageOps.ts'
import { hashOf } from '../../server/ids.ts'
import { Store, type StoreOptions } from '../../server/store.ts'
import { Tabs } from '../../server/tabs.ts'
import { chooseWorkspace } from '../../server/workspace.ts'

const made: string[] = []
const stores: Store[] = []
const temp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-test-')); made.push(d); return d }
const open = async (root = temp(), opts: StoreOptions = {}) => {
  const s = await Store.open(root, { sync: false, waitMs: 60, ...opts })
  stores.push(s)
  return s
}
afterEach(async () => {
  for (const s of stores.splice(0)) await s.close().catch(() => {})
  for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})
const put = async (s: Store, id: string, text: string) => s.save(id, text, s.read(id).hash)
const titles = (s: Store) => { const f = (n: ReturnType<Store['tree']>): unknown[] => n.map((x) => (x.children.length ? [x.title, f(x.children)] : x.title)); return f(s.tree()) }
const note = (text: string): PageOp => ({ kind: 'append_note', text })

describe('pages', () => {
  it('starts with one empty page, and finds everything again after a restart', async () => {
    const root = temp()
    let s = await open(root)
    const id = s.tree()[0]!.id
    expect(s.read(id)).toMatchObject({ title: '', text: '' })
    await s.rename(id, 'Scaling')
    await put(s, id, 'fit on train only')
    await s.setState({ lastPage: id, theme: 'dark' })
    expect(await s.undo()).toEqual({ nothing: true })
    await s.close()
    s = await open(root)
    expect(s.read(id)).toMatchObject({ title: 'Scaling', text: 'fit on train only' })
    expect(s.getState()).toEqual({ lastPage: id, theme: 'dark', first: true })
  })
  it('refuses a stale save and hands back the current text', async () => {
    const s = await open()
    const id = s.tree()[0]!.id
    const { hash } = s.read(id)
    await s.save(id, 'one', hash)
    await expect(s.save(id, 'two', hash)).rejects.toMatchObject({ code: 'STALE', extra: { text: 'one', hash: hashOf('one') } })
    expect(s.read(id).text).toBe('one')
  })
  it('takes only the change from a page that is closing, and only against the right text', async () => {
    const s = await open()
    const id = await s.createPage('A')
    await put(s, id, 'one two')
    const { hash } = s.read(id)
    await s.save(id, { from: 3, to: 3, insert: ' and' }, hash, [], 'tab-one', '7')
    expect(s.read(id, 'tab-one')).toMatchObject({ text: 'one and two', saved: '7' })
    await expect(s.save(id, { from: 0, to: 3, insert: 'x' }, hash)).rejects.toMatchObject({ code: 'STALE' })
  })
  it('keeps any title, also twice', async () => {
    const root = temp()
    const s = await open(root)
    const a = await s.createPage('CI/CD: why?')
    const b = await s.createPage('notes')
    const c = await s.createPage('Notes')
    expect(s.read(a).title).toBe('CI/CD: why?')
    expect([s.read(b).title, s.read(c).title]).toEqual(['notes', 'Notes'])
    await s.rename(b, 'NOTES!')
    await s.rename(b, 'Notes!')
    expect(s.read(b).title).toBe('Notes!')
    await s.close()
    const again = await open(root)
    expect([a, b, c].map((i) => again.read(i).title)).toEqual(['CI/CD: why?', 'Notes!', 'Notes'])
  })
  it('keeps conversations beside the page, with parts it does not know, and leaves damaged ones alone', async () => {
    const root = temp()
    const s = await open(root)
    const id = await s.createPage('A')
    expect(s.side(id).threads).toEqual([])
    const thread = { id: 't_1', anchor: { after: 'end' }, session: null, pending: null, later: 1, turns: [{ id: 'u_1', by: 'meno' as const, text: ['hi'], at: 'now', card: { a: 1 }, offered: ['name_the_slip'] }] }
    await s.changeSide(id, (n) => ({ ...n, threads: [thread] }))
    expect(s.side(id).threads).toEqual([thread])
    s.db.run("update turn set data = json_remove(data, '$.text')")
    await expect(s.changeSide(id, (n) => n)).rejects.toMatchObject({ code: 'CONFLICT' })
    expect(s.db.get('select 1 from turn')).toBeTruthy()
  })
})

describe('operations on an open page', () => {
  const tab = (tabs: Tabs, id: string, page: string) => { const got: ServerEvent[] = []; tabs.add(id, (e) => got.push(e)); tabs.update(id, { page }); return got }

  it('go to the tab that opened the page first, and are done when its save arrives', async () => {
    const tabs = new Tabs()
    const s = await open(temp(), { tabs, waitMs: 2000 })
    const id = await s.createPage('A')
    const one = tab(tabs, 'tab-one', id)
    await new Promise((r) => setTimeout(r, 3))
    const two = tab(tabs, 'tab-two', id)
    let done = false
    const p = s.submit(id, note('n')).then(() => { done = true })
    await new Promise((r) => setTimeout(r, 20))
    const e = one.find((x) => x.type === 'op')!
    expect(two.some((x) => x.type === 'op')).toBe(false)
    expect(done).toBe(false)
    expect(s.read(id).text).toBe('')
    if (e.type === 'op') await s.save(id, `typed\n\n${applyOp('', e.op.op)}`, s.read(id).hash, [e.op.id], 'tab-one', '1')
    await p
    expect(s.read(id).text).toBe('typed\n\nn')
  })
  it('go into the file when the tab does not answer, and a late save is told so', async () => {
    const tabs = new Tabs()
    const s = await open(temp(), { tabs })
    const id = await s.createPage('A')
    const got = tab(tabs, 'tab-one', id)
    const { hash } = s.read(id)
    await s.submit(id, note('n'), 'o_1')
    expect(s.read(id).text).toBe('n')
    expect(got.filter((e) => e.type === 'op')).toHaveLength(1)
    await expect(s.save(id, 'x\n\nn', hash, ['o_1'], 'tab-one', '1')).rejects.toMatchObject({ extra: { applied: ['o_1'], saved: null } })
    await s.submit(id, note('n'), 'o_1')
    expect(s.read(id).text).toBe('n')
  })
  it('an action waits for unsaved typing, and is refused if it never comes', async () => {
    const tabs = new Tabs()
    const s = await open(temp(), { tabs })
    const id = await s.createPage('A')
    const got = tab(tabs, 'tab-one', id)
    tabs.update('tab-one', { dirty: true })
    await expect(s.trash(id)).rejects.toMatchObject({ code: 'UNSAVED' })
    expect(got).toContainEqual({ type: 'save_now', pages: [id] })
    expect(s.read(id).title).toBe('A')
    const t = s.trash(id)
    setTimeout(() => tabs.update('tab-one', { dirty: false }), 10)
    await t
    expect(s.trashed()).toHaveLength(1)
  })
})

describe('undo and redo', () => {
  it('walks back and forward through what was done', async () => {
    const s = await open()
    const id = s.tree()[0]!.id
    await s.rename(id, 'A')
    const b = await s.createPage('B')
    await s.rename(id, 'A2')
    await s.move(b, id)
    await s.trash(id)
    expect(titles(s)).toEqual([])
    await s.undo()
    expect(titles(s)).toEqual([['A2', ['B']]])
    await s.undo()
    expect(titles(s)).toEqual(['A2', 'B'])
    await s.undo()
    expect(titles(s)).toEqual(['A', 'B'])
    expect(await s.undo()).toEqual({ nothing: true })
    for (let i = 0; i < 3; i++) await s.redo()
    expect(titles(s)).toEqual([])
    expect(await s.redo()).toEqual({ nothing: true })
    await s.undo()
    expect(titles(s)).toEqual([['A2', ['B']]])
  })
  it('does not put back something old after something new', async () => {
    const s = await open()
    const a = await s.createPage('A')
    await s.trash(a)
    await s.undo()
    const b = await s.createPage('B')
    await new Promise((r) => setTimeout(r, 2))
    await s.rename(b, 'B2')
    expect(await s.redo()).toEqual({ nothing: true })
    expect(s.read(a).title).toBe('A')
  })
  it('puts a page back beside one that took its name', async () => {
    const s = await open()
    const a = await s.createPage('A')
    await put(s, a, 'old')
    await s.trash(a)
    const b = await s.createPage('A')
    await s.restore(a)
    expect([s.read(a).text, s.read(b).text]).toEqual(['old', ''])
    expect([s.read(a).title, s.read(b).title]).toEqual(['A', 'A'])
    await s.undo()
    expect(s.trashed().map((t) => t.id)).toEqual([a])
  })
  it('takes back an edit after later typing elsewhere, and leaves a changed passage alone', async () => {
    const s = await open()
    const id = await s.createPage('A')
    await put(s, id, 'one\n\ntwo\n\nthree')
    await s.act('cut two', id, [{ op: 'edit', page: id, edit: { kind: 'remove_block', block: 'two' } }])
    await put(s, id, `zero\n\n${s.read(id).text}`)
    await s.undo()
    expect(s.read(id).text).toBe('zero\n\none\n\ntwo\n\nthree')
    await s.act('note', id, [{ op: 'edit', page: id, edit: note('n') }])
    await put(s, id, s.read(id).text.replace(/n$/, 'n, changed'))
    expect(await s.undo()).toMatchObject({ failed: ['That passage has changed since.'] })
    expect(s.read(id).text).toContain('n, changed')
  })
  it('leaves nothing half done when a later step fails', async () => {
    const s = await open()
    const id = await s.createPage('A')
    await expect(s.act('x', id, [{ op: 'rename', page: id, from: 'A', to: 'B' }, { op: 'edit', page: id, edit: { kind: 'remove_block', block: 'nope' } }])).rejects.toThrow()
    expect(s.read(id).title).toBe('A')
    expect(await s.undo()).toEqual({ nothing: true })
  })
  it('will not put a page inside itself', async () => {
    const s = await open()
    const a = await s.createPage('A')
    const b = await s.createPage('B', a)
    await expect(s.move(a, b)).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    expect(s.read(a).title).toBe('A')
  })
})

describe('starting', () => {
  it('runs migrations in order, once, and refuses a newer notebook, or one that is open', async () => {
    const root = temp()
    await (await open(root)).close()
    const ran: (number | string)[] = []
    const migrations = { 2: () => { ran.push(2) }, 9: () => { ran.push(9) } }, beforeChange = () => { ran.push('copy') }
    await (await open(root, { version: 10, migrations, beforeChange })).close()
    await (await open(root, { version: 10, migrations, beforeChange })).close()
    expect(ran).toEqual(['copy', 9])
    await expect(open(root)).rejects.toMatchObject({ code: 'REFUSED' })
    fs.writeFileSync(path.join(root, 'lock'), String(process.ppid))
    await expect(open(root, { version: 7 })).rejects.toThrow('already open')
  })
  it('refuses workspaces where it has no business, links included', () => {
    const home = os.homedir()
    const app = path.resolve('.')
    for (const p of [app, `${app}/x/y`, path.dirname(app), `${home}/Library/Application Support/Another`, `${home}/Library/Application Support/Another/data`, `${home}/Library/Application Support`, home]) expect(() => chooseWorkspace(p), p).toThrow()
    const link = path.join(temp(), 'link')
    fs.symlinkSync(app, link)
    expect(() => chooseWorkspace(`${link}/inside`)).toThrow()
    expect(chooseWorkspace(path.join(temp(), 'new'))).toContain('meno-test-')
  })
})
