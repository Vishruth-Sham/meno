/** A whole set on the real client against a pretend API that keeps the beginning of a question as the real one does, to see what is asked and how much of it. The sizes are given, and nothing here says what a real lesson takes. */
import { compose, type Brief, type Done, type Together } from '../server/lessons/compose.ts'
import { ApiModels, type Writer } from '../server/lessons/models.ts'
import type { Spend, Used } from '../server/lessons/spend.ts'
import { pretendApi, type Bill } from './pretendCredits.ts'
import { FACT, IDEAS, PAGE, pretendRun, type Script } from './pretendLessons.ts'

const SECTIONS = 7
/** As long as one that was really made: about ninety thousand letters. */
const LONG = `${FACT.join('\n\n')}\n\n${Array.from({ length: 64 }, (_, i) => `Words of block ${i}, ${'as they stand in a lesson, '.repeat(7)}and so on.`).join('\n\n')}`
export const SHORT = 'What it covers, and the names and signs it uses. '.repeat(20)
export type Lesson = { bills: Bill[]; used: { role: string; used: Used }[]; done: Done }
export async function setCost(lessons: number, writer: Writer = 'opus'): Promise<Lesson[]> {
  const script: Script = { write: () => LONG, change: () => '=====REPLACE 1.5=====\nWords that were put right.', tail: () => `=====SUMMARY=====\n${SHORT}\n=====IDEAS=====\n${IDEAS}`, review: () => ({ findings: [{ section: 1, kind: 'wrong', line: 'Words of block 0', what: 'Not so.' }], backed: [] }) }
  const api = await pretendApi(() => 'fine', script, { real: () => 0, out: 200 }, 5), all: Lesson[] = [], names = Array.from({ length: lessons }, (_, i) => `Lesson ${i + 1}`)
  let used: Lesson['used'] = []
  const roles = new Map<string, string>()
  const spend = { begin: (_: string, role: string) => { const id = String(roles.size); roles.set(id, role); return Promise.resolve(id) }, settle: (id: string, _: string, u: Used) => { used.push({ role: roles.get(id)!, used: u }); return Promise.resolve() } } as unknown as Spend
  try {
    for (const [at, topic] of names.entries()) {
      const from = api.bills.length, kept = new Map<string, unknown>(), brief: Brief = { topic, shown: [], unknown: [], notes: '' }
      const set: Together = { title: 'All of it', kind: 'lesson', parts: ['Idea'], at, rows: names.map((name, i) => ({ name, line: 'What it is about.', page: i < at ? `p_${i}` : null, short: all[i]?.done.summary ?? '' })) }
      used = []
      const done = await compose({ models: Object.assign(new ApiModels(spend, topic, undefined, api.client), { page: (url: string) => Promise.resolve({ url, title: 'A page', text: `${PAGE}\n${'More words of it. '.repeat(3000)}` }) }), writer, brief, set, run: pretendRun, sites: [], sources: [], there: [], taken: [], ideas: [], right: (id) => id, agreed: Array.from({ length: SECTIONS }, (_, i) => ({ title: `Section ${i + 1}`, text: 'it' })), kept: { get: (k) => kept.get(k), put: async (k, v) => { kept.set(k, v) } }, wrote: async () => {}, on: () => {}, step: async () => {} })
      all.push({ bills: api.bills.slice(from), used, done })
    }
    return all
  } finally { await api.close() }
}
