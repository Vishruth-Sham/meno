/** Lines that come out of chats: what is kept, what is not, how they go again, and that they are used only once that is turned on. */
import { describe, expect, test } from 'vitest'
import type { Embedder } from '../../server/know/embed.ts'
import { ModelError } from '../../server/learn/gateway.ts'
import { CHAT_TOOLS, MEMORY_TOOLS } from '../../server/scope.ts'
import { notebook, parts } from './notebook.ts'

const b = notebook()
type Note = { topic?: number | null; name?: string; kind?: string; line: string; from: { message: number; quote: string }[]; same?: number | null; replaces?: number[] }
const jots = (...notes: Note[]) => { b.script.jotter = () => JSON.stringify({ notes: notes.map((n) => ({ topic: null, kind: 'stuck', name: 'Bagging', ...n })) }) }
const last = (role: string) => b.calls.filter((c) => c.role === role).at(-1)?.text ?? ''
const lines = () => b.tutor.recall.view().topics.flatMap((t) => t.lines.map((l) => `${t.name}: ${l.line}${l.until ? ' (was)' : ''}`))
/** A new chat with this in it, read once they go on to the next. */
const chat = async (...said: string[]): Promise<string> => { const id = await b.tutor.chatNow(true); for (const s of said) await b.say(s, id); await b.tutor.chatNow(true); await b.tutor.idle(); return id }
const OOB = 'I took out of bag error for the training error'
const OOB_LINE = { line: 'They took out-of-bag error for training error', from: [{ message: 1, quote: 'took out of bag error for the training error' }] }
const planted = async () => { jots(OOB_LINE); return chat(OOB) }

/** Words that mean the same are the same number here. */
const SAME = [['bagging', 'bootstrap', 'bag', 'resampled'], ['bread', 'sourdough', 'baking'], ['gradient', 'backprop', 'slope']]
const meaning = (): Embedder & { asked: string[] } => {
  const asked: string[] = []
  return { asked, model: 'pretend', has: () => true, get: async () => {}, close: async () => {}, embed: async (texts) => texts.map((t) => { asked.push(t); const v = new Float32Array(256); for (const [i, ws] of SAME.entries()) if (ws.some((w) => t.toLowerCase().includes(w))) v[i] = 1; const n = Math.hypot(...v); if (!n) v[200 + (asked.length % 50)] = 1; return v.map((x) => x / (n || 1)) }) }
}
const using = async () => { b.model = meaning(); await b.again(); await b.tutor.recall.use(true); await new Promise((r) => setTimeout(r, 20)); await b.tutor.idle() }

describe('keeping', () => {
  test('a chat is read once they go on to another, and not again', async () => {
    await planted()
    expect(lines()).toEqual(['Bagging: They took out-of-bag error for training error'])
    await b.tutor.chatNow(true); await b.tutor.idle()
    expect(b.count('jotter')).toBe(1)
  })
  test('it is read when it has been quiet for a while, also when Meno was closed meanwhile', async () => {
    jots(OOB_LINE)
    const id = await b.tutor.chatNow(true)
    b.tutor.jots.quiet = 30
    await b.say(OOB, id)
    await expect.poll(async () => { await b.tutor.idle(); return b.count('jotter') }).toBe(1)
    await b.say('and one more thing', id)
    b.clock += 3600_000
    await b.again()
    await expect.poll(async () => { await b.tutor.idle(); return b.count('jotter') }).toBe(2)
    // Only what is new, and with what was kept before.
    expect(last('jotter')).not.toContain('<person>I took out of bag')
    expect(last('jotter')).toContain('They took out-of-bag error for training error')
  })
  test('only what rests on words that stand there is kept, and what is told of them only on their own words', async () => {
    b.script.talk = () => 'It is made from the trees that never saw the row.'
    jots(
      { line: 'They know it well', from: [{ message: 1, quote: 'I know it all' }] },
      { line: 'They were stuck on rows', from: [{ message: 2, quote: 'trees that never saw the row' }] },
      { line: 'Covered how it is made', kind: 'covered', from: [{ message: 2, quote: 'trees that never saw the row' }] },
      { line: 'No source at all', from: [] },
      { line: Array(50).fill('word').join(' '), from: [{ message: 1, quote: 'out of bag error' }] },
    )
    await chat(OOB)
    expect(lines()).toEqual(['Bagging: Covered how it is made'])
  })
  test('at most six from one reading, and nothing twice', async () => {
    const q = [{ message: 1, quote: 'out of bag error' }]
    jots(...['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'theta', 'kappa'].map((w) => ({ line: `Mixed up ${w} things`, from: q })))
    await chat(OOB)
    expect(lines()).toHaveLength(6)
    await chat(OOB)
    expect(lines().filter((l) => l.includes('alpha'))).toHaveLength(1)
  })
  test('a line gives way to a newer one, and stays to be read as what was', async () => {
    await planted()
    b.script.jotter = () => JSON.stringify({ notes: [{ topic: 1, kind: 'clicked', line: 'Got it once each tree was asked about rows it never saw', from: [{ message: 1, quote: 'now I see' }], replaces: [1] }] })
    await chat('now I see, bagging has rows each tree never saw')
    expect(lines()).toEqual(['Bagging: Got it once each tree was asked about rows it never saw', 'Bagging: They took out-of-bag error for training error (was)'])
    // Forgetting the newer one does not bring the older one back.
    await b.tutor.jots.forget(b.tutor.jots.all()[0]!.id)
    expect(lines()).toEqual(['Bagging: They took out-of-bag error for training error (was)'])
  })
  test('what is said while it cannot be read is read later, and no reply waits or fails for it', async () => {
    b.tutor.jots.waits = [5]
    let n = 0
    b.script.jotter = () => { if (!n++) throw new ModelError('failed'); return JSON.stringify({ notes: [{ name: 'Bagging', kind: 'stuck', ...OOB_LINE }] }) }
    await chat(OOB)
    await expect.poll(async () => { await b.tutor.idle(); return lines().length }).toBe(1)
  })
  test('a slow reading holds up no reply', async () => {
    let free = () => {}
    b.script.jotter = async () => { await new Promise<void>((r) => { free = r }); return '{"notes":[]}' }
    const id = await b.tutor.chatNow(true)
    await b.say(OOB, id)
    const next = await b.tutor.chatNow(true), out: string[] = []
    await b.tutor.box(next, 'hello there', (e) => { if (e.type === 'reply') out.push(...e.parts) })
    expect(out.length).toBeGreaterThan(0)
    expect(b.count('jotter')).toBe(1)
    free()
  })
})

describe('subjects', () => {
  test('each new topic is put with one, once, and with those there are', async () => {
    b.script.gather = () => JSON.stringify({ topics: [{ n: 1, subject: 'Machine learning' }] })
    await planted()
    expect(b.tutor.recall.view().topics).toMatchObject([{ name: 'Bagging', subject: 'Machine learning' }])
    b.script.gather = () => JSON.stringify({ topics: [{ n: 1, subject: 'machine Learning' }, { n: 9, subject: 'Nothing' }] })
    jots({ name: 'Scaling', line: 'They scaled the test set by itself', from: [{ message: 1, quote: 'scaled the test set' }] })
    await chat('I scaled the test set by itself')
    expect(last('gather')).toContain('<subject>Machine learning</subject>')
    expect(last('gather')).not.toContain('<topic>Bagging</topic>')
    expect(b.tutor.recall.view().topics.map((t) => t.subject)).toEqual(['Machine learning', 'Machine learning'])
    await b.again(); await b.tutor.idle()
    expect(b.count('gather')).toBe(2)
  })
  test('one that fails is done at the next launch', async () => {
    b.script.gather = () => { throw new ModelError('failed') }
    await planted()
    expect(b.tutor.recall.view().topics[0]!.subject).toBe(null)
    b.script.gather = () => JSON.stringify({ topics: [{ n: 1, subject: 'Machine learning' }] })
    await b.again(); await b.tutor.idle()
    expect(b.tutor.recall.view().topics[0]!.subject).toBe('Machine learning')
  })
})

describe('old chats', () => {
  test('are read only when that is asked for, the oldest first, and can be stopped', async () => {
    const one = await b.tutor.chatNow(true); await b.say('on trees, i mixed up depth', one)
    const two = await b.tutor.chatNow(true); await b.say('on scaling, i mixed up mean', two)
    await b.tutor.idle()
    // As if they were there before.
    await b.store.change((db) => { db.run('delete from note'); db.run('delete from topic'); db.run('delete from note_read'); b.store.keepSetting('jot.since', new Date(b.clock).toISOString()) })
    b.calls = []
    await b.again(); await b.tutor.idle()
    expect(b.count('jotter')).toBe(0)
    expect(b.tutor.recall.view().old).toEqual({ left: 2, reading: false })
    await b.tutor.jots.readOld(true); await b.tutor.idle()
    expect(b.calls.filter((c) => c.role === 'jotter').map((c) => /mixed up \w+/.exec(c.text.split('MESSAGES:')[1]!)![0])).toEqual(['mixed up depth', 'mixed up mean'])
    expect(b.tutor.recall.view().old).toEqual({ left: 0, reading: false })
    expect(lines()).toHaveLength(2)
  })
})

describe('an old chat that cannot be read', () => {
  test('holds up no other, and stays on the list', async () => {
    for (const w of ['trees', 'scaling']) await b.say(`on ${w}, i mixed up ${w} things`, await b.tutor.chatNow(true))
    await b.tutor.idle()
    await b.store.change((db) => { db.run('delete from note'); db.run('delete from topic'); db.run('delete from note_read'); b.store.keepSetting('jot.since', new Date(b.clock).toISOString()) })
    await b.again()
    b.tutor.jots.waits = [2]
    b.script.jotter = (t) => { if (t.includes('mixed up trees')) throw new ModelError('failed'); return '{"notes":[]}' }
    await b.tutor.jots.readOld(true)
    await expect.poll(() => b.tutor.recall.view().old).toEqual({ left: 1, reading: false })
  })
})

describe('taking lines away', () => {
  test('by hand, with a way back, and it is not written again', async () => {
    await planted()
    const id = b.tutor.jots.all()[0]!.id, { action } = await b.tutor.jots.forget(id)
    expect(lines()).toEqual([])
    await planted()
    expect(lines()).toEqual([])
    await b.store.undo(action)
    expect(lines()).toHaveLength(1)
  })
  test('put in their own words, with a way back', async () => {
    await planted()
    const { action } = await b.tutor.jots.fix(b.tutor.jots.all()[0]!.id, 'I mix up OOB and training error')
    expect(b.tutor.jots.all()).toMatchObject([{ line: 'I mix up OOB and training error', by: 'me' }])
    await b.store.undo(action)
    expect(b.tutor.jots.all()).toMatchObject([{ by: 'meno', line: OOB_LINE.line }])
  })
  test('with the chat in the trash it is gone, and back with it', async () => {
    const id = await planted(), action = await b.tutor.notes.side.trash(id)
    expect(lines()).toEqual([])
    await b.store.undo(action)
    expect(lines()).toHaveLength(1)
  })
  test('when they have the thing itself forgotten', async () => {
    await planted()
    const words = 'took out of bag error for the training error'
    await b.tutor.notes.memory.forget([{ words }], null)
    expect(lines()).toEqual([])
  })
  test('a line goes with any of the messages it rests on', async () => {
    b.script.talk = () => 'It is made from the trees that never saw the row.'
    jots({ line: 'Covered how it is made', kind: 'covered', from: [{ message: 1, quote: 'out of bag error' }, { message: 2, quote: 'trees that never saw the row' }] })
    const id = await chat(OOB)
    expect(lines()).toHaveLength(1)
    await b.tutor.files.changeTurn(id, (u) => u.by === 'meno', (u) => ({ ...u, removed: true }))
    expect(lines()).toEqual([])
  })
  test('with the chat that cleared it up gone, they are stuck again', async () => {
    await planted()
    b.script.jotter = () => JSON.stringify({ notes: [{ topic: 1, kind: 'clicked', line: 'Got it by asking each tree about rows it never saw', from: [{ message: 1, quote: 'now I see' }], replaces: [1] }] })
    const id = await chat('now I see, bagging has rows each tree never saw'), action = await b.tutor.notes.side.trash(id)
    expect(lines()).toEqual(['Bagging: They took out-of-bag error for training error'])
    await b.store.undo(action)
    expect(lines()).toHaveLength(2)
    expect(lines()[1]).toContain('(was)')
  })
  test('all that tells of the same matter goes with what they have forgotten, in the lines and in the old chats, and back with it', async () => {
    jots({ line: 'Their gym model finds 31 percent of leavers', kind: 'building', from: [{ message: 1, quote: 'it finds 31 percent' }] }, OOB_LINE)
    const first = b.script.jotter
    b.script.jotter = (t) => (t.includes('31 percent') ? first!(t) : '{"notes":[]}')
    const id = await chat(`it finds 31 percent of them. ${OOB}`, 'my boss likes the churn model at work')
    await using()
    b.script.sweep = (t) => JSON.stringify({ lines: [...t.split('MESSAGES:')[0]!.matchAll(/^(\d+)\. <line>.*gym/gm)].map((m) => Number(m[1])), messages: [...t.split('MESSAGES:')[1]!.matchAll(/^(\d+)\. <message>.*31 percent/gm)].map((m) => Number(m[1])) })
    const action = await b.store.act('Forgot', null, [{ op: 'none', page: '' }])
    await b.tutor.notes.memory.forget([{ words: 'my boss likes the churn model at work' }], action); await b.tutor.idle()
    expect(lines()).toEqual(['Bagging: They took out-of-bag error for training error'])
    let got = ''
    const read = async () => { b.script.talk = async (_, tools = {}) => { got = String(await tools.read_chat!({ chat: id })); return 'So.' }; await b.say('go back to that', await b.tutor.chatNow(true)) }
    await read()
    expect(got).not.toMatch(/31 percent|boss/)
    expect((await b.tutor.recall.search('31 percent')).map((h) => h.text).join()).not.toContain('31 percent')
    await b.store.undo(action)
    expect(lines()).toHaveLength(2)
    await read()
    expect(got).toMatch(/31 percent[\s\S]*boss/)
  })
  test('a chat that is deleted for good takes its lines out of the file', async () => {
    const id = await planted()
    await b.store.change((db) => { for (const { n } of db.all<{ n: number }>('select u.n from turn u join thread t on t.n = u.thread where t.page = ?', id)) db.run('delete from turn where n = ?', n) })
    expect(b.store.db.all('select * from note')).toEqual([])
    expect(b.store.db.all('select * from topic')).toEqual([])
  })
})

const everywhere = async () => {
  const id = await b.tutor.chatNow(true)
  await b.say('what is bagging', id)
  b.script.talk = async (_, tools = {}) => { const a = await tools.search_notebook!({ query: 'training' }), c = await tools.about_them!({}), d = await tools.progress!({}); b.calls.push({ role: 'told', text: `${String(a)}${String(c)}${String(d)}` }); return 'So.' }
  await b.say('look it up', id)
  b.script.talk = async (_, tools = {}) => { await tools.teach!({ topic: 'Bagging' }); return '' }
  await b.say('teach me bagging', id)
  await b.tutor.practice.called({ entry: 'e_x', page: id, thread: 't', emit: () => {} }, 'Bagging').catch(() => {})
  await b.say('i want to learn bagging')
  await b.tutor.idle()
}
describe('the switch', () => {
  test('is off to begin with, and then nothing of the lines is in anything a model is given', async () => {
    b.model = meaning(); await b.again()
    await planted()
    await b.tutor.jots.fix(b.tutor.jots.all()[0]!.id, 'ZEBRA line')
    b.calls = []
    let got: string[] = []
    b.script.talk = (_, tools = {}) => { got = Object.keys(tools).filter((x) => x !== 'say'); return 'So.' }
    await everywhere()
    expect(b.tutor.recall.view()).toMatchObject({ use: false, search: 'off' })
    expect(lines()).toEqual(['Bagging: ZEBRA line'])
    expect(b.calls.filter((c) => c.role !== 'jotter').map((c) => c.text).join('\n')).not.toMatch(/ZEBRA|FROM EARLIER|FROM THEIR EARLIER|out-of-bag/)
    expect(b.count('explain')).toBeGreaterThan(0)
    expect(b.count('maker')).toBeGreaterThan(0)
    expect(got.sort()).toEqual([...CHAT_TOOLS].sort())
    expect((b.model as ReturnType<typeof meaning>).asked).toEqual([])
    expect(await b.tutor.recall.block('Bagging')).toBe('')
    expect(b.store.db.all('select * from find_vec')).toEqual([])
  })
  test('on, they are in what is taught and practised, and there are tools for them', async () => {
    await planted()
    await using()
    b.calls = []
    let got: string[] = []
    b.script.talk = (_, tools = {}) => { got = Object.keys(tools).filter((x) => x !== 'say'); return 'So.' }
    const id = await b.tutor.chatNow(true)
    await b.say('how does bootstrap work', id)
    expect(got.sort()).toEqual([...CHAT_TOOLS, ...MEMORY_TOOLS].sort())
    // Found by what it means: no word of it is in the old chat.
    expect(last('talk')).toMatch(/FROM EARLIER[\s\S]*- Chat p_\w+[\s\S]*Notes on <topic>Bagging<\/topic>/)
    await everywhere()
    expect(last('explain')).toContain('They took out-of-bag error for training error')
    expect(last('maker')).toContain('They took out-of-bag error for training error')
    for (const role of ['grader', 'guard', 'second']) expect(b.calls.filter((c) => c.role === role).map((c) => c.text).join()).not.toContain('FROM THEIR EARLIER')
    // And off again, at once.
    await b.tutor.recall.use(false)
    b.calls = []
    b.script.talk = (_, tools = {}) => { got = Object.keys(tools).filter((x) => x !== 'say'); return 'So.' }
    await b.say('how does bootstrap work', await b.tutor.chatNow(true))
    expect(got.sort()).toEqual([...CHAT_TOOLS].sort())
    expect(last('talk')).not.toContain('FROM EARLIER')
  })
  test('what they claim is not given to who writes questions', async () => {
    jots({ ...OOB_LINE, kind: 'said', line: 'They say they know bagging well' })
    await chat(OOB)
    await b.tutor.recall.use(true)
    expect(await b.tutor.recall.block('bagging')).toContain('claim and not a result')
    expect(await b.tutor.recall.block('bagging', false)).toBe('')
  })
  test('an earlier chat can be read, without what was forgotten', async () => {
    const id = await chat('my dog is called Rex and likes snow', 'and bagging is odd')
    await using()
    let got = ''
    const read = async () => { b.script.talk = async (_, tools = {}) => { got = String(await tools.read_chat!({ chat: id })); return 'So.' }; await b.say('go back to that', await b.tutor.chatNow(true)) }
    await read()
    expect(got).toMatch(/1\. <person>my dog is called Rex/)
    expect(got).toMatch(/3\. <person>and bagging is odd/)
    await b.tutor.notes.memory.forget([{ words: 'my dog is called Rex' }], null); await b.tutor.idle()
    await read()
    expect(got).not.toContain('Rex')
    expect((await b.tutor.recall.search('Rex')).map((h) => h.text).join()).not.toContain('Rex')
  })
  test('the reply that teaches says that it used them', async () => {
    await planted()
    await b.tutor.recall.use(true)
    b.script.talk = async (_, tools = {}) => { await tools.teach!({ topic: 'Bagging' }); return '' }
    const id = await b.tutor.chatNow(true), out = await b.say('teach me bagging', id)
    expect(parts(out).length).toBeGreaterThan(0)
    expect(b.tutor.talk(id).threads.flatMap((t) => t.turns).at(-1)!.steps?.map((s) => s.text)).toContain('Used your notes on Bagging')
  })
})
test('putting topics with a subject is given up after a few tries, until another chat was read', async () => {
  b.tutor.jots.waits = [1, 1, 1]
  b.script.gather = () => 'nothing to read'
  await planted()
  for (let i = 0; i < 12; i++) { await new Promise((r) => setTimeout(r, 10)); await b.tutor.idle() }
  // Four tries, each asked once more for an answer that can be read.
  expect(b.count('gather')).toBe(8)
})
describe('the model for search by meaning', () => {
  const broken = (why: () => Error) => { let n = 0; b.model = { ...meaning(), has: () => false, get: async () => { n++; throw why() } }; return () => n }
  const on = async () => { await b.again(); b.tutor.recall.waits = [1, 1, 1]; await b.tutor.recall.use(true); await new Promise((r) => setTimeout(r, 80)); await b.tutor.recall.idle() }
  test('one that cannot be used is fetched four times, and again when it is turned on again', async () => {
    const n = broken(() => new Error('It is not the file that was expected.'))
    await on()
    expect(n()).toBe(4)
    b.tutor.recall.soon(0)
    await new Promise((r) => setTimeout(r, 30))
    expect(n()).toBe(4)
    await b.tutor.recall.use(true)
    await new Promise((r) => setTimeout(r, 30))
    expect(n()).toBeGreaterThan(4)
  })
  test('without a connection it goes on trying', async () => {
    const n = broken(() => new TypeError('fetch failed'))
    await on()
    expect(n()).toBeGreaterThan(5)
  })
})
