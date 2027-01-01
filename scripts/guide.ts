/** The guide to the prompts, prompts/README.md, and the examples beside it. Both are put together here from the files themselves and from server/settings.ts, so they cannot say something else. */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { SHAPE } from '../server/promptShape.ts'
import { called } from '../server/picks.ts'
import { PROMPTS, readPrompt, type PromptName } from '../server/prompts.ts'
import { JOBS, LESSON_CALLS, MODELS, SEARCHER, THINKS, WRITER, WRITERS, type Size } from '../server/settings.ts'

const names = Object.keys(SHAPE) as PromptName[]
const file = (n: string) => readPrompt(fs.readFileSync(path.join(PROMPTS, `${n}.md`), 'utf8'))
const EXAMPLES = path.join(PROMPTS, 'examples')
const AREAS: [string, string][] = [
  ['shared', 'Used everywhere'], ['chat', 'Chat'], ['teacher', 'The teacher'], ['lessons', 'Lessons'], ['practice', 'Practice'], ['whiteboard', 'Whiteboards'], ['pdf', 'Answers in Preview'],
  ['notes', 'Notes and what is kept about you'], ['files', 'Files about you'], ['getting-to-know', 'Getting to know you'], ['chat-memory', 'What is kept from chats'], ['plan', 'The study plan'],
]
const least = (ms: number) => (ms < 60_000 ? `${ms / 1000} seconds` : ms === 60_000 ? 'a minute' : ms === 3600_000 ? 'an hour' : `${ms / 60_000} minutes`)

function model(n: PromptName, job: string): string {
  if (job === 'part') return 'It is a part of other prompts, so the model is theirs.'
  if (job === 'all') return 'All of them.'
  if (job === 'none') return 'None of Meno’s. You copy it into the other AI.'
  if (job === 'search') return `Whoever writes the lesson. With the API key, ${called(SEARCHER.model)} does the searching for it.`
  if (n.startsWith('lessons/') && (job === 'write' || job === 'review' || job === 'final')) { const by = WRITERS[WRITER][job]; return `${called(by.model)}, thinking with ${by.effort} effort, for at most ${least(LESSON_CALLS[job].ms)}.` }
  const j = JOBS[job as keyof typeof JOBS] as { size: Size; ms: number; effort?: string }
  return `${called(MODELS[j.size])}${THINKS.includes(job as keyof typeof JOBS) ? `, which may think first${j.effort ? ` with ${j.effort} effort` : ''}` : ', without thinking first'}. It has at most ${least(j.ms)}.`
}
const partsOf = (n: string): string[] => { const f = path.join(EXAMPLES, `${n}.md`); return fs.existsSync(f) ? (/^Put together from: (.+)$/m.exec(fs.readFileSync(f, 'utf8'))?.[1]?.split(', ') ?? []) : [] }

export function guide(): string {
  const from = new Map(names.map((n) => [n, partsOf(n)] as const))
  const title = new Map(names.map((n) => [n as string, file(n).title]))
  const entry = (n: PromptName) => {
    const { head, blanks } = file(n), inside = head.job === 'part' || head.job === 'all' ? names.filter((m) => m !== n && from.get(m)!.includes(n)) : []
    const rows = [`### [${title.get(n)}](${n}.md)`, '', head.does, '', `**When it runs.** ${head.when}`, '', `**Which model.** ${model(n, head.job)}`]
    if (head.job === 'part' && inside.length) rows.push('', `**Seen in the examples of.** ${inside.map((m) => `[${title.get(m)}](examples/${m}.md)`).join(', ')}.`)
    if (Object.keys(blanks).length) rows.push('', '**What fills the blanks.**', '', ...Object.entries(blanks).map(([b, w]) => `- \`{{${b}}}\`: ${w}`))
    if (from.get(n)!.length) rows.push('', `**What Claude really gets.** [A full example](examples/${n}.md).`)
    return rows.join('\n')
  }
  const [intro = '', agents = ''] = fs.readFileSync(path.join(PROMPTS, '../scripts/guide-intro.md'), 'utf8').trim().split(/\n+(?=# For the agents)/)
  const missing = AREAS.length !== new Set(names.map((n) => n.split('/')[0])).size
  if (missing) throw new Error('A folder in prompts/ has no name in scripts/guide.ts yet.')
  return `${intro}\n\n# Every prompt\n\n${AREAS.map(([dir, name]) => `## ${name}\n\n${names.filter((n) => n.startsWith(`${dir}/`)).sort((a, b) => rank(a) - rank(b)).map(entry).join('\n\n')}`).join('\n\n')}\n\n${agents}\n`
}
/** The order they come in, where the alphabet would tear them apart. */
const FIRST = ['chat/chat', 'chat/message', 'chat/tools', 'chat/beside-a-lesson', 'teacher/teacher', 'teacher/message', 'teacher/teach-me', 'teacher/teach-me-by-asking', 'teacher/work-it-out', 'teacher/what-a-line-wants', 'teacher/mark-an-answer',
  'lessons/outline', 'lessons/outline-rules', 'lessons/outline-change', 'lessons/write', 'lessons/look-up', 'lessons/style', 'lessons/message', 'lessons/review', 'lessons/final', 'lessons/form-of-a-change', 'lessons/change', 'practice/write-questions', 'whiteboard/whiteboard', 'whiteboard/persona', 'whiteboard/the-board-in-words', 'pdf/highlight']
const rank = (n: string) => { const i = FIRST.indexOf(n); return i < 0 ? 1000 + names.indexOf(n as PromptName) : i }

// ---------------------------------------------------------------- examples

type Tool = { name: string; says: string; shape: { properties?: Record<string, { description?: string }> } }
type Seen = { role: string; from: string; system?: string; text: string; tools?: Tool[] }
/** The longest stretch of a piece that has no blank in it. Where it stands, the piece stands. */
const mark = (t: string) => t.split(/\{\{[a-z_]+\}\}/).map((x) => x.trim()).sort((a, b) => b.length - a.length)[0]!
const own = names.map((n) => [n, Object.values(file(n).pieces).map(mark).filter((m) => m.length >= 14)] as const)
/** Without those that another file has as well, since they would not say which of the two it was. */
const marks = own.map(([n, ms]) => [n, ms.filter((m) => !names.some((o) => o !== n && Object.values(file(o).pieces).some((t) => t.includes(m))))] as const)
const hash = (used: string[]) => createHash('sha256').update(JSON.stringify(used.map((n) => file(n).pieces))).digest('hex').slice(0, 16)
const inTool = (t: Tool) => [`${t.name}: ${t.says}`, ...Object.entries(t.shape.properties ?? {}).map(([k, v]) => `  ${k}${v.description ? `: ${v.description}` : ''}`)].join('\n')
/** Where a pretend page says the same sentence many times over, it stands here once. */
const fence = (t: string) => `~~~~~~text\n${t.replace(/((?:^|(?<=\n))[^\n.]{20,}\. )\1{4,}/g, '$1(And so on. The rest of the page is left out here.)')}\n~~~~~~`

/** Of everything that the tests with pretend models led to, one call of each prompt: the last one of the made-up person in tests/unit/examples.test.ts, or else a short one that shows much of it. */
export function examples(folder: string): Map<PromptName, string> {
  const seen = fs.readdirSync(folder).flatMap((f) => fs.readFileSync(path.join(folder, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Seen)).filter((s) => s.system)
  const out = new Map<PromptName, string>()
  for (const n of names) {
    const { head, title } = file(n)
    if (['part', 'all', 'none', 'search'].includes(head.job)) continue
    const main = mark(file(n).pieces.instructions ?? Object.values(file(n).pieces)[0]!)
    const best = seen.filter((s) => (s.role === head.job || (head.job === 'teacher' && s.role === 'draft')) && s.system!.includes(main)).map((s) => {
      const all = [s.system!, s.text, ...(s.tools ?? []).map(inTool)].join('\n')
      return { s, all, shows: marks.reduce((k, [, ms]) => k + ms.filter((m) => all.includes(m)).length, 0) }
    }).sort((a, b) => Number(b.s.from === 'examples') - Number(a.s.from === 'examples') || Number(a.s.text.length > 9000) - Number(b.s.text.length > 9000) || b.shows - a.shows || b.all.length - a.all.length || (a.all < b.all ? -1 : 1))[0]
    if (!best) continue
    const used = marks.filter(([, ms]) => ms.some((m) => best.all.includes(m))).map(([m]) => m)
    out.set(n, [`# Example: ${title}`, '', `This is one whole call, with a made-up person and made-up notes. The words come from [${title}](${path.relative(path.dirname(n), n)}.md) and the other files named below.`.replace(/\]\([^)]*\)/, `](../../${n}.md)`), '',
      `Put together from: ${used.join(', ')}`, `Made from: ${hash(used)}`, '',
      '## What it is told', '', fence(best.s.system!), ...(best.s.tools?.length ? ['', '## The tools it has', '', fence(best.s.tools.map(inTool).join('\n\n'))] : []), '', '## What it is given', '', fence(best.s.text), ''].join('\n'))
  }
  return out
}
/** Examples whose prompts were changed since. */
export const stale = (): string[] => names.filter((n) => { const f = path.join(EXAMPLES, `${n}.md`); return fs.existsSync(f) && /^Made from: (.+)$/m.exec(fs.readFileSync(f, 'utf8'))?.[1] !== hash(partsOf(n).filter((m) => names.includes(m as PromptName))) })
export const wanting = (): string[] => names.filter((n) => !['part', 'all', 'none', 'search'].includes(file(n).head.job) && !fs.existsSync(path.join(EXAMPLES, `${n}.md`)))
export function writeExamples(folder: string): void {
  const all = examples(folder)
  fs.rmSync(EXAMPLES, { recursive: true, force: true })
  for (const [n, text] of all) { fs.mkdirSync(path.dirname(path.join(EXAMPLES, `${n}.md`)), { recursive: true }); fs.writeFileSync(path.join(EXAMPLES, `${n}.md`), text) }
}
