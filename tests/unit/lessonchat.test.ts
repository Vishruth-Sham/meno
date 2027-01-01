/** The chat beside a lesson: what it is given, what it may do, and which chat is whose. */
import { expect, test } from 'vitest'
import { firstLesson } from '../../server/learn/samples.ts'
import { NOT_BESIDE_A_LESSON } from '../../server/scope.ts'
import { notebook } from './notebook.ts'

const b = notebook()
const lesson = async () => { await firstLesson(b.store, b.tutor.files, () => b.clock); return b.named('Scaling')! }
const ask = (chat: string, text: string, section: string | null = null, marked?: string) => b.tutor.box(chat, text, () => {}, null, 'typed', section, { ...(marked && { marked }) }).then(() => b.tutor.idle())

test('it is given the lesson and the page of it in view, and what is marked there; the main chat is not', async () => {
  const on = await lesson(), got: string[] = []
  b.script.talk = (t) => { got.push(t); return 'So.' }
  const chat = await b.tutor.chatNow(false, on), main = await b.tutor.chatNow(true)
  await ask(chat, 'what is this for?', 'Where people trip', 'the words they marked')
  await ask(main, 'what is this for?')
  expect(got[0]).toContain('THIS CHAT IS BESIDE A LESSON')
  expect(got[0]).toMatch(/Where people trip.*they are on this one/)
  expect(got[0]).toContain('the words they marked')
  expect(got[0]).not.toContain('Salaries run to')
  expect(got[0]).toContain('THIS CHAT IS FOR SHORT EXPLANATIONS')
  expect(got[1]).not.toContain('BESIDE A LESSON')
  expect(got[1]).not.toContain('SHORT EXPLANATIONS')
  expect(got[1]).not.toContain('Scaling')
})
test('a whiteboard asked for there is drawn from the page in view and what Meno says to draw, and one from the main chat is not', async () => {
  const on = await lesson(), got: string[] = []
  b.script.talk = async (_, tools = {}) => { await tools.draw!({ what: 'the first part of it', name: 'First part' }); return '' }
  b.script.board = (t) => { got.push(t); return '{"op":"text","x":0,"y":0,"text":"First"}' }
  await ask(await b.tutor.chatNow(false, on), 'put the solution on a whiteboard', 'Where people trip')
  await ask(await b.tutor.chatNow(true), 'put the solution on a whiteboard')
  expect(got[0]).toContain('The page of the lesson they are reading:\n## Where people trip')
  expect(got[0]).toContain('the first part of it')
  expect(got[0]).not.toContain('put the solution')
  expect(got[1]).not.toContain('lesson they are reading')
  expect(got[1]).toContain('put the solution')
})
test('a chat is of its lesson or of none, is used again while it is empty, and says so in the list', async () => {
  b.script.talk = () => 'So.'
  const on = await lesson(), chat = await b.tutor.chatNow(false, on), main = await b.tutor.chatNow(false)
  expect(main).not.toBe(chat)
  expect(await b.tutor.chatNow(true, on)).toBe(chat)
  await ask(chat, 'why?')
  expect(await b.tutor.chatNow(false, on)).toBe(chat)
  expect(await b.tutor.chatNow(true, on)).not.toBe(chat)
  expect(await b.tutor.chatNow(false)).toBe(main)
  expect(b.store.chats().map((c) => [c.id, c.lesson])).toEqual([[chat, on]])
  expect(b.store.read(on).text).not.toContain('why?')
  b.clock += 2 * 3600_000
  expect(await b.tutor.chatNow(false, on)).not.toBe(chat)
  await expect(b.tutor.chatNow(false, main)).rejects.toThrow(/not here/)
})
test('no lesson and no plan is made there, and what only a lesson has is nowhere else', async () => {
  const on = await lesson(), said: string[] = []
  b.script.talk = async (_, tools = {}) => { for (const n of [...NOT_BESIDE_A_LESSON, 'lesson_sources']) said.push(`${n} ${String(await tools[n]!({ what: 'x', topic: 'x' } as never))}`); return 'So.' }
  await ask(await b.tutor.chatNow(false, on), 'make a lesson')
  for (const s of said.slice(0, -1)) expect(s).toContain('Not from the chat beside a lesson')
  expect(said.at(-1)).not.toContain('no lesson beside')
  said.length = 0
  b.script.talk = async (_, tools = {}) => { said.push(String(await tools.lesson_sources!({}))); return 'So.' }
  await ask(await b.tutor.chatNow(true), 'the sources?')
  expect(said[0]).toContain('There is no lesson beside this chat')
})
test('once its lesson is in the trash it is a chat like the others', async () => {
  const on = await lesson(), got: string[] = []
  b.script.talk = (t) => { got.push(t); return 'So.' }
  const chat = await b.tutor.chatNow(false, on)
  await ask(chat, 'why?')
  await b.store.trash(on)
  await ask(chat, 'and now?')
  expect(got[1]).not.toContain('BESIDE A LESSON')
  expect(b.store.chats().find((c) => c.id === chat)!.lesson).toBeUndefined()
  // And not the one that goes on when they open Chat.
  expect(await b.tutor.chatNow(false)).not.toBe(chat)
})
