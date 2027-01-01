/** What is asked at a whiteboard can be answered from their files. They are only read, and only from where that is allowed. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { ModelError } from '../../server/learn/gateway.ts'
import { firstLesson } from '../../server/learn/samples.ts'
import type { BoxEvent } from '../../shared/api.ts'
import type { Scene } from '../../shared/board/ask.ts'
import { notebook, parts } from './notebook.ts'

const b = notebook()
const B = 'b_filestest1'
const scene = (board = B): Scene => ({ board, items: [], omitted: 0, view: { x: 0, y: 0, w: 1000, h: 600 }, pointed: [], meant: false, pointer: null, ring: null, recent: [], free: [], image: null })
const DRAWN = '{"op":"box","id":"a","x":0,"y":0,"w":140,"h":60,"text":"Heron"}\n{"op":"say","text":"From Projects.md."}'
let out = '', page = ''
const add = async (name: string, text: string, instead: string | null = null) => { const at = b.tutor.theirs.coming(); fs.writeFileSync(at, text); const f = await b.tutor.theirs.take(at, name, instead); await b.tutor.idle(); return f }
const ask = async (words: string, on = page, at: Scene | null = scene()): Promise<BoxEvent[]> => { const e: BoxEvent[] = []; await b.tutor.box(on, words, (x) => e.push(x), at); await b.tutor.idle(); b.clock += 60_000; return e }
const steps = (e: BoxEvent[]) => { const s = e.findLast((x) => x.type === 'steps'); return s?.type === 'steps' ? s.steps.map((x) => `${x.text}, ${x.state}`) : [] }
const turns = (on = page) => b.tutor.talk(on).threads.flatMap((t) => t.turns)
const told = () => b.calls.findLast((c) => c.role === 'board')!.text

beforeEach(async () => {
  out = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meno-boardfiles-')))
  fs.mkdirSync(path.join(out, 'Vault')); fs.writeFileSync(path.join(out, 'Vault', 'Queues.md'), 'Kafka takes the burst.')
  page = await b.store.createPage('Sketch', null, { board: B })
  b.script.sorter = () => JSON.stringify({ as: 'draw', about: null, confidence: 0.9 })
})
afterEach(() => { fs.rmSync(out, { recursive: true, force: true }) })

describe('a whiteboard', () => {
  test('looks through both, is seen to, and what it read is known the next time', async () => {
    const f = await add('Projects.md', 'I built Heron.')
    await b.tutor.folder.choose(path.join(out, 'Vault'))
    let got: string[] = [], has: string[] = []
    b.script.board = async (_, t = {}) => { has = Object.keys(t); got = [await t.list_folder!({}), await t.read_file!({ file: 'Files about them/Projects.md' }), await t.search_folder!({ query: 'burst' }), await t.read_file!({ file: 'Queues.md' })]; return DRAWN }
    const e = await ask('draw the system from my garden project')
    expect(has.filter((x) => x !== 'say').sort()).toEqual(['list_folder', 'read_file', 'search_folder'])
    expect(told()).toContain('FILES ABOUT THEM, which the file tools read as well: 1.')
    expect(told()).toContain('<name>Vault</name>')
    // Nothing of a file goes along before it is looked for.
    expect(told()).not.toMatch(/Heron|Kafka|Projects/)
    expect(got[0]).toContain('Projects.md'); expect(got[0]).toContain('Queues.md'); expect(got[1]).toContain('I built Heron.'); expect(got[2]).toContain('Kafka'); expect(got[3]).toContain('Kafka takes the burst.')
    expect(e.filter((x) => x.type === 'draw')).toHaveLength(1)
    expect(parts(e)).toEqual(['From Projects.md.'])
    const did = ['Looked through your files, done', 'Read Projects.md, done', 'Searched your files for burst, done', 'Read Queues in Vault, done']
    expect(steps(e)).toEqual(did)
    expect(turns().at(-1)!.steps!.map((s) => `${s.text}, ${s.state}`)).toEqual(did)
    expect(b.store.db.all<{ got: string }>("select got from tool_call where tool = 'read_file'").map((x) => x.got)).toEqual(['(from their folder)', '(from their folder)'])
    b.script.board = () => DRAWN
    await add('Projects.md', 'I built Larch.', f.id)
    expect(steps(await ask('and the queue'))).toEqual([])
    expect(told()).toMatch(/READ FOR WHAT WAS SAID BEFORE: <file>Files about them\/Projects\.md<\/file>, which has changed since; <file>Queues\.md<\/file>$/m)
  })
  test('is told when there are none, and what is not there is said to be missing', async () => {
    let got = ''
    b.script.board = async (_, t = {}) => { got = await t.read_file!({ file: 'Projects' }); return '{"op":"say","text":"There is no such file."}' }
    const e = await ask('draw my garden project')
    expect(told()).toContain('FILES ABOUT THEM: none')
    expect(got).toMatch(/No folder is chosen/)
    expect(steps(e)).toEqual([expect.stringMatching(/^Could not read .*, failed$/)])
    expect(parts(e)).toEqual(['There is no such file.'])
  })
  test('stopped or broken off in the middle of it, nothing more is read', async () => {
    await add('Projects.md', 'I built Heron.')
    let late = ''
    b.script.board = async (_, t = {}) => { await t.list_folder!({}); b.tutor.cancel([...b.tutor.files.entries.keys()].at(-1)!); late = await t.read_file!({ file: 'Projects.md' }); return DRAWN }
    const e = await ask('draw it').catch(() => [])
    expect(late).toBe('They stopped this. Do nothing more.')
    expect(e.some((x) => x.type === 'draw')).toBe(false)
    expect(parts(e)).toEqual(['Stopped.'])
    b.script.board = async (_, t = {}) => { await t.list_folder!({}); return new ModelError('failed') }
    await ask('draw it').catch(() => [])
    b.script.board = async (_, t = {}) => { late = await t.read_file!({ file: 'Projects.md' }); return DRAWN }
    await ask('draw it')
    expect(late).toContain('I built Heron.')
  })
  test('a long drawing that Chat puts in its reply is there', async () => {
    const steps = Array.from({ length: 9 }, (_, i) => ({ id: `n${i}`, text: `step ${i}` })), long = JSON.stringify({ op: 'graph', dir: 'down', nodes: steps, edges: steps.slice(1).map((n, i) => ({ from: `n${i}`, to: n.id })) })
    b.script.talk = async () => `This is Heron.\n\n\`\`\`diagram\n${long}\n\`\`\``
    const e = await ask('draw my garden project', await b.tutor.chatNow(true), null)
    expect(parts(e).join('\n')).toContain('step 8')
  })
  test('a drawing on a page reads them too, and so does one that is asked for in Chat', async () => {
    await add('Projects.md', 'I built Heron.')
    b.script.board = async (_, t = {}) => { await t.read_file!({ file: 'Projects.md' }); return DRAWN }
    const on = await b.page('Bread', 'Flour')
    expect(steps(await ask('draw it', on))).toEqual(['Read Projects.md, done'])
    const chat = await b.tutor.chatNow(true)
    b.script.talk = async (_, t = {}) => { await t.draw!({ what: 'my garden project' }); return '' }
    const e = await ask('draw my garden project', chat, null)
    expect(e.some((x) => x.type === 'drawing')).toBe(true)
    expect(steps(e)).toEqual(['Read Projects.md, done'])
    expect(turns(chat).at(-1)!.bits).toMatchObject([{ kind: 'page' }, { kind: 'files', files: [{ name: 'Projects.md' }] }])
  })
})

test('a drawing on a lesson and one asked for from the box of a page do not', async () => {
  await add('Projects.md', 'I built Heron.')
  await firstLesson(b.store, b.tutor.files, () => b.clock)
  let got = ''
  b.script.board = async (_, t = {}) => { got = await t.read_file!({ file: 'Projects.md' }); return DRAWN }
  await ask('draw it', b.named('Scaling')!)
  expect(got).toContain('cannot be read from here')
  expect(told()).toContain('THEIR FILES cannot be read from here')
  got = ''
  b.script.router = () => JSON.stringify({ intent: 'command', do: 'draw', confidence: 0.99 })
  await ask('draw my garden project here', await b.page('Bread', 'Flour'), null)
  expect(got).toContain('cannot be read from here')
})
