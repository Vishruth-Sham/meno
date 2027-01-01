import { JOTTER } from '../know/prompts.ts'
import { quoted } from '../learn/prompts.ts'
import { prompt } from '../prompts.ts'

const Sitting = prompt('pdf/after-a-chat'), Record = prompt('pdf/notes-on-it')
/** A chat beside a PDF is read once, for what is kept of them and for the notes on that PDF. */
export const SITTING = Sitting('instructions', { after_a_chat: JOTTER })
export const sittingMsg = (o: { name: string; notes: string[]; stuck: string[]; pages: { n: number; text: string }[] }) => Sitting('message', {
  name: quoted('name', o.name), notes: o.notes.map((l) => `- ${quoted('note', l)}`).join('\n') || '(none)', stuck: o.stuck.map((l, i) => `${i + 1}. ${quoted('line', l)}`).join('\n') || '(nothing)',
  pages: o.pages.map((p) => `Page ${p.n}:\n${quoted('pdf', p.text)}`).join('\n') || '(they could not be read)',
})

/** What stands with a highlight or a question: the notes on this PDF, and how to say which of them were of use. */
export const record = (o: { name: string; lines: string }) => Record('notes', { lines: o.lines })
