import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { Folder, linksIn } from '../../server/folder.ts'
import { notebook, parts } from './notebook.ts'

const b = notebook()
let out = '', vault = ''
const put = (at: string, text: string | Buffer, in_ = vault) => { const f = path.join(in_, at); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text) }
/** Every file with what is in it and when it was changed. */
const all = (dir: string): string[] => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((d) => d.isFile()).map((d) => { const f = path.join(d.parentPath, d.name); return `${f} ${fs.statSync(f).mtimeMs} ${fs.readFileSync(f, 'base64')}` }).sort()
const choose = (at = vault) => b.tutor.folder.choose(at)
const search = async (q: string) => (await b.tutor.folder.search(q)).found.map((f) => f.path)
beforeEach(async () => {
  out = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meno-files-')))
  vault = path.join(out, 'Vault')
  put('Trees.md', '---\ntags: [ml]\ntitle: Decision trees\n---\nA tree asks one question at each split.\nSee [[Forests#Bagging|the forest note]] and ![[split.png]] and [norms](Math/Vector%20norms.md).')
  put('ML/Forests.md', 'Many trees vote. [[Trees]]')
  put('Math/Vector norms.md', 'The length of a vector.')
  put('Café crème.md', 'Détails of the coffee talk')
  put('split.png', Buffer.from([137, 80, 0, 1]))
  put('.obsidian/workspace.md', 'secretsauce hidden')
  put('.trash/Old.md', 'secretsauce trashed')
  put('Outside/secret.md', 'secretsauce outside', out)
  fs.symlinkSync(path.join(out, 'Outside'), path.join(vault, 'linked'))
  fs.symlinkSync(path.join(out, 'Outside/secret.md'), path.join(vault, 'linked.md'))
})
afterEach(() => { fs.rmSync(out, { recursive: true, force: true }) })

describe('the folder of files', () => {
  test('is chosen, kept over a restart, and removed', async () => {
    expect(await b.tutor.folder.state()).toBeNull()
    expect(await choose()).toMatchObject({ name: 'Vault', trouble: null })
    await b.again()
    expect(await b.tutor.folder.state()).toMatchObject({ name: 'Vault' })
    await b.tutor.folder.remove()
    expect(await b.tutor.folder.state()).toBeNull()
    await expect(b.tutor.folder.search('tree')).rejects.toThrow('No folder is chosen')
  })
  test('is found by going through the folders, which names no file and nothing hidden', async () => {
    const f = new Folder(b.store, out)
    fs.mkdirSync(path.join(out, 'Library/Mobile Documents/iCloud~md~obsidian/Documents'), { recursive: true })
    expect(await f.inside('~')).toEqual({ path: '~', up: path.dirname(out), folders: [{ name: 'Obsidian in iCloud', path: '~/Library/Mobile Documents/iCloud~md~obsidian/Documents' }, { name: 'Outside', path: '~/Outside' }, { name: 'Vault', path: '~/Vault' }] })
    expect(await f.inside('~/Vault')).toEqual({ path: '~/Vault', up: '~', folders: [{ name: 'Math', path: '~/Vault/Math' }, { name: 'ML', path: '~/Vault/ML' }] })
    expect((await f.inside('/')).up).toBeNull()
    await expect(f.inside('~/Nope')).rejects.toThrow('no folder at that place')
    expect(await f.choose('~/Vault')).toEqual({ name: 'Vault', path: '~/Vault', trouble: null })
  })
  test('is not where Meno keeps its files, nor all there is', async () => {
    for (const at of ['/', os.homedir(), path.dirname(os.homedir()), b.root, path.dirname(b.root), path.join(b.root, 'export'), path.join(out, 'not there')]) await expect(choose(at), at).rejects.toThrow()
    expect(await b.tutor.folder.state()).toBeNull()
  })
  test('where Meno keeps its files is named as that', async () => {
    await expect(choose(b.root)).rejects.toThrow('where Meno keeps its own files')
    await expect(choose(path.dirname(b.root))).rejects.toThrow('far more than notes')
  })
  test('finds by words, by name, without accents and in the singular, and passes over what is hidden or a link', async () => {
    await choose()
    expect((await b.tutor.folder.list()).files.map((f) => f.path)).toEqual(['Café crème.md', 'ML/Forests.md', 'Math/Vector norms.md', 'Trees.md'])
    expect(await search('what do my notes say about trees?')).toEqual(['Trees.md', 'ML/Forests.md'])
    expect(await search('creme coffee')).toEqual(['Café crème.md'])
    expect(await search('vector norm')).toEqual(['Math/Vector norms.md', 'Trees.md'])
    expect(await search('secretsauce')).toEqual([])
    expect(await search('???')).toEqual([])
  })
  test('nothing outside of it is read, whatever it is called', async () => {
    await choose()
    for (const at of ['../Outside/secret.md', 'ML/../../Outside/secret.md', '/etc/passwd', path.join(out, 'Outside/secret.md'), 'linked.md', 'linked', 'linked/secret.md', 'linked/secret', 'secret', '.obsidian/workspace.md', 'workspace', '.trash/Old', 'Old', 'split.png', '', '.', '..']) await expect(b.tutor.folder.read(at), at).rejects.toThrow()
    expect((await b.tutor.folder.read(path.join(vault, 'Trees.md'))).path).toBe('Trees.md')
  })
  test('a folder in it that becomes a link while it is read is not followed', async () => {
    await choose()
    put('Swap/secret.md', 'mine')
    const f = b.tutor.folder, list = f.list.bind(f)
    f.list = async (...a) => { const got = await list(...a); fs.rmSync(path.join(vault, 'Swap'), { recursive: true }); fs.symlinkSync(path.join(out, 'Outside'), path.join(vault, 'Swap')); return got }
    await expect(f.read('Swap/secret.md')).rejects.toThrow('not there any more')
  })
  test('whatever a file is called, what a tool gives out can be read with it', async () => {
    await choose()
    const names = ['a|b.md', ' .md', '<b>tag</b> note.md', 'new\nline.md', 'x#y.md', ' blank .md']
    for (const n of names) put(n, `quokka ${JSON.stringify(n)}`)
    const { found, all: many } = await b.tutor.folder.search('quokka')
    expect(many).toBe(names.length)
    for (const f of found) for (const as of [f.path, f.path.replaceAll('<', '‹'), f.path.replaceAll('\n', ' ')]) expect((await b.tutor.folder.read(as)).text, as).toBe(`quokka ${JSON.stringify(f.path)}`)
  })
  test('how many there are is said when only some are given', async () => {
    await choose()
    for (let i = 0; i < 33; i++) put(`Meetings/${i}.md`, 'the budget')
    expect(await b.tutor.folder.search('budget')).toMatchObject({ all: 33, late: 0, left: 0, found: { length: 20 } })
    const id = await b.tutor.chatNow()
    let got: string[] = []
    b.script.talk = async (_, t = {}) => { got = [await t.search_folder!({ query: 'budget' }), await t.search_folder!({ query: 'trees' })]; return 'Many.' }
    await b.say('how many say budget?', id)
    expect(got[0]).toContain('it is 33.')
    expect(got[1]).not.toContain('how many')
  })
  test('a file that changed after a reply is marked, so that it is read again', async () => {
    await choose()
    const id = await b.tutor.chatNow(), packets: string[] = []
    b.script.talk = async (p, t = {}) => { packets.push(p); if (packets.length === 1) await t.read_file!({ file: 'Trees' }); return 'So it is.' }
    await b.say('when is it?', id)
    await b.say('sorry, when?', id)
    put('Trees.md', 'On 3 February.')
    await b.say('and when again?', id)
    fs.rmSync(path.join(vault, 'Trees.md'))
    await b.say('really?', id)
    expect(packets.map((p) => p.includes('HAS CHANGED SINCE'))).toEqual([false, false, true, true])
  })
  test('is read as it is now', async () => {
    await choose()
    put('Trees.md', 'Now about badgers.')
    expect(await search('badger')).toEqual(['Trees.md'])
    expect((await b.tutor.folder.read('trees')).text).toBe('Now about badgers.')
    fs.renameSync(path.join(vault, 'Trees.md'), path.join(vault, 'Badgers.md'))
    await expect(b.tutor.folder.read('Trees.md')).rejects.toThrow('There is no file')
  })
  test('moved or deleted, or a link put in its place, it says so', async () => {
    await choose()
    fs.renameSync(vault, `${vault}2`)
    expect(await b.tutor.folder.state()).toMatchObject({ name: 'Vault', trouble: 'gone' })
    await expect(b.tutor.folder.search('tree')).rejects.toThrow('cannot be found any more')
    fs.symlinkSync(path.join(out, 'Outside'), vault)
    expect(await b.tutor.folder.state()).toMatchObject({ trouble: 'gone' })
    await expect(b.tutor.folder.read('secret')).rejects.toThrow('cannot be found any more')
    fs.unlinkSync(vault)
    fs.renameSync(`${vault}2`, vault)
    expect(await b.tutor.folder.state()).toMatchObject({ trouble: null })
  })
  test('one that may not be read says so', async () => {
    await choose()
    fs.chmodSync(vault, 0)
    try { expect(await b.tutor.folder.state()).toMatchObject({ trouble: 'shut' }) } finally { fs.chmodSync(vault, 0o755) }
  })
  test('names that are there twice, files that are not text, too large, empty or in another encoding', async () => {
    await choose()
    put('A/Same.md', 'one'); put('B/Same.md', 'two'); put('Binary.md', Buffer.from([1, 0, 2])); put('Huge.md', 'x '.repeat(3_000_000)); put('Empty.md', ''); put('Wide.txt', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('zebra', 'utf16le')])); put('日本.md', '東京で会う')
    await expect(b.tutor.folder.read('Same')).rejects.toThrow('A/Same.md; B/Same.md')
    expect((await b.tutor.folder.read('B/Same')).text).toBe('two')
    await expect(b.tutor.folder.read('Binary')).rejects.toThrow('does not hold text')
    await expect(b.tutor.folder.read('Huge')).rejects.toThrow('too large')
    expect((await b.tutor.folder.read('Empty')).text).toBe('')
    expect(await search('zebra')).toEqual(['Wide.txt'])
    expect(await search('東京')).toEqual(['日本.md'])
    expect((await b.tutor.folder.search('zebra')).left).toBe(2)
  })
  test('a large one is gone through in good time', async () => {
    for (let d = 0; d < 40; d++) { fs.mkdirSync(path.join(vault, `d${d}`)); for (let i = 0; i < 125; i++) fs.writeFileSync(path.join(vault, `d${d}/n${i}.md`), `Note ${i} of ${d}. ${'Some words that fill it up. '.repeat(40)}${d === 7 && i === 7 ? 'platypus' : ''}`) }
    await choose()
    const at = performance.now()
    expect(await search('platypus')).toEqual(['d7/n7.md'])
    expect(performance.now() - at).toBeLessThan(10_000)
  })
  test('links lead to files as they do in Obsidian, and the rest is named', () => {
    const files = ['Trees.md', 'ML/Forests.md', 'ML/Trees.md', 'Math/Vector norms.md', 'C#.md'].map((p) => ({ path: p, name: p, key: p.toLowerCase() }))
    expect(linksIn('[[Forests#Bagging|x]] [[trees]] [[C#]] [n](../Math/Vector%20norms.md) ![[a.png|300]] ![](img/b.pdf) [w](https://x.org/a.md) [[Not there]]', 'ML/Forests.md', files)).toEqual({ to: [{ says: 'trees', path: 'Trees.md' }, { says: 'C#', path: 'C#.md' }, { says: '../Math/Vector norms.md', path: 'Math/Vector norms.md' }], other: ['a.png', 'img/b.pdf'] })
  })
})

describe('chat with the folder', () => {
  const calls = () => b.store.db.all<{ tool: string; got: string }>('select tool, got from tool_call order by rowid')
  test('reads, says what it read, and leaves every file as it was', async () => {
    await choose()
    const was = all(out), id = await b.tutor.chatNow()
    let got: string[] = []
    b.script.talk = async (_, t = {}) => { got = [await t.search_folder!({ query: 'trees' }), await t.list_folder!({}), await t.read_file!({ file: 'Trees' }), await t.read_file!({ file: 'Nowhere' }), await t.bring_in!({ files: ['ML/Forests.md'] })]; return 'As “Trees” says, one question at each split.' }
    expect(parts(await b.say('what did I write about trees?', id))).toEqual(['As “Trees” says, one question at each split.'])
    expect(got[0]).toContain('<file>Trees.md</file>')
    expect(got[1]).toContain('4 files.')
    expect(got[2]).toContain('A tree asks one question')
    expect(got[2]).toContain('<link>Forests#Bagging</link> is <file>ML/Forests.md</file>')
    expect(got[2]).toContain('not to be seen by you: <link>split.png</link>')
    const turn = b.tutor.talk(id).threads[0]!.turns.at(-1)!
    expect(turn.steps?.map((s) => s.text)).toEqual(['Searched Vault for trees', 'Looked at what is in Vault', 'Read Trees in Vault', 'Could not read Nowhere in Vault', 'Brought Forests into Meno'])
    expect(turn.bits).toEqual([{ kind: 'page', page: b.named('Forests')!, title: 'Forests', made: true, begins: 'Many trees vote. [[Trees]]' }, { kind: 'files', on: true, files: [{ path: 'Trees.md', name: 'Trees', in: '' }] }])
    expect(b.text(b.named('Forests')!)).toBe('Many trees vote. [[Trees]]')
    // Nothing of theirs is written down but what was said and what was brought in.
    expect(calls().map((c) => c.got).join()).not.toContain('one question')
    expect(all(out)).toEqual(was)
    let packet = ''
    b.script.talk = (t) => { packet = t; return 'Yes.' }
    await b.say('and is that one long?', id)
    expect(packet).toContain('(read for it in their files: <file>Trees.md</file>)')
    expect(packet).toContain('THEIR FOLDER OF FILES, which the file tools read: <name>Vault</name>')
    await b.tutor.folder.remove()
    expect(b.tutor.talk(id).threads[0]!.turns.find((u) => u.bits)!.bits).toMatchObject([{ kind: 'page' }, { kind: 'files', on: false }])
  })
  test('without one it says where to choose it', async () => {
    const id = await b.tutor.chatNow()
    let packet = '', got = ''
    b.script.talk = async (t, tools = {}) => { packet = t; got = await tools.search_folder!({ query: 'x' }); return 'None.' }
    await b.say('what is in my obsidian?', id)
    expect(packet).toContain('none is chosen')
    expect(got).toContain('No folder is chosen')
  })
  test('what is left out of a copy is said, and one that was there already is not said to be brought', async () => {
    await choose()
    const id = await b.tutor.chatNow()
    let got: string[] = []
    b.script.talk = async (_, t = {}) => { got = [await t.bring_in!({ files: ['Trees.md'] }), await t.bring_in!({ files: ['Trees.md'] }), await t.bring_in!({ files: ['ML/Forests.md'] })]; return 'Done.' }
    await b.say('bring trees in, twice', id)
    expect(got[0]).toContain('The block at the top, such as tags, was left out.')
    expect(got[1]).toContain('In Meno already')
    expect(got[2]).toBe('Brought in Forests.')
    expect(b.tutor.talk(id).threads[0]!.turns.at(-1)!.steps?.map((s) => s.text)).toEqual(['Brought Trees into Meno', 'Found Decision trees in Meno already', 'Brought Forests into Meno'])
  })
  test('a copy comes in once, under a free name, in a subject, and can be taken back', async () => {
    await choose()
    const { page, action } = await b.tutor.bringFile('Trees.md')
    expect(b.store.read(page)).toMatchObject({ title: 'Decision trees', text: expect.stringMatching(/^A tree asks/) as string })
    expect(await b.tutor.bringFile('Trees.md')).toEqual({ page, action: '' })
    put('Trees.md', '---\ntitle: Decision trees\n---\nOther words')
    expect(b.store.read((await b.tutor.bringFile('Trees.md')).page).title).toBe('Decision trees 2')
    await b.store.undo(action)
    expect(b.store.has(page)).toBe(false)
    const id = await b.tutor.chatNow()
    let got: string[] = []
    b.script.talk = async (_, t = {}) => { await t.make_subject!({ name: 'ML' }); got = [await t.bring_in!({ files: ['Nope.md', 'ML/Forests.md'] }), await t.bring_in!({ files: ['ML/Forests.md'], subject: 'Nope' }), await t.bring_in!({ files: ['ML/Forests.md', 'Forests'], subject: 'ML' })]; return 'Done.' }
    await b.say('can you bring forests in?', id)
    expect(got).toEqual([expect.stringContaining('There is no file'), expect.stringContaining('There is no subject'), 'Brought in Forests and put it in ML.'])
    expect(b.store.all().filter((p) => p.title === 'Forests')).toHaveLength(1)
    await expect(b.tutor.bringFile('../Outside/secret.md')).rejects.toThrow('cannot be read in your folder any more')
  })
})
