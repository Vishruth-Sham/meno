/** A few made-up lessons with a history, for the tests of the plan and the map. */
import type { Files } from '../server/learn/files.ts'
import { Exercise, type IdeaEvent } from '../server/learn/types.ts'
import type { Store } from '../server/store.ts'

const DAY = 86_400_000
export type Past = [idea: string, daysAgo: number, label: IdeaEvent['label'], cold?: boolean]
/** Every topic: a name, its ideas, and what happened to them. */
export const WORLD: { title: string; ideas: string[]; past: Past[] }[] = [
  { title: 'Scaling', ideas: ['Fit on train', 'Trees and order'], past: [['Fit on train', 20, 'right', true], ['Trees and order', 2, 'right', true]] },
  { title: 'Missing values', ideas: ['Why it is missing', 'Fill after the split'], past: [['Why it is missing', 6, 'right', true], ['Fill after the split', 3, 'told']] },
  { title: 'Trees', ideas: ['What a cut asks', 'Depth and overfitting'], past: [['What a cut asks', 1, 'right', false]] },
  { title: 'SQL joins', ideas: ['Rows that match nothing'], past: [] },
  { title: 'Gradient descent', ideas: ['Step size'], past: [] },
]
export const ideaId = (label: string): string => `k_${label.toLowerCase().replace(/\W+/g, '_')}`
export async function world(store: Store, files: Files, now: () => number, set: (t: number) => void = () => {}): Promise<Record<string, string>> {
  const pages: Record<string, string> = {}, today = now()
  const ask = (id: string, label: string, kind: 'question' | 'case', text: string) => Exercise.parse({ id, kind, checked: true, prompt: text, rubric: { essential: [{ id: 'e1', idea: ideaId(label), text: `the point of ${label.toLowerCase()}` }] }, askBack: `What is ${label.toLowerCase()}?`, hints: ['Look at one row.', 'Look at two rows.'], answer: `The point of ${label.toLowerCase()}.` })
  for (const t of WORLD) {
    // Pages are in the order they were made, to the millisecond.
    await new Promise((r) => setTimeout(r, 2))
    const page = (pages[t.title] = await store.createPage(t.title))
    await files.addIdeas(...t.ideas.map((label) => ({ id: ideaId(label), label, statement: `${label}, said in full`, home: page, prereqs: [], createdBy: 'test', createdAt: new Date(today).toISOString() })))
    const all = t.ideas.flatMap((label) => [ask(`x_${ideaId(label)}`, label, 'question', `${label}: what happens?`), ...[1, 2, 3].map((n) => ask(`x_${ideaId(label)}_${n}`, label, 'case', `Case ${n} of ${label.toLowerCase()}?`))])
    await files.putLesson(page, (l) => ({ ...l, topic: t.title, version: 1, status: 'ready', ideas: t.ideas.map(ideaId), opening: `Let’s look at ${t.title.toLowerCase()}.`, chain: t.ideas.map((x) => `x_${ideaId(x)}`), exercises: Object.fromEntries(all.map((x) => [x.id, x])), cases: Object.fromEntries(t.ideas.map((x) => [ideaId(x), [1, 2, 3].map((n) => `x_${ideaId(x)}_${n}`)])) }))
  }
  const past = WORLD.flatMap((t) => t.past.map((p) => ({ page: pages[t.title]!, p }))).sort((a, b) => b.p[1] - a.p[1])
  for (const { page, p: [label, ago, result, cold = false] } of past) {
    set(today - ago * DAY)
    await files.record({ idea: ideaId(label), where: 'lesson', exercise: `x_${ideaId(label)}_past`, checked: true, test: cold, page, thread: 't_past', session: null, entry: `e_${ideaId(label)}`, label: result, hints: cold || result !== 'right' ? 0 : 1, cold })
  }
  set(today)
  return pages
}
