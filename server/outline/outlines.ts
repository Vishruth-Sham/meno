/**
 * Outlines: what the lessons they asked for would cover, before anything is written. One is made when they ask for lessons,
 * changed by talking or by hand, and kept with the chat it was made in. Write has the lessons written from exactly what stands here.
 */
import { z } from 'zod'
import type { Cell, OutlineData, Plan, RowState } from '../../shared/outline.ts'
import { MenoError } from '../errors.ts'
import { newId } from '../ids.ts'
import { ModelError, type Gateway } from '../learn/gateway.ts'
import { topicKey, type Lessons, type Wish } from '../lessons/jobs.ts'
import { prompt } from '../prompts.ts'
import type { Store } from '../store.ts'
import { CHANGE, OUTLINE, changeMsg, outlineMsg } from './prompts.ts'

const Answer = prompt('chat/what-tools-answer'), Told = prompt('lessons/message')

type Part = { part: string; text: string; none?: true; points?: string[] }
/** `had`: a lesson that was there before. `page`: the one that was begun for it, and `topic` what it was begun as. */
export type Row = { id: string; name: string; group: string; line: string; cells: Part[]; plan?: Plan | undefined; /** Of a part of a single lesson. */ points?: string[] | undefined; /** With parts of its own, among which common ones may be. */ own?: true; had: string | null; page: string | null; topic?: string }
/** `before`: the row it stood in front of. */
type Out = Row & { before: string | null }
type Shown = { title: string; /** Of a single lesson. */ plan?: Plan | undefined; parts: string[]; /** What a letter means in all of them. */ notation?: string[] | undefined; rows: Row[]; out: Out[] }
/** What the last change did: the common parts that are new, the rows that are new or different, and in those the parts that are different. */
type Fresh = { parts: string[]; rows: Record<string, 'new' | 'changed'>; cells: Record<string, string[]> }
export type Kept = Shown & { id: string; chat: string; entry: string; one: boolean; kind: string; field: string; hard: string; /** The folder they named. */ folder: string | null; /** The chat until then, for whoever writes. */ said: string; /** The lesson, when it is a single one. */ page: string | null; topic?: string; fresh: Fresh; past: Shown[] }

const Points = z.array(z.string()).nullish().transform((x) => x ?? undefined)
const Cover = z.union([z.string(), z.object({ none: z.string() }), z.object({ text: z.string(), points: Points })])
const said = z.string().nullish().transform((x) => x ?? '')
/** As far as it is given. What is not there stays as it was. */
const Planned = { goal: z.string().nullish(), depth: z.string().nullish(), example: z.string().nullish(), builds: z.string().nullish(), leaves: z.string().nullish(), owns: z.union([z.string(), z.array(z.string()).transform((x) => x.join('; '))]).nullish() }
const Notation = z.array(z.string()).nullish()
const NewRow = z.object({ name: z.string(), group: said, line: said, ...Planned, points: Points, covers: z.record(z.string(), Cover).nullish().transform((x) => x ?? {}), have: z.string().nullish().transform((x) => x ?? null) })
export const Made = z.object({ title: z.string(), one: z.boolean(), ...Planned, kind: said, field: said, hard: said, parts: z.array(z.string()).default([]), notation: Notation, rows: z.array(NewRow).min(1).max(120), left_out: z.array(NewRow).default([]) })
export const Changed = z.object({
  title: z.string().nullish(), ...Planned, parts: z.array(z.string()).nullish(), notation: Notation, renamed: z.array(z.object({ from: z.string(), to: z.string() })).nullish().transform((x) => x ?? []),
  rows: z.array(z.object({ name: z.string(), group: z.string().nullish(), line: z.string().nullish(), ...Planned, points: Points, covers: z.record(z.string(), Cover).nullish(), have: z.string().nullish() })).nullish().transform((x) => x ?? []),
  /** The names of all rows as they stand afterwards. */ order: z.array(z.string()).nullish(), note: said,
})
type Change = z.infer<typeof Changed>

const ID = /^outline:(ol_\w{1,60})$/
/** Changes that can be taken back, one after another. */
const PAST = 10
const one = (t: string, most: number): string => { const x = t.replace(/\s+/g, ' ').trim(); return x.length <= most ? x : x.slice(0, most + 1).replace(/\s+\S*$/, '').slice(0, most) }
const words = (t: string, most: number): string => one(t, most).replace(/([^.])\.$/, '$1')
const same = (a: string, b: string): boolean => topicKey(a) === topicKey(b)
/** The common part that is meant, also when its name is written together or apart. */
const common = (parts: string[], name: string): string | undefined => { const bare = (t: string) => topicKey(t).split(' ').map((w) => w.replace(/s$/, '')).join(''); return parts.find((p) => same(p, name)) ?? parts.find((p) => bare(p) === bare(name)) }
/** How many there are is said beside it, and changes. */
const named = (title: string, n: number, single: boolean): string => { const t = words(title, 120), x = single ? null : /^(\d+) +(\S.*)$/.exec(t); return x && Number(x[1]) === n ? x[2]!.charAt(0).toUpperCase() + x[2]!.slice(1) : t }
const NONE: Fresh = { parts: [], rows: {}, cells: {} }
const pointsOf = (all: string[] | undefined): string[] | undefined => { const x = (all ?? []).map((p) => words(p, 400)).filter(Boolean).slice(0, 12); return x.length ? x : undefined }
const cellOf = (part: string, c: z.infer<typeof Cover>): Part[] => {
  const none = typeof c !== 'string' && 'none' in c, text = words(typeof c === 'string' ? c : none ? c.none : c.text, 400), points = typeof c !== 'string' && !none ? pointsOf(c.points) : undefined
  return text ? [{ part, text, ...(none && { none: true as const }), ...(points && { points }) }] : []
}
const PLAN = ['goal', 'depth', 'example', 'owns', 'builds', 'leaves'] as const
/** What is said of it anew, over what was there. Nothing said of it leaves it as it is. */
const planOf = (x: { [K in keyof Plan]?: string | null | undefined }, was?: Plan): Plan | undefined => { const p = Object.fromEntries(PLAN.flatMap((k) => { const t = words(x[k] ?? '', 700) || (was?.[k] ?? ''); return t || k !== 'owns' ? [[k, t]] : [] })) as Plan; return PLAN.some((k) => p[k]) ? p : undefined }
const NAMES: Record<keyof Plan, string> = { goal: 'Goal', depth: 'Depth', example: 'Main example', owns: 'Taught here and nowhere else', builds: 'Builds on', leaves: 'Leaves to others' }
const planWords = (p: Plan | undefined, before: string): string[] => (p ? PLAN.flatMap((k) => (p[k] ? [`${before}${NAMES[k]}: ${p[k]}`] : [])) : [])
/** What a row covers: in the order of the common parts when it has no others, and otherwise as it was given. No part that was planned is left out. */
const cellsOf = (parts: string[], covers: Record<string, z.infer<typeof Cover>>): { cells: Part[]; own: boolean } => {
  const all = Object.entries(covers).map(([k, c]) => ({ c, k: common(parts, k) })).map((x, i) => ({ ...x, name: x.k ?? one(Object.keys(covers)[i]!, 60) })), own = all.some((x) => !x.k && cellOf(x.name, x.c).length)
  const cells = (own ? all : parts.flatMap((p) => all.filter((x) => x.k === p).slice(0, 1))).flatMap((x) => cellOf(x.name, x.c))
  return { cells: cells.filter((c, i) => cells.findIndex((y) => y.part === c.part) === i), own }
}
/** Letters that all of them share, one to a line. */
const notationOf = (all: string[] | null | undefined): string[] | undefined => { const x = (all ?? []).map((t) => words(t, 200)).filter(Boolean).slice(0, 40); return x.length ? x : undefined }
/** Each concept is taught in one row. When two claim it, it stays with the one that is written, or else with the first, and the other leaves it to that one. */
function owned(rows: Row[], written: ReadonlySet<string> = new Set()): Row[] {
  const by = new Map<string, Row>(), all = (r: Row) => (r.plan?.owns ?? '').split(';').map((x) => x.trim()).filter((x) => topicKey(x))
  for (const r of [...rows.filter((x) => written.has(x.id)), ...rows.filter((x) => !written.has(x.id))]) for (const c of all(r)) if (!by.has(topicKey(c))) by.set(topicKey(c), r)
  return rows.map((r) => {
    const gone = written.has(r.id) ? [] : all(r).filter((c) => by.get(topicKey(c)) !== r)
    if (!gone.length || !r.plan) return r
    const { owns: _, ...plan } = r.plan, left = all(r).filter((c) => !gone.includes(c)).join('; ')
    return { ...r, plan: { ...plan, ...(left && { owns: left }), leaves: [r.plan.leaves, ...gone.map((c) => `${c} (in ${by.get(topicKey(c))!.name})`).filter((t) => !(r.plan!.leaves ?? '').includes(t))].filter(Boolean).join('; ') } }
  })
}
const COUNTED = (n: number, kind: string): string => `${n} ${n === 1 ? kind : /(?:s|x|z|ch|sh)$/.test(kind) ? `${kind}es` : /[^aeiou]y$/.test(kind) ? `${kind.slice(0, -1)}ies` : `${kind}s`}`

type Had = { id: string; name: string; /** Its folder. */ folder: string | null }
/** The same name in another subject is another lesson. */
const alike = (l: Had, name: string, field: string): boolean => same(l.name, name) && (!l.folder || !field.trim() || same(l.folder, field))
type Hands = {
  store: Store; models: Gateway; lessons: () => Lessons | null
  /** The lessons they have, by their page. */
  had: () => Had[]
  who: (topic: string) => Promise<{ who: string; past: string }>
  said: (chat: string) => string
  /** Puts lessons that have just been begun where they belong. */
  shelve: (pages: string[], topics: string, folder: string | null, field: string) => Promise<void>
  costs: () => 'nothing' | 'money' | null
}

export class Outlines {
  /** One change of an outline after another. */
  private readonly line = new Map<string, Promise<unknown>>()
  private readonly halting = new Set<string>()
  constructor(private readonly h: Hands) {}
  static idOf(place: string): string | null { return ID.exec(place)?.[1] ?? null }

  // ---------------------------------------------------------------- what is kept

  private find(id: string): Kept | null { const r = /^ol_\w{1,60}$/.test(id) ? this.h.store.text(id) : null; return r ? (JSON.parse(r) as Kept) : null }
  has(id: string): boolean { return this.find(id) !== null }
  titleOf(id: string): string | null { return this.find(id)?.title ?? null }
  private get(id: string): Kept { const o = this.find(id); if (!o) throw new MenoError('NOT_FOUND', 'That outline is not here any more.'); return o }
  private async put(o: Kept): Promise<void> {
    await this.h.store.change((db) => db.run('insert into blob(id, body) values (?, ?) on conflict(id) do update set body = excluded.body', o.id, JSON.stringify(o)))
    this.h.store.tabs.all({ type: 'outline', outline: o.id })
  }
  private turn<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const p = (this.line.get(id) ?? Promise.resolve()).catch(() => {}).then(fn), end = p.catch(() => {}).finally(() => { if (this.line.get(id) === end) this.line.delete(id) })
    this.line.set(id, end)
    return p
  }
  async idle(): Promise<void> { while (this.line.size) await Promise.all(this.line.values()) }

  // ---------------------------------------------------------------- how it stands

  private at(page: string | null): ReturnType<Lessons['where']> { return (page ? this.h.lessons()?.where(page) : null) ?? { state: 'plan', why: '', written: [], now: [], wants: [] } }
  /** How far one row is. In a single lesson that is one part of it. */
  private stateOf(o: Kept, r: Row, w = this.at(o.one ? o.page : r.page)): { state: RowState; why: string; page?: string; nth?: number } {
    const has = (all: string[]) => all.some((t) => same(t, r.name)), nth = w.written.findIndex((t) => same(t, r.name)), page = (o.one ? o.page : r.page) ?? undefined
    if (!o.one) {
      if (r.had && this.h.store.has(r.had)) return { state: 'have', why: '', page: r.had }
      return { state: w.state, why: w.why, ...(page && (w.state === 'ready' || (w.state !== 'plan' && w.written.length > 0)) && { page }) }
    }
    if (page && nth >= 0) return { state: 'ready', why: '', page, nth }
    // Whatever became of it, a part that is not on its page is not written, and it was not asked for unless it is one of those.
    if (w.state === 'plan' || w.state === 'ready' || (w.wants && !has(w.wants))) return { state: 'plan', why: '' }
    return { state: w.state === 'writing' && !has(w.now) ? 'waiting' : w.state, why: w.why }
  }
  private states(o: Kept): Map<string, ReturnType<Outlines['stateOf']>> { const w = o.one ? this.at(o.page) : undefined; return new Map(o.rows.map((r) => [r.id, this.stateOf(o, r, w)])) }
  view(id: string): OutlineData {
    const o = this.get(id), at = this.states(o), halting = this.halting.has(id), w = o.one ? this.at(o.page) : null, rows = o.rows.map((r) => ({ r, ...at.get(r.id)! })), is = (...s: RowState[]) => rows.filter((x) => s.includes(x.state))
    const going = w ? w.state === 'waiting' || w.state === 'writing' : is('waiting', 'writing').length > 0, still = is('stopped'), can = !halting && (!going || !o.one) && is('plan', 'stopped').length > 0
    // Only what was asked for is counted, and only until it is there.
    const wanted = w ? rows.filter((x) => (w.wants ? w.wants.some((t) => same(t, x.r.name)) : true)) : rows.filter((x) => x.state !== 'have' && x.state !== 'plan'), done = wanted.filter((x) => x.state === 'ready').length
    const why = going ? '' : still.find((x) => x.why)?.why ?? ''
    return {
      id, title: o.title, one: o.one, ...(o.one && o.plan && { plan: o.plan }), kind: o.kind, chat: o.chat, parts: o.parts.map((name) => ({ name, ...(o.fresh.parts.includes(name) && { fresh: true as const }) })),
      rows: rows.map(({ r, state, why, page, nth }) => ({
        id: r.id, name: r.name, group: r.group, line: r.line, cells: r.cells.map((c): Cell => ({ ...c, ...(o.fresh.cells[r.id]?.includes(c.part) && { fresh: true as const }) })), ...(r.plan && { plan: r.plan }), ...(r.points && { points: r.points }), state, ...(state === 'stopped' && why && { why }), ...(page && { page }), ...(nth !== undefined && { at: nth }), ...(o.fresh.rows[r.id] && { fresh: o.fresh.rows[r.id]! }),
        off: !going && rows.length > 1 && state !== 'ready',
      })),
      out: o.out.map((r) => ({ id: r.id, name: r.name })), free: !going || !o.one, written: going || still.length ? { done, of: wanted.length } : null, going, can, ...(why && { why }), ...(can && this.h.costs() === 'money' && { costs: true as const }),
      ...(o.one && o.page && this.h.store.has(o.page) && { page: o.page }),
    }
  }
  /** Beside its name on the card in the chat. */
  brief(id: string): string { const o = this.get(id); return o.one ? COUNTED(o.rows.length, 'part') : COUNTED(o.rows.length, o.kind) }
  private all(): Kept[] { return this.h.store.db.all<{ body: string }>("select body from blob where id glob 'ol_*' order by id desc").map((r) => JSON.parse(r.body) as Kept) }
  private held(page: string, all = this.all()): Kept | undefined { return all.find((o) => (o.one ? o.page === page : o.rows.some((r) => r.page === page && !(r.had && this.h.store.has(r.had))))) }
  /** The pages of its lessons that were begun or are to be. */
  lessonsOf(id: string): ReadonlySet<string> { const o = this.get(id); return new Set((o.one ? [o.page] : o.rows.map((r) => r.page)).filter((p): p is string => !!p)) }
  /** There is something to show for this lesson. */
  can(page: string): boolean { return (this.h.lessons()?.planOf(page).length ?? 0) > 0 || !!this.held(page) }
  /** Lessons that stand in the outline of a chat and that nothing is on yet. That is where they are found until then. */
  ahead(): ReadonlySet<string> { const lessons = this.h.lessons(); return new Set(!lessons ? [] : this.all().filter((o) => o.chat && this.h.store.has(o.chat)).flatMap((o) => (o.one ? [o.page] : o.rows.map((r) => r.page))).filter((p): p is string => !!p && this.h.store.has(p) && lessons.unbegun(p))) }
  /** The outline that the lesson on this page is written from. A lesson from before there were any gets one, with what was planned for it and never written on offer. */
  async of(page: string): Promise<string> {
    const lessons = this.h.lessons(), plan = lessons?.planOf(page) ?? []
    const had = this.held(page)
    const row = (x: { title: string; line: string }): Row => ({ id: newId('r'), name: x.title, group: '', line: x.line, cells: [], had: null, page: null })
    if (had) {
      // Something that was put on its page since then stands in it too.
      const more = had.one ? plan.filter((x) => x.there && ![...had.rows, ...had.out].some((r) => same(r.name, x.title))) : []
      if (more.length) await this.put({ ...had, rows: [...had.rows, ...more.map(row)] })
      return had.id
    }
    if (!plan.length) throw new MenoError('NOT_FOUND', 'There is no outline of this lesson.')
    // Its writing is over, so what is missing was left out. As long as it is not, all of it is on its way.
    const over = lessons!.where(page).state === 'ready', { title } = this.h.store.read(page), id = newId('ol'), rows = plan.map((x) => ({ ...row(x), there: x.there || !over }))
    const bare = ({ there: _, ...r }: Row & { there: boolean }): Row => r
    await this.put({
      id, chat: '', entry: '', title, one: true, kind: 'lesson', field: '', hard: '', folder: null, said: '', parts: [], rows: rows.filter((r) => r.there).map(bare),
      out: rows.flatMap((r, i) => (r.there ? [] : [{ ...bare(r), before: rows.slice(i + 1).find((x) => x.there)?.id ?? null }])), page, fresh: NONE, past: [],
    })
    return id
  }
  /** For the one who answers in the chat, and `full` for the one who changes it. */
  inWords(id: string, full = false): string {
    const o = this.get(id), v = this.view(id), all = v.rows.every((r) => r.state === 'ready' || r.state === 'have'), STATE: Record<RowState, string> = { plan: '', have: ' [WRITTEN: they had this lesson already]', waiting: ' [waits to be written]', writing: ' [being written now]', ready: ' [WRITTEN]', stopped: ' [stopped before it was finished]' }
    const points = (all: string[] | undefined) => (full ? (all ?? []).map((p) => `      - ${p}`) : [])
    const row = (r: Row, n: string, mark: string): string => [`${n}${r.name}${mark}${r.line ? `: ${r.line}` : ''}`, ...r.cells.map((c) => [`   ${c.part}: ${c.none ? '(does not apply) ' : ''}${c.text}`, ...points(c.points)].join('\n')), ...points(r.points), ...(full ? planWords(r.plan, '   ') : [])].join('\n')
    let group = ''
    return [
      `${o.title} (${o.one ? 'one lesson, whose parts these are' : `several, each called ${o.kind}`})`, ...(full ? planWords(o.plan, '') : []), ...(o.one ? [] : [`Every one covers: ${o.parts.join(', ')}`]), ...(full && o.notation ? [`Letters that all share: ${o.notation.join('; ')}`] : []),
      ...o.rows.flatMap((r, i) => { const head = r.group && r.group !== group ? [`GROUP ${r.group}`] : []; group = r.group; return [...head, row(r, `${i + 1}. `, STATE[v.rows[i]!.state])] }),
      ...(o.out.length ? [`LEFT OUT, on offer: ${o.out.map((r) => r.name).join(', ')}`] : []),
      v.going ? `It is being written: ${v.written?.done ?? 0} of ${v.written?.of ?? 0}.` : all ? 'All of it is written.' : v.written ? `Not all of it is written: ${v.written.done} of ${v.written.of}.${v.why ? ` ${v.why}` : ''}` : v.rows.some((r) => r.state === 'ready') ? 'What is marked is written, and the rest is not.' : 'Nothing of it is written yet.',
    ].join('\n')
  }

  // ---------------------------------------------------------------- made and changed

  private row(r: z.infer<typeof NewRow>, parts: string[], single: boolean, lessons: Had[], field: string): Row {
    const name = words(r.name, 120), { cells, own } = single ? { cells: [], own: false } : cellsOf(parts, r.covers)
    const had = single ? undefined : lessons.find((l) => l.id === r.have) ?? lessons.find((l) => alike(l, name, field))
    const plan = single ? undefined : planOf(r), points = single ? pointsOf(r.points) : undefined
    return { id: newId('r'), ...(plan && { plan }), ...(points && { points }), name, group: single ? '' : one(r.group, 60), line: words(r.line, 300), cells, ...(own && { own: true as const }), had: had?.id ?? null, page: null }
  }
  /** Nothing is written yet. `count`: how many they asked for. */
  async make(t: { chat: string; entry: string; signal: AbortSignal }, want: { what: string; count: number | null; folder: string | null }): Promise<string> {
    const lessons = this.h.had(), { who, past } = await this.h.who(want.what), chat = this.h.said(t.chat)
    const m = await this.h.models.json({ role: 'outliner', system: OUTLINE, text: outlineMsg({ what: want.what, count: want.count, who, past, chat, lessons: lessons.slice(-200).map((l) => `- ${l.id}: ${l.name}${l.folder ? ` (in ${l.folder})` : ''}`).join('\n') }), signal: t.signal }, Made)
    const single = m.one, parts = single ? [] : [...new Set(m.parts.map((p) => words(p, 60)).filter(Boolean))], seen = new Set<string>()
    const own = (x: Row) => !!x.name && !seen.has(topicKey(x.name)) && !!seen.add(topicKey(x.name))
    let rows = m.rows.map((r) => this.row(r, parts, single, lessons, m.field)).filter(own)
    if (!rows.length) throw new ModelError('failed')
    // As many as they asked for. What is over is on offer.
    const over = !single && want.count && want.count > 1 ? rows.slice(want.count) : []
    rows = over.length ? rows.slice(0, want.count!) : rows
    // They have that lesson. What is not in it yet can be added to it.
    const there = single && (lessons.find((l) => alike(l, m.title, m.field)) ?? null)
    if (there) return this.of(there.id)
    const id = newId('ol'), plan = single ? planOf(m) : undefined
    await this.put({
      id, chat: t.chat, entry: t.entry, title: named(m.title, rows.length, single) || rows[0]!.name, one: single, kind: one(m.kind, 24).toLowerCase() || 'lesson', field: one(m.field, 60), hard: one(m.hard, 400), folder: want.folder, said: chat, ...(plan && { plan }),
      parts, ...(!single && notationOf(m.notation) && { notation: notationOf(m.notation) }), rows: owned(together(rows)), out: [...over, ...m.left_out.map((r) => this.row(r, parts, single, lessons, m.field)).filter(own).slice(0, 6)].map((r) => ({ ...r, before: null })), page: null, fresh: NONE, past: [],
    })
    return id
  }
  /** What they said about it, done in it. Gives back what to know about it for the reply. */
  change(id: string, change: string, signal: AbortSignal): Promise<string> {
    return this.turn(id, async () => {
      const o = this.get(id)
      this.quiet(o)
      const lessons = this.h.had()
      const c = await this.h.models.json({ role: 'reviser', system: CHANGE, text: changeMsg({ outline: this.inWords(id, true), change, chat: this.h.said(o.chat), lessons: lessons.slice(-200).map((l) => `- ${l.id}: ${l.name}${l.folder ? ` (in ${l.folder})` : ''}`).join('\n') }), signal }, Changed)
      const next = this.apply(this.get(id), c, lessons)
      if (!next) throw new MenoError('CONFLICT', c.note ? `Nothing in the outline was changed. ${one(c.note, 300)}` : Answer('nothing in the outline is different'))
      await this.keep(o, next.o)
      return [next.did, c.note && `To tell them: ${one(c.note, 300)}`].filter(Boolean).join(' ')
    })
  }
  /** The change before this one is taken back. */
  back(id: string): Promise<string> {
    return this.turn(id, async () => {
      const o = this.get(id), last = o.past.at(-1)
      this.quiet(o)
      if (!last) throw new MenoError('CONFLICT', 'There is no change of the outline to take back.')
      // What has been written or begun since stays, where it stands now.
      const begun = o.rows.filter((r) => (o.one ? this.stateOf(o, r).state === 'ready' : r.page) && !last.rows.some((x) => x.id === r.id))
      let rows = last.rows.map((r) => { const now = [...o.rows, ...o.out].find((x) => x.id === r.id); return now?.page ? now : r })
      for (const r of begun) { const n = o.rows.slice(0, o.rows.indexOf(r)).reverse().map((x) => rows.findIndex((y) => y.id === x.id)).find((k) => k >= 0) ?? -1; rows = [...rows.slice(0, n + 1), r, ...rows.slice(n + 1)] }
      const parts = begun.length && !o.one ? o.parts : last.parts
      await this.keep(o, { ...o, ...last, plan: last.plan, notation: last.notation, parts, rows, out: last.out.filter((x) => !rows.some((r) => r.id === x.id)), fresh: NONE, past: o.past.slice(0, -1) }, false)
      return begun.length ? Answer('taken back, but not all of it', { lessons: begun.map((r) => r.name).join(', '), why: o.one ? 'that is written already and stays in the lesson' : 'that is written already or on its way, so it stays' }) : 'The last change is taken back.'
    })
  }
  takeOut(id: string, row: string): Promise<void> {
    return this.turn(id, async () => {
      const o = this.get(id), n = o.rows.findIndex((r) => r.id === row), r = o.rows[n]
      if (!r) return
      if (!this.view(id).rows[n]!.off) throw new MenoError('CONFLICT', 'That cannot be taken out now.')
      await this.keep(o, { ...o, rows: o.rows.filter((x) => x !== r), out: [...o.out, { ...r, before: o.rows[n + 1]?.id ?? null }], fresh: NONE })
    })
  }
  putBack(id: string, row: string): Promise<void> {
    return this.turn(id, async () => {
      const o = this.get(id), r = o.out.find((x) => x.id === row)
      if (!r) return
      this.quiet(o)
      await this.keep(o, { ...o, rows: into(o.rows, r, r.before), out: o.out.filter((x) => x !== r), fresh: NONE })
    })
  }
  /** While a single lesson is being written, it goes by its outline as it was. */
  private quiet(o: Kept): void { if (o.one && ['waiting', 'writing'].includes(this.at(o.page).state)) throw new MenoError('CONFLICT', 'This lesson is being written, so its outline cannot change now. It can once the writing is stopped or done.') }
  private async keep(was: Kept, next: Kept, remember = true): Promise<void> {
    const { title, plan, parts, notation, rows, out } = was, o = { ...next, ...(remember && { past: [...was.past, { title, plan, parts, notation, rows, out }].slice(-PAST) }) }
    await this.put(o)
    const lessons = this.h.lessons()
    if (!lessons) return
    // One that was on its way and is swapped for another: that one is written in its place.
    let free = o.one || !remember ? 0 : was.rows.filter((r) => r.page && !o.rows.some((x) => x.id === r.id) && ['waiting', 'writing'].includes(this.stateOf(was, r).state)).length
    // A lesson that waits to be written is written as it stands now, and one that was taken out is not written.
    for (const r of was.rows) if (r.page && !o.rows.some((x) => x.id === r.id)) await lessons.drop(r.page)
    if (!o.one) for (const r of o.rows) if (r.page && o.rows.some((x) => x.id === r.id) && this.stateOf(o, r).state === 'waiting') await lessons.start(r.topic ?? r.name, null, this.wish(o, r), o.entry || null)
    if (!free) return
    const begun: string[] = []
    let now = o
    for (const { id } of o.rows) {
      const r = now.rows.find((x) => x.id === id)!
      if (free <= 0 || was.rows.some((x) => x.id === id) || this.stateOf(now, r).state !== 'plan') continue
      free--
      now = await this.begin(now, r, begun)
    }
    this.shelve(now, begun)
  }
  /** One of several is begun, or goes on. `begun` gets the page when it is a new one. */
  private async begin(o: Kept, r: Row, begun: string[]): Promise<Kept> {
    const isNew = !r.page || !this.h.store.has(r.page), topic = (!isNew && r.topic) || this.topic(r.name, o), page = await this.h.lessons()!.start(topic, null, this.wish(o, r), o.entry || null)
    const next = { ...o, rows: o.rows.map((x) => (x.id === r.id ? { ...x, had: null, page, topic } : x)) }
    await this.put(next)
    if (isNew) begun.push(page)
    return next
  }
  /** What a lesson is begun as. One of the same name in another subject is another lesson. */
  private topic(name: string, o: Kept): string {
    const had = this.h.lessons()!.has(name)
    if (!had) return name
    const l = this.h.had().find((x) => x.id === had), free = [o.field, o.title, `${o.title} 2`].filter(Boolean).map((x) => `${name} (${x})`).find((x) => !this.h.lessons()!.has(x))
    // One that stands there with nothing on it is the one that is meant.
    return l && free ? free : name
  }
  /** Puts what was begun just now in its folder, all of it at once. What they moved since stays where they put it. */
  private shelve(o: Kept, pages: string[]): void {
    if (pages.length) void this.h.shelve(pages, o.one ? o.title : o.rows.map((r) => r.name).join(', ').slice(0, 1500), o.folder, o.field).catch((e: unknown) => { console.error('outline, filing:', (e as Error).message) })
  }

  /** Null when it comes to nothing. */
  private apply(o: Kept, c: Change, lessons: Had[]): { o: Kept; did: string } | null {
    const fresh: Fresh = { parts: [], rows: {}, cells: {} }, fast = new Set(o.rows.filter((r) => ['have', 'ready', 'writing'].includes(this.stateOf(o, r).state)).map((r) => r.id)), left = new Set<string>(), did: string[] = []
    const title = c.title ? named(c.title, c.order?.length ?? o.rows.length, o.one) || o.title : o.title
    let parts = o.parts, rows = o.rows.map((r) => ({ ...r })), out = o.out.map((r) => ({ ...r }))
    const mark = (r: Row, how: 'new' | 'changed') => { fresh.rows[r.id] ??= how }
    for (const x of c.renamed) {
      const to = words(x.to, 120), part = parts.find((p) => same(p, x.from)), r = rows.find((y) => same(y.name, x.from))
      if (!to || to === (part ?? r?.name)) continue
      if (part && !parts.some((p) => p !== part && same(p, to))) { parts = parts.map((p) => (p === part ? to : p)); for (const y of [...rows, ...out]) if (!fast.has(y.id)) y.cells = y.cells.map((k) => (k.part === part ? { ...k, part: to } : k)); fresh.parts.push(to) }
      else if (r && !part && !rows.some((y) => y !== r && same(y.name, to))) { if (fast.has(r.id)) left.add(r.name); else { r.name = to; mark(r, 'changed') } }
    }
    if (c.parts && !o.one) {
      const next = [...new Set(c.parts.map((p) => words(p, 60)).filter(Boolean))].map((p) => parts.find((x) => same(x, p)) ?? p)
      if (next.length) {
        const added = next.filter((p) => !parts.includes(p)), gone = parts.filter((p) => !next.includes(p))
        fresh.parts.push(...added)
        for (const r of [...rows, ...out]) if (!fast.has(r.id)) r.cells = r.cells.filter((k) => !gone.includes(k.part))
        if (gone.length) did.push(`${gone.join(', ')} taken out of all of them.`)
        parts = next
      }
    }
    for (const x of c.rows) {
      const there = rows.find((r) => same(r.name, x.name)), back = there ? undefined : out.find((r) => same(r.name, x.name))
      if (there && fast.has(there.id)) { left.add(there.name); continue }
      const r: Row = there ?? (back ? (({ before: _, ...y }) => y)(back) : this.row({ name: x.name, group: x.group ?? '', line: x.line ?? '', ...Object.fromEntries(PLAN.map((k) => [k, x[k]])), points: x.points, covers: x.covers ?? {}, have: x.have ?? null }, parts, o.one, lessons, o.field))
      if (!r.name) continue
      if (!there && !back) mark(r, 'new')
      else {
        const line = x.line ? words(x.line, 300) : r.line, group = !o.one && typeof x.group === 'string' && x.group.trim() ? one(x.group, 60) : r.group, new_: string[] = []
        // Points that go with other words than those that stand there now are none.
        const points = o.one ? pointsOf(x.points) ?? (line === r.line ? r.points : undefined) : undefined, plan = o.one ? undefined : planOf(x, r.plan)
        if (line !== r.line || group !== r.group || JSON.stringify([points, plan]) !== JSON.stringify([r.points, r.plan])) mark(r, 'changed')
        r.line = line; r.group = group; r.points = points; r.plan = plan
        for (const [name, v] of o.one ? [] : Object.entries(x.covers ?? {})) {
          const part = r.cells.find((k) => same(k.part, name))?.part ?? common(parts, name) ?? one(name, 60), [cell] = part ? cellOf(part, v) : [], old = r.cells.find((k) => k.part === part)
          if (!cell || (old && old.text === cell.text && !!old.none === !!cell.none && (!cell.points || JSON.stringify(old.points) === JSON.stringify(cell.points)))) continue
          r.cells = old ? r.cells.map((k) => (k === old ? cell : k)) : [...r.cells, cell]
          // One that only this row has makes it a row with parts of its own.
          if (!parts.includes(cell.part)) r.own = true
          new_.push(cell.part)
        }
        // A part that all of them have now is marked once, at the top, and in the rows that are opened.
        if (new_.length) { fresh.cells[r.id] = new_; if (!new_.every((p) => fresh.parts.includes(p))) mark(r, 'changed') }
        if (back) { out = out.filter((y) => y !== back); fresh.rows[r.id] = 'new' }
      }
      if (!there) rows = into(rows, r, null)
    }
    if (c.order?.length) {
      const order = c.order, at = (r: Row) => order.findIndex((n) => same(n, r.name)), had = rows
      // One that was left out and is named now comes in.
      for (const r of out.filter((x) => at(x) >= 0 && !rows.some((y) => same(y.name, x.name)))) { out = out.filter((y) => y !== r); rows = [...rows, (({ before: _, ...y }) => y)(r)]; fresh.rows[r.id] = 'new' }
      const news = new Set(rows.filter((r) => fresh.rows[r.id] === 'new').map((r) => r.id))
      // One they have already can go off the list. One that is written or being written cannot.
      const stays = (r: Row) => at(r) >= 0 || news.has(r.id) || (fast.has(r.id) && this.stateOf(o, r).state !== 'have')
      const kept = rows.filter(stays), go = rows.filter((r) => !stays(r))
      for (const r of kept) if (at(r) < 0 && !news.has(r.id)) left.add(r.name)
      // What is not named stands after the one it stood after.
      const place = new Map<string, number>()
      kept.forEach((r, i) => place.set(r.id, at(r) >= 0 ? at(r) : (i ? place.get(kept[i - 1]!.id)! : -1) + 0.001))
      rows = kept.toSorted((a, b) => place.get(a.id)! - place.get(b.id)!)
      out = [...out, ...go.map((r) => ({ ...r, before: had.slice(had.indexOf(r) + 1).find((x) => rows.includes(x))?.id ?? null }))]
    }
    for (const r of rows) if (!r.own && !fast.has(r.id) && !o.one) r.cells = parts.flatMap((p) => r.cells.filter((k) => k.part === p))
    rows = owned(together(rows), fast)
    const notation = o.one ? undefined : c.notation?.length ? notationOf(c.notation) : o.notation
    const plan = o.one ? planOf(c, o.plan) : undefined, now = { title, plan, parts, notation, rows, out }, bare = (x: Shown) => JSON.stringify([x.title, x.plan, x.parts, x.notation, x.rows, x.out.map((r) => r.id)])
    if (!rows.length || bare(now) === bare(o)) return null
    const news = rows.filter((r) => fresh.rows[r.id] === 'new'), diff = rows.filter((r) => fresh.rows[r.id] === 'changed' || (fresh.cells[r.id] && !fresh.rows[r.id])), gone = o.rows.filter((r) => !rows.some((x) => x.id === r.id))
    if (fresh.parts.length) did.push(`New among the parts: ${fresh.parts.join(', ')}.`)
    if (news.length) did.push(`Came in: ${news.map((r) => r.name).join(', ')}.`)
    if (gone.length) did.push(`Went out: ${gone.map((r) => r.name).join(', ')}.`)
    if (diff.length) did.push(`Different now: ${diff.length > 8 ? `${diff.length} of them` : diff.map((r) => r.name).join(', ')}.`)
    for (const p of fresh.parts) { const no = rows.filter((r) => r.cells.some((k) => k.part === p && k.none)); if (no.length) did.push(`${p} does not apply to ${no.map((r) => r.name).join(', ')}, and it says so there.`) }
    if (left.size) did.push(`Not changed, because it is written already or being written: ${[...left].join(', ')}.`)
    return { o: { ...o, ...now, fresh }, did: did.join(' ') || 'The order is different now.' }
  }

  // ---------------------------------------------------------------- written

  /** The others that were planned with the lesson on this page, and its place among them. Null for one that stands by itself. */
  setOf(page: string): ReturnType<Lessons['setOf']> {
    const o = this.held(page), at = o && !o.one ? o.rows.findIndex((r) => r.page === page) : -1
    return o && at >= 0 ? { title: o.title, kind: o.kind, parts: o.parts, at, ...(o.notation && { notation: o.notation }), rows: o.rows.map((r) => ({ name: r.name, line: [r.line, r.plan?.goal].filter(Boolean).join('. '), ...(r.plan?.owns && { owns: r.plan.owns }), covers: r.cells.map((c) => `${c.part}: ${c.none ? '(does not apply) ' : ''}${c.text}`).join('\n'), page: r.had && this.h.store.has(r.had) ? r.had : r.page })) } : null
  }
  /** What a lesson is asked for with: its part of the outline, and all of it. */
  private wish(o: Kept, r: Row | null): Wish {
    const cells: Part[] = r ? r.cells : o.rows.map((x) => ({ part: x.name, text: x.line, ...(x.points && { points: x.points }) })), none = cells.filter((c) => c.none)
    const plan = planWords(r ? r.plan : o.plan, '').join('\n'), at = r ? o.rows.indexOf(o.rows.find((x) => x.id === r.id)!) : 0
    // Rows before it with parts of their own, which are the shared basics. One that has its own parts itself takes those it names.
    const before = r ? o.rows.slice(0, Math.max(0, at)).filter((x) => x.own && (x.had ?? x.page) && (!r.own || (r.plan?.builds ?? '').toLowerCase().includes(x.name.toLowerCase()))) : []
    return {
      about: [r ? `${r.line}${r.line ? '. ' : ''}${Told('one of several', { title: o.title, kind: o.kind })}` : '', ...none.map((c) => Told('a part that does not apply', { part: c.part, text: c.text }))].filter(Boolean).join('\n'),
      field: o.field, hard: o.hard, chat: o.said, ...(plan && { plan }),
      // One that only came to be a name is planned like any other lesson.
      parts: cells.filter((c) => !c.none).map((c) => ({ title: c.part, text: c.text, ...(c.points && { points: c.points }) })),
      known: before.map((x) => ({ name: x.name, teaches: [x.line, ...x.cells.map((c) => c.text)].filter(Boolean).join('; '), page: (x.had ?? x.page)! })),
    }
  }
  /** Everything in it that is not written yet, in its order. How many that is. */
  write(id: string): Promise<number> {
    return this.turn(id, async () => {
      const lessons = this.h.lessons()
      if (!lessons || !this.h.costs()) throw new MenoError('CONFLICT', 'Lessons cannot be made on this Mac now.')
      let o = this.get(id)
      const go = (s: RowState) => s === 'plan' || s === 'stopped'
      const begun: string[] = []
      let n = 0
      if (o.one) {
        const { state } = this.at(o.page), todo = o.rows.filter((r) => go(this.stateOf(o, r).state)), there = !!o.page && this.at(o.page).written.length > 0
        // Its first writing goes on, or begins. After that, pages are only ever added.
        if (todo.length && (state === 'plan' || (state === 'stopped' && !lessons.over(o.page!)))) {
          const isNew = !o.page || !this.h.store.has(o.page), topic = (!isNew && o.topic) || this.topic(o.title, o)
          o = { ...o, topic, page: await lessons.start(topic, null, this.wish(o, null), o.entry || null) }
          if (isNew) begun.push(o.page!)
          n = 1
        } else if (todo.length && there && (await lessons.more(o.page!, todo.map((r) => ({ title: r.name, text: r.line, ...(r.points && { points: r.points }) })), o.rows.map((r) => r.name), o.entry || null))) n = 1
      } else for (const { id: row } of o.rows) {
        const r = o.rows.find((x) => x.id === row)!
        if (go(this.stateOf(o, r).state)) { o = await this.begin(o, r, begun); n++ }
      }
      if (n) await this.put({ ...o, fresh: NONE })
      this.shelve(o, begun)
      return n
    })
  }
  /** What is written stays. The last one first, so that none begins because the one before it was stopped. */
  stop(id: string): Promise<void> {
    return this.turn(id, async () => {
      this.halting.add(id)
      const o = this.get(id), pages = o.one ? [o.page] : o.rows.filter((r) => ['waiting', 'writing', 'stopped'].includes(this.stateOf(o, r).state)).map((r) => r.page)
      try { for (const p of pages.toReversed()) if (p) await this.h.lessons()?.halt(p) } finally { this.halting.delete(id) }
      this.h.store.tabs.all({ type: 'outline', outline: id })
    })
  }
}
/** In front of the one it stood before, or else at the end of its group. */
function into(rows: Row[], r: Row, before: string | null): Row[] {
  const row = (({ before: _, ...x }: Row & { before?: string | null }) => x)(r), at = before ? rows.findIndex((x) => x.id === before) : -1, last = r.group ? rows.findLastIndex((x) => x.group === r.group) : -1, n = at >= 0 ? at : last >= 0 ? last + 1 : rows.length
  return [...rows.slice(0, n), row, ...rows.slice(n)]
}
/** The ones of a group stand together, where the first of them is. */
const together = (rows: Row[]): Row[] => { const groups = [...new Set(rows.map((r) => r.group))]; return groups.flatMap((g) => rows.filter((r) => r.group === g)) }
