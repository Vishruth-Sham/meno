/** A lesson made by nobody, so the whole way from a topic to a page can be tested without a model or a key. */
import { ModelError } from '../server/learn/gateway.ts'
import type { Maker, Settings } from '../server/lessons/jobs.ts'
import type { LessonModels } from '../server/lessons/models.ts'
import type { Runner } from '../server/lessons/run.ts'
import type { Spend } from '../server/lessons/spend.ts'

export const FACT = ['A tree asks one yes or no question at a time.', 'Every question sends each row to one of two sides.', 'A tree that grows freely fits every training row.', 'Never score a tree on the rows it was trained on.']
export const PRIMARY = 'https://scikit-learn.org/stable/modules/tree.html'
export const PAGE = [...FACT, ...Array.from({ length: 40 }, (_, i) => `This is filler line number ${i} of the page and says nothing else.`)].join('\n')
export const IDEAS = 'Splits | A tree splits rows by questions |\nGrowing freely | A free tree fits its training rows |'
export const SUMMARY = 'Explains how a tree splits, one question at a time, and why one that grows freely fits every row it was trained on. A row is x. The example has 4 rows.'
/** The page of the lesson, by section. */
export const PAGES: Record<string, string> = { 'The idea': `Picture a row. ${FACT[0]}\n\n${FACT[1]}`, 'Where people trip': FACT[2]!, 'In real work': FACT[3]! }
/** Runs nothing: what it says it printed is what the code has between the brackets. */
export const pretendRun: Runner = async (parts) => parts.map((c) => (c.includes('broken') ? { out: '', plots: [], error: 'NameError: broken' } : { out: /print\((.*)\)/.exec(c)?.[1] ?? '', error: '', plots: c.includes('plot(') ? [{ title: 'Rows', x: 'km', y: 'late', notes: '', points: [{ name: 'rows', at: [[1, 2], [3, 4]] }], lines: [], bars: [] }] : [] }))

const SECTION = /^=====SECTION (\d+): (.*)=====$/gm
/** The sections in a question, by their titles, without what the machine put there. */
export const sectionsIn = (t: string): { n: number; title: string; body: string }[] => { t = t.replace(/^<draft>/gm, ''); const all = [...t.matchAll(SECTION)]; return all.map((m, i) => ({ n: Number(m[1]), title: m[2]!, body: t.slice(m.index + m[0].length, all[i + 1]?.index).replace(/\n(?:FOUND:|YOU WERE INTERRUPTED)[\s\S]*/, '').replace(/^IT (?:PRINTED:\n.*|DREW: .*|FAILED: .*)\n?/gm, '').replaceAll('‹', '<').trim() })) }
const agreedIn = (t: string): { n: number; title: string }[] => [...(/ITS OUTLINE, as it was agreed on[\s\S]*?\n<sections>([\s\S]*?)<\/sections>/.exec(t)?.[1] ?? '').matchAll(/^(\d+)\. (.+?)(?:: .*)?$/gm)].map((m) => ({ n: Number(m[1]), title: m[2]! }))
const writtenIn = (t: string): string[] => sectionsIn(t.split('YOU WERE INTERRUPTED')[1] ?? '').map((s) => s.title)
/** What it is a part of, in a question. */
export const isChange = (system: string): boolean => system.includes('=====AFTER 2.3=====')

/** `write`: the text of one section. `change`: every change that is made in a draft or a lesson. `review`: the whole answer. An error is thrown instead, and null leaves a section out. */
export type Script = {
  write?: (title: string, t: string) => string | null | Error; change?: (t: string, role: string) => string | Error
  review?: (t: string) => object | Error; tail?: (t: string) => string; look?: (query: string) => { url: string; title: string }[] | Error; fetch?: (url: string) => { url: string; title: string; text: string } | null | Error; queries?: string[]
  /** What a lesson without an outline is made of. */ sections?: string[]
}
/** One answer, piece by piece. */
export function answer(script: Script, role: 'write' | 'final', system: string, t: string): (string | Error)[] {
  // Unless a script says something else, it calls everything that was found put right by all that it changed.
  const says = (x: string) => { const found = [...(t.split('\nFOUND')[1] ?? '').matchAll(/^- (F\d+), section/gm)].map((m) => m[1]!), marks = [...x.matchAll(/^=====((?:REPLACE|AFTER|NEW AFTER) [\d.]+)/gm)].map((m) => m[1]!); return found.length && !/=====FINDINGS/i.test(x) ? `=====FINDINGS=====\n${found.map((f) => `${f} | fixed | ${marks.join(', ')} | Done.`).join('\n')}\n` : '' }
  const end = () => `${script.tail?.(t) ?? `=====SUMMARY=====\n${SUMMARY}\n=====IDEAS=====\n${IDEAS}`}\n=====END=====`
  if (isChange(system)) { const x = script.change?.(t, role) ?? ''; return [x instanceof Error ? x : `${x}\n${says(x)}${end()}`] }
  const had = writtenIn(t), agreed = agreedIn(t)
  const all = agreed.length ? agreed : (script.sections ?? Object.keys(PAGES)).map((title, i) => ({ n: i + 1, title }))
  return [...all.filter((s) => !had.includes(s.title)).flatMap((s): (string | Error)[] => {
    const x = script.write?.(s.title, t)
    return x === null ? [] : [x instanceof Error ? x : `=====SECTION ${s.n}: ${s.title}=====\n${x ?? PAGES[s.title] ?? 'Written for it.'}\n`]
  }), '=====END=====']
}
export const review = (script: Script, t: string): object | Error => script.review?.(t) ?? { findings: [], backed: t.includes('PAGE s1:') ? sectionsIn(t.split('THE DRAFT, with')[1] ?? '').flatMap((s) => FACT.filter((f) => s.body.includes(f)).map((f) => ({ section: s.n, line: f, source: 's1', quote: f }))) : [] }
export type Seen = { role: string; text: string; system?: string }
/** Hears of every prompt. For tests/record.ts. */
let hears: ((x: { role: string; system?: string; text: string }) => void) | null = null
export const watch = (f: typeof hears): void => { hears = f }
export const pretendLessons = (script: Script = {}, slow = 0, seen: Seen[] = [], signal?: AbortSignal): LessonModels => {
  const tick = async () => { if (slow) await new Promise((r) => setTimeout(r, slow)); if (signal?.aborted) throw new ModelError('cancelled') }
  const saw = (x: Seen) => { seen.push(x); hears?.(x) }
  return {
    async ask(a) {
      const text = a.turns.at(-1)!.text
      saw({ role: a.role, text, system: a.system })
      await tick()
      const out = review(script, text)
      if (out instanceof Error) throw out
      return a.shape.parse(out) as never
    },
    async long(a) {
      const text = a.text()
      saw({ role: a.role, text, system: a.system })
      a.turn()
      if (/TOPIC: broken trees/i.test(text)) throw new ModelError('failed')
      if (a.look && !/TOPIC: nowhere/i.test(text)) {
        for (const q of script.queries ?? ['how decision trees split']) {
          if (a.look.refuse(q)) continue
          saw({ role: 'search', text: q })
          const hits = script.look?.(q) ?? [{ url: PRIMARY, title: 'Trees' }]
          if (hits instanceof Error) throw hits
          a.look.found(hits)
          await Promise.all(hits.map((h) => a.look!.read(h.url)))
        }
        a.turn()
      }
      for (const x of answer(script, a.role, a.system, text)) {
        await tick()
        if (x instanceof Error) throw x
        // It comes in pieces that end anywhere.
        for (let i = 0; i < x.length; i += 37) a.hear(x.slice(i, i + 37))
        a.hear('\n')
      }
    },
    async page(url) { seen.push({ role: 'fetch', text: url }); await tick(); const o = script.fetch?.(url); if (o instanceof Error) throw o; return o === undefined ? { url, title: 'A page', text: PAGE } : o },
  }
}
export const settings = (): Settings => ({ route: 'api', sites: ['scikit-learn.org'], writer: 'opus', steps: {} })
export const pretendMaker = (script: Script = {}, slow = 0, seen: Seen[] = []): Maker => ({ settings, ready: () => true, run: pretendRun, pays: () => ({ by: 'plan', credits: null }), spend: { spent: () => ({ lesson: 0.5, month: 0, sure: 0, total: 0 }) } as unknown as Spend, models: (_r, _j, signal) => pretendLessons(script, slow, seen, signal) })
