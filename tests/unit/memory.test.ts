/** What they say about themselves is kept beside the reply and never lost, and what they had forgotten stays forgotten. */
import { describe, expect, test, vi } from 'vitest'
import { ModelError } from '../../server/learn/gateway.ts'
import { alike, linesOf } from '../../server/notes/about.ts'
import type { Bit } from '../../shared/api.ts'
import { notebook, parts } from './notebook.ts'

const b = notebook()
const rows = () => b.tutor.you.rows().map((r) => r.text)
const row = (text: string) => b.tutor.you.rows().find((r) => r.text === text)!
const me = (more: object = {}) => { b.script.router = () => JSON.stringify({ intent: 'about_me', confidence: 0.95, ...more }) }
const fact = (line: string, more: object = {}) => ({ line, kind: 'teach', pictures: null, subject: null, knows: null, level: null, same: null, replaces: [], ...more })
const reads = (...facts: object[]) => { b.script.memory = () => JSON.stringify({ facts }) }
const bits = (page: string): Bit[] => b.tutor.talk(page).threads.flatMap((t) => t.turns.flatMap((u) => u.bits ?? []))
const chat = () => b.tutor.chatNow(true)
const talked = () => b.calls.findLast((c) => c.role === 'talk')!.text

describe('keeping', () => {
  test('the reply does not wait for it, and it is seen with an undo once it is there', async () => {
    me()
    const page = await chat()
    let go = () => {}
    const held = new Promise<void>((ok) => { go = ok })
    b.script.memory = async () => { await held; return JSON.stringify({ facts: [fact('I hate long derivations')] }) }
    const out: string[][] = []
    await b.tutor.box(page, 'By the way, I hate long derivations', (e) => { if (e.type === 'reply') out.push(e.parts) })
    expect(out).toHaveLength(1)
    expect(rows()).toEqual([])
    go()
    await b.tutor.idle()
    expect(rows()).toEqual(['I hate long derivations'])
    const did = bits(page).find((x) => x.kind === 'did')!
    expect(did).toMatchObject({ text: 'Noted “I hate long derivations”', done: false, undo: { action: expect.any(String) as string } })
    await b.store.undo((did as { undo: { action: string } }).undo.action)
    expect(rows()).toEqual([])
  })
  test('a question that tells something is answered, and what it tells is kept', async () => {
    b.script.router = () => JSON.stringify({ intent: 'question', me: true, confidence: 0.95 })
    reads(fact('Nurse', { kind: 'background' }))
    const page = await chat()
    expect(parts(await b.say('I am a nurse, so what is a p-value?', page))[0]).toContain('Pretend answer')
    expect(rows()).toEqual(['Nurse'])
  })
  test('of a thought that tells something about them only that is kept', async () => {
    b.script.router = () => JSON.stringify({ intent: 'assertion', me: true, confidence: 0.95 })
    reads(fact('Nurse', { kind: 'background' }))
    await b.say('As a nurse I see beta misread as the chance that the drug works', await chat())
    expect(rows()).toEqual(['Nurse'])
    expect(b.store.all().map((p) => b.text(p.id)).join('\n')).not.toContain('I see beta misread')
  })
  test('one that fails is tried again by itself, whatever was said and without a word', async () => {
    me()
    b.tutor.notes.memory.waits = [5]
    let n = 0
    b.script.memory = () => (++n < 3 ? new Error('down') : JSON.stringify({ facts: [fact('Numbers first')] }))
    await b.say('Numbers first please', await chat())
    await vi.waitFor(() => expect(rows()).toEqual(['Numbers first']))
    expect(n).toBe(3)
  })
  test('keeping that fails never stands in the way of a reply', async () => {
    me()
    b.script.memory = () => new Error('down')
    const page = await chat()
    for (const x of ['One', 'Two', 'Three', 'Four']) { await b.tutor.box(page, `${x} please`, () => {}); await b.tutor.idle() }
    b.script.router = () => JSON.stringify({ intent: 'question', confidence: 0.95 })
    expect(parts(await b.say('What is a mean?', page))[0]).toContain('Pretend answer')
  })
  test('what they work in now takes the place of what stood there, from wherever that came', async () => {
    me()
    reads(fact('Works in Python', { kind: 'background' }))
    await b.say('Works in Python', await chat())
    reads(fact('I work in Go, not Python', { kind: 'claim', subject: 'Go', knows: true, replaces: [1] }))
    const page = await chat()
    await b.say('I work in Go now, not Python', page)
    expect(rows()).toEqual(['I work in Go, not Python'])
    expect(b.tutor.you.rows()[0]).toMatchObject({ group: 'you', from: 'said' })
    expect(bits(page)).toMatchObject([{ kind: 'did', text: 'Changed “Works in Python” to “I work in Go, not Python”' }])
  })
  test('what they work towards, told on a page, is kept there without a word', async () => {
    b.script.router = () => JSON.stringify({ intent: 'goal', confidence: 0.95 })
    reads(fact('Exam at Acme on 3 Feb', { kind: 'plan' }))
    const out = await b.say('I have an exam at Acme on 3 Feb', await b.page('Trees', 'x'))
    expect(parts(out)).toEqual([])
    expect(rows()).toEqual(['Exam at Acme on 3 Feb'])
  })
  test('one that never works is still not lost, and one that is stopped goes on at the next start', async () => {
    me()
    b.script.memory = () => new Error('down')
    await b.say('Numbers first please', await chat())
    expect(rows()).toEqual([])
    b.script.memory = () => JSON.stringify({ facts: [fact('Numbers first')] })
    await b.again()
    await b.tutor.idle()
    expect(rows()).toEqual(['Numbers first'])
    b.tutor.notes.memory.waits = [1]
    b.script.memory = () => new Error('down')
    // A model that keeps failing rests for a minute, during which every try fails at once.
    await b.say('Short answers please', await chat())
    await vi.waitFor(() => expect(rows()).toContain('Short answers please'), 3000)
  })
  test('while nobody is signed in it is not asked again, and then it is kept', async () => {
    me()
    b.tutor.notes.memory.waits = [1]
    b.script.memory = () => new ModelError('login')
    const page = await chat()
    await b.say('Numbers first please', page)
    const n = b.count('memory')
    await b.say('Short answers please', page)
    await new Promise((r) => setTimeout(r, 40))
    await b.tutor.idle()
    // The talk still answers, which says that somebody is signed in, so it is asked once more after each.
    expect(b.count('memory')).toBeLessThanOrEqual(n + 3)
    expect(rows()).toEqual([])
    b.script.memory = () => JSON.stringify({ facts: [fact('Numbers first')] })
    await b.say('What is a mean?', page)
    await vi.waitFor(() => expect(rows()).toContain('Numbers first'))
  })
  test('one that would be turned away every time is asked once, and stays as they typed it', async () => {
    me()
    b.script.memory = () => new ModelError('failed', 'invalid_request', null, true)
    await b.say('Numbers first please', await chat())
    await vi.waitFor(() => expect(rows()).toEqual(['Numbers first please']))
    expect(b.count('memory')).toBe(1)
  })
  test('the same in other words is not kept twice, and a changed line keeps the rest of it', async () => {
    me()
    const page = await chat()
    reads(fact('Backend engineer, five years in Java', { kind: 'background' }))
    await b.say('Backend engineer, five years in Java', page)
    reads(fact('Five years of Java as a backend engineer', { kind: 'background', same: 1 }))
    await b.say('Just so you know, I have five years of Java as a backend engineer', page)
    expect(rows()).toEqual(['Backend engineer, five years in Java'])
    reads(fact('Backend engineer, eight years in Java', { kind: 'background', replaces: [1] }))
    await b.say('Actually it is eight years now, not five', page)
    expect(rows()).toEqual(['Backend engineer, eight years in Java'])
  })
  test('what the reader made up is not kept, but what they typed', async () => {
    me()
    reads(fact('Married surgeon from Leeds with three horses', { kind: 'background' }))
    await b.say('I work nights', await chat())
    expect(rows()).toEqual(['I work nights'])
  })
  test('a subject that the reply has set is not kept a second time', async () => {
    me()
    await b.say('Linear algebra is rusty', await chat())
    expect(b.tutor.you.rows()).toMatchObject([{ what: 'subject', text: 'Linear algebra', level: 'rusty' }])
  })
})

describe('changing their mind', () => {
  test('removing what they said last about a subject does not bring back what they said before', async () => {
    me()
    await b.say('I know SQL')
    await b.say('I never learned SQL')
    expect(rows()).toEqual(['I never learned SQL'])
    await b.tutor.you.remove(row('I never learned SQL').id)
    expect(rows()).toEqual([])
  })
  test('a subject set by hand takes the place of what they said about it', async () => {
    me()
    await b.say('I know SQL')
    await b.tutor.you.setSubject('SQL', { level: 'new' }, null)
    expect(b.tutor.you.rows()).toMatchObject([{ what: 'subject', text: 'SQL', level: 'new' }])
    await b.tutor.you.remove(row('SQL').id)
    expect(rows()).toEqual([])
  })
  test('a line typed on the page takes out what cannot be true with it', async () => {
    await b.tutor.you.setSubject('Python', { level: 'solid' }, null)
    const page = b.store.withRole('about')!, { text, hash } = b.store.read(page)
    b.script.about = () => JSON.stringify({ kind: 'claim', pictures: null, subject: 'Python', knows: false, replaces: 1 })
    vi.useFakeTimers()
    try {
      await b.store.save(page, `${text}\n\nI have never written a line of Python.`, hash)
      await vi.advanceTimersByTimeAsync(5000)
    } finally { vi.useRealTimers() }
    await b.tutor.idle()
    expect(rows()).toEqual(['I have never written a line of Python.'])
  })
})

describe('forgetting', () => {
  const told = async () => {
    me()
    const page = await chat()
    reads(fact('I know Python', { kind: 'background' }), fact('I hate long derivations'))
    await b.say('By the way, I know Python well. And I really hate long derivations.', page)
    return page
  }
  test('it is not found again where it was said, and the chat itself stays as it is', async () => {
    const page = await told()
    expect(b.tutor.notes.search('derivations').length).toBeGreaterThan(0)
    const { action } = await b.tutor.you.remove(row('I hate long derivations').id)
    await b.tutor.idle()
    expect(b.tutor.notes.search('derivations')).toEqual([])
    expect(JSON.stringify(b.tutor.notes.recent())).not.toContain('derivations')
    expect(b.tutor.notes.search('Python').map((h) => h.text).join()).toContain('Python')
    expect(JSON.stringify(b.tutor.talk(page))).toContain('And I really hate long derivations.')
    b.script.router = () => JSON.stringify({ intent: 'question', confidence: 0.95 })
    await b.say('What is a mean?', page)
    expect(talked()).toContain('I know Python well')
    expect(talked()).not.toContain('derivations')
    await b.again()
    expect(b.tutor.notes.search('derivations')).toEqual([])
    await b.store.undo(action)
    expect(b.tutor.notes.search('derivations').length).toBeGreaterThan(0)
  })
  test('where it was said in other words is found by reading, and only that part goes', async () => {
    const page = await told()
    b.script.router = () => JSON.stringify({ intent: 'question', confidence: 0.95 })
    await b.say('Skip the pages of algebra for derivations, what is a mean?', page)
    b.script.traces = (t) => { const n = Number(/^(\d+)\. <message>Skip/m.exec(t)?.[1]); return JSON.stringify({ parts: [{ n, part: 'Skip the pages of algebra for derivations' }, { n, part: 'not in it' }] }) }
    await b.tutor.you.remove(row('I hate long derivations').id)
    await b.tutor.idle()
    expect(b.tutor.notes.search('derivations')).toEqual([])
    expect(b.tutor.notes.search('mean').map((h) => h.text).join()).toContain('what is a mean?')
  })
  test('neither what Meno said to it nor the name of the chat tells it', async () => {
    b.script.namer = () => '{"name":"Python and long derivations"}'
    const page = await told()
    b.script.router = () => JSON.stringify({ intent: 'command', confidence: 0.95 })
    b.script.talk = async (_, tools) => { await tools!.forget!({ lines: ['I hate long derivations'] }); return 'I have forgotten that you hate long derivations. Anything else?' }
    await b.say('Forget that I hate long derivations', page)
    expect(rows()).toEqual(['I know Python'])
    delete b.script.talk
    expect(b.tutor.notes.search('derivations')).toEqual([])
    b.script.router = () => JSON.stringify({ intent: 'question', confidence: 0.95 })
    await b.say('What is a mean?', page)
    expect(talked().slice(talked().indexOf('SO FAR'))).not.toContain('derivations')
    expect(talked()).toContain('Anything else?')
  })
  test('said again it counts again, also in what is found', async () => {
    const page = await told()
    await b.tutor.you.remove(row('I hate long derivations').id)
    b.clock += 60_000
    reads(fact('I hate long derivations'))
    await b.say('No really, I hate long derivations', page)
    expect(rows()).toContain('I hate long derivations')
    expect(b.tutor.notes.search('derivations').length).toBeGreaterThan(0)
    expect(b.tutor.notes.memory.forgotten()).toEqual([])
  })
  test('an import does not bring it back, and says so', async () => {
    await told()
    await b.tutor.you.remove(row('I hate long derivations').id)
    b.script.profile = () => JSON.stringify({ items: [{ text: 'I hate long derivations', kind: 'teach', basis: 'said', quote: 'I hate long derivations' }, { text: 'I like tables', kind: 'teach', basis: 'said', quote: 'I like tables' }, { text: 'Proofs bore me', kind: 'teach', basis: 'said', quote: 'Proofs bore me', forgot: true }] })
    b.script.router = () => JSON.stringify({ intent: 'profile_import', confidence: 0.95 })
    const said = parts(await b.say('- SAID: "I hate long derivations"\n- SAID: "I like tables"\n- SAID: "Proofs bore me"')).join('\n')
    expect(b.calls.findLast((c) => c.role === 'profile')!.text).toContain('FORGOTTEN:\n- <line>I hate long derivations</line>')
    expect(said).toContain('I like tables')
    expect(said).toContain('You removed “I hate long derivations”, “Proofs bore me” from About you before, so I left them out.')
  })
  test('a line deleted on the page is forgotten, and one typed over is not', async () => {
    await told()
    const page = b.store.withRole('about')!, line = (w: string) => linesOf(b.text(page)).find((l) => l.words === w)!.line
    const type = async (text: string) => { vi.useFakeTimers(); try { await b.store.save(page, text, b.store.read(page).hash); await vi.advanceTimersByTimeAsync(5000) } finally { vi.useRealTimers() } await b.tutor.idle() }
    await type(b.text(page).replace(line('I know Python'), line('I know Python').replace('Python', 'Python and Go')))
    expect(b.tutor.notes.memory.forgotten()).toEqual([])
    await type(b.text(page).replace(line('I hate long derivations'), 'Keep the maths short'))
    expect(b.tutor.notes.memory.forgotten()).toEqual([])
    await type(b.text(page).replace(line('Keep the maths short'), ''))
    expect(b.tutor.notes.memory.forgotten()).toEqual(['Keep the maths short'])
  })
  test('one that still waits to be kept is not kept any more', async () => {
    me()
    b.script.memory = () => new Error('down')
    await b.say('I hate long derivations', await chat())
    await b.tutor.notes.memory.forget([{ words: 'I hate long derivations' }], null)
    b.script.memory = () => JSON.stringify({ facts: [fact('I hate long derivations')] })
    await b.again()
    await b.tutor.idle()
    expect(rows()).toEqual([])
  })
  test('an ask to forget is done, and is not kept as something about them', async () => {
    const page = await told()
    b.script.router = undefined
    await b.say('Forget that I hate long derivations', page)
    expect(talked()).not.toContain('being kept beside your reply')
    expect(b.count('memory')).toBe(1)
    b.script.order = () => JSON.stringify({ do: 'forget', pages: [], lines: [2], sure: 1 })
    expect(parts(await b.say('Forget that I hate long derivations'))).toEqual(['Forgotten.'])
    expect(rows()).toEqual(['I know Python'])
  })
  test('taking off a subject or a goal hides nothing that is only about it', async () => {
    b.script.router = () => JSON.stringify({ intent: 'question', confidence: 0.95 })
    const page = await chat()
    await b.say('How do SQL joins work?', page)
    await b.say('What do they ask in an exam on pandas?', page)
    await b.tutor.you.setSubject('SQL', {}, null)
    await b.tutor.you.setGoal('ML exam', null)
    await b.tutor.you.remove(row('SQL').id)
    await b.tutor.you.remove('goal')
    const both = () => { for (const q of ['joins', 'pandas']) expect(b.tutor.notes.search(q).length).toBeGreaterThan(0) }
    both()
    await b.tutor.idle()
    both()
    await b.say('What is a mean?', page)
    expect(talked()).toContain('How do SQL joins work?')
  })
  test('forgotten while it is being kept, it is not kept, and the rest of the message is', async () => {
    me()
    const page = await chat()
    let go = () => {}
    const held = new Promise<void>((ok) => { go = ok })
    b.script.memory = async () => { await held; return JSON.stringify({ facts: [fact('I hate long derivations'), fact('Nurse', { kind: 'background' })] }) }
    await b.tutor.box(page, 'I am a nurse. By the way, I hate long derivations.', () => {})
    b.script.router = () => JSON.stringify({ intent: 'command', confidence: 0.95 })
    let had = ''
    b.script.talk = async (_, tools) => { had = await tools!.about_them!({}) as string; await tools!.forget!({ lines: ['I hate long derivations'] }); return 'Gone.' }
    await b.tutor.box(page, 'Forget that I hate long derivations', () => {})
    expect(had).toContain('By the way, I hate long derivations.')
    go()
    await b.tutor.idle()
    expect(rows()).toEqual(['Nurse'])
    expect(b.tutor.notes.memory.forgotten()).toEqual(['I hate long derivations'])
  })
  test('forgetting one thing about a subject refuses only that from an import', async () => {
    me()
    await b.say('I never learned SQL')
    await b.tutor.you.remove(row('I never learned SQL').id)
    expect(b.tutor.notes.memory.isForgotten('I use SQL every day at work', 'SQL', true)).toBeNull()
    expect(b.tutor.notes.memory.isForgotten('SQL is new to me', 'SQL', false)).toBe('I never learned SQL')
  })
  test('it can be taken back also when the line above it has changed since', async () => {
    await told()
    const { action } = await b.tutor.you.remove(row('I hate long derivations').id)
    await b.tutor.you.change(row('I know Python').id, { text: 'I know Python and Go' })
    expect(await b.store.undo(action)).toMatchObject({ failed: [] })
    expect(rows().sort()).toEqual(['I hate long derivations', 'I know Python and Go'])
    await b.store.redo()
    expect(rows()).toEqual(['I know Python and Go'])
  })
  test('what can no longer be taken back offers no undo', async () => {
    const page = await told(), undos = () => bits(page).flatMap((x) => (x.kind === 'did' ? [!!x.undo] : []))
    expect(undos()).toEqual([true, true])
    await b.tutor.you.remove(row('I hate long derivations').id)
    expect(undos()).toEqual([true, false])
  })
  test('which lines say the same', () => {
    expect(alike('I hate long derivations', 'i hate long derivation.')).toBe(true)
    expect(alike('I like long derivations', "I don't like long derivations")).toBe(false)
    expect(alike('I hate long derivations', 'What is a derivation?')).toBe(false)
    expect(alike('I hate long derivations', 'I know Python and I really hate very long derivations, sorry', true)).toBe(true)
  })
})

describe('what goes by it', () => {
  test('a plan passes over what they know, also before it runs, and comes back to it', async () => {
    const page = await chat()
    await b.say('plan Statistics, Classical ML', page)
    const known = () => b.tutor.study.shown()!.rows.map((r) => r.known)
    expect(known()).toEqual([false, false])
    const { action } = await b.tutor.you.setSubject('Statistics', { level: 'solid' }, null)
    expect(known()).toEqual([true, false])
    expect(b.tutor.study.words()).toContain('It begins with Classical ML')
    await b.tutor.startPlan(page, () => {})
    await b.store.undo(action)
    expect(known()).toEqual([false, false])
  })
  test('a subject they take off is also off a plan that has not begun', async () => {
    await b.tutor.you.setSubject('Statistics', { level: 'some' }, null)
    await b.say('plan Statistics, Classical ML', await chat())
    await b.tutor.you.remove(row('Statistics').id)
    expect(b.tutor.study.rows().map((r) => r.name)).toEqual(['Classical ML'])
  })
})

test('what is to be forgotten is looked for four times, and again once something can be read', async () => {
  me()
  reads(fact('I hate long derivations'))
  const page = await chat()
  await b.say('I hate long derivations', page)
  expect(rows()).toEqual(['I hate long derivations'])
  b.calls = []
  b.tutor.notes.memory.slow = [0, 0, 0]
  // A model that fails three times within a minute rests, so time goes on in between.
  b.script.traces = () => { b.clock += 61_000; return new ModelError('timeout') }
  await b.tutor.you.remove(row('I hate long derivations').id)
  for (let i = 0; i < 20; i++) { await new Promise((r) => setTimeout(r, 5)); await b.tutor.idle() }
  expect(b.count('traces')).toBe(4)
  // Until it was read for, what may tell of it stays hidden.
  expect(b.beside(page).join('\n')).toContain('derivations')
  const told = b.tutor.files.turns(page).find((u) => u.by === 'me')!
  expect(b.tutor.notes.memory.hides(told.id, 'I hate long derivations', told.at)).toBe(true)
  delete b.script.traces
  reads(fact('Numbers first'))
  await b.say('Numbers first please', page)
  await vi.waitFor(() => expect(b.count('traces')).toBe(5))
})
