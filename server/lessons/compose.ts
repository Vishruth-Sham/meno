/**
 * A lesson in three calls: one writes all of it, one reviews it, and one makes the final version, which gives again only what has to change. No other call is made for
 * it. What code can do lies between them: it runs the lesson's code, tries its figures, and holds every quote against the page
 * it is from. That a quote is on a page is all that this shows, not that it proves the line. What was found and is not put right stays on
 * record (findings.ts). A call that broke off or came back with less than was asked is made once more, and goes on from what it had.
 */
import { z } from 'zod'
import { ModelError } from '../learn/gateway.ts'
import { quoted } from '../learn/prompts.ts'
import { prompt } from '../prompts.ts'
import { cut, diagram, drawable, flat, holds, linked, look, numbered, personal, style, tidy, withOutput, type Issue, type Looked, type Part } from './chapter.ts'
import { answersIn, homeOf, passages, unresolved, type Finding, type Went } from './findings.ts'
import { WRITERS, type Hit, type LessonModels, type Look, type Page, type Writer } from './models.ts'
import type { Runner } from './run.ts'
import { LESSONS } from '../settings.ts'

export type Section = { title: string; text: string; /** What exactly is taught in it, in order. */ points?: string[] | undefined }
export type Source = Page & { id: string }
export type Idea = { label: string; statement: string; /** The one they have already that it is. */ same: string }
/** What was held against a source, kept so that a person can look it up. */
export type Proof = { in: string; text: string; source: string; quotes: string[]; step: string; wrong: boolean }
export type Brief = { topic: string; /** What they have shown that they understand. */ shown: string[]; /** What lessons before this one teach, which shows nothing about them. */ covered?: string[]; unknown: string[]; notes: string; /** False for somebody who wants no pictures. */ pictures?: boolean; /** What goes in it, as it was agreed. */ about?: string; /** Its goal, how deep it goes, its main example, and what it takes from other lessons and leaves to them. */ plan?: string; /** Its parts and what each covers, in the order they agreed to. */ parts?: Section[]; /** Lessons of theirs that this one builds on. */ beside?: { name: string; page: string }[]; /** Who it is for, how hard it is to be and the chat it was asked for in. */ who?: string }
/** The lessons that were planned together with this one. `short`: what one that is written covers. */
export type Together = { title: string; kind: string; parts: string[]; at: number; /** What a letter means in all of them. */ notation?: string[]; rows: { name: string; line: string; /** The concepts that it teaches and no other does. */ owns?: string; page: string | null; short: string }[] }

const Told = prompt('lessons/message'), Write = prompt('lessons/write'), LookUp = prompt('lessons/look-up'), Form = prompt('lessons/form-of-a-change'), Review = prompt('lessons/review'), Final = prompt('lessons/final'), Change = prompt('lessons/change')
/** Everybody knows this much. */
const READER = Told('known by everybody')
/** Nobody reviews their own work. */
export const fairlyChecked = (): boolean => (Object.keys(WRITERS) as (keyof typeof WRITERS)[]).every((w) => WRITERS[w].write.model !== WRITERS[w].review.model)

// ---------------------------------------------------------------- what every call is told

const SHORT = LESSONS.covered
/** The whole set, so that its lessons neither repeat nor contradict each other. It is the same for all of them but for what was added since, and comes first. */
export function around(t: Together | null): string {
  if (!t) return ''
  const state = (r: Together['rows'][number], i: number) => (i === t.at ? 'THIS ONE' : r.short ? 'written' : i < t.at ? 'not written yet' : 'comes later')
  const done = t.rows.flatMap((r, i) => (i !== t.at && r.short ? [`${r.page ? `[${r.name}](page:${r.page})` : r.name}\n${r.short.slice(0, SHORT)}`] : []))
  const owns = t.rows.filter((r) => r.owns)
  return [Told('the set', { title: t.title, count: t.rows.length, kind: t.kind, parts: t.parts.length ? ` ${Told('its common parts', { names: t.parts.join(', ') })}` : '', rows: t.rows.map((r, i) => `${i + 1}. ${r.name} (${state(r, i)})${r.line ? `: ${r.line}` : ''}`).join('\n') }),
    owns.length ? Told('who teaches what', { rows: owns.map((r) => `- ${r.name}${r === t.rows[t.at] ? ' (THIS ONE)' : ''}: ${r.owns!}`).join('\n') }) : '',
    t.notation?.length ? Told('shared letters', { letters: `- ${t.notation.join('\n- ')}` }) : '',
    done.length ? Told('what the written ones cover', { lessons: quoted('lessons', done.join('\n\n')) }) : ''].filter(Boolean).join('\n\n')
}
const reader = (b: Brief): string => Told('topic and reader', {
  topic: b.topic, about: b.about ? `\n${Told('what goes in it', { text: quoted('about', b.about) })}` : '', knows: [READER, ...b.shown.map((x) => `- ${x}`)].join('\n'),
  said: b.who ? Told('apart from what they say') : '', covered: b.covered?.length ? `\n\n${Told('covered before', { rows: `- ${b.covered.join('\n- ')}` })}` : '',
  who: b.who ? `\n\n${Told('who it is for', { text: b.who })}` : '', notes: b.notes ? `\n\n${Told('their own notes', { text: quoted('notes', b.notes) })}` : '',
})
const beside = (b: Brief, t: Together | null): string => { const all = (b.beside ?? []).filter((x) => !t?.rows.some((r) => r.short && r.page === x.page)); return all.length ? Told('lessons they have', { rows: all.map((x) => `- [${x.name}](page:${x.page})`).join('\n') }) : '' }
const pages = (all: Source[]): string => all.map((s) => Told('a page that was read', { id: s.id, text: quoted('page', `${s.title}\n\n${s.text}`) })).join('\n\n')
const sections = (b: Brief, all: Section[]): string => Told('its outline', { plan: b.plan ? `\n${quoted('plan', b.plan)}` : '', sections: quoted('sections', all.map((s, i) => [`${i + 1}. ${s.title}${s.text ? `: ${s.text}` : ''}`, ...(s.points ?? []).map((p) => `   - ${p}`)].join('\n')).join('\n')) })

const WRITE = (free: boolean) => Write('instructions', { choose: free ? ` ${Write('choose the sections')}` : '', depth: Write('how deep it goes'), form: Write('its form') })
/** How often it may search, how many pages it may have, and how many it may ask for, because some cannot be read. */
export const SEARCHES = LESSONS.searches, PAGES = LESSONS.pages, TRIED = LESSONS.tried
/** With fewer pages than these, one that broke off may look for more. */
const FEW = LESSONS.few
const LOOK = (sites: string[]) => LookUp('instructions', { searches: SEARCHES, pages: PAGES, sites: sites.length ? `\n${LookUp('sites', { names: sites.join(', ') })}` : '' })
const FORMS = (only = false, found = false) => Form('instructions', { replace: only ? '' : `${Form('replace a block')}\n`, what_stays: only ? Form('nothing there can change') : Form('the rest stays'), answers: found ? `${Form('what was done with each finding')}\n` : '', end: Form('what stands at the end') })
const FINAL = Final('instructions', { forms: FORMS(false, true) })
const REVIEW = Review('instructions')
/** Nothing is said in more than one way. */
const Said = z.string().nullish().transform((x) => x ?? '')
const Reviewed = z.object({ findings: z.array(z.object({ section: z.number().int(), kind: z.enum(['wrong', 'missing', 'unclear', 'outside', 'repeats', 'other']), line: Said, what: z.string(), source: Said, quote: Said })), backed: z.array(z.object({ section: z.number().int(), line: z.string(), source: z.string(), quote: z.string() })) })
export type Reviewed = { findings: Finding[]; backed: z.infer<typeof Reviewed>['backed'] }

// ---------------------------------------------------------------- reading an answer while it comes

const MARK = /^\s*(?:#+\s*)?={3,}\s*(SECTION \d+:.*?|NEW AFTER \d+:.*?|(?:AFTER|REPLACE)(?: BLOCK)? \d+\.\d+|FINDINGS|SUMMARY|IDEAS|END)\s*:?\s*={3,}\s*$/i
/** What stands at the end as a heading, and one that is meant as a mark but names nothing. No line of a chapter looks like either. */
const HEADING = /^\s*#{1,4}\s*(FINDINGS|IDEAS)\s*:?\s*$/, ODD = /^\s*={4,}\s*(?:SECTION|NEW|AFTER|REPLACE|BLOCK|FINDINGS|SUMMARY|IDEAS|END)\b.*={4,}\s*$/i
const nameOf = (t: string): string => t.replace(/^(?:SECTION|NEW AFTER|AFTER|REPLACE|FINDINGS|SUMMARY|IDEAS|END)\b/i, (x) => x.toUpperCase()).replace(/^(AFTER|REPLACE) BLOCK /i, '$1 ')
type Piece = { name: string; text: string }
/** Takes an answer apart at its marks. `done` hears of a piece once the next one begins, `begun` of its name. A message that is begun anew takes nothing with it. */
export class Pieces {
  private rest = ''
  private now: { name: string; lines: string[] } | null = null
  /** It came to its end. */
  ended = false
  /** Its last mark was there. */
  marked = false
  constructor(private readonly done: (p: Piece) => void, private readonly begun: (name: string) => void = () => {}) {}
  turn(): void { this.rest = ''; this.now = null }
  hear(t: string): void {
    this.rest += t
    for (let n = this.rest.indexOf('\n'); n >= 0; n = this.rest.indexOf('\n')) { const l = this.rest.slice(0, n); this.rest = this.rest.slice(n + 1); this.line(l) }
  }
  /** The answer came to its end by itself, so its last line is one too, and its last piece is whole, also when the last mark was forgotten. */
  end(): void {
    if (this.rest) { const l = this.rest; this.rest = ''; this.line(l) }
    if (this.now) { this.done({ name: this.now.name, text: this.now.lines.join('\n').trim() }); this.now = null; this.ended = true }
  }
  private line(l: string): void {
    const m = MARK.exec(l) ?? HEADING.exec(l), odd = !m && ODD.test(l)
    if (!m && !odd) { this.now?.lines.push(l); return }
    if (this.now) this.done({ name: this.now.name, text: this.now.lines.join('\n').trim() })
    const name = m ? nameOf(m[1]!) : ''
    this.ended = this.marked = name === 'END'
    // What stands under a mark that names nothing belongs nowhere, and never to the block before it.
    this.now = !name || this.ended ? null : { name, lines: [] }
    if (this.now) this.begun(this.now.name)
  }
}

/** What a lesson is given to keep: a piece as soon as it is there, so that a try goes on from it. */
export type Kept = { get: (key: string) => unknown; put: (key: string, v: unknown) => Promise<void> }
/** Asks until every piece that is wanted is there, and never more than three times in all, so that nobody tries the same once more after that. `left`: says what is still missing, or null. */
async function pieces(models: LessonModels, role: 'write' | 'final', writer: Writer, system: string, text: () => string, left: () => string | null, take: (p: Piece) => Promise<void> | void, begun?: (name: string) => void, look?: Look, whole: (marked: boolean) => void = () => {}, /** After so many times it may be good enough. */ enough: (n: number) => boolean = () => false): Promise<void> {
  for (let n = 0; left(); n++) {
    if (n && enough(n)) return
    if (n === 3) throw new ModelError('failed', `${role}: ${left()!}`, null, true)
    let taking = Promise.resolve(), bad: unknown = null
    const p = new Pieces((x) => { taking = taking.then(() => (bad ? undefined : take(x))).catch((e: unknown) => { bad ??= e }) }, begun)
    try { await models.long({ role, writer, system, text, hear: (t) => p.hear(t), turn: () => p.turn(), ...(look && { look }) }); p.end() } finally { await taking }
    if (bad) throw bad
    if (p.ended) whole(p.marked)
  }
}

/** What is looked up while a lesson is written. The pages are kept, and an address counts only when a search returned it. */
export function looking(b: Brief, kept: Kept, taken: string[], fetch: (url: string) => Promise<Page | null>): { look: Look; read: () => Source[] } {
  const LONG = LESSONS.page, ENOUGH = 250
  const all = (kept.get('read') as Source[] | undefined) ?? [], known = new Set<string>()
  let searched = 0, asked = 0, got = all.length
  const look: Look = {
    refuse: (q) => (personal(q, b) ? LookUp('not searched: about the person') : searched >= SEARCHES ? LookUp('no more searches') : (searched++, null)),
    found: (hits: Hit[]) => { for (const h of hits) known.add(h.url) },
    read: async (url) => {
      const had = all.find((s) => s.url === url)
      if (!had && !known.has(url)) return LookUp('not read: no search returned it')
      if (!had && (got >= PAGES || asked >= TRIED)) return LookUp('no more pages')
      if (had) return pages([had])
      asked++
      const p = await fetch(url)
      if (!p || p.text.split(/\s+/).length < ENOUGH) return LookUp('it could not be read')
      if (all.some((s) => s.url === p.url)) return LookUp('it was read already')
      const s: Source = { ...p, id: `s${Math.max(0, ...[...taken, ...all.map((x) => x.id)].map((x) => Number(/\d+$/.exec(x)?.[0] ?? 0))) + 1}`, text: p.text.length > LONG ? `${p.text.slice(0, LONG).replace(/\n[^\n]*$/, '')}\n[...]` : p.text }
      got++
      all.push(s)
      await kept.put('read', all)
      return pages([s])
    },
  }
  return { look, read: () => all }
}

// ---------------------------------------------------------------- a whole lesson, or whole sections of one

const sameTitle = (a: string, b: string): boolean => flat(a).replace(/[^\p{L}\p{N}]+/gu, ' ').trim() === flat(b).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
/** The sections as they come in. Agreed ones keep their titles, whatever comes back. */
function taking(agreed: Section[] | null, got: Map<number, Part>, right: Work['right'], put: (n: number, p: Part) => Promise<void>) {
  return async (x: Piece): Promise<void> => {
    const m = /^SECTION (\d+):\s*(.*)$/.exec(x.name)
    if (!m || !x.text) return
    const k = agreed ? agreed.findIndex((s) => sameTitle(s.title, m[2]!)) : -1, n = k >= 0 ? k : Number(m[1]) - 1
    if (n < 0 || (agreed && n >= agreed.length)) return
    const p = { title: agreed?.[n]!.title ?? m[2]!.trim(), body: linked(tidy(x.text), right) }
    if (!p.body) return
    got.set(n, p)
    await put(n, p)
  }
}
const inOrder = (got: Map<number, Part>): Part[] => [...got].sort(([a], [b]) => a - b).map(([, p]) => p)
/** Those that are missing, by their numbers and titles. */
const missing = (agreed: Section[], got: Map<number, Part>): string[] => agreed.flatMap((s, i) => (got.has(i) ? [] : [`${i + 1}. ${s.title}`]))
const goOn = (got: Map<number, Part>, left: string[] | null): string => (got.size ? Told('interrupted while writing', { left: left?.length ? Told('go on with these', { left: left.join('\n') }) : Told('go on with section', { number: Math.max(...got.keys()) + 2 }), given: [...got].sort(([a], [b]) => a - b).map(([n, p]) => `=====SECTION ${n + 1}: ${p.title}=====\n${p.body}`).join('\n\n') }) : '')

export type Work = {
  models: LessonModels; writer: Writer; brief: Brief; set: Together | null; run: Runner; kept: Kept; sites: string[]
  /** What each of its sections is to cover. None when nobody agreed on any. */ agreed: Section[] | null
  /** The sections that are on the page already, when these are added to them. */ there: Part[]
  /** What was found in it before and never put right. */ open?: string[]
  /** Ideas they have from other lessons. */ ideas: { id: string; statement: string }[]
  /** What an earlier way of writing had already read for it. */ sources: Source[]; /** Ids that sources of this lesson have, which a new one may not get. */ taken: string[]
  /** The page that a link is meant for, by its id and its words. Null when there is none. */ right: (id: string, words: string) => string | null
  /** Hears each section of the draft, and which one is being written. */ wrote: (all: Part[], of: number | null) => Promise<void>; on: (title: string) => void
  /** Before the review, before the final version, and after it. */ step: (n: 1 | 2 | 3) => Promise<void>
}
export type Done = { parts: { part: Part; looked: Looked }[]; proofs: Proof[]; sources: Source[]; summary: string; ideas: Idea[] }

const known = (w: Work): string => [around(w.set), reader(w.brief), beside(w.brief, w.set), w.there.length ? Told('it is there already', { text: quoted('lesson', w.there.map((p) => `## ${p.title}\n\n${p.body}`).join('\n\n')) }) : ''].filter(Boolean).join('\n\n')
const count = (t: string): number => t.split(/\s+/).filter(Boolean).length
/** An idea has a name and says something in a sentence. */
const ideasOf = (text: string): Idea[] => text.split('\n').flatMap((l) => { const x = l.replace(/^[\s|]*(?:(?:[-*•]|\d+[.)])\s+)?/, '').replace(/\|\s*$/, ''), cells = x.includes('|') ? x.split('|') : /^(.+?)(?::\*\*|\*\*:|:|\s[–—-])\s+(.+)$/.exec(x)?.slice(1) ?? [], [label = '', statement = '', same = ''] = cells.map((t) => t.replace(/^\*\*|\*\*$/g, '').trim()); return label && count(label) <= 10 && count(statement) > 2 ? [{ label, statement, same }] : [] }).slice(0, 14)
const ideasThere = (all: Work['ideas']): string => (all.length ? Told('ideas they have', { ideas: all.slice(-400).map((i) => `${i.id}: ${i.statement}`).join('\n') }) : '')
const failed = (title: string, x: Issue): string => (x.kind === 'code' ? `- in “${title}”, block ${x.block + 1}: its code failed: ${x.why}` : `- in “${title}”, block ${x.block + 1}: it cannot be shown: ${x.why}`)
/** Everything that has to be put right, each finding with its block and with what the pages say on it. What code found has no id, because code looks at it again. */
const listed = (found: Finding[], all: { part: Part; looked: Looked }[], sources: Source[] = []): string => [...found.map((f) => {
  const home = homeOf(f, all.map((x) => x.part))
  return [`- ${f.id}, section ${f.section}, ${home ? `block ${home.section + 1}.${home.block + 1}, ` : ''}${f.kind}${f.line ? `, “${f.line}”` : ''}: ${f.what}`, ...passages(f, sources).map((p) => `  ${Final(p.named ? 'what the page says there' : 'what may bear on it', { id: p.page, text: quoted('page', p.text) })}`)].join('\n')
}), ...all.flatMap(({ part, looked }) => looked.issues.map((x) => failed(part.title, x)))].join('\n')
/** Quotes count only when they are on the page, and lines only as long as the lesson still says them. */
export function proofsOf(backed: Reviewed['backed'], all: Part[], sources: Source[]): Proof[] {
  return backed.flatMap((x): Proof[] => {
    const on = sources.find((s) => s.id === x.source), home = all.find((p) => holds(flat(p.body), flat(x.line)))
    return on && home && x.line.trim() && x.quote.split(/\s+/).length >= 4 && holds(flat(on.text), flat(x.quote)) ? [{ in: home.title, text: x.line, source: on.id, quotes: [x.quote], step: '', wrong: false }] : []
  }).filter((x, i, a) => a.findIndex((y) => y.text === x.text) === i)
}
async function reviewed(w: Work, draft: { part: Part; looked: Looked }[], sources: Source[], only = ''): Promise<Reviewed> {
  const had = w.kept.get('review') as Reviewed | undefined
  const ided = (x: { findings: (Omit<Finding, 'id' | 'source' | 'quote'> & Partial<Finding>)[]; backed: Reviewed['backed'] }): Reviewed => ({ ...x, findings: x.findings.map((f, i) => ({ ...f, id: `F${i + 1}`, source: f.source ?? '', quote: f.quote ?? '' })) })
  if (had) return ided(had)
  // They were shown the draft with another sign in the place of <, and copy it.
  const plain = (t: string) => t.replace(/‹/g, '<')
  const failures = listed([], draft)
  const got = await w.models.ask({ role: 'review', writer: w.writer, system: REVIEW, shape: Reviewed, turns: [{ by: 'us', text: [known(w), w.agreed?.length ? sections(w.brief, w.agreed) : '', sources.length ? Review('the pages', { pages: pages(sources) }) : Review('no pages'), failures ? Review('failed already', { failures }) : '',
    Review('the draft', { draft: quoted('draft', draft.map(({ part, looked }, i) => `=====SECTION ${i + 1}: ${part.title}=====\n${withOutput(part, looked.ran)}`).join('\n\n')) }), only].filter(Boolean).join('\n\n') }] })
  const said = ided({ findings: got.findings.map((f) => ({ ...f, line: plain(f.line), what: plain(f.what), quote: plain(f.quote) })), backed: got.backed.map((x) => ({ ...x, line: plain(x.line), quote: plain(x.quote) })) })
  await w.kept.put('review', said)
  return said
}

/** What is written of it already. A section belongs where its title stands in the outline now, which may have changed since. */
function drafted(agreed: Section[] | null, kept: Kept): Map<number, Part> {
  const had = (kept.get('drafted') as [number, Part][] | undefined) ?? []
  return new Map(agreed ? had.flatMap(([, p]): [number, Part][] => { const n = agreed.findIndex((s) => sameTitle(s.title, p.title)); return n < 0 ? [] : [[n, p]] }) : had)
}

/** Write, review, final version. */
export async function compose(w: Work): Promise<Done> {
  const { models, brief: b, kept, agreed } = w, seen = looking(b, kept, w.taken, (u) => models.page(u)), sources = () => [...w.sources, ...seen.read().filter((s) => !w.sources.some((x) => x.url === s.url))]
  // 1. All of it is written. Its sections are read on the page as they come.
  const first = drafted(agreed, kept)
  let over = !!kept.get('written')
  const all = () => (agreed ? missing(agreed, first) : over && first.size ? [] : ['the rest of it'])
  const take = taking(agreed, first, w.right, async (n, p) => { first.set(n, p); await kept.put('drafted', [...first]); await w.wrote(inOrder(first), agreed?.length ?? null) })
  // What was read is kept, so one that broke off after that is written from it.
  const fresh = !first.size && !w.sources.length && sources().length < FEW
  if (first.size) await w.wrote(inOrder(first), agreed?.length ?? null)
  if (all().length) await pieces(models, 'write', w.writer, `${style(b)}\n\n${WRITE(!agreed)}${fresh ? `\n\n${LOOK(w.sites)}` : ''}`,
    () => [known(w), agreed ? sections(b, agreed) : '', sources().length ? Told('pages read for it', { pages: pages(sources()) }) : '', goOn(first, agreed ? missing(agreed, first) : null)].filter(Boolean).join('\n\n'),
    () => { const l = all(); return l.length ? `not all of it was written: ${l.join(', ')}` : null }, take, (name) => { const m = /^SECTION \d+:\s*(.*)$/.exec(name); if (m) w.on(m[1]!) }, fresh ? seen.look : undefined, () => { over = true })
  if (!kept.get('written')) await kept.put('written', true)
  const draft = await Promise.all(inOrder(first).map(async (part) => ({ part, looked: await look(part, w.run) })))

  // 2. Somebody else reviews it.
  await w.step(1)
  const { findings, backed } = await reviewed(w, draft, sources())

  // 3. The final version: what has to change, put in its place by code.
  await w.step(2)
  const { parts: last, summary, ideas, said, went } = await edited(w, { key: 'final', role: 'final', system: FINAL, all: draft, found: findings.map((f) => f.id), task: Final('found', { found: listed(findings, draft, sources()) || Final('nothing was found') }) })
  await w.step(3)
  const now = last.map(drawable), open = unresolved(findings, said, draft.map((d) => d.part), now, went)
  const parts = await Promise.all(now.map(async (part, i) => { const looked = await look(part, w.run); return { part, looked: { ...looked, issues: [...looked.issues, ...(open.get(i) ?? [])] } } }))
  return { parts, sources: sources(), proofs: proofsOf(backed, parts.map((p) => p.part), sources()), summary, ideas }
}

type Edit = { key: string; role: 'write' | 'final'; system: string; all: { part: Part; looked: Looked }[]; task: string; /** Whether this block may be given again. */ may?: (block: string) => boolean; sources?: Source[]; look?: Look; /** Only a diagram is wanted. */ drawing?: boolean; /** It has to say what it did with what was found. */ found?: string[] }
const saidIn = (all: Piece[]): string | null => { const x = all.filter((p) => p.name === 'FINDINGS'); return x.length ? x.map((p) => p.text).join('\n') : null }
/** Which of the parts at the end are not there, or not what was asked for. `marked`: it was brought to its end, so few ideas are all there are. */
function lacking(now: Piece[], e: Pick<Edit, 'found' | 'drawing'>, marked: boolean): string[] {
  const of = (name: string) => now.findLast((x) => x.name === name)?.text ?? '', ideas = ideasOf(of('IDEAS')).length, answers = answersIn(saidIn(now) ?? ''), silent = (e.found ?? []).filter((id) => !answers.has(id))
  // Nothing is taken from the end of one that only draws.
  if (e.drawing) return now.some((x) => x.name === 'SUMMARY') ? [] : ['SUMMARY']
  return [...(silent.length ? [`FINDINGS for ${silent.join(', ')}`] : []), ...(count(of('SUMMARY')) < 25 ? ['SUMMARY'] : []), ...(ideas >= 4 || (marked && ideas) ? [] : ['IDEAS'])]
}
/** Asks for changes, and puts them where they belong. Nothing else is touched. */
async function edited(w: Work, e: Edit): Promise<{ parts: Part[]; summary: string; ideas: Idea[]; /** What it says it did with what was found. */ said: string | null; went: Went }> {
  const { models, brief: b, kept } = w, { all, may = () => true, drawing = false } = e
  let got = kept.get(e.key) as Piece[] | undefined
  if (!got) {
    // What came before it broke off is kept, so another try gives only the rest.
    const begun = `${e.key}:begun`, now = [...((kept.get(begun) as Piece[] | undefined) ?? [])]
    // What an earlier try gave, and whether it had come to the end of its changes.
    let marked = false, had = new Set<string>(), closed = false
    const goOn = () => {
      const left = lacking(now, e, marked)
      for (let i = now.length - 1; i >= 0; i--) if (left.includes(now[i]!.name)) now.splice(i, 1)
      had = new Set(now.map((x) => x.name)); closed = now.some((x, i) => x.name === 'SUMMARY' || x.name === 'IDEAS' || (x.name === 'FINDINGS' && i > 0))
      return now.length ? Told('interrupted while changing', { left: closed ? Told('only the end is missing', { left: left.join(', ') }) : Told('changes are missing'), given: quoted('given', now.map((x) => `=====${x.name}=====\n${x.text}`).join('\n')) }) : ''
    }
    await pieces(models, e.role, w.writer, `${style(b, drawing)}\n\n${e.system}${e.look ? `\n\n${LOOK(w.sites)}` : ''}`, () => [known(w), w.agreed?.length ? sections(w.brief, w.agreed) : '', ideasThere(w.ideas), e.sources?.length ? Told('pages read for it', { pages: pages(e.sources) }) : '', Told('the chapter', { text: all.map((x, i) => `=====SECTION ${i + 1}: ${x.part.title}=====\n${numbered(i + 1, x.part, x.looked.ran)}`).join('\n\n') }), e.task, goOn()].filter(Boolean).join('\n\n'),
      () => { const l = lacking(now, e, marked); return l.length ? `it lacks ${l.join(', ')}` : null },
      async (x) => { const end = ['FINDINGS', 'SUMMARY', 'IDEAS'].includes(x.name); if ((!end && (closed || had.has(x.name))) || now.some((y) => y.name === x.name && (y.text === x.text || (!x.name.includes('AFTER') && x.name !== 'FINDINGS')))) return; now.push(x); await kept.put(begun, now) }, undefined, e.look, (m) => { marked = m }, (n) => { const l = lacking(now, e, true).filter((x) => n < 2 || !x.startsWith('FINDINGS')); return !l.length && (n > 2 || lacking(now, e, marked).every((x) => x.startsWith('FINDINGS'))) })
    // Asked for and never given is something else than never asked for.
    if (e.found?.length && saidIn(now) === null) now.push({ name: 'FINDINGS', text: 'Nothing was said.' })
    await kept.put(e.key, got = now)
  }
  const clean = (t: string) => { const m = linked(tidy(t), w.right); return drawing ? cut({ title: '', body: m }).filter((y) => diagram(y) !== null).join('\n\n') : m }
  const at = (name: string) => got.filter((x) => x.name === name).map((x) => clean(x.text)).filter(Boolean)
  /** Null when nothing is said of the block, and nothing in it when it goes out. */
  const instead = (name: string): string[] | null => { const x = got.find((y) => y.name === name); if (!x) return null; const t = at(name).slice(0, 1); return x.text && !t.length ? null : t }
  const parts = all.map(({ part }, i): Part => {
    const old = cut(part), beyond = got.flatMap((x) => { const m = /^AFTER (\d+)\.(\d+)$/.exec(x.name); return m && Number(m[1]) === i + 1 && Number(m[2]) > old.length ? [clean(x.text)] : [] }).filter(Boolean)
    // What is put behind a block that is not there stands at the end of its section, so that it is not lost.
    const body = [...at(`AFTER ${i + 1}.0`), ...old.flatMap((t, k) => [...(!drawing && may(t) ? instead(`REPLACE ${i + 1}.${k + 1}`) ?? [t] : [t]), ...at(`AFTER ${i + 1}.${k + 1}`)]), ...beyond].join('\n\n')
    return !body || body === old.join('\n\n') ? part : { title: part.title, body }
  })
  // What made a difference, for whoever holds the answer against it.
  const place = [...parts], changed = new Set(got.flatMap((x): string[] => {
    const m = /^(REPLACE|AFTER) (\d+)\.(\d+)$/.exec(x.name), i = Number(m?.[2]) - 1, k = Number(m?.[3]) - 1
    if (!m) { const n = /^NEW AFTER \d+/.exec(x.name)?.[0]; return n && !drawing && clean(x.text) ? [n] : [] }
    if (!all[i]) return []
    if (m[1] === 'AFTER') return clean(x.text) ? [x.name] : []
    const t = cut(all[i].part)[k], to = instead(x.name)
    return !drawing && t !== undefined && may(t) && to !== null && to.join('\n\n') !== t ? [x.name] : []
  }))
  const became = (i: number, k: number): string[] => { const t = cut(all[i]!.part)[k]!; return cut({ title: '', body: (!drawing && may(t) ? instead(`REPLACE ${i + 1}.${k + 1}`) ?? [t] : [t]).join('\n\n') }) }
  // From the last one, so that the numbers hold.
  const behind = (x: Piece) => Number(/^NEW AFTER (\d+):/.exec(x.name)?.[1] ?? 0)
  if (!drawing) for (const x of got.toReversed().sort((p, q) => behind(q) - behind(p))) { const m = /^NEW AFTER (\d+):\s*(.*)$/.exec(x.name), body = m && clean(x.text); const i = m && body ? parts.findIndex((p) => sameTitle(p.title, m[2]!)) : -1; if (i >= 0) { const next = { title: parts[i]!.title, body: `${parts[i]!.body}\n\n${body as string}` }, k = place.indexOf(parts[i]!); parts[i] = next; if (k >= 0) place[k] = next } else if (m && body) parts.splice(Math.min(Number(m[1]), parts.length), 0, { title: m[2]!.trim(), body }) }
  const of = (name: string) => got.findLast((x) => x.name === name)?.text ?? ''
  return { parts, summary: of('SUMMARY'), ideas: ideasOf(of('IDEAS')), said: saidIn(got), went: { changed, became, now: (i) => parts.indexOf(place[i]!) } }
}

// ---------------------------------------------------------------- a change in a lesson that is there

const CHANGE = (only = false, found = false) => Change('instructions', { forms: FORMS(only, found) })
export type Changed = Done & { /** Which sections are different now, or new. */ touched: Set<string>; /** What was added or put right. */ any: boolean }
/**
 * One thing that is asked for, or everything the lesson lacks. For one thing: it is written, reviewed, and put right when
 * something was found. For everything: it is reviewed, and then what was found is put right. `drawing`: only a diagram is wanted.
 */
export async function change(w: Work, wants: string, drawing: string | null): Promise<Changed> {
  const seen = looking(w.brief, w.kept, w.taken, (u) => w.models.page(u)), was = w.there, sources = () => [...w.sources, ...seen.read().filter((s) => !w.sources.some((x) => x.url === s.url))]
  const looked = (all: Part[]) => Promise.all(all.map(async (part) => ({ part, looked: await look(part, w.run) }))), base: Work = { ...w, there: [] }
  let now = was, tail: { summary: string; ideas: Idea[] } = { summary: '', ideas: [] }, review: Reviewed
  const old = new Set(was.flatMap(cut))
  if (wants) {
    const task = drawing !== null ? Change('wanted: a diagram', { shows: drawing || Change('what a diagram shows') }) : Change('wanted', { what: quoted('wanted', wants) })
    const { parts, ...rest } = await edited(base, { key: 'changed', role: 'write', system: CHANGE(true), all: await looked(was), task, may: () => false, drawing: drawing !== null, ...(drawing === null && { look: seen.look }) })
    now = parts; tail = rest
    await w.step(1)
    const added = now.flatMap((p) => cut(p).filter((t) => !old.has(t)))
    review = added.length ? await reviewed(base, await looked(now), sources(), Review('only this is new', { text: quoted('new', added.join('\n\n')) })) : { findings: [], backed: [] }
  } else {
    await w.step(1)
    // What was open is looked at again with the rest, so that none of it is lost.
    review = await reviewed(base, await looked(was), sources(), w.open?.length ? Review('open since it was written', { text: quoted('open', w.open.join('\n')) }) : '')
  }
  await w.step(2)
  // In what was there before, nothing is put right that nobody asked to look at.
  const before = await looked(now), found = listed(review.findings, wants ? before.map((x) => ({ ...x, looked: { ...x.looked, issues: x.looked.issues.filter((i) => !old.has(cut(x.part)[i.block]!)) } })) : before, sources())
  let open = new Map<number, Issue[]>()
  if (found) { const { parts, said, went, ...rest } = await edited(base, { key: 'final', role: 'final', system: CHANGE(false, review.findings.length > 0), found: review.findings.map((f) => f.id), all: before, task: Final('found in a lesson that is there', { where: wants ? Final('what was just added') : Final('the chapter'), found }), may: (t) => !wants || !old.has(t), sources: sources() }); now = parts; tail = rest; open = unresolved(review.findings, said, before.map((x) => x.part), now.map(drawable), went) }
  await w.step(3)
  const touched = new Set(now.filter((p, i) => !was.includes(p) || open.has(i)).map((p) => p.title))
  const parts = await Promise.all(now.map(async (x, i) => { const part = drawable(x), l = await look(part, w.run); return { part: touched.has(x.title) ? part : x, looked: { ...l, issues: [...l.issues, ...(open.get(i) ?? [])] } } }))
  return { parts, touched, any: touched.size > 0, sources: sources(), proofs: proofsOf(review.backed, parts.map((p) => p.part), sources()), summary: touched.size ? tail.summary : '', ideas: touched.size && drawing === null ? tail.ideas : [] }
}
