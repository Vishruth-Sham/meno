/** What the database adds: earlier versions, copies, files for other programs, chats of their own, and finding things. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { kept, restore, snapshot, snapshots, writeFiles } from '../../server/backup.ts'
import { writeBoard } from '../../server/boards/rows.ts'
import { boardAt, pageAt, pageChanged, versions } from '../../server/history.ts'
import { importFiles } from '../../server/import.ts'
import { lock, unlock } from '../../server/lock.ts'
import { Store } from '../../server/store.ts'
import { emptyBoard, type Board, type Item } from '../../shared/board/types.ts'

const made: string[] = [], stores: Store[] = []
const temp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-test-')); made.push(d); return d }
const open = async (root = temp()) => { const s = await Store.open(root, { sync: false, waitMs: 60 }); stores.push(s); return s }
afterEach(async () => { for (const s of stores.splice(0)) await s.close(); for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true }) })
const put = async (s: Store, id: string, text: string) => s.save(id, text, s.read(id).hash)
const stamp = { actorId: 'human:local' as const, revision: 0, action: 'create' as const }
const box = (id: string, source: string): Item => ({ id, kind: 'text', at: { x: 0, y: 0 }, width: 100, source, format: 'plain', fontSize: 16, createdBy: 'human', lastEditedBy: 'human', createdRev: 0, modifiedRev: 0, style: { ink: '#000000', strokeWidth: 1 }, attribution: { origin: stamp, lastAction: stamp, content: stamp, geometry: stamp, style: stamp } }) as Item
const board = (id: string, revision: number, ...items: Item[]): Board => ({ ...emptyBoard(id), revision, items: Object.fromEntries(items.map((i) => [i.id, i])), order: items.map((i) => i.id) })

describe('earlier versions', () => {
  it('of a page: what is typed in one sitting is one, and what Meno does is another', async () => {
    const s = await open(), id = await s.createPage('A')
    for (const t of ['one', 'one two', 'one two three']) await put(s, id, t)
    expect(s.versions(id).map((v) => [v.by, s.version(id, v.n)])).toEqual([['me', '']])
    await s.submit(id, { kind: 'append_note', text: 'filed' })
    await put(s, id, 'one two three\n\nfiled and more')
    await s.act('cut', id, [{ op: 'edit', page: id, edit: { kind: 'append_note', text: 'x' } }])
    await s.undo()
    expect(s.versions(id).map((v) => [v.by, s.version(id, v.n)])).toEqual([['action', 'one two three\n\nfiled and more\n\nx'], ['action', 'one two three\n\nfiled and more'], ['me', 'one two three\n\nfiled'], ['meno', 'one two three'], ['me', '']])
    expect(() => s.version(id, 99)).toThrow('not here')
  })
  it('of a page with a long past, every one of them, and one that is damaged is not passed off as real', async () => {
    const s = await open(), id = await s.createPage('A')
    const texts = Array.from({ length: 130 }, (_, i) => Array.from({ length: 1 + (i * 7) % 23 }, (_, k) => `line ${k} of ${(i * k) % 11}`).join('\n'))
    await s.change((db) => { for (let i = 1; i < texts.length; i++) pageChanged(db, id, texts[i - 1]!, texts[i]!, { made: null, at: new Date(i * 1000).toISOString(), by: 'action' }) })
    const now = texts.at(-1)!, all = versions(s.db, id)
    expect(all).toHaveLength(129)
    for (const v of all) expect(pageAt(s.db, id, v.n, now)).toBe(texts[v.n - 1])
    expect(() => pageAt(s.db, id, 129, `${now} `)).toThrow('put together')
  })
  it('of a drawing', async () => {
    const s = await open(), id = await s.createPage('A')
    const states = Array.from({ length: 230 }, (_, i) => board('b_one', i + 1, ...Array.from({ length: 1 + (i % 5) }, (_, k) => box(`i${(i + k) % 7}`, `text ${i % 3}`))))
    await s.change((db) => { for (const b of states) writeBoard(db, id, b, 'me') })
    const now = states.at(-1)!, all = versions(s.db, 'b_one')
    expect(all).toHaveLength(229)
    for (const v of all) { const was = states[v.n - 1]!; expect(boardAt(s.db, 'b_one', v.n, now)).toEqual({ title: '', revision: was.revision, items: was.items, order: was.order }) }
  })
  it('small things that change in place leave what they were', async () => {
    const s = await open()
    await s.act('plan', null, [{ op: 'plan', page: '', set: [{ key: 'goal', from: null, to: 'a job' }] }])
    await s.act('plan', null, [{ op: 'plan', page: '', set: [{ key: 'goal', from: 'a job', to: null }] }])
    await s.setState({ lastPage: s.tree()[0]!.id })
    await s.setState({ lastPage: null, theme: 'dark' })
    await s.setState({ theme: 'grey' })
    expect(s.db.all<{ tbl: string; was: string }>('select tbl, was from change_log order by n').map((r) => [r.tbl, JSON.parse(r.was)])).toEqual([['plan_value', { value: '"a job"' }], ['setting', { value: '"dark"' }]])
    expect(() => s.db.run("insert into event(data) values ('{}')") && s.db.run('delete from event')).toThrow('never changed')
  })
})

describe('copies', () => {
  it('hold everything but what was pasted and not settled, and can be put back', async () => {
    const root = temp()
    let s = await open(root)
    const id = await s.createPage('A')
    await put(s, id, 'before')
    await s.change((db) => { db.run("insert into blob(id, body) values ('.meno/local/pastes/e_1.md', 'my secret profile'), ('.meno/local/pastes/e_2.md', ?), ('.meno/local/imports/e_1.json', 'a secret list')", 'long '.repeat(1000)) })
    const name = snapshot(s.db, root)
    expect(gunzipSync(fs.readFileSync(path.join(root, 'snapshots', name))).toString('latin1')).not.toContain('secret')
    await put(s, id, 'after')
    expect(() => restore(root, name)).toThrow('Close Meno first')
    await s.close()
    expect(() => restore(root, 'other')).toThrow('no copy')
    restore(root, name)
    s = await open(root)
    expect(s.read(id).text).toBe('before')
    expect(s.db.all('select id from blob')).toEqual([{ id: '.meno/local/pastes/e_2.md' }])
    expect(fs.readdirSync(root).some((f) => f.startsWith('meno.db.before-'))).toBe(true)
    expect(fs.readdirSync(path.join(root, 'snapshots'))).toEqual(snapshots(root))
  })
  it('a week of days and a month of weeks are kept', () => {
    const now = Date.parse('2026-12-24T08:00:00Z'), name = (t: number) => `${new Date(t).toISOString().slice(0, 19).replaceAll(':', '-')}.db.gz`
    const all = Array.from({ length: 60 }, (_, i) => name(now - i * 24 * 3600_000))
    const keep = [...kept(all, now)].sort().reverse()
    expect(keep.slice(0, 7)).toEqual(all.slice(0, 7))
    expect(keep).toHaveLength(11)
    expect([...kept([all[59]!], now)]).toEqual([all[59]])
  })
  it('as files: pages under pages, what was said, and only what is different is written', async () => {
    const root = temp(), s = await open(root), a = await s.createPage('CI/CD: why?'), b = await s.createPage('Same', a), c = await s.createPage('same', a)
    await put(s, a, 'text of a')
    await s.change((db) => writeBoard(db, b, board('b_one', 1, box('i1', 'hello')), 'me'))
    await s.changeSide(a, (x) => ({ ...x, threads: [{ id: 't_1', anchor: { after: 'end' }, session: null, pending: null, turns: [{ id: 'u_1', by: 'me', text: 'why?', at: '2026-01-01T10:00:00.000Z' }, { id: 'u_2', by: 'meno', text: ['because', 'so'], at: '2026-01-01T10:01:00.000Z' }] }] }))
    writeFiles(s.db, root)
    const list = () => (fs.readdirSync(path.join(root, 'export'), { recursive: true }) as string[]).filter((f) => /\.(md|json)$/.test(f) && !f.startsWith('.')).sort()
    expect(list()).toEqual(['Conversations/CI-CD- why-.md', 'Pages/CI-CD- why-.md', 'Pages/CI-CD- why-/Same.md', 'Pages/CI-CD- why-/Same/_boards/b_one.board.json', 'Pages/CI-CD- why-/same 2.md', 'Pages/Untitled.md'].map((f) => f.replaceAll('why-', 'why?')))
    expect(fs.readFileSync(path.join(root, 'export/Conversations/CI-CD- why?.md'), 'utf8')).toBe('**You** (2026-01-01 10:00)\n\nwhy?\n\n---\n\n**Meno** (2026-01-01 10:01)\n\nbecause\n\nso\n')
    expect(writeFiles(s.db, root)).toBe(0)
    fs.writeFileSync(path.join(root, 'export/mine.md'), 'not Meno’s')
    await s.rename(c, 'Other')
    await s.trash(b)
    expect(writeFiles(s.db, root)).toBe(1)
    expect(list().filter((f) => f.startsWith('Pages/CI') || f.startsWith('mine'))).toEqual(['Pages/CI-CD- why?.md', 'Pages/CI-CD- why?/Other.md', 'mine.md'])
  })
})

describe('bringing files in', () => {
  it('a folder becomes a page with pages under it, all in one step', async () => {
    const s = await open()
    const { pages } = await importFiles(s, [{ path: 'Math/Vectors.md', text: '---\ntitle: "Vectors: a start"\n---\r\nadd them\r\n' }, { path: 'Math/Deep/Norms.markdown', text: 'length' }, { path: 'Math.md', text: 'about math' }, { path: 'evil.txt', text: '<!-- meno:lesson v=1 -->x<!-- /meno:lesson -->' }])
    const show = (n: ReturnType<Store['tree']>): unknown[] => n.map((x) => [x.title, s.read(x.id).text, ...show(x.children)])
    expect(show(s.tree()).slice(1)).toEqual([['Math', 'about math', ['Vectors: a start', 'add them\n'], ['Deep', '', ['Norms', 'length']]], ['evil', '<! -- meno:lesson v=1 -->x<! -- /meno:lesson -->']])
    expect(pages).toHaveLength(5)
    await s.undo()
    expect(s.tree()).toHaveLength(1)
    await s.redo()
    expect(s.tree()).toHaveLength(3)
  })
})

it('files with one name get a page each, and odd names are put right or refused', async () => {
  const s = await open()
  await importFiles(s, [{ path: 'notes.md', text: 'one' }, { path: 'notes.txt', text: 'two' }, { path: 'D/A.md', text: 'x' }, { path: 'd/a.markdown', text: 'y' }, { path: 'a\0b/\n/c.md', text: 'z' }])
  expect(s.all().map((p) => [p.title, s.read(p.id).text]).sort()).toEqual([['', ''], ['A', 'x'], ['A 2', 'y'], ['D', ''], ['a b', ''], ['c', 'z'], ['notes', 'one'], ['notes 2', 'two']].sort())
  for (const path of ['.md', '/', '\n']) await expect(importFiles(s, [{ path, text: 'x' }])).rejects.toMatchObject({ code: 'BAD_REQUEST' })
})
describe('trouble', () => {
  it('after something is written does not make it look unwritten, and does not stop what comes after it', async () => {
    const s = await open(), id = await s.createPage('A')
    s.onWrote = () => { throw new Error('odd') }
    await put(s, id, 'text')
    expect(s.health().problems).toEqual(['odd'])
  })
  it('in taking a change back closes the notebook, so that nothing more is taken and then lost', async () => {
    const root = temp(), s = await open(root), id = await s.createPage('A')
    await put(s, id, 'before')
    const exec = s.db.sql.exec.bind(s.db.sql)
    s.db.sql.exec = (q: string) => { if (q === 'rollback') throw new Error('no'); exec(q) }
    await expect(s.change((db) => { db.run("update page set body = 'half'"); throw new Error('stop') })).rejects.toThrow('stop')
    await expect(put(s, id, 'after')).rejects.toThrow()
    s.abandon()
    expect((await open(root)).read(id).text).toBe('before')
  })
  it('two at once: the lock names the one that is running, and one left behind is taken over', () => {
    const root = temp(), file = path.join(root, 'lock')
    fs.writeFileSync(file, '999999')
    lock(root)
    expect(fs.readFileSync(file, 'utf8')).toBe(String(process.pid))
    expect(fs.readdirSync(root)).toEqual(['lock', 'lock.take'])
    fs.writeFileSync(file, String(process.ppid))
    expect(() => lock(root)).toThrow('already open')
    unlock(root)
    expect(fs.readFileSync(file, 'utf8')).toBe(String(process.ppid))
  })
  it('a lock that somebody quicker has just taken is never moved, not even for a moment', () => {
    const root = temp(), file = path.join(root, 'lock')
    fs.writeFileSync(file, String(process.ppid))
    // It still sees the one that was left behind.
    const read = vi.spyOn(fs, 'readFileSync').mockReturnValueOnce('999999'), gone = [vi.spyOn(fs, 'renameSync'), vi.spyOn(fs, 'rmSync')]
    try {
      expect(() => lock(root)).toThrow('already open')
      expect(gone.flatMap((g) => g.mock.calls.map((c) => c[0])).filter((x) => x === file)).toEqual([])
    } finally { read.mockRestore(); for (const g of gone) g.mockRestore() }
    expect(fs.readFileSync(file, 'utf8')).toBe(String(process.ppid))
  })
})
describe('chats', () => {
  it('are pages that nobody sees, listed once something was said, and an empty one is used again', async () => {
    const root = temp()
    let s = await open(root)
    const id = await s.newChat()
    expect(await s.newChat()).toBe(id)
    expect(s.chats()).toEqual([])
    const say = (page: string, at: string) => s.changeSide(page, (x) => ({ ...x, threads: [{ id: `t_${page}`, anchor: { after: 'end' }, session: null, pending: null, turns: [{ id: `u_${page}1`, by: 'me', text: 'where are my eigenvalues', at }, { id: `u_${page}2`, by: 'meno', text: 'On a page.', at }] }] }))
    await say(id, '2026-01-01T10:00:00.000Z')
    const other = await s.newChat()
    expect(other).not.toBe(id)
    await say(other, '2026-01-02T10:00:00.000Z')
    await s.nameChat(other, 'Second')
    await s.close()
    s = await open(root)
    expect(s.chats()).toEqual([{ id: other, name: 'Second', at: '2026-01-02T10:00:00.000Z' }, { id, name: 'where are my eigenvalues', at: '2026-01-01T10:00:00.000Z' }])
    expect(s.tree().map((n) => n.id)).not.toContain(id)
    expect(s.find('eigenvalues').map((h) => h.page).sort()).toEqual([id, other].sort())
  })
})

describe('finding', () => {
  it('titles first, words cut short or a letter off, no accents needed, and nothing from the trash', async () => {
    const s = await open(), a = await s.createPage('Eigenvalues'), b = await s.createPage('B'), c = await s.createPage('Café')
    await put(s, b, '# Head\n\nthe eigenvalues of a matrix\n\nsomething "quoted" AND (odd) *')
    expect(s.find('eigenvalues').map((h) => h.page)).toEqual([a, b])
    expect(s.find('eigen').map((h) => h.page).sort()).toEqual([a, b].sort())
    expect(s.find('eigenvalves').map((h) => h.page)).toEqual([a, b])
    expect(s.find('cafe').map((h) => h.page)).toEqual([c])
    expect(s.find('matrix')[0]).toMatchObject({ page: b, title: 'B', text: 'the eigenvalues of a matrix', at: 8 })
    for (const odd of ['"', 'AND', 'NEAR(', '*', '(odd)', 'a:b', '']) expect(() => s.find(odd)).not.toThrow()
    await put(s, b, '# Head\n\nmore\n\nthe eigenvalues of a matrix')
    expect(s.find('matrix')[0]!.at).toBe(14)
    expect(s.find('quoted')).toEqual([])
    await s.trash(b)
    expect(s.find('matrix')).toEqual([])
    await s.undo()
    expect(s.find('matrix')).toHaveLength(1)
    await s.rename(a, 'Vectors')
    expect(s.find('vectors').map((h) => h.page)).toEqual([a])
    expect(s.find('eigenvalues').map((h) => h.page)).toEqual([b])
  })
})
describe('who made a page', () => {
  it('is known, and a lesson is one for as long as it is on the page', async () => {
    const s = await open(), a = await s.createPage('A'), b = await s.createPage('B', null, { author: 'meno' })
    const is = (id: string) => { const p = s.all().find((x) => x.id === id)!; return [p.kind, p.author] }
    expect([is(a), is(b)]).toEqual([['note', 'me'], ['note', 'meno']])
    await s.submit(a, { kind: 'publish_lesson', version: 1, markdown: 'x', previous: null })
    expect(is(a)).toEqual(['lesson', 'meno'])
  })
})
