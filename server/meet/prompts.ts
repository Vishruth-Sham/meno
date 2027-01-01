/** What the model is told that gets to know somebody. */
import { quoted } from '../learn/prompts.ts'
import { prompt } from '../prompts.ts'

const Meet = prompt('getting-to-know/first-questions')
export const MEET = Meet('instructions')

export const meetMsg = (o: { today: string; rows: string[]; known: string[]; open: string[]; said: { by: 'me' | 'meno'; text: string }[]; now: string; paste: boolean; shown: boolean; forgotten?: string[] }): string => [
  Meet('today', { today: o.today }),
  Meet('list', { rows: o.rows.join('\n') || '(empty)' }),
  o.known.length ? Meet('they also once said', { known: o.known.map((k) => `- ${quoted('line', k)}`).join('\n') }) : '',
  Meet('open', { open: o.open.join(', ') || '(nothing)' }),
  o.said.length ? Meet('so far', { said: o.said.map((u) => (u.by === 'me' ? quoted('person', u.text.slice(0, 2000)) : `Meno: ${u.text.slice(0, 600)}`)).join('\n') }) : '',
  o.shown ? Meet('they see the list') : '',
  o.forgotten?.length ? Meet('forgotten', { lines: o.forgotten.map((k, i) => `${i + 1}. ${quoted('line', k)}`).join('\n') }) : '',
  o.paste ? Meet('they pasted', { words: quoted('paste', o.now.slice(0, 40_000)) }) : Meet('they say now', { words: quoted('person', o.now.slice(0, 20_000)) }),
].filter(Boolean).join('\n\n')
