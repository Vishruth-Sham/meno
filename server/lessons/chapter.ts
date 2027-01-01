/** How the page of a lesson is put together from what was written: its style, what its code printed, its figures, and a mark at what is still open. */
import { formulas } from '../../shared/math.ts'
import { blocks } from '../../shared/pageOps.ts'
import { fences, readPlot, type Plot } from '../../shared/plot.ts'
import { DIAGRAM } from '../learn/prompts.ts'
import { prompt } from '../prompts.ts'
import type { Ran, Runner } from './run.ts'
import { faults, mended, undrawn } from './show.ts'

/** One section. `raw`: as it stands on the page of a lesson that is there, so that one nobody changes stays word for word. */
export type Part = { title: string; body: string; raw?: string }
/** `open`: found and not put right, and nothing on the page to mark. Its block is then none, -1. */
export type Issue = { block: number; line: string; kind: 'wrong' | 'open' | 'display' | 'code'; why: string }
export const flat = (t: string): string => t.normalize('NFKC').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/‹/g, '<').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()

const wordsOf = (t: string): string[] => t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
/** Words that begin a sentence and name nobody. */
const PLAIN = new Set('a about after again all also am an and any are as at be because been before both but by can could did do does each every few for from had has have he her here his how i if in into is it its just later let like many may me more most my no not now of on one only or other our please she should since so some soon such tell than that the their them then there these they this those to today two until up us very wants want was we were what when where which while who why will with would yes you your explain teach give show knows know works work asked asks said says'.split(' '))
/** Names in it: words that begin with a capital letter. A row of words in capitals is a heading. */
const namesIn = (t: string): string[] => t.split('\n').flatMap((l) => [...l.replace(/\b\p{Lu}{2,}(?:[ ,]+\p{Lu}{2,})+\b/gu, ' ').matchAll(/(?<![\p{L}\p{N}])\p{Lu}[\p{L}\p{N}]+/gu)].map((m) => m[0].toLowerCase())).filter((w) => !PLAIN.has(w))
/** What is searched for leaves this Mac. It may not hold a name, three words in a row, or a number, that only stand in what is known of the person. */
export function personal(search: string, b: { topic: string; about?: string; plan?: string; parts?: { title: string; text: string; points?: string[] | undefined }[]; who?: string }): boolean {
  const runs = (t: string) => { const w = wordsOf(t); return [...w.slice(2).map((_, i) => w.slice(i, i + 3).join(' ')), ...w.filter((x) => /\d/.test(x))] }
  const said = [b.topic, b.about, b.plan, ...(b.parts ?? []).flatMap((p) => [p.title, p.text, ...(p.points ?? [])])].join('\n')
  const own = new Set(runs(b.who ?? '')), open = new Set(runs(said)), names = new Set(namesIn(b.who ?? '')), free = new Set(wordsOf(said))
  return runs(search).some((r) => own.has(r) && !open.has(r)) || wordsOf(search).some((w) => names.has(w) && !free.has(w))
}

const Style = prompt('lessons/style'), Told = prompt('lessons/message')
const STYLE = Style('style')
/** Left out for somebody who wants no pictures. */
const DRAW = Style('when it may draw', { diagram: DIAGRAM })
export const style = (b: { pictures?: boolean }, asked = false): string => (b.pictures === false && !asked ? STYLE : `${STYLE}\n${DRAW}`)
/** Code and small headings stand by themselves, however closely they were written to the text around them. */
function apart(t: string): string {
  const out: string[] = []
  let open: { mark: string; indent: RegExp } | null = null
  for (const l of t.split('\n')) {
    const m = /^(\s*)(`{3,}|~{3,})(.*)$/.exec(l)
    if (open) {
      const own = l.replace(open.indent, ''), end = own.trim()
      if (end.startsWith(open.mark) && !end.replace(/^[`~]+/, '')) { out.push(end, ''); open = null } else out.push(own)
    } else if (m) { out.push('', `${m[2]}${m[3]!.trim()}`); open = { mark: m[2]!, indent: new RegExp(`^\\s{0,${m[1]!.length}}`) } }
    else if (/^#{1,6} /.test(l)) out.push('', l, '')
    else out.push(l)
  }
  return out.join('\n')
}
/** A section holds no heading of its own rank and none of the marks that Meno puts around a lesson. */
export const tidy = (t: string): string => blocks(apart(mended(t))).map((b) => (/^(`{3}|~{3})/.test(b.text) ? b.text : b.text.replace(/^#{1,2} .*$/gm, '').replace(/<!--[\s\S]*?-->/g, ''))).filter((x) => x.trim()).join('\n\n').trim()

/**
 * Links to pages of theirs, in what a model wrote. It sometimes gets the id of a page wrong. `right`: the page that a link is
 * meant for, by its id and its words, or null when there is none. Then only its words stay. Code is left as it is.
 */
export const linked = (t: string, right: (id: string, words: string) => string | null): string => (!t.includes('](page:') ? t : blocks(t).map((b) => (/^(`{3}|~{3})/.test(b.text) ? b.text : b.text.replace(/\[([^\]\n]+)\]\(page:([^)\s]*)\)/g, (_, words: string, id: string) => { const to = right(id, words); return to ? `[${words}](page:${to})` : words }))).join('\n\n'))

export const cut = (p: Part): string[] => blocks(p.body).map((b) => b.text)
const fence = (t: string) => { const f = fences(t); return f.length === 1 && f[0]!.from === 0 ? f[0]! : null }
export const diagram = (t: string): string | null => { const f = fence(t); return f?.kind === 'diagram' ? f.text : null }
/** Whether a statement is still there. A formula may stand on more lines than its statement. */
export const holds = (t: string, line: string): boolean => t.replace(/\s/g, '').includes(line.replace(/\s/g, ''))
async function codeOf(run: Runner, all: string[]): Promise<Map<number, Ran>> {
  const at = all.flatMap((t, i) => { const f = fence(t); return f && (f.kind === 'python' || (f.kind === 'plot' && !readPlot(f.text))) ? [{ i, text: f.text }] : [] })
  if (!at.length) return new Map()
  const ran = await run(at.map((x) => x.text))
  return new Map(at.map((x, k) => [x.i, ran[k]!]))
}
const printed = (r: Ran | undefined): string => (!r ? '' : r.error ? `\n${Told('the code failed', { text: r.error })}` : `${r.out ? `\n${Told('what the code printed', { text: r.out })}` : ''}${r.plots.map((p) => `\n${Told('what the code drew', { text: JSON.stringify(brief(p)).slice(0, 3000) })}`).join('')}`)
/** Twelve points of each line, from its first to its last, and how many it has. Whoever reads it must not take these for all of them. */
const some = <T>(all: T[]): T[] => (all.length <= 12 ? all : Array.from({ length: 12 }, (_, i) => all[Math.round((i * (all.length - 1)) / 11)]!))
const few = (s: { name: string; at: [number, number][] }) => ({ name: s.name, ...(s.at.length > 12 && { drawn: `${s.at.length} points, of which 12 are shown here` }), at: some(s.at) })
const brief = (p: Plot) => ({ ...p, points: p.points.map(few), lines: p.lines.map(few) })
/** A section for whoever reads it: every block with its number, and with what its code did. */
export const numbered = (n: number, p: Part, ran: Map<number, Ran>): string => cut(p).map((t, i) => Told('a numbered block', { number: `${n}.${i + 1}`, text: `${t}${printed(ran.get(i))}` })).join('\n\n')
/** A section as it reads, with what its code did. */
export const withOutput = (p: Part, ran: Map<number, Ran>): string => cut(p).map((t, i) => `${t}${printed(ran.get(i))}`).join('\n\n')
export type Looked = { ran: Map<number, Ran>; issues: Issue[] }
/** What can be seen without a model: whether everything can be drawn, and whether the code runs. */
export async function look(p: Part, run: Runner): Promise<Looked> {
  const all = cut(p), ran = await codeOf(run, all)
  const issues: Issue[] = all.flatMap((t, block) => (!fence(t) || diagram(t) !== null ? faults(t).map((why): Issue => ({ block, line: '', kind: 'display', why })) : []))
  for (const [block, r] of ran) {
    if (r.error) issues.push({ block, line: '', kind: 'code', why: r.error })
    else if (fence(all[block]!)!.kind === 'plot' && !r.plots.length) issues.push({ block, line: '', kind: 'code', why: 'it draws nothing' })
  }
  return { ran, issues }
}
/** A diagram that cannot be drawn is left out, and the words stand alone. */
export const drawable = (p: Part): Part => (p.body.includes('```diagram') ? { ...p, body: cut(p).filter((t) => { const d = diagram(t); return d === null || !undrawn(d).length }).join('\n\n') } : p)

export const MARK = { wrong: '*(this may be wrong)*' } as const
/** The words before that are on pages from earlier. */
const MARKS: string[] = [...Object.values(MARK), '*(could not be confirmed)*', '*(not checked against a source)*']
const LEFT = '*Not in this lesson yet: '
const code = (kind: string, t: string): string => { const m = t.includes('```') ? '~~~~' : '```'; return `${m}${kind}\n${t}\n${m}` }
/** A section as it stands on the page: with what its code printed, its plots, and a mark at everything that is still open. */
export function laidOut(p: Part, { ran, issues }: Pick<Looked, 'ran' | 'issues'>, was: Was = new Map()): string {
  return cut(p).map((t, i) => {
    const own = issues.filter((x) => x.block === i), f = fence(t), r = ran.get(i)
    if (f && r) {
      const drawn = r.plots.map((x) => code('plot', JSON.stringify(x)))
      if (r.error || (f.kind === 'plot' && !drawn.length)) return `${code('python', f.text)}\n\n*This code did not run: ${(r.error || 'it draws nothing').replace(/[*\n]/g, ' ')}*`
      return [...(f.kind === 'python' ? [t, ...(r.out ? [code('output', r.out)] : [])] : []), ...drawn].join('\n\n')
    }
    // One that shows something wrong is not worth a mark.
    if (diagram(t) !== null && own.some((x) => x.kind === 'wrong')) return ''
    if (own.some((x) => x.kind === 'display')) return `*This part could not be drawn, so it is shown as it was written.*\n\n${code('', t)}`
    const before = was.get(t)?.shift()
    if (before !== undefined && !own.length) return before
    let out = t
    const rows: Issue[] = []
    for (const x of own) {
      if (x.kind !== 'wrong') continue
      const end = out.indexOf(x.line) + x.line.length
      // A mark never goes into a formula. What cannot be marked right where it stands is marked under its block.
      if (!out.includes(x.line) || formulas(out).some((f) => end > f.from && end < f.to)) rows.push(x)
      else out = `${out.slice(0, end)}${/\$\$\s*$/.test(x.line) ? '\n\n' : ' '}${MARK.wrong}${out.slice(end)}`
    }
    if (rows.length) out += `\n\n${MARK.wrong}`
    return out
  }).filter(Boolean).join('\n\n')
}
/** What a block that is only read again looked like with its marks. The same words can stand on a page twice, so there is one for each time. */
export type Was = Map<string, string[]>
export const whole = (parts: { title: string; text: string }[], open: string[]): string => [...parts.map((p) => `## ${p.title}\n\n${p.text}`), ...(open.length ? [`${LEFT}${open.map((m) => m.replace(/[*;]/g, '')).join('; ')}.*`] : [])].join('\n\n').replace(/<!--(?= *\/?meno:)/g, '<! --')
/** The sections that are written so far, to be read while the rest is on its way or when it was stopped. Nothing in them has been checked, and each says so. */
export async function draft(run: Runner, /** Null when nobody has said how many it will have. */ of: number | null, written: Part[]): Promise<string> {
  const says = `*Not checked yet. ${of ? `${written.length} of ${of}` : written.length} pages of this lesson are written.*`
  return whole(await Promise.all(written.map(async (p) => ({ title: p.title, text: `${says}\n\n${laidOut(drawable(p), { ran: await codeOf(run, cut(drawable(p))), issues: [] })}` }))), [])
}
const DRAWN = '*This part could not be drawn'
/** A lesson that is on a page already, as it was before its output and marks were put in, with how its blocks looked and what it said it lacks. */
export function parts(markdown: string): { parts: Part[]; was: Was; lacks: string[] } {
  const out: Part[] = [], was: Was = new Map()
  let lacks: string[] = [], last = '', drawn = true
  const keep = (t: string) => { const p = out.at(-1); if (p && t) p.raw = p.raw ? `${p.raw}\n\n${t}` : t }
  for (const { text } of blocks(markdown)) {
    const f = fence(text), head = /^## +(.+)/.exec(text), mark = MARKS.includes(text)
    if (head && !f) { out.push({ title: head[1]!.trim(), body: text.slice(head[0].length).trim() }); keep(text.slice(head[0].length).trim()); last = ''; continue }
    if (text.startsWith(LEFT)) { lacks = text.slice(LEFT.length).replace(/\.\*$/, '').split('; '); continue }
    if (text.startsWith(DRAWN)) { keep(text); drawn = false; continue }
    const kept = was.get(last)
    if (mark && kept?.length) kept.push(`${kept.pop()!}\n\n${text}`)
    if (text === UNHELD) continue
    if (!out.length) out.push({ title: 'The idea', body: '' })
    keep(text)
    if (mark || f?.kind === 'output' || text.startsWith('*This code did not run')) continue
    const p = out.at(-1)!, plain = f ? (drawn ? text : f.text) : MARKS.reduce((t, m) => t.replaceAll(` ${m}`, ''), text)
    if (!f) was.set(plain, [...(was.get(plain) ?? []), text])
    drawn = true
    p.body = p.body ? `${p.body}\n\n${plain}` : plain
    last = f ? '' : plain
  }
  return { parts: out, was, lacks }
}
/** One thing that is open, as the list of them has it. */
export const said = (title: string, x: Issue): string => (x.kind === 'wrong' && x.line.startsWith('Diagram of ') ? `${title}: a diagram was left out, because it was not right. ${x.why}` : `${title}: ${x.line ? `“${x.line}” ` : ''}${x.why}`)
export const UNHELD = '*Not held against any source.*'