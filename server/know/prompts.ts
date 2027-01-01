import { quoted } from '../learn/prompts.ts'
import { prompt } from '../prompts.ts'

/** Reads a chat once it is quiet, and says in a few lines what came out of it. */
const Jotter = prompt('chat-memory/after-a-chat'), Gather = prompt('chat-memory/gather-topics')
export const JOTTER = Jotter('instructions')

export const jotterMsg = (o: { topics: string[]; lines: { line: string; kind: string; at: string }[]; forgotten: string[]; name: string; date: string; messages: { by: 'me' | 'meno'; text: string }[] }) => [
  Jotter('topics', { topics: o.topics.map((t, i) => `${i + 1}. ${quoted('topic', t)}`).join('\n') || '(none)' }),
  Jotter('lines', { lines: o.lines.map((l, i) => `${i + 1}. ${l.kind}, ${l.at.slice(0, 10)}: ${quoted('line', l.line)}`).join('\n') || '(none)' }),
  ...(o.forgotten.length ? [Jotter('forgotten', { forgotten: o.forgotten.map((l) => `- ${quoted('forgotten', l)}`).join('\n') })] : []),
  Jotter('the chat', { name: quoted('name', o.name), date: o.date, messages: o.messages.map((m, i) => `${i + 1}. ${m.by === 'me' ? quoted('person', m.text) : quoted('meno', m.text)}`).join('\n') }),
].join('\n\n')

/** Says which subject each topic is a part of, so that many topics can be shown together. */
export const GATHER = Gather('instructions')
export const gatherMsg = (subjects: string[], topics: { name: string; line: string }[]) => Gather('message', { subjects: subjects.map((s) => `- ${quoted('subject', s)}`).join('\n') || '(none)', topics: topics.map((t, i) => `${i + 1}. ${quoted('topic', t.name)}${t.line && ` ${quoted('line', t.line)}`}`).join('\n') })
