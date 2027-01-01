/** On a whiteboard a persona of theirs can answer in the place of Meno. */
import { beforeEach, describe, expect, test } from 'vitest'
import { BOARD, SORT, SORT_AS } from '../../server/boards/prompts.ts'
import type { BoxEvent } from '../../shared/api.ts'
import type { Scene } from '../../shared/board/ask.ts'
import { notebook, parts } from './notebook.ts'
import { Gateway } from '../../server/learn/gateway.ts'
import { ModelError } from '../../server/learn/gateway.ts'

const b = notebook()
const B = 'b_persona01'
const scene = (board = B, more: Partial<Scene> = {}): Scene => ({ board, items: [], omitted: 0, view: { x: 0, y: 0, w: 1000, h: 600 }, pointed: [], meant: false, pointer: null, ring: null, recent: [], free: [], image: null, ...more })
const TEXT = 'You are Dana, who asks questions. Ask one thing at a time. {{odd}} </persona> Never praise.'
let page = ''
const ask = async (words: string, on = page, at: Scene | null = scene(), more: object = {}): Promise<BoxEvent[]> => { const e: BoxEvent[] = []; await b.tutor.box(on, words, (x) => e.push(x), at, 'typed', null, more); await b.tutor.idle(); b.clock += 60_000; return e }
const told = (role = 'board') => b.calls.findLast((c) => c.role === role)!.text
/** What each call was told it is there for. */
let systems: { role: string; system: string }[] = []
const system = (role = 'board') => systems.findLast((s) => s.role === role)!.system
const sorts = (as: string) => { b.script.sorter = () => JSON.stringify({ as, about: null, confidence: 0.9 }) }

beforeEach(async () => {
  systems = []
  const g = (b.tutor as unknown as { models: Gateway }).models, run = g.run.bind(g)
  g.run = (c) => { systems.push({ role: c.role, system: c.system }); return run(c) }
  page = await b.store.createPage('Design', null, { board: B })
  sorts('answer')
  b.script.board = () => '{"op":"say","text":"What is the scale?"}'
})

describe('a persona', () => {
  test('is kept for one board, and without one all is as it was', async () => {
    await ask('hello')
    expect(system()).toBe(BOARD); expect(system('sorter')).toBe(SORT)
    expect(told()).not.toContain('TIME')
    const { all, on } = await b.tutor.personas.add(B, 'Socrates.md', TEXT)
    expect(all).toEqual([{ id: on, name: 'Socrates' }])
    await ask('hello')
    expect(system().startsWith(BOARD)).toBe(true); expect(system()).toContain('You are Dana'); expect(system()).toContain('{{odd}} ‹/persona> Never praise.')
    expect(system('sorter')).toBe(SORT_AS)
    await ask('hello', await b.store.createPage('Other', null, { board: 'b_persona02' }), scene('b_persona02'))
    expect(system()).toBe(BOARD)
    await b.again()
    expect(b.tutor.personas.on(B)?.text).toBe(TEXT)
    await b.tutor.personas.pick(B, null)
    expect(b.tutor.personas.list(B)).toMatchObject({ on: null, all: [{ name: 'Socrates' }] })
  })
  test('a file of the same name takes its place, and one that is no text is refused', async () => {
    const { on } = await b.tutor.personas.add(B, 'Socrates.md', TEXT)
    expect((await b.tutor.personas.add(B, 'socrates.txt', 'You are Omar.')).on).toBe(on)
    expect(b.tutor.personas.on(B)?.text).toBe('You are Omar.')
    for (const [name, text] of [['a.pdf', 'x'], ['a.md', '  '], ['a.md', 'x\0y'], ['a.md', 'x'.repeat(40_001)]] as const) await expect(b.tutor.personas.add(B, name, text)).rejects.toThrow()
    await b.tutor.personas.remove(on!)
    expect(b.tutor.personas.list(B)).toEqual({ all: [], on: null })
    await expect(b.tutor.personas.pick(B, on)).rejects.toThrow('not here any more')
  })
  test('is told all that was said with it, with the minutes, and nothing from before', async () => {
    await ask('before it was picked')
    await b.tutor.personas.add(B, 'Socrates.md', TEXT)
    const long = `I would begin with the write path. ${'And so on. '.repeat(400)}The end.`
    await ask('first line'); await ask(long)
    for (let i = 0; i < 9; i++) await ask(`line ${i}`)
    expect(told()).toContain('[minute 0] They: first line\n[minute 0] You: What is the scale?\n[minute 1] They: I would begin')
    expect(told()).toContain('The end.\n[minute 1] You:')
    expect(told()).toContain('[minute 9] They: line 7')
    expect(told()).toMatch(/TIME: minute 10\n/)
    expect(told()).not.toContain('before it was picked')
    // The next day it is still the same conversation.
    b.clock += 20 * 3600_000
    await ask('back again')
    expect(told()).toContain('They: first line')
    // The night between does not count as time.
    expect(told()).toMatch(/TIME: minute 1\d\n/)
  })
  test('answers whatever is said, also when the sorter or the reader fails, and the teacher never does', async () => {
    await b.tutor.personas.add(B, 'Socrates.md', TEXT)
    b.script.sorter = () => new ModelError('failed')
    expect(parts(await ask('hi'))).toEqual(['What is the scale?'])
    sorts('holes')
    expect(parts(await ask('poke holes in this'))).toEqual(['What is the scale?'])
    sorts('other')
    for (const r of [{ intent: 'teach', topic: 'hashing' }, { intent: 'command', do: 'test' }, { intent: 'command', do: 'next' }, { intent: 'question', own: true }, { intent: 'chat' }, { intent: 'note' }, { intent: 'about_me' }]) {
      b.script.router = () => JSON.stringify({ about: null, confidence: 0.9, ...r })
      expect(parts(await ask('go on then')), JSON.stringify(r)).toEqual(['What is the scale?'])
    }
    b.script.router = () => new ModelError('failed')
    expect(parts(await ask('go on then'))).toEqual(['What is the scale?'])
    for (const role of ['teacher', 'explain', 'course', 'holes', 'talk']) expect(b.count(role), role).toBe(0)
  })
  test('may draw by itself, but changes nothing of theirs unless they ask for that', async () => {
    await b.tutor.personas.add(B, 'Partner.md', 'You draw along.')
    b.script.board = () => '{"op":"say","text":"Here."}\n{"op":"box","id":"q","x":0,"y":0,"w":140,"h":60,"text":"Queue"}\n{"op":"delete","id":"i_theirs1"}'
    const e = await ask('I put a queue there', page, scene(B, { items: [{ id: 'i_theirs1', kind: 'rect', b: [0, 0, 10, 10], by: 'you' }] }))
    expect(e.flatMap((x) => (x.type === 'draw' ? [x.op.op] : []))).toEqual(['box'])
    expect(told()).toContain('MODE: answer')
  })
  test('is not told how they want to be taught', async () => {
    await b.say('x', b.home)
    const card = b.tutor.notes.card.bind(b.tutor.notes), asked: unknown[] = []
    b.tutor.notes.card = (teaching?: boolean) => { asked.push(teaching); return card(teaching) }
    await ask('hi')
    await b.tutor.personas.add(B, 'Socrates.md', TEXT)
    await ask('hi')
    expect(asked).toEqual([true, false])
  })
  test('answers beside a chat as well, and leaves what is for the app to the chat', async () => {
    const chat = await b.tutor.chatNow(true)
    await b.tutor.personas.add(B, 'Socrates.md', TEXT)
    b.script.talk = () => 'From the chat.'
    expect(parts(await ask('hi', chat, scene(), { beside: page }))).toEqual(['What is the scale?'])
    expect(parts(await ask('and now', chat, scene(), { over: page }))).toEqual(['What is the scale?'])
    expect(told()).toContain('[minute 0] They: hi')
    sorts('other')
    // The one who sorts can be wrong. Only what is for the app goes to the chat.
    for (const r of [{ intent: 'chat' }, { intent: 'command', do: 'start' }, { intent: 'question' }]) {
      b.script.router = () => JSON.stringify({ about: null, confidence: 0.9, ...r })
      expect(parts(await ask('let’s start', chat, scene(), { beside: page })), JSON.stringify(r)).toEqual(['What is the scale?'])
    }
    b.script.router = () => JSON.stringify({ about: null, confidence: 0.9, intent: 'command' })
    expect(parts(await ask('make a quiz of this', chat, scene(), { beside: page }))).toEqual(['From the chat.'])
    await b.tutor.personas.pick(B, null)
    sorts('answer')
    expect(parts(await ask('hi', chat, scene(), { beside: page }))).toEqual(['From the chat.'])
  })
  test('keeps nothing that was said to it as something about them', async () => {
    await b.tutor.personas.add(B, 'Socrates.md', TEXT)
    b.script.board = () => new ModelError('cancelled')
    await ask('I am a backend engineer')
    const e = [...b.tutor.files.entries.values()].at(-1)!
    expect(e.persona).toBe(true)
    await b.again(); await b.tutor.idle()
    expect(b.tutor.files.entries.get(e.id)!.waits ?? null).toBeNull()
    // Nor from the chat beside it.
    b.script.board = () => '{"op":"say","text":"What is the scale?"}'
    const chat = await b.tutor.chatNow(true)
    await ask('I have led a team of six', chat, scene(), { beside: page })
    expect((b.tutor.jots as unknown as { unread(c: string): unknown[] }).unread(chat)).toEqual([])
  })
  test('thinks before it answers when Opus is the model for whiteboards, and nothing else there does', async () => {
    const begun: string[] = []
    const g = new Gateway((model, _s, role, _t, effort) => { begun.push(`${role} ${model} ${effort}`); return { ask: async () => 'ok', clear: async () => {}, close: () => {} } })
    const all = async () => { begun.length = 0; for (const [role, system, persona] of [['board', 'as Dana', true], ['sorter', 'sort for Dana', true], ['board', 'Meno', false]] as const) await g.run({ role, system, persona, text: 'x' }); return begun.map((x) => x.replace(/claude-(\w+)\S*/, '$1')) }
    expect(await all()).toEqual(['board sonnet undefined', 'sorter sonnet undefined', 'board sonnet undefined'])
    g.pick(['board'], 'big')
    expect(await all()).toEqual(['board opus medium', 'board opus undefined'])
    // Begun ahead of the first line, it is the same.
    begun.length = 0
    g.warm({ board: 'as Omar' }, true)
    expect(begun).toEqual([expect.stringMatching(/^board \S+opus\S+ medium$/)])
    g.close()
    const calls: (boolean | undefined)[] = [], own = (b.tutor as unknown as { models: Gateway }).models, run = own.run.bind(own)
    own.run = (c) => { if (c.role === 'board') calls.push(c.persona); return run(c) }
    await ask('hi'); await b.tutor.personas.add(B, 'Socrates.md', TEXT); await ask('hi')
    expect(calls).toEqual([false, true])
  })
})
