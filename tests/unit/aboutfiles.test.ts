/** Files about them: kept, read, put on the page about them, replaced, thrown away, and read by Chat. */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { describe, expect, test } from 'vitest'
import { snapshot, snapshots } from '../../server/backup.ts'
import { ModelError } from '../../server/learn/gateway.ts'
import { pdf } from '../pdfs.ts'
import { notebook, parts } from './notebook.ts'

const b = notebook()
const add = async (name: string, what: string | Buffer, instead: string | null = null) => { const at = b.tutor.theirs.coming(); fs.writeFileSync(at, what); const f = await b.tutor.theirs.take(at, name, instead); await b.tutor.idle(); return f }
const you = () => b.tutor.you.rows().filter((r) => r.group === 'you').map((r) => r.text)
const said = () => b.tutor.theirs.list().said
const disk = () => fs.readdirSync(path.join(b.root, 'files'), { recursive: true }).map(String).sort()
const WRITEUP = [['Experience', '* Gardener at Finch since 2023', '* Works in Python'], ['Skills', 'SQL and Spark']]
const chat = async () => (b.home = await b.tutor.chatNow(true))

describe('adding one', () => {
  test('its lines go on the page about them by themselves, each with the file it came from', async () => {
    const f = await add('Projects.pdf', pdf(WRITEUP))
    expect(f).toMatchObject({ name: 'Projects.pdf', kind: 'pdf', pages: 2, words: true })
    expect(you()).toEqual(['Gardener at Finch since 2023', 'Works in Python'])
    expect(b.tutor.you.rows()[0]!.file).toEqual({ id: f.id, name: 'Projects.pdf' })
    expect(said()).toBe('Added 2 lines to About you from Projects.pdf.')
    expect(disk()).toEqual(['Projects.pdf'])
    expect(b.tutor.theirs.text(f.id).text.map((p) => p.n)).toEqual([1, 2])
    // What it is called is not told to the one who judges it.
    expect(b.calls.filter((c) => c.role === 'file').map((c) => c.text.includes('Projects.pdf'))).toEqual([false])
    await b.store.undo()
    expect(you()).toEqual([])
  })
  test('one that says nothing about them adds nothing and says nothing', async () => {
    await add('Paper.md', '# Attention\n\nA network without recurrence.')
    expect(you()).toEqual([])
    expect(said()).toBeNull()
  })
  test('Word is read, and what cannot be read is refused and leaves nothing behind', async () => {
    const txt = path.join(b.root, 'w.txt'), docx = path.join(b.root, 'w.docx')
    fs.writeFileSync(txt, 'Payments\n* Built the payouts queue')
    execFileSync('/usr/bin/textutil', ['-convert', 'docx', '-output', docx, txt])
    const f = await add('Payments.docx', fs.readFileSync(docx))
    expect(f).toMatchObject({ kind: 'word', pages: 0 })
    expect(you()).toEqual(['Built the payouts queue'])
    await expect(add('x.pdf', '%PDF-1.4 rubbish')).rejects.toThrow('could not be read')
    await expect(add('x.pages', 'zip')).rejects.toThrow('Meno can read')
    await expect(add('x.txt', Buffer.from([1, 0, 2, 0, 0]))).rejects.toThrow('not a text file')
    expect(disk()).toEqual(['Payments.docx'])
  })
  test('what the file does not say, what is there already and what they had forgotten is left out', async () => {
    await add('a.md', '* Works in Python')
    b.script.file = () => JSON.stringify({ add: ['Works in Python', 'Plays the cello in Berlin', 'Knows about payouts'], change: [] })
    await add('b.md', 'Knows about payouts and works in Python')
    expect(you()).toEqual(['Works in Python', 'Knows about payouts'])
    await b.tutor.you.remove(b.tutor.you.rows()[1]!.id)
    await add('c.md', 'Again: knows about payouts')
    expect(b.calls.findLast((c) => c.role === 'file')!.text).toContain('REMOVED:\n- <line>Knows about payouts</line>')
    expect(you()).toEqual(['Works in Python'])
  })
  test('the same file twice is one, and another with the same name gets a number', async () => {
    const f = await add('Projects.md', '* Works in Python')
    expect((await add('Projects.md', '* Works in Python')).id).toBe(f.id)
    expect(said()).toBe('Projects.md is there already.')
    expect((await add('projects.md', 'other')).name).toBe('projects 2.md')
    expect((await add('../../.x/evil.md', 'more')).name).not.toContain('/')
    expect(disk().every((x) => !x.startsWith('.'))).toBe(true)
  })
  test('one that would be turned away every time is asked once', async () => {
    b.tutor.theirs.waits = [1]
    b.script.file = () => new ModelError('failed', 'invalid_request', null, true)
    await add('Projects.md', '* Works in Python')
    await new Promise((r) => setTimeout(r, 30))
    await b.tutor.idle()
    expect(b.count('file')).toBe(1)
    expect(said()).toBe('Claude could not read Projects.md, so About you stays as it was.')
  })
  test('while Claude cannot be reached it is kept, and read later', async () => {
    b.script.file = () => new ModelError('offline')
    await add('Projects.md', '* Works in Python')
    expect(you()).toEqual([])
    expect(said()).toBe('Claude cannot be reached. Projects.md is read for About you later.')
    b.script = {}
    await b.again()
    await b.tutor.idle()
    expect(you()).toEqual(['Works in Python'])
  })
})

describe('replacing and throwing away', () => {
  test('a newer one changes only the lines of that file, and the old one is kept', async () => {
    const f = await add('Projects.md', '* Gardener at Finch\n* Works in Python\n* Studied maths')
    await b.tutor.you.change(b.tutor.you.rows()[1]!.id, { text: 'Works in Python and Java' })
    await add('Projects.md', '* Gardener at Finch since 2023\n* Studied maths\n* Built payouts', f.id)
    expect(you().sort()).toEqual(['Built payouts', 'Gardener at Finch since 2023', 'Studied maths', 'Works in Python and Java'])
    expect(said()).toBe('Changed 1 line and added 1 line in About you from the new Projects.md.')
    expect(disk().filter((x) => x !== 'earlier')).toEqual(['Projects.md', 'earlier/Projects (2026-06-01).md'])
    expect(b.tutor.theirs.list().files).toMatchObject([{ id: f.id, replaced: true }])
  })
  test('a line they changed by hand does not come back in its old words with a newer one', async () => {
    const f = await add('Projects.md', '* Built the payouts queue at Finch\n* Works in Python')
    await b.tutor.you.change(b.tutor.you.rows()[0]!.id, { text: 'Built the payouts queue at Finch, alone' })
    await add('Projects.md', '* Built the payouts queue at Finch\n* Works in Python\n* Studied maths', f.id)
    expect(you().sort()).toEqual(['Built the payouts queue at Finch, alone', 'Studied maths', 'Works in Python'])
  })
  test('the trash gives it back, and forever takes it out of everything but the lines', async () => {
    const f = await add('Projects.md', '* Works in Python\n\nzanzibar'), action = await b.tutor.theirs.trash(f.id)
    expect([b.tutor.theirs.list().files, b.tutor.theirs.find('zanzibar'), b.tutor.you.rows()[0]!.file]).toEqual([[], [], undefined])
    expect(b.tutor.theirs.trashed()).toMatchObject([{ title: 'Projects.md', file: true }])
    await b.store.undo(action)
    expect(b.tutor.theirs.find('zanzibar')).toMatchObject([{ title: 'Projects.md', file: { id: f.id, page: 1 } }])
    await expect(b.tutor.theirs.forever(f.id)).rejects.toThrow('trash')
    await add('Projects.md', '* Works in Python\n\nnewer', f.id)
    snapshot(b.store.db, b.root)
    await b.tutor.theirs.trash(f.id)
    const has = (x: Buffer) => x.includes('zanzibar')
    expect(has(gunzipSync(fs.readFileSync(path.join(b.root, 'snapshots', snapshots(b.root)[0]!))))).toBe(true)
    await b.tutor.theirs.forever(f.id)
    expect(disk()).toEqual(['earlier'])
    for (const s of snapshots(b.root)) expect(has(gunzipSync(fs.readFileSync(path.join(b.root, 'snapshots', s))))).toBe(false)
    await b.store.close()
    for (const x of fs.readdirSync(b.root).filter((n) => n.startsWith('meno.db'))) expect(has(fs.readFileSync(path.join(b.root, x)))).toBe(false)
    await b.open()
    expect(you()).toEqual(['Works in Python'])
    expect(b.tutor.theirs.trashed()).toEqual([])
  })
  test('Undo passes over a file that was deleted forever', async () => {
    const p = await b.page('Trees'), f = await add('Notes.md', 'some words')
    await b.store.trash(p)
    await b.tutor.theirs.trash(f.id)
    await b.tutor.theirs.forever(f.id)
    expect(await b.store.undo()).toMatchObject({ failed: [] })
    expect(b.store.has(p)).toBe(true)
  })
  test('an original that is gone does not stand in the way of a newer one, and one half replaced is put back', async () => {
    const f = await add('Projects.md', 'first words'), at = (x: string) => path.join(b.root, 'files', x)
    fs.rmSync(at('Projects.md'))
    await add('Projects.md', 'second words', f.id)
    expect(b.tutor.theirs.text(f.id).text[0]!.text).toBe('second words')
    // It stopped after the files were moved, before that was written down.
    fs.mkdirSync(at('earlier'), { recursive: true })
    fs.renameSync(at('Projects.md'), at('earlier/Projects (x).md'))
    fs.writeFileSync(at('Projects.md'), 'third words')
    await b.again()
    expect(fs.readFileSync(at('Projects.md'), 'utf8')).toBe('second words')
    expect(fs.readFileSync(at('Projects 2.md'), 'utf8')).toBe('third words')
  })
  test('thrown away while Claude reads it, it is read when it comes back, and under a free name', async () => {
    let go = () => {}
    const wait = new Promise<void>((r) => { go = r })
    b.script.file = async () => { await wait; return JSON.stringify({ add: ['Works in Python'], change: [] }) }
    const at = b.tutor.theirs.coming()
    fs.writeFileSync(at, 'Works in Python')
    const f = await b.tutor.theirs.take(at, 'Projects.md'), action = await b.tutor.theirs.trash(f.id)
    go()
    await b.tutor.idle()
    expect(you()).toEqual([])
    await add('Projects.md', 'other words entirely')
    await b.store.undo(action)
    await b.tutor.idle()
    expect(you()).toEqual(['Works in Python'])
    expect(b.tutor.theirs.list().files.map((x) => x.name).sort()).toEqual(['Projects 2.md', 'Projects.md'])
    await expect(add('Empty.md', ' ')).rejects.toThrow('no words')
  })
  test('a scan is read only when they ask for it', async () => {
    const f = await add('Scan.pdf', pdf(['picture', 'picture']))
    expect(f.words).toBe(false)
    expect(b.count('file')).toBe(0)
    b.tutor.theirs.scan(f.id)
    await b.tutor.idle()
    expect(b.count('scan')).toBe(2)
    expect(you()).toEqual(['Scanned page 1 says Larch', 'Scanned page 2 says Larch'])
    expect(b.tutor.theirs.find('larch').length).toBe(2)
  })
})

describe('Chat', () => {
  test('it is told only how many there are, looks through them, and the one it read stands under the reply', async () => {
    const f = await add('Projects.pdf', pdf(WRITEUP))
    await chat()
    let got: string[] = []
    b.script.talk = async (t, tools) => { got = [t, await tools!.list_folder!({}), await tools!.search_folder!({ query: 'spark' }), await tools!.read_file!({ file: 'Files about them/Projects.pdf' }), await tools!.read_file!({ file: 'Seed list.pdf' })]; return 'Your work at Finch.' }
    const reply = await b.say('what may they ask me?')
    expect(parts(reply)).toEqual(['Your work at Finch.'])
    expect(got[0]).toContain('FILES ABOUT THEM, which the file tools read as well: 1.')
    expect(got[0]).not.toContain('Projects')
    expect(got[1]).toContain('Files about them/Projects.pdf</file>, PDF, 2 pages')
    expect(got[2]).toContain('page 2')
    expect(got[3]).toMatch(/\[page 1\]\nExperience[\s\S]*\[page 2\]\nSkills/)
    expect(got[4]).toContain('There is no file with that name')
    const bits = () => b.tutor.talk(b.home).threads.flatMap((t) => t.turns.flatMap((u) => u.bits ?? []))
    expect(bits()).toEqual([{ kind: 'files', on: true, files: [{ path: 'Projects.pdf', name: 'Projects.pdf', in: '', about: f.id }] }])
    // What it read is not written down with what it did.
    expect(b.store.db.all<{ got: string }>("select got from tool_call where tool = 'read_file'")[0]!.got).toBe('(from their folder)')
    await add('Projects.pdf', pdf([['* Gardener at Larch']]), f.id)
    b.script.talk = (t) => { got = [t]; return 'Yes.' }
    await b.say('and now?')
    expect(got[0]).toContain('Files about them/Projects.pdf</file>, which HAS CHANGED SINCE')
    await b.tutor.theirs.trash(f.id)
    expect(bits()).toEqual([])
  })
  test('with none it is told that there is none, and a long one is read on', async () => {
    await chat()
    let got: string[] = []
    b.script.talk = (t) => { got = [t]; return 'No.' }
    await b.say('what may they ask me?')
    expect(got[0]).toContain('FILES ABOUT THEM: none')
    await add('Long.txt', `${'word '.repeat(7000)}the end`)
    b.script.talk = async (_t, tools) => { got = [await tools!.read_file!({ file: 'Long' }), await tools!.read_file!({ file: 'Long.txt', from: 30_000 })]; return 'Read.' }
    await b.say('read it')
    expect(got[0]).toContain('read on with from 30000')
    expect(got[1]).toContain('the end')
  })
})
