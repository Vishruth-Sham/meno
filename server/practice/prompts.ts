/** What the models are told about Practice. Change `VERSION` with any of it: it is kept with each question. */
import { quoted } from '../learn/prompts.ts'
import { prompt } from '../prompts.ts'
import type { Form } from '../../shared/practice.ts'

export const VERSION = 'practice1@1'

const Maker = prompt('practice/write-questions')
export const MAKER = Maker('instructions')

export type Want = { n: number; topic?: string; label: string; statement: string; /** How it was asked the last time, which it is not again. */ not: Form | null; /** Only where they have to come up with it themselves. */ own: boolean; before: string[] }
const wants = (all: Want[]) => all.map((w) => `${w.n}. ${w.topic ? `${quoted('topic', w.topic)} ` : ''}${w.label}: ${w.statement}${w.own ? ` ${Maker('only write or chart')}` : w.not ? ` ${Maker('not in this form', { form: w.not })}` : ''}${w.before.length ? ` ${Maker('asked before', { asked: w.before.map((b) => quoted('asked', b)).join(' ') })}` : ''}`).join('\n')
const NO_PICTURES = Maker('they want no pictures')
/** The first time on a topic: what belongs to it is worked out as well. */
export const firstMsg = (topic: string, known: { label: string; statement: string }[], first: number[], count: number, pictures: boolean) => [
  Maker('topic', { topic: quoted('topic', topic) }), Maker('known ideas', { known: known.map((k, i) => `${i + 1}. ${k.label}: ${k.statement}`).join('\n') || '(none)' }),
  ...(first.length ? [Maker('ask these first', { first: first.join(', ') })] : []), ...(pictures ? [] : [NO_PICTURES]),
  Maker('list the parts', { count }),
].join('\n\n')
export const againMsg = (topic: string | null, parts: Want[], pictures: boolean) => [
  ...(topic ? [Maker('topic', { topic: quoted('topic', topic) })] : []), Maker('parts', { parts: wants(parts) }), ...(pictures ? [] : [NO_PICTURES]), parts.length === 1 ? Maker('write one question') : Maker('write several questions', { count: parts.length }),
].join('\n\n')

const Checker = prompt('practice/check-questions')
export const CHECKER = Checker('instructions')
export const checkMsg = (questions: object[]) => Checker('message', { questions: questions.map((q, i) => JSON.stringify({ n: i + 1, ...q })).join('\n') })
