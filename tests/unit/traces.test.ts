import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { inflateRawSync } from 'node:zlib'
import { describe, expect, test, vi } from 'vitest'
import { z } from 'zod'
import { APIError } from '@anthropic-ai/sdk'
import type Anthropic from '@anthropic-ai/sdk'
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import type { ServerEvent } from '../../shared/api.ts'
import type { TraceCall } from '../../shared/traces.ts'
import { createServer } from '../../server/http.ts'
import { ModelError } from '../../server/learn/gateway.ts'
import { ApiModels } from '../../server/lessons/models.ts'
import { Rec, joined, named } from '../../server/traces/record.ts'
import { Traces, workOn } from '../../server/traces/traces.ts'
import { refused, retried } from '../pretendWire.ts'
import { notebook, parts } from './notebook.ts'

const b = notebook()
const file = () => path.join(b.root, 'traces.db')
const turnOn = async () => { await b.store.change((db) => db.run("insert into setting(key, value) values ('traces', 'true') on conflict(key) do update set value = 'true'")); await b.again() }
const turnOff = async () => { await b.store.change((db) => db.run("update setting set value = 'false' where key = 'traces'")); await b.again() }
const settled = async () => { await b.tutor.idle(); await b.tutor.traces!.idle() }
const lastEntry = (page: string) => b.tutor.talk(page).threads.flatMap((t) => t.turns).findLast((u) => u.by === 'me')!.entry!
/** Everything that was written down, as somebody with the file would read it. */
const written = (): string => {
  const db = new DatabaseSync(file(), { readOnly: true })
  try {
    const rows = db.prepare('select * from call').all().map((r) => JSON.stringify(r)), texts = db.prepare('select z from body').all().map((r) => inflateRawSync((r as { z: Uint8Array }).z).toString('utf8'))
    return [...rows, ...texts].join('\n')
  } finally { db.close() }
}
const count = (table: string) => { const db = new DatabaseSync(file(), { readOnly: true }); try { return (db.prepare(`select count(*) as n from ${table}`).get() as { n: number }).n } finally { db.close() } }
const talkOf = (id: string): TraceCall => b.tutor.traces!.trace(id)!.calls.find((c) => c.role === 'talk')!

describe('the flag', () => {
  test('is off in a new notebook: no file, nothing recorded, nothing to see', async () => {
    const id = await b.tutor.chatNow()
    await b.say('why is the sky blue?', id)
    expect(b.tutor.traces).toBeNull()
    expect(fs.readdirSync(b.root).filter((f) => f.startsWith('traces'))).toEqual([])
    expect(b.store.getState()).not.toHaveProperty('traces')
    expect(JSON.stringify(b.tutor.talk(id))).not.toContain('traced')
  })
  test('changes no prompt and no number of calls', async () => {
    const run = async () => {
      b.calls = []
      b.clock = new Date(2026, 5, 2, 9).getTime()
      b.script.talk = async (_, t = {}) => { await t.search_notebook!({ query: 'trees' }); return 'Trees split.' }
      const id = await b.tutor.chatNow(true)
      await b.say('what do my notes say on trees?', id)
      await b.say('and forests?', id)
      await b.store.trash(id)
      return b.calls.map((c) => ({ ...c }))
    }
    await b.page('Trees', 'A tree asks one question.')
    const off = await run()
    await turnOn()
    const on = await run()
    expect(on).toEqual(off)
    expect(off.length).toBeGreaterThan(2)
  })
  test('turned off again, those there stay hidden, still go with their chat, and the empty file goes too', async () => {
    await turnOn()
    const id = await b.tutor.chatNow()
    await b.say('why is the sky blue?', id)
    await turnOff()
    expect(b.tutor.traces!.on).toBe(false)
    expect(b.store.getState()).not.toHaveProperty('traces')
    const had = count('call')
    expect(had).toBeGreaterThan(0)
    await b.say('and at night?', id)
    expect(count('call')).toBe(had)
    await b.store.trash(id)
    expect(count('call')).toBe(0)
    await b.again()
    expect(fs.existsSync(file())).toBe(false)
  })
  test('is set from the command line, which can also delete', async () => {
    const run = (...a: string[]) => { const r = spawnSync('node', ['--import', 'tsx', 'server/tool.ts', 'traces', ...a, b.root], { encoding: 'utf8' }); return r.stdout + r.stderr }
    expect(run('on')).toContain('Traces are on from the next start')
    await b.again()
    expect(b.tutor.traces?.on).toBe(true)
    await b.say('why is the sky blue?', await b.tutor.chatNow())
    expect(run('off')).toContain('stay until they are 30 days old')
    await b.tutor.close()
    expect(run('delete')).toContain('deleted')
    expect(fs.readdirSync(b.root).filter((f) => f.startsWith('traces'))).toEqual([])
    expect(run('sideways')).toContain('Use:')
  }, 30_000)
})

describe('what is recorded', () => {
  test('a reply with a tool: its steps, its numbers, its context, all of it', async () => {
    await turnOn()
    await b.page('Trees', 'A tree asks one question.')
    b.script.talk = async (_, t = {}) => { await t.search_notebook!({ query: 'trees' }); return 'Trees split.' }
    const id = await b.tutor.chatNow()
    expect(parts(await b.say('what is a tree?', id))).toEqual(['Trees split.'])
    await settled()
    const entry = lastEntry(id), c = talkOf(entry)
    expect(c).toMatchObject({ entry, page: id, role: 'talk', behind: false, via: 'sdk', effort: 'low', status: 'ok' })
    expect(c.spans.map((s) => s.kind)).toEqual(expect.arrayContaining(['build', 'gen', 'tool', 'gen']))
    expect(c.spans.every((s) => s.to !== null && s.to >= s.from)).toBe(true)
    const [one, two] = c.spans.filter((s) => s.kind === 'gen')
    expect(one).toMatchObject({ stop: 'tool_use' })
    expect(two).toMatchObject({ stop: 'end_turn', use: { read: expect.any(Number) as number } })
    expect(two!.first).toBeGreaterThanOrEqual(two!.from)
    expect(c.parts.map((p) => p.name)).toEqual(expect.arrayContaining(['system', 'tools', 'now', 'user_message']))
    // The parts are the prompt, to the letter.
    const sent = b.calls.find((x) => x.role === 'talk')!.text, T = b.tutor.traces!
    const got = await Promise.all(c.parts.filter((p) => !p.fixed).map(async (p) => (await T.text(c.id, p.key))!.text))
    expect(got.join('\n\n')).toBe(sent)
    const tool = c.spans.find((s) => s.kind === 'tool')!
    expect(JSON.parse((await T.text(c.id, `i${tool.n}`))!.text)).toEqual({ query: 'trees' })
    expect((await T.text(c.id, `o${tool.n}`))!.text).toContain('Trees')
    expect((await T.text(c.id, `g${two!.n}`))!.text).toBe('Trees split.')
    expect(JSON.stringify(await T.raw(c.id))).toContain('"stop_reason":"end_turn"')
    expect(b.tutor.talk(id).threads[0]!.turns.find((u) => u.by === 'meno')).toMatchObject({ traced: true })
  })
  test('a tool that fails is a failed step', async () => {
    await turnOn()
    b.script.talk = async (_, t = {}) => { try { await t.read_page!({ page: 'Nowhere at all' }) } catch { /* it goes on */ } return 'Not there.' }
    const id = await b.tutor.chatNow()
    await b.say('read it', id)
    await settled()
    expect(talkOf(lastEntry(id)).spans.find((s) => s.kind === 'tool')).toMatchObject({ name: 'read_page', bad: true })
  })
  test.each([['limit', 'limit'], ['login', 'login'], ['timeout', 'timeout'], ['offline', 'offline'], ['failed', 'failed']] as const)('a call that ends with %s says so', async (why, status) => {
    await turnOn()
    b.script.talk = () => { throw new ModelError(why, 'no sk-ant-api03-SECRETSECRET here') }
    const id = await b.tutor.chatNow()
    await b.say('hello there', id)
    await settled()
    const c = b.tutor.traces!.trace(lastEntry(id))!.calls.findLast((x) => x.role === 'talk')!
    expect(c).toMatchObject({ status })
    expect(c.spans.some((s) => s.bad)).toBe(true)
    expect(b.tutor.traces!.list({ filter: 'Errors' }).rows[0]).toMatchObject({ status })
    expect(written()).not.toContain('SECRETSECRET')
  })
  test('stopped in the middle: what there was is kept', async () => {
    await turnOn()
    let begun = () => {}
    const on = new Promise<void>((r) => { begun = r })
    b.script.talk = () => new Promise<string>(() => { begun() })
    const id = await b.tutor.chatNow(), going = b.tutor.box(id, 'a long one', () => {})
    await on
    b.tutor.cancel(lastEntry(id))
    await going
    await settled()
    expect(talkOf(lastEntry(id))).toMatchObject({ status: 'stopped' })
  })
  test('Meno closed in the middle of a reply: it is there after the next start', async () => {
    await turnOn()
    let begun = () => {}
    const on = new Promise<void>((r) => { begun = r })
    b.script.talk = () => new Promise<string>(() => { begun() })
    const id = await b.tutor.chatNow(), going = b.tutor.box(id, 'a long one', () => {})
    await on
    const entry = lastEntry(id)
    await b.again()
    await going
    expect(talkOf(entry)).toMatchObject({ status: 'stopped' })
  })
  test('two chats at once keep their calls apart', async () => {
    await turnOn()
    b.script.talk = async (t) => { await new Promise((r) => setTimeout(r, t.includes('first one') ? 60 : 20)); return t.includes('first one') ? 'One.' : 'Two.' }
    const a = await b.tutor.chatNow(true)
    await b.say('hello', a)
    const c = await b.tutor.chatNow(true)
    await Promise.all([b.tutor.box(a, 'the first one', () => {}), b.tutor.box(c, 'the second one', () => {})])
    await settled()
    const one = talkOf(lastEntry(a)), two = talkOf(lastEntry(c)), said = async (x: TraceCall) => (await b.tutor.traces!.text(x.id, `g${x.spans.findLast((s) => s.kind === 'gen')!.n}`))!.text
    expect([one.page, two.page]).toEqual([a, c])
    expect([await said(one), await said(two)]).toEqual(['One.', 'Two.'])
  })
  test('retries, the wait after them, and a limit', async () => {
    const over: Rec[] = [], begun = { role: 'talk', model: 'm', behind: false, via: 'sdk' as const, effort: 'low', thinking: false, system: 's', text: 't' }
    const make = () => new Rec('tc_1', begun, { entry: null, page: null, job: null }, () => {}, (r) => over.push(r), () => { throw new Error('it failed inside') })
    const r = make()
    retried(r, 1, 5)
    await new Promise((x) => setTimeout(x, 8))
    r.event({ type: 'message_start', message: { usage: { input_tokens: 3, output_tokens: 1 } } } as unknown as Anthropic.RawMessageStreamEvent)
    r.event({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 9 } } as unknown as Anthropic.RawMessageStreamEvent)
    r.event({ type: 'message_stop' })
    r.end('ok')
    expect(r.call.spans.map((s) => [s.kind, s.note])).toEqual([['error', '529'], ['backoff', undefined], ['gen', undefined]])
    expect(r.call.spans[2]!.use).toEqual({ in: 3, read: 0, write: 0, out: 9 })
    const l = make()
    refused(l)
    l.end('limit', 'limit')
    expect(l.call.spans).toMatchObject([{ kind: 'error', note: 'limit' }])
    // Nothing comes in after the end.
    l.sdk({ type: 'system', subtype: 'api_retry' } as unknown as SDKMessage)
    expect(l.call.spans).toHaveLength(1)
  })
  test('a lesson call on the API, with its retries and without its key', async () => {
    await turnOn()
    process.env.ANTHROPIC_API_KEY = 'sk-ant-api03-NOTAREALKEY'
    let n = 0
    const events = [{ type: 'message_start', message: { usage: { input_tokens: 1000, output_tokens: 1 } } }, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '{"ok":true}' } }, { type: 'content_block_stop', index: 0 }, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 200 } }, { type: 'message_stop' }]
    const spend = { begin: () => Promise.resolve('1'), settle: () => Promise.resolve() }
    const m = new ApiModels(spend as never, 'j_1', undefined, () => ({ apiKey: process.env.ANTHROPIC_API_KEY, messages: { stream: () => {
      let hear = (_: unknown) => {}
      return { on: (_: string, f: (e: unknown) => void) => { hear = f }, finalMessage: () => { if (!n++) return Promise.reject(APIError.generate(429, { error: { message: 'x' } }, 'x', new Headers({ 'retry-after': '0.02' }))); events.forEach(hear); return Promise.resolve({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"ok":true}' }], usage: { input_tokens: 1000, output_tokens: 200, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, server_tool_use: null, inference_geo: 'global' } }) } }
    } } }) as unknown as Anthropic)
    try { expect(await workOn(b.tutor.traces, { job: 'j_1' }, () => m.ask({ role: 'review', writer: 'opus', system: 'Judge it.', turns: [{ by: 'us', text: 'Is it right?' }], shape: z.object({ ok: z.boolean() }) }))).toEqual({ ok: true }) } finally { delete process.env.ANTHROPIC_API_KEY }
    await settled()
    const [c] = b.tutor.traces!.trace('j_1')!.calls
    expect(c).toMatchObject({ via: 'api', job: 'j_1', status: 'ok' })
    expect(c!.spans.map((s) => s.kind)).toEqual(['error', 'backoff', 'gen'])
    expect(c!.spans[2]!.use).toMatchObject({ in: 1000, out: 200 })
    expect(written()).not.toMatch(/NOTAREALKEY|x-api-key|authorization/i)
  })
})

describe('what is never written down', () => {
  const FILE = 'the heron budget was forty one thousand crowns last autumn in Bergen'
  test('text from their folder, not even when the reply repeats it, and it is read there again', async () => {
    const vault = fs.mkdtempSync(path.join(path.dirname(b.root), 'meno-vault-'))
    try {
      fs.writeFileSync(path.join(vault, 'Budget.md'), FILE)
      await turnOn()
      await b.tutor.folder.choose(vault)
      b.script.talk = async (_, t = {}) => { await t.read_file!({ file: 'Budget' }); return `Your file says: ${FILE}.` }
      const id = await b.tutor.chatNow()
      await b.say('what was the budget?', id)
      b.script.talk = () => 'As I said.'
      await b.say('sure?', id)
      await settled()
      expect(written()).not.toContain('heron')
      const c = b.tutor.traces!.trace(b.tutor.talk(id).threads[0]!.turns[0]!.entry!)!.calls.find((x) => x.role === 'talk')!, tool = c.spans.find((s) => s.kind === 'tool')!, T = b.tutor.traces!
      const before = b.store.db.get<{ n: number }>('select count(*) as n from tool_call')!.n
      expect(await T.text(c.id, `o${tool.n}`)).toMatchObject({ is: 'original', text: expect.stringContaining('heron') as string, chars: tool.chars })
      expect(b.store.db.get<{ n: number }>('select count(*) as n from tool_call')!.n).toBe(before)
      fs.writeFileSync(path.join(vault, 'Budget.md'), 'another text')
      expect(await T.text(c.id, `o${tool.n}`)).toMatchObject({ is: 'changed' })
      expect(JSON.stringify(await T.raw(c.id))).not.toContain('heron')
    } finally { fs.rmSync(vault, { recursive: true, force: true }) }
  })
  test('nor what is made of it in other words or in a few: only what it is and how long', async () => {
    const vault = fs.mkdtempSync(path.join(path.dirname(b.root), 'meno-vault-'))
    try {
      fs.writeFileSync(path.join(vault, 'Budget.md'), FILE)
      await turnOn()
      await b.tutor.folder.choose(vault)
      b.script.talk = async (_, t = {}) => { await t.read_file!({ file: 'Budget' }); await t.keep_note!({ text: 'PIN QUOKKA 4417', title: 'Quokka' }); return 'About fortyish kilocrowns, QUOKKA.' }
      const id = await b.tutor.chatNow()
      await b.say('what was the budget?', id)
      b.script.talk = async (_, t = {}) => { await t.search_notebook!({ query: 'QUOKKA' }); return 'QUOKKA again.' }
      await b.say('sure?', id)
      await settled()
      expect(written()).not.toMatch(/quokka|kilocrowns/i)
      const T = b.tutor.traces!, first = b.tutor.talk(id).threads[0]!.turns[0]!.entry!, c = T.trace(first)!.calls.find((x) => x.role === 'talk')!
      const kept = c.spans.find((s) => s.name === 'keep_note')!, reply = c.spans.findLast((s) => s.kind === 'gen')!
      expect(await T.text(c.id, `i${kept.n}`)).toMatchObject({ is: 'original', text: expect.stringContaining('QUOKKA') as string })
      expect(await T.text(c.id, `g${reply.n}`)).toMatchObject({ is: 'original', text: 'About fortyish kilocrowns, QUOKKA.' })
      // What came before the file is kept as it was.
      expect(await T.text(c.id, `i${c.spans.find((s) => s.name === 'read_file')!.n}`)).toMatchObject({ is: 'kept' })
    } finally { fs.rmSync(vault, { recursive: true, force: true }) }
  })
  test('a call that belongs to nothing is there with its numbers only', async () => {
    await turnOn()
    b.tutor.traces!.begin({ role: 'talk', model: 'm', behind: true, via: 'sdk', effort: 'low', thinking: false, system: 'the rules', text: 'platypus' })!.end('ok')
    await settled()
    expect(written()).toContain('the rules')
    expect(written()).not.toContain('platypus')
  })
  test('a PDF and what was asked about it', async () => {
    await turnOn()
    const Q = 'the softmax saturates and its gradients become very small', NEAR = 'Equation one divides by the root of the dimension of the keys.'
    b.script.reader = () => `It means that ${Q}.`
    const seen: string[] = []
    await b.tutor.highlighted({ quote: Q, name: 'Attention.pdf', path: '/Users/nobody/Attention.pdf', page: 4, near: [{ n: 4, text: NEAR }] }, (e) => { if (e.type === 'chat') seen.push(e.page) })
    await settled()
    b.script.talk = () => `Because ${NEAR}`
    await b.say('why the root?', seen[0])
    await settled()
    expect(count('call')).toBeGreaterThan(1)
    expect(written()).not.toMatch(/softmax saturates|divides by the root/)
    const c = b.tutor.traces!.trace(b.tutor.talk(seen[0]!).threads[0]!.turns[0]!.entry!)!.calls.find((x) => x.role === 'reader')!, part = c.parts.find((p) => p.name === 'highlight')!
    expect(await b.tutor.traces!.text(c.id, part.key)).toMatchObject({ is: 'original', text: expect.stringContaining(Q) as string })
  })
  test('what was said before in a chat is a reference, and what is kept about a chat is not there', async () => {
    await turnOn()
    const id = await b.tutor.chatNow()
    await b.say('zebra stripes confuse the flies', id)
    await b.say('and horses?', id)
    await settled()
    const c = talkOf(lastEntry(id)), h = c.parts.find((p) => p.name.startsWith('history'))!
    const db = new DatabaseSync(file(), { readOnly: true })
    expect(db.prepare('select apart from piece p join call c on c.n = p.call where c.id = ? and key = ?').get(c.id, h.key)).toEqual({ apart: 1 })
    db.close()
    expect(await b.tutor.traces!.text(c.id, h.key)).toMatchObject({ is: 'original', text: expect.stringContaining('zebra stripes') as string })
  })
  test('the file is for its owner only', async () => { await turnOn(); expect(fs.statSync(file()).mode & 0o777).toBe(0o600) })
})

describe('deleting', () => {
  test('a chat that goes takes its traces, also one in the middle of a reply', async () => {
    await turnOn()
    const a = await b.tutor.chatNow(true)
    await b.say('platypus one', a)
    const c = await b.tutor.chatNow(true)
    await b.say('walrus two', c)
    await settled()
    await b.store.trash(a)
    expect(written()).not.toContain('platypus')
    expect(written()).toContain('walrus')
    await b.store.trash(c)
    expect([count('call'), count('piece'), count('body')]).toEqual([0, 0, 0])
  })
  test('what is tried again later belongs to its own chat, and goes with it', async () => {
    await turnOn()
    let away = true
    const { router } = b.script
    b.script.router = (t, tools) => { if (away) throw new ModelError('offline'); return router ? router(t, tools) : JSON.stringify({ intent: 'question', confidence: 0.9 }) }
    b.script.talk = () => 'Yes.'
    const a = await b.tutor.chatNow(true)
    await b.say('platypus one', a)
    away = false
    const c = await b.tutor.chatNow(true)
    await b.say('walrus two', c)
    await settled()
    const pages = new Set(b.tutor.traces!.trace(lastEntry(c))!.calls.map((x) => x.page))
    expect([...pages]).toEqual([c])
    await b.store.trash(a)
    await settled()
    expect(written()).not.toContain('platypus')
    expect(written()).toContain('walrus')
  })
  test('one that begins after its chat has gone is not written', async () => {
    await turnOn()
    const id = await b.tutor.chatNow(true)
    await b.say('platypus one', id)
    await settled()
    await b.store.trash(id)
    workOn(b.tutor.traces, { page: id }, () => b.tutor.traces!.begin({ role: 'talk', model: 'm', behind: true, via: 'sdk', effort: 'low', thinking: false, system: 's', text: 'late' }))!.end('ok')
    await settled()
    expect(count('call')).toBe(0)
  })
  test('a turn that is undone takes its traces', async () => {
    await turnOn()
    const id = await b.tutor.chatNow()
    await b.say('platypus one', id)
    await b.say('walrus two', id)
    await settled()
    const turn = b.tutor.talk(id).threads[0]!.turns.findLast((u) => u.by === 'me')!
    await b.tutor.remove(id, b.tutor.talk(id).threads[0]!.turns.findLast((u) => u.by === 'meno')!.id)
    await settled()
    expect(b.tutor.traces!.trace(turn.entry!)).toBeNull()
  })
  test('after thirty days they are gone', async () => {
    await turnOn()
    await b.say('platypus one', await b.tutor.chatNow())
    await settled()
    b.tutor.traces!.close()
    const later = Traces.open(b.root, true, () => Date.now() + 31 * 86_400_000)!
    expect(later.list().count).toBe(0)
    later.close()
  })
})

describe('when recording goes wrong', () => {
  test('the reply comes all the same, and as fast', async () => {
    await turnOn()
    const T = b.tutor.traces!
    vi.spyOn(T as unknown as { write: () => void }, 'write').mockImplementation(() => { throw new Error('disk full') })
    T.knows = { ...T.knows, theirs: () => { throw new Error('broken') } }
    expect(parts(await b.say('why is the sky blue?', await b.tutor.chatNow()))[0]).toContain('Pretend answer')
    await settled()
    expect(T.failures).toBeGreaterThan(0)
    vi.restoreAllMocks()
  })
  test('one that cannot begin says nothing', async () => {
    await turnOn()
    vi.spyOn(b.tutor.traces as unknown as { hear: () => void }, 'hear').mockImplementation(() => { throw new Error('broken') })
    expect(parts(await b.say('why is the sky blue?', await b.tutor.chatNow()))[0]).toContain('Pretend answer')
    expect(b.tutor.traces!.failures).toBeGreaterThan(0)
    vi.restoreAllMocks()
  })
  test('one that breaks in the middle says nothing', async () => {
    await turnOn()
    b.script.talk = () => { for (const f of ['push', 'last', 'now', 'said', 'heed']) vi.spyOn(Rec.prototype as unknown as Record<string, () => void>, f).mockImplementation(() => { throw new Error('broken') }); return 'It is.' }
    expect(parts(await b.say('why is the sky blue?', await b.tutor.chatNow()))).toEqual(['It is.'])
    expect(b.tutor.traces!.failures).toBeGreaterThan(0)
    vi.restoreAllMocks()
  })
  test('a file that is no database is left alone, and Meno starts', async () => {
    await b.store.change((db) => db.run("insert into setting(key, value) values ('traces', 'true')"))
    await b.close()
    fs.writeFileSync(file(), 'x'.repeat(5000))
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    await b.open()
    quiet.mockRestore()
    expect(b.tutor.traces).toBeNull()
    expect(parts(await b.say('why is the sky blue?', await b.tutor.chatNow()))[0]).toContain('Pretend answer')
  })
})

describe('the list and the routes', () => {
  test('one row for a reply, others for work behind it, found by word and filter', async () => {
    await turnOn()
    const id = await b.tutor.chatNow()
    await b.say('why is the sky blue?', id)
    await settled()
    const T = b.tutor.traces!, all = T.list()
    expect(all.rows.filter((r) => r.name === 'why is the sky blue?')).toHaveLength(1)
    expect(T.list({ filter: 'Chat' }).rows).toHaveLength(1)
    expect(T.list({ filter: 'Background' }).rows.map((r) => r.name)).toContain('Name chat')
    expect(T.list({ q: 'sky BLUE' }).count).toBeGreaterThan(0)
    expect(T.list({ q: 'nothing like it' })).toMatchObject({ rows: [], count: 0, p50: 0 })
    expect(all.p95).toBeGreaterThanOrEqual(all.p50)
  })
  test('answer NOT_FOUND while it is off, and only a tab that watches is told', async () => {
    const serve = async () => { const { server, secret } = createServer(b.store, b.tutor); await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); const { port } = server.address() as { port: number }; return { server, get: async (u: string) => (await fetch(`http://127.0.0.1:${port}/api/${u}`, { headers: { 'x-meno-secret': secret } })) } }
    const stop = (s: http.Server) => { s.closeAllConnections(); s.close() }
    const off = await serve()
    for (const u of ['traces', 'traces/tc_1', 'traces/tc_1/text?key=p0', 'traces/tc_1/raw']) expect((await off.get(u)).status, u).toBe(404)
    stop(off.server)
    await turnOn()
    const id = await b.tutor.chatNow()
    const heard: ServerEvent[] = [], other: ServerEvent[] = []
    b.store.tabs.add('tab-1', (e) => heard.push(e))
    b.store.tabs.add('tab-2', (e) => other.push(e))
    b.script.talk = async () => { b.tutor.traces!.watch('tab-1', lastEntry(id)); await new Promise((r) => setTimeout(r, 350)); return 'Blue.' }
    await b.say('why is the sky blue?', id)
    await settled()
    await new Promise((r) => setTimeout(r, 300))
    expect(heard.filter((e) => e.type === 'trace').length).toBeGreaterThan(0)
    expect(other.filter((e) => e.type === 'trace')).toEqual([])
    const on = await serve()
    expect((await on.get('traces')).status).toBe(200)
    expect((await on.get(`traces/${lastEntry(id)}`)).status).toBe(200)
    expect((await on.get('traces/tc_none')).status).toBe(404)
    expect((await on.get('traces?filter=Odd')).status).toBe(400)
    stop(on.server)
  })
  test('pieces joined are the text', () => { expect(joined(named([['a', 'x'], ['b', ''], ['c', 'y']]))).toBe('x\n\ny') })
})
