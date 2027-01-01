import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { answerTo, linesOf, looksLikeProfile, marked, remarked, sorted, type Raw } from '../../server/notes/about.ts'
import { ModelError } from '../../server/learn/gateway.ts'
import { notebook, parts } from './notebook.ts'

const b = notebook()
const about = () => b.store.withRole('about')!
const words = () => linesOf(b.text(about())).map((l) => l.words)
const me = () => { b.script.router = () => JSON.stringify({ intent: 'about_me', confidence: 0.95 }) }
/** All that is kept, but for what is only put aside until it is settled. */
const everything = () => b.store.db.all<{ name: string }>("select name from pragma_table_list where type = 'table' and schema = 'main' and name not in ('blob', 'sqlite_schema')").map((t) => JSON.stringify(b.store.db.all(`select * from "${t.name}"`))).join('\n')
const aside = () => b.store.db.all<{ id: string }>('select id from blob').map((r) => r.id)
/** The files themselves, where something deleted could still be read. */
const bytes = () => fs.readdirSync(b.root).filter((f) => f.startsWith('meno.db')).map((f) => fs.readFileSync(path.join(b.root, f), 'latin1')).join()

describe('the page about them', () => {
  test('a statement is kept in their words, silently, and the teacher follows it', async () => {
    me()
    expect((await b.say('Show me numbers before formulas')).map((e) => e.type)).toEqual(['entry'])
    expect(words()).toEqual(['Show me numbers before formulas'])
    expect(b.text(about())).toMatch(/^## You said\n\nShow me numbers before formulas <!-- meno:said 2026-06-01 teach #\w+ -->$/)
    expect(b.beside()).toEqual([])
    b.script.router = () => JSON.stringify({ intent: 'question', lookup: true, confidence: 0.9 })
    await b.say('variance, what is it')
    expect(b.calls.findLast((c) => c.role === 'teacher')!.text).toContain('HOW THEY WANT TO BE TAUGHT')
  })
  test('what they say they know is shown to them, and never told to the teacher', async () => {
    me()
    await b.say('I write SQL every day')
    expect(b.store.withRole('about')).toBeNull()
    await b.say('Backend engineer')
    expect(b.tutor.you.rows().filter((r) => r.group === 'subjects')).toMatchObject([{ what: 'line', from: 'said' }])
    expect(b.tutor.talk(b.home).sees).toEqual([])
    expect(b.tutor.notes.card()).not.toContain('SQL')
    b.script.order = () => JSON.stringify({ do: 'forget', pages: [], lines: [2], sure: 1 })
    b.script.router = () => JSON.stringify({ intent: 'command', confidence: 0.95 })
    expect(parts(await b.say('forget what I said about SQL'))).toEqual(['Forgotten.'])
    expect(b.tutor.you.rows().filter((r) => r.group === 'subjects')).toEqual([])
    expect(b.tutor.notes.recent().map((r) => r.text)).not.toContain('I write SQL every day')
  })
  test('forgetting is one thing that can be undone', async () => {
    me()
    for (const x of ['Backend engineer', 'Short answers please', 'I write SQL every day']) await b.say(x)
    const was = b.text(about())
    b.script.router = () => JSON.stringify({ intent: 'command', confidence: 0.95 })
    for (const lines of [[1], [2], [1, 2, 3], [3]]) {
      b.script.order = () => JSON.stringify({ do: 'forget', pages: [], lines, sure: 1 })
      expect(parts(await b.say('forget that'))).toEqual(['Forgotten.'])
      expect([...words(), ...b.tutor.notes.claims().map((c) => c.said)]).toHaveLength(3 - lines.length)
      expect(await b.store.undo()).toMatchObject({ failed: [] })
      expect(b.text(about())).toBe(was)
      expect(b.tutor.notes.claims()).toHaveLength(1)
      expect(b.tutor.notes.recent().map((r) => r.text)).toContain('Backend engineer')
    }
  })
  test('a line that turns an old one round takes its place, and others stay', async () => {
    me()
    await b.say('Backend engineer')
    await b.say('No pictures')
    expect(b.tutor.notes.pictures()).toBe('off')
    await b.say('Pictures are fine')
    expect(words()).toEqual(['Backend engineer', 'Pictures are fine'])
    expect(b.tutor.notes.pictures()).toBe('on')
  })
  test('lines typed on the page are read once they are saved, and read again when they change', async () => {
    me()
    await b.say('Backend engineer')
    const id = about()
    await b.store.save(id, `${b.text(id)}\n\n- no pictures please`, b.store.read(id).hash)
    expect(b.tutor.notes.pictures()).toBeNull()
    await b.tutor.idle()
    expect(b.tutor.notes.pictures()).toBe('off')
    await b.store.save(id, b.text(id).replace('no pictures please', 'pictures are fine'), b.store.read(id).hash)
    expect(b.tutor.notes.pictures()).toBeNull()
    await b.tutor.idle()
    expect(b.tutor.notes.pictures()).toBe('on')
    const n = b.count('about')
    await b.store.save(id, b.text(id).replace(/.*pictures.*/, ''), b.store.read(id).hash)
    await b.tutor.idle()
    expect(b.tutor.notes.pictures()).toBeNull()
    expect(b.count('about')).toBe(n)
  })
  test('a plan or a mood is kept nowhere but where it was typed', async () => {
    me()
    b.script.about = () => JSON.stringify({ kind: 'other' })
    await b.say('I am tired')
    expect(b.store.withRole('about')).toBeNull()
    expect(b.store.all()).toHaveLength(1)
    expect(b.beside()[0]).toBe('me: I am tired')
  })
  test('marks', () => {
    const l = marked('I know C++ & "SQL" -- well', '2026-01-02', { kind: 'claim', subject: 'C++ -- & SQL', knows: false, from: 'import' })
    expect(linesOf(l)[0]).toMatchObject({ words: 'I know C++ & "SQL" -- well', read: { kind: 'claim', subject: 'C++ -- & SQL', knows: false, from: 'import' } })
    const typed = linesOf(`${l} and more`)[0]!
    expect(typed).toMatchObject({ words: 'I know C++ & "SQL" -- well and more', read: null })
    expect(linesOf(remarked(typed.line, '2026-01-03', { kind: 'teach' }))[0]).toMatchObject({ words: typed.words, read: { kind: 'teach', on: '2026-01-03' } })
    expect(linesOf('# Head\n\n---\n\n- [ ] one')).toHaveLength(1)
  })
})

const PASTE = 'How I have asked to be taught\nSAID: "show me numbers before formulas" (May)\nSAID: "no pictures"\nGUESS: likes short answers\nMy background\nSAID: "I think in database indexes"\nSAID: my wife is a doctor\nGUESS: curious and quick\nWhat I know\nSAID: "I write SQL daily"\nWorking towards\nSAID: "exam in January"'
const items = (...more: object[]) => JSON.stringify({ items: [
  { text: 'Show me numbers before formulas', kind: 'teach', basis: 'said', quote: 'show me numbers before formulas' },
  { text: 'No pictures', kind: 'teach', basis: 'said', quote: 'never any pictures', pictures: 'off' },
  { text: 'Keep it short', kind: 'teach', basis: 'guess' },
  { text: 'I think in database indexes', kind: 'background', basis: 'said', quote: 'I think in database indexes' },
  { text: 'My wife is a doctor', kind: 'background', basis: 'said', quote: 'my wife is a doctor' },
  { text: 'Curious and quick', kind: 'background', basis: 'guess' },
  { text: 'I write SQL daily', kind: 'claim', basis: 'said', quote: 'I write SQL daily', subject: 'SQL', knows: true },
  { text: 'Exam in January', kind: 'goal', basis: 'said', quote: 'exam in January' }, ...more] })

describe('a profile from another AI', () => {
  test('the prompt, the list, and nothing kept before a yes', async () => {
    expect(parts(await b.say('What should I ask ChatGPT about me?'))[1]).toContain('Start every line with SAID or GUESS')
    b.script.profile = () => items()
    const list = parts(await b.say(PASTE))
    expect(list[1]).toBe('1. Show me numbers before formulas\n2. No pictures (not clear if you said this)\n3. Keep it short (a guess)\n4. I think in database indexes\n5. I write SQL daily')
    expect(b.store.withRole('about')).toBeNull()
    expect(b.beside().at(-1)).toContain('4. I think in database indexes')
    // Neither the paste nor the list is in anything that goes into the history.
    expect(everything()).not.toMatch(/database indexes|my wife/)
    expect(parts(await b.say('all but 3'))).toEqual(['Added four lines about you. It also says what you are working towards. I left that out.'])
    expect(words()).toEqual(['Show me numbers before formulas', 'No pictures', 'I think in database indexes'])
    expect(b.tutor.notes.pictures()).toBe('off')
    expect(b.tutor.you.rows().filter((r) => r.group === 'subjects')).toHaveLength(1)
    expect(b.beside().join()).not.toContain('Keep it short')
    expect(aside()).toEqual([])
    // One action takes all of it back.
    await b.store.undo()
    expect(words()).toEqual([])
    expect(b.tutor.you.rows().filter((r) => r.group === 'subjects')).toEqual([])
  })
  test('a line can be corrected, and then the list is asked again', async () => {
    b.script.profile = () => items()
    await b.say(PASTE)
    const next = parts(await b.say('3 should say "keep it under a page"'))
    expect(next[1]).toContain('3. keep it under a page\n4.')
    expect(b.beside().filter((x) => x.includes('database indexes'))).toHaveLength(1)
    await b.say('only 3 and 4')
    expect(words()).toEqual(['keep it under a page', 'I think in database indexes'])
  })
  test('no, something else, or a week: nothing is kept', async () => {
    b.script.profile = () => items()
    await b.say(PASTE)
    expect(parts(await b.say('no'))).toEqual(['Nothing was saved.'])
    await b.say(PASTE)
    await b.say('buy milk')
    expect(parts(await b.say('yes'))).not.toContain('Added')
    await b.say(PASTE)
    b.clock += 8 * 24 * 3600_000
    await b.again()
    await b.tutor.idle()
    expect(b.store.withRole('about')).toBeNull()
    expect(aside()).toEqual([])
    expect(b.beside().join()).not.toContain('database indexes')
  })
  test('one that only the model recognised is kept apart just the same', async () => {
    b.script.router = () => JSON.stringify({ intent: 'profile_import', confidence: 0.95 })
    b.script.profile = () => JSON.stringify({ items: [{ text: 'Keep it short', kind: 'teach', basis: 'unmarked' }] })
    await b.say('You are a nurse with a zebra farm. You like it short.')
    expect(everything()).not.toContain('zebra')
    await b.say('no')
    expect(bytes()).not.toContain('zebra')
    expect(aside()).toEqual([])
  })
  test('one that could not be read is not left lying about', async () => {
    b.script.profile = () => new ModelError('timeout')
    expect(parts(await b.say(PASTE))).toEqual(['I could not read that just now, and I have not kept it. Paste it again later.'])
    expect(aside()).toEqual([])
    await b.tutor.files.entry(b.home, null, PASTE, 'typed', { apart: 'A profile from another AI' })
    await b.again()
    expect(aside()).toEqual([])
  })
  test('an old line that was only taken for a profile stays as it is at launch', async () => {
    for (const text of ['I am a nurse, that is all', 'long '.repeat(600)]) {
      const { entry } = await b.tutor.files.entry(b.home, null, text, 'typed')
      await b.tutor.files.took(entry, { takenAs: 'profile_import', by: 'model' })
    }
    const was = b.beside()
    await b.again()
    expect(b.beside()).toEqual(was)
    expect([...b.tutor.files.entries.values()].map((e) => b.tutor.files.wordsOf(e.id)?.length)).toEqual([25, 3000])
  })
  test('one typed with no model there is put to them when it can be read', async () => {
    b.script.router = () => new ModelError('offline')
    await b.say('You are a nurse with a zebra farm.')
    b.script.router = () => JSON.stringify({ intent: 'profile_import', confidence: 0.95 })
    b.script.profile = () => JSON.stringify({ items: [{ text: 'Keep it short', kind: 'teach', basis: 'unmarked' }] })
    await b.again()
    await b.tutor.idle()
    expect(everything()).not.toContain('zebra')
    expect(b.beside().at(-1)).toContain('1. Keep it short')
    await b.say('yes')
    expect(words()).toEqual(['Keep it short'])
  })
  test('what waits for a yes out of sight is still waiting after another line', async () => {
    b.script.profile = () => JSON.stringify({ items: [{ text: 'No pictures', kind: 'teach', basis: 'unmarked' }] })
    await b.say(PASTE)
    for (const t of ['yes', 'milk on friday']) await b.tutor.box(b.home, t, () => {}, null, 'typed', null, { unseen: true })
    expect(about()).toBeFalsy()
    await b.say('yes')
    expect(words()).toEqual(['No pictures'])
  })
  test('two lines against the same old one are both saved', async () => {
    b.script.profile = () => JSON.stringify({ items: [{ text: 'No pictures', kind: 'teach', basis: 'unmarked' }] })
    await b.say(PASTE)
    await b.say('yes')
    b.script.profile = () => JSON.stringify({ items: [{ text: 'Pictures are fine', kind: 'teach', basis: 'unmarked', against: 1 }, { text: 'Draw things', kind: 'teach', basis: 'unmarked', against: 1 }] })
    await b.say(PASTE)
    await b.say('yes')
    expect(words()).toEqual(['Pictures are fine', 'Draw things'])
  })
  test('what they told Meno themselves is never replaced by an import', async () => {
    me()
    await b.say('Pictures are fine')
    b.script.profile = () => JSON.stringify({ items: [{ text: 'No pictures', kind: 'teach', basis: 'said', quote: 'no pictures', pictures: 'off', against: 1 }] })
    expect(parts(await b.say(PASTE)).join(' ')).toContain('goes against your own words: “Pictures are fine”')
    expect(words()).toEqual(['Pictures are fine'])
  })
  test('what may be put to them', () => {
    const raw = (text: string, more: Partial<Raw> = {}): Raw => ({ text, kind: 'teach', basis: 'unmarked', quote: null, subject: null, knows: null, pictures: null, against: null, ...more })
    const r = sorted(Array.from({ length: 9 }, (_, i) => raw(`Way ${i}`)), '', [])
    expect([r.items.length, r.more]).toEqual([6, 3])
    expect(sorted([raw('His knowledge is uneven'), raw('Has ADHD'), raw('Way', { kind: 'leave_out' })], '', []).items).toEqual([])
    expect(looksLikeProfile('SAID: a\n- GUESS: b')).toBe(false)
    expect(looksLikeProfile('- SAID: a\n- GUESS: b\n1. SAID c')).toBe(true)
  })
  test.each([
    ['yes', { do: 'yes' }], ['Yes, save it.', { do: 'yes' }], ['no thanks', { do: 'no' }], ['all but 3', { do: 'some', keep: [1, 2, 4] }], ['everything except 1 and 2', { do: 'some', keep: [3, 4] }],
    ['only 1 and 4', { do: 'some', keep: [1, 4] }], ['1, 2, and 3', { do: 'some', keep: [1, 2, 3] }], ['only 9', null], ['all but the last one', { do: 'some', keep: [1, 2, 3] }], ['not the last two', { do: 'some', keep: [1, 2] }], ['only the first', { do: 'some', keep: [1] }], ['2 should say I like SQL', { do: 'say', n: 2, text: 'I like SQL' }], ['no idea what a tree is', null], ['what is 2?', null], ['yes but why', null],
  ])('%s', (text, want) => { expect(answerTo(text, 4)).toEqual(want) })
})
