/** What a line without a subject is about, and what goes along with a chat. */
import { expect, test } from 'vitest'
import { notebook, parts } from './notebook.ts'

const b = notebook()

test('“can you teach me” and “test me” are about what was just said, and not about a page', async () => {
  const id = await b.tutor.chatNow()
  await b.page('Linear and logistic regression')
  b.script.router = (t) => JSON.stringify(/<entry>(can you teach me|test me)/.test(t) ? { intent: /test/.test(t.split('<entry>')[1]!) ? 'command' : 'teach', topic: /events URL/.test(t) ? 'server-sent events' : null, confidence: 0.9 } : { intent: 'question', confidence: 0.9 })
  await b.tutor.box(id, 'what is the events URL in sse', () => {})
  await b.tutor.box(id, 'explain more, about the events URL', () => {})
  // Nothing but the chat itself goes along.
  for (const c of b.calls.filter((x) => x.role === 'talk' || x.role === 'router')) expect(c.text).not.toMatch(/regression|STUDY PLAN|WORK TOWARDS|NOTEBOOK/)
  // In a chat it is up to the one who answers, who has all of it in front of them.
  b.script.talk = async (t, tools = {}) => { await (/<person>test/.test(t.split('THEY SAY NOW:')[1]!) ? tools.start_test : tools.teach)!({ topic: /events URL/.test(t) ? 'server-sent events' : 'nothing' }); return '' }
  expect(parts(await b.say('test me', id))).toEqual(['I’m writing a quiz on Server-sent events.'])
  expect(parts(await b.say('can you teach me', id)).at(-1)).toBe('Pretend: server-sent events, explained.')
})
test('on a page, “teach me this page” is about the page, also after talking about something else', async () => {
  const on = await b.page('Bloom filters')
  b.script.router = () => JSON.stringify({ intent: 'question', lookup: true, confidence: 0.9 })
  await b.say('tell me the word for a clear sky', on)
  expect(b.calls.at(-1)!.role).toBe('teacher')
  b.script.router = () => JSON.stringify({ intent: 'teach', topic: null, page: true, confidence: 0.9 })
  await b.say('teach me this page', on)
  expect(b.calls.findLast((c) => c.role === 'explain')!.text).toMatch(/WHAT THEY HAVE IN FRONT OF THEM:[\s\S]*Bloom filters/)
})
