/** Several chats that are answered at the same time. */
import { expect, test, vi } from 'vitest'
import type { BoxEvent } from '../../shared/api.ts'
import { notebook, parts } from './notebook.ts'

const b = notebook()
/** What was said last, for a script that does something else for each chat. */
const now = (t: string) => t.slice(t.lastIndexOf('THEY SAY NOW:'))
const gate = () => { let open = () => {}; const shut = new Promise<void>((r) => { open = r }); return { open, shut } }
const said = (id: string) => b.tutor.talk(id).threads.flatMap((t) => t.turns).filter((u) => u.by === 'meno').map((u) => u.text.join(' '))
const made = () => b.store.db.all<{ entry: string; tool: string; action: string | null }>('select entry, tool, action from tool_call order by rowid')
const two = async () => { const a = await b.tutor.chatNow(true); await b.store.nameChat(a, 'A'); await b.tutor.files.entry(a, null, 'x', 'typed'); return [a, await b.tutor.chatNow(true)] as const }

test('a second chat is answered while the first one still writes, and within one chat it goes in order', async () => {
  const [one, other] = await two(), slow = gate(), order: string[] = []
  b.script.talk = async (t) => { const s = now(t); if (s.includes('long')) await slow.shut; const n = /long|short|after/.exec(s)![0]; order.push(n); return `This is ${n}.` }
  const first = b.tutor.box(one, 'long please', () => {}), next = b.tutor.box(one, 'after that', () => {}), out: BoxEvent[] = []
  await b.tutor.box(other, 'short please', (e) => out.push(e))
  expect(parts(out)).toEqual(['This is short.'])
  expect(said(one)).toEqual([])
  slow.open()
  await Promise.all([first, next])
  expect(order).toEqual(['short', 'long', 'after'])
  expect(said(one)).toEqual(['This is long.', 'This is after.'])
})
test('what each of them makes is its own: the page, the line, and what undo takes back', async () => {
  const [one, other] = await two(), both = gate()
  let here = 0
  b.script.talk = async (t, tools = {}) => {
    const n = /red|blue/.exec(now(t))![0]
    if (now(t).includes('undo')) return tools.undo!({})
    if (++here === 2) both.open()
    await both.shut
    for (let i = 1; i <= 5; i++) await tools.write_page!({ title: `${n} ${i}`, text: `All ${n}` })
    return `Made ${n}.`
  }
  await Promise.all([b.tutor.box(one, 'five red', () => {}), b.tutor.box(other, 'five blue', () => {})])
  expect(said(one)).toEqual(['Made red.'])
  expect(said(other)).toEqual(['Made blue.'])
  for (const n of ['red', 'blue']) for (let i = 1; i <= 5; i++) expect(b.text(b.named(`${n} ${i}`)!)).toBe(`All ${n}`)
  const all = made()
  expect(all).toHaveLength(10)
  expect(new Set(all.map((c) => c.action)).size).toBe(10)
  const entry = (id: string) => b.tutor.talk(id).threads[0]!.turns.findLast((u) => u.by === 'meno')!.entry!
  for (const [id, n] of [[one, 'red'], [other, 'blue']] as const) expect(b.store.madeFor(entry(id)).map((p) => b.store.read(p).title).sort()).toEqual([1, 2, 3, 4, 5].map((i) => `${n} ${i}`))
  await b.tutor.box(one, 'undo red', () => {})
  expect(b.named('red 5')).toBeUndefined()
  expect(b.named('blue 5')).toBeDefined()
})
test('two that want the same name for a page do not both get it', async () => {
  const [one, other] = await two(), got: string[] = []
  b.script.talk = async (_, tools = {}) => { got.push(await tools.write_page!({ title: 'Same', text: 'x' })); return 'So.' }
  await Promise.all([b.tutor.box(one, 'a', () => {}), b.tutor.box(other, 'b', () => {})])
  expect(b.store.all().filter((p) => p.title === 'Same')).toHaveLength(1)
  expect(got.filter((g) => g.includes('There is a page called “Same” already'))).toHaveLength(1)
})
test('stopping one leaves the other to finish, and the one that was stopped does nothing more', async () => {
  const [one, other] = await two(), slow = gate()
  let late = ''
  b.script.talk = async (t, tools = {}) => {
    const n = /red|blue/.exec(now(t))![0]
    await slow.shut
    const got = await tools.write_page!({ title: n, text: 'x' })
    if (n === 'red') late = got
    return `Made ${n}.`
  }
  let entry = ''
  const first = b.tutor.box(one, 'red', (e) => { if (e.type === 'entry') entry = e.entry }), second = b.tutor.box(other, 'blue', () => {})
  await vi.waitFor(() => expect(b.count('talk')).toBe(2))
  b.tutor.cancel(entry)
  slow.open()
  await Promise.all([first, second])
  await vi.waitFor(() => expect(late).toContain('They stopped this'))
  expect(said(other)).toEqual(['Made blue.'])
  expect(b.named('red')).toBeUndefined()
  expect(b.named('blue')).toBeDefined()
})
test('looking something up does not wait for what another chat is changing', async () => {
  const [one, other] = await two(), slow = gate()
  const act = b.store.act.bind(b.store)
  b.store.act = async (...a) => { if (a[0].includes('slow one')) await slow.shut; return act(...a) }
  b.script.talk = async (t, tools = {}) => (now(t).includes('make') ? tools.write_page!({ title: 'slow one', text: 'x' }) : `Got ${(await tools.list_pages!({})).length > 0}.`)
  const first = b.tutor.box(one, 'make it', () => {})
  await vi.waitFor(() => expect(b.count('talk')).toBe(1))
  await b.tutor.box(other, 'look', () => {})
  expect(said(other)).toEqual(['Got true.'])
  slow.open()
  await first
  expect(b.named('slow one')).toBeDefined()
})
test('two whiteboards are drawn at the same time', async () => {
  const [one, other] = await two(), both = gate()
  let here = 0
  b.script.talk = async (t, tools = {}) => { await tools.draw!({ what: `a ${/red|blue/.exec(now(t))![0]} box` }); return '' }
  b.script.board = async () => { if (++here === 2) both.open(); await both.shut; return '{"op":"say","text":"Here."}\n' }
  await Promise.all([b.tutor.box(one, 'draw red', () => {}), b.tutor.box(other, 'draw blue', () => {})])
  expect(here).toBe(2)
  expect(b.store.all().filter((p) => /(red|blue) box$/i.test(p.title))).toHaveLength(2)
})
test('an outline that takes a while keeps nobody else from having something made', async () => {
  const [one, other] = await two(), slow = gate()
  let begun = false
  // This notebook has nobody who writes lessons, which would end it at once.
  Object.assign(b.tutor, { costs: () => 'nothing' })
  b.tutor.outlines.make = async () => { begun = true; await slow.shut; throw new Error('enough') }
  b.script.talk = async (t, tools = {}) => { await (now(t).includes('outline') ? tools.make_outline!({ what: 'x' }) : tools.write_page!({ title: 'Quick', text: 'x' })); return 'So.' }
  const first = b.tutor.box(one, 'outline', () => {})
  await vi.waitFor(() => expect(begun).toBe(true))
  await b.tutor.box(other, 'page', () => {})
  expect(b.named('Quick')).toBeDefined()
  slow.open()
  await first
})
test('one that waits for what another chat is changing stops at once, and does nothing', async () => {
  const [one, other] = await two(), slow = gate(), act = b.store.act.bind(b.store)
  b.store.act = async (...a) => { if (a[0].includes('slow one')) await slow.shut; return act(...a) }
  b.script.talk = (t, tools = {}) => tools.write_page!({ title: now(t).includes('first') ? 'slow one' : 'never', text: 'x' })
  let entry = ''
  const first = b.tutor.box(one, 'first', () => {})
  await vi.waitFor(() => expect(b.count('talk')).toBe(1))
  const second = b.tutor.box(other, 'second', (e) => { if (e.type === 'entry') entry = e.entry })
  await vi.waitFor(() => expect(b.count('talk')).toBe(2))
  b.tutor.cancel(entry)
  await second
  slow.open()
  await first
  expect(b.named('slow one')).toBeDefined()
  expect(b.named('never')).toBeUndefined()
})
test('two chats that draw on the same whiteboard take turns', async () => {
  const [one, other] = await two()
  b.script.talk = async (_, tools = {}) => { await tools.draw!({}); return '' }
  await b.tutor.box(one, 'a board', () => {})
  const board = b.store.all().find((p) => b.store.boardOf(p.id))!.id
  let on = 0, most = 0
  b.script.talk = async (_, tools = {}) => { await tools.on_board!({ board, what: 'draw a box' }); return '' }
  b.script.board = async () => { most = Math.max(most, ++on); await new Promise((r) => setTimeout(r, 30)); on--; return '{"op":"say","text":"Here."}\n' }
  await Promise.all([b.tutor.box(one, 'on it', () => {}), b.tutor.box(other, 'on it', () => {})])
  expect(b.count('board')).toBe(2)
  expect(most).toBe(1)
})
