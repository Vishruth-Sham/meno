/**
 * The plan for what to learn: where it ends, and subjects in an order, each with what they learn in it, what they can do
 * after it, why it is there and what it builds on. It is kept as single values and never as a text, down to one for each
 * thing to learn, so every change is one small edit that can be taken back by itself, also after a later one. How long anything takes
 * is not known, so nothing here says it. A plan from before may still hold hours, which are not read.
 */
import type { Bit, StudyPlan } from '../../shared/api.ts'
import { MenoError } from '../errors.ts'
import { newId } from '../ids.ts'
import { topicKey } from '../lessons/jobs.ts'
import { prompt } from '../prompts.ts'
import type { Store } from '../store.ts'
import { nameOf, type Done, type Goals } from './goals.ts'
import { dateOf, goalDate, plusDays, timeOf, type Decisions } from './route.ts'
import { PLAN } from '../settings.ts'

const Them = prompt('shared/about-them')

export type Idea = { id: string; text: string; at: number }
export type Row = { id: string; name: string; reason: string; at: number; learn: Idea[]; able: string; /** The subjects it builds on, by id. */ on: string[] }
/** `on`: by name. */
export type Detail = { reason?: string; learn?: string[]; able?: string; on?: string[] }
export type Subject = { name: string; reason: string } & Detail
export type Edit =
  | { do: 'add'; subject: Subject; before?: string | null }
  | { do: 'remove'; subject: string }
  | { do: 'move'; subject: string; before: string | null }
  | { do: 'rename'; subject: string; name: string }
  | { do: 'reason'; subject: string; reason: string }
  | { do: 'able'; subject: string; able: string }
  | { do: 'on'; subject: string; on: string[] }
  | { do: 'learn'; subject: string; learn: string[]; before?: string | null }
  | { do: 'unlearn'; subject: string; idea: string }
  | { do: 'relearn'; subject: string; idea: string; to: string }
  | { do: 'end'; end: string }
/** What another goal would do. It stands with the reply that offers it until they press a button. */
export type Would = { /** Whose plan it is about, by id. */ of?: string; goal: string; by: { words: string; date: string | null } | null; add: (Subject & { before: string | null })[]; up: { name: string; before: string | null; reason: string }[]; off: string[]; /** Where the plan ends then. */ end?: string }

export const MOST = PLAN.subjects
/** So many things to learn in one subject. */
const IDEAS = PLAN.ideas, IDEA = 200, ABLE = 300, END = 500
const one = (t: string, most = 200) => t.replace(/\s+/g, ' ').trim().slice(0, most)
const short = (t: string) => (t.length > 60 ? `${t.slice(0, 60).replace(/\s\S*$/, '')}…` : t)
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)
const num = (v: unknown): number | null => (typeof v === 'number' ? v : null)
/** What a change to the goal or the date takes with it: words that no longer say what is true, and a length that was set before. */
export function along(to: Decisions, was: Decisions): Decisions {
  const out = { ...to }, drop = (...keys: string[]) => { for (const k of keys) if (!(k in out) && was[k] !== undefined) out[k] = null }
  if ('goal.text' in to) drop('goal.from')
  if ('goal.date' in to) drop('by.words', 'by.from', 'study.weeks')
  if ('by.words' in to) drop('by.from')
  return out
}
const dayMonth = (date: string) => new Date(timeOf(date)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })
/** What they work towards and by when, in words. `time` is what they once said about their time. It is kept, and nothing is worked out from it. */
export function towards(p: Decisions): { goal: string | null; by: string | null; date: string | null; time: string | null } {
  const time = str(p['time.words']), date = goalDate(p)
  // "Make it four weeks" was once kept as a length.
  const weeks = num(p['study.weeks']), begun = str(p['study.begun']), length = weeks ? (begun ? `By ${dayMonth(plusDays(begun, weeks * 7))}` : `${weeks} week${weeks === 1 ? '' : 's'}`) : null
  return { goal: str(p['goal.text']), by: str(p['by.words']) ?? (date ? dayMonth(date) : length), date, time: time && time.charAt(0).toUpperCase() + time.slice(1) }
}

export class Study {
  /** `knows`: the subjects they say they know, or have shown. The plan follows them by itself, also before it runs. `one`: the plan of this goal. Without it, of the one that is meant when nobody says. */
  constructor(private readonly store: Store, private readonly now: () => number, private readonly goals: Goals, private readonly knows: () => string[] = () => [], private readonly one: string | null = null) {}
  of(goal: string): Study { return new Study(this.store, this.now, this.goals, this.knows, goal) }
  get goal(): string | null { return this.one ?? this.goals.orWaiting() }
  /** What was decided for it. */
  plan(): Decisions { const g = this.goal; return g === null ? {} : this.store.plan(g) }
  private known(): (name: string) => boolean { const all = new Set(this.knows().map(topicKey)); return (name) => all.has(topicKey(name)) }
  /** Where it begins: the first subject that they do not know yet. */
  first(): string { const rows = this.rows(), known = this.known(); return (rows.find((r) => !known(r.name)) ?? rows[0])?.name ?? '' }

  /** `aside`: they did not want it now. It is not shown, and is there when they do. */
  state(): 'draft' | 'on' | 'aside' | null { const p = this.plan(), s = p['goal.away'] === 1 ? 'aside' : p['study.state']; return s === 'draft' || s === 'on' || s === 'aside' ? s : null }
  rows(p: Decisions = this.plan()): Row[] {
    return Object.entries(p).flatMap(([k, v]): Row[] => {
      if (!k.startsWith('study.s:') || typeof v !== 'string') return []
      const id = k.slice(8), { name, reason } = JSON.parse(v) as Subject, ideas = `study.l:${id}:`
      const learn = Object.entries(p).flatMap(([q, w]): Idea[] => { if (!q.startsWith(ideas) || typeof w !== 'string') return []; const { text, at } = JSON.parse(w) as Idea; return [{ id: q.slice(ideas.length), text, at }] }).sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))
      return [{ name, reason, learn, able: str(p[`study.able:${id}`]) ?? '', on: JSON.parse(str(p[`study.on:${id}`]) ?? '[]') as string[], id, at: num(p[`study.at:${id}`]) ?? 0 }]
    }).sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))
  }
  shown(): StudyPlan | null {
    const p = this.plan(), state = this.state(), rows = this.rows(p), known = this.known()
    if (!state || state === 'aside') return null
    const t = towards(p)
    return { id: this.goal ?? '', name: nameOf(p), on: state === 'on', goal: [t.goal, t.by].filter(Boolean).join(' · '), end: str(p['study.end']) ?? '', rows: rows.map(({ id, name, reason, learn, able, on }) => ({ id, name, reason, learn: learn.map(({ id, text }) => ({ id, text })), able, on: rows.flatMap((r) => (on.includes(r.id) ? [r.name] : [])), known: known(name) })) }
  }
  /** The plan in words, for a model. Null while there is none. */
  words(): string | null {
    const state = this.state(), p = this.plan(), rows = this.rows(p), end = str(p['study.end']), known = this.known()
    if (!state) return null
    return [
      state === 'on' ? Them('plan is running') : state === 'draft' ? Them('plan is not started') : Them('plan is put aside'),
      Them('where the plan ends', { end: end ?? '(not said yet)' }),
      ...(rows.some((r) => known(r.name)) ? [Them('what is passed over', { subject: String(this.first()) })] : []),
      ...rows.map((r, i) => [
        Them('a subject of the plan', { number: i + 1, name: r.name, known: known(r.name) ? ` ${Them('known already')}` : '', why: r.reason || '(not said yet)', learn: r.learn.map((l) => l.text).join('; ') || '(not said yet)', able: r.able || '(not said yet)' }),
        ...(r.on.length ? [Them('it builds on', { subjects: rows.filter((x) => r.on.includes(x.id)).map((x) => x.name).join(', ') })] : []),
      ].join('\n')),
    ].join('\n')
  }
  find(name: string, rows = this.rows()): Row | undefined {
    const key = topicKey(name)
    return rows.find((r) => r.id === name) ?? rows.find((r) => topicKey(r.name) === key)
  }
  private need(name: string, rows?: Row[]): Row {
    const r = this.find(name, rows)
    if (!r) throw new MenoError('NOT_FOUND', `${name} is not in the plan.`)
    return r
  }

  // ---------------------------------------------------------------- changing it

  private set(text: string, to: () => Decisions, entry: string | null): Promise<Done> { const g = this.goals.need(this.goal); return this.goals.set(text, () => [[g, to()]], entry) }
  static row(s: { name: string; reason: string }): string { return JSON.stringify({ name: one(s.name, 80), reason: one(s.reason) }) }
  /** The values that hold what a subject is made of. Only what is given is set, and what is there to learn already is not put there twice. */
  private static detail(id: string, d: Detail, had: Pick<Row, 'learn'>, ids: (name: string) => string | null, before: Idea | null = null): Decisions {
    const to: Decisions = {}, seen = new Set(had.learn.map((l) => topicKey(l.text)))
    const fresh = (d.learn ?? []).map((t) => one(t, IDEA)).filter((t) => { const k = topicKey(t); return !!k && !seen.has(k) && !!seen.add(k) }).slice(0, Math.max(0, IDEAS - had.learn.length))
    const i = before ? had.learn.findIndex((l) => l.id === before.id) : -1, low = i > 0 ? had.learn[i - 1]!.at : i === 0 ? had.learn[0]!.at - 1 : had.learn.at(-1)?.at ?? -1, high = i >= 0 ? had.learn[i]!.at : low + fresh.length + 1
    fresh.forEach((text, n) => { to[`study.l:${id}:${newId('i')}`] = JSON.stringify({ text, at: low + ((high - low) * (n + 1)) / (fresh.length + 1) }) })
    if (d.able?.trim()) to[`study.able:${id}`] = one(d.able, ABLE)
    if (d.on) { const on = [...new Set(d.on.flatMap((n) => ids(n) ?? []))].filter((x) => x !== id); to[`study.on:${id}`] = on.length ? JSON.stringify(on) : null }
    return to
  }
  /** The place right before another one, or at the end. */
  static place(rows: Row[], before: string | null, own?: string): number {
    const rest = rows.filter((r) => r.id !== own), i = before ? rest.findIndex((r) => r.id === before) : -1
    if (!rest.length) return 0
    return i < 0 ? rest.at(-1)!.at + 1 : i === 0 ? rest[0]!.at - 1 : (rest[i - 1]!.at + rest[i]!.at) / 2
  }
  /** A plan that waits for Start. Nothing else is there until then: it becomes a goal when it is started. `for`: what it is for, or else what they have said they work towards. On a goal that has no plan yet it becomes the plan of that one. */
  async make(subjects: Subject[], entry: string | null, end = '', by: Decisions = {}): Promise<Done & { goal: string }> {
    const seen = new Set<string>(), list = subjects.filter((s) => { const k = topicKey(s.name); return !!k && !seen.has(k) && !!seen.add(k) }).slice(0, MOST)
    if (!list.length) throw new MenoError('BAD_REQUEST', 'A plan needs at least one subject.')
    if (this.one && this.state() === 'on') throw new MenoError('REFUSED', 'A plan is running. Change that one, or end it first.')
    const goal = this.one || newId('g')
    const done = await this.goals.set('Made a plan', () => {
      const own = this.one ? this.store.plan(this.one) : null, old = this.goals.waiting()?.id, gone = (id: string, some = /./): Decisions => Object.fromEntries(Object.keys(this.store.plan(id)).filter((k) => some.test(k)).map((k) => [k, null]))
      // What they said they work towards, before there was a goal, is what the first plan is for.
      const said = own || Object.keys(by).length ? {} : Object.fromEntries(Object.entries(this.store.plan('')).filter(([k]) => /^(goal|by)\./.test(k)))
      const to: Decisions = { ...(own && gone(goal, /^study\./)), ...said, ...by, 'study.state': 'draft', 'study.end': end ? one(end, END) : null }
      const ids = list.map((s) => ({ id: newId('s'), key: topicKey(s.name) })), find = (n: string) => ids.find((x) => x.key === topicKey(n))?.id ?? null
      list.forEach((s, i) => { const { id } = ids[i]!; to[`study.s:${id}`] = Study.row(s); to[`study.at:${id}`] = i; Object.assign(to, Study.detail(id, s, { learn: [] }, find)) })
      return [...(old && old !== goal ? [[old, gone(old)] as const] : []), [goal, to]]
    }, entry)
    return { ...done, goal }
  }
  /** What takes a subject off the plan, for something else that is done in the same act. */
  without(name: string): Decisions {
    const r = this.find(name)
    return r ? Object.fromEntries(Object.keys(this.plan()).filter((k) => new RegExp(`^study\\.(s|at|l|able|on):${r.id}(:|$)`).test(k)).map((k) => [k, null])) : {}
  }
  async edit(e: Edit, entry: string | null): Promise<Done> {
    if (!this.state()) throw new MenoError('NOT_FOUND', 'There is no plan yet.')
    switch (e.do) {
      case 'add': {
        const rows = this.rows(), name = one(e.subject.name, 80), id = newId('s')
        if (!topicKey(name)) throw new MenoError('BAD_REQUEST', 'A subject needs a name.')
        if (this.find(name)) throw new MenoError('CONFLICT', `${name} is in the plan already.`)
        if (rows.length >= MOST) throw new MenoError('BAD_REQUEST', `A plan holds ${MOST} subjects at most.`)
        const before = e.before ? this.need(e.before) : null
        return this.set(`Added ${name} to the plan`, () => ({ [`study.s:${id}`]: Study.row({ ...e.subject, name }), [`study.at:${id}`]: Study.place(this.rows(), before?.id ?? null), ...Study.detail(id, e.subject, { learn: [] }, (n) => this.find(n)?.id ?? null) }), entry)
      }
      case 'remove': {
        const r = this.need(e.subject)
        if (this.rows().length === 1) throw new MenoError('REFUSED', 'That is the only subject in the plan. End the plan instead.')
        return this.set(`Took ${r.name} off the plan`, () => this.without(r.id), entry)
      }
      case 'move': {
        const r = this.need(e.subject), before = e.before ? this.need(e.before) : null
        if (before?.id === r.id) throw new MenoError('BAD_REQUEST', 'A subject cannot go before itself.')
        return this.set(before ? `Moved ${r.name} before ${before.name}` : `Moved ${r.name} to the end`, () => ({ [`study.at:${r.id}`]: Study.place(this.rows(), before?.id ?? null, r.id) }), entry)
      }
      case 'rename': {
        const r = this.need(e.subject), name = one(e.name, 80), other = this.find(name)
        if (!topicKey(name)) throw new MenoError('BAD_REQUEST', 'A subject needs a name.')
        if (other && other.id !== r.id) throw new MenoError('CONFLICT', `${name} is in the plan already.`)
        return this.set(`Renamed ${r.name} to ${name}`, () => ({ [`study.s:${r.id}`]: Study.row({ ...r, name }) }), entry)
      }
      case 'able': { const r = this.need(e.subject); return this.set(`Changed what you can do after ${r.name}`, () => ({ [`study.able:${r.id}`]: one(e.able, ABLE) || null }), entry) }
      case 'on': { const r = this.need(e.subject); return this.set(`Changed what ${r.name} builds on`, () => Study.detail(r.id, { on: e.on }, r, (n) => this.find(n)?.id ?? null), entry) }
      case 'learn': {
        const r = this.need(e.subject), before = e.before ? this.idea(r, e.before) : null, make = () => Study.detail(r.id, { learn: e.learn }, this.need(r.id), () => null, before), n = Object.keys(make()).length
        if (!n) throw new MenoError('CONFLICT', r.learn.length >= IDEAS ? `${r.name} has ${IDEAS} things to learn already, which is the most.` : `That is in ${r.name} already.`)
        return this.set(n === 1 ? `Added “${short(e.learn[0]!)}” to ${r.name}` : `Added ${n} things to learn to ${r.name}`, make, entry)
      }
      case 'unlearn': { const r = this.need(e.subject), i = this.idea(r, e.idea); return this.set(`Took “${short(i.text)}” out of ${r.name}`, () => ({ [`study.l:${r.id}:${i.id}`]: null }), entry) }
      case 'relearn': { const r = this.need(e.subject), i = this.idea(r, e.idea), text = one(e.to, IDEA); if (!text) throw new MenoError('BAD_REQUEST', 'Say what it is now.'); return this.set(`Changed “${short(i.text)}” in ${r.name}`, () => ({ [`study.l:${r.id}:${i.id}`]: JSON.stringify({ text, at: i.at }) }), entry) }
      case 'end': { const end = one(e.end, END); if (!end) throw new MenoError('BAD_REQUEST', 'Say where it ends.'); return this.set('Changed where the plan ends', () => ({ 'study.end': end }), entry) }
      case 'reason': { const r = this.need(e.subject); return this.set(`Changed why ${r.name} is in the plan`, () => ({ [`study.s:${r.id}`]: Study.row({ ...r, reason: e.reason }) }), entry) }
    }
  }
  private idea(r: Row, words: string): Idea {
    const k = topicKey(words), i = r.learn.find((l) => l.id === words) ?? r.learn.find((l) => topicKey(l.text) === k) ?? (k ? r.learn.filter((l) => ` ${topicKey(l.text)} `.includes(` ${k} `)) : []).at(0)
    if (!i) throw new MenoError('NOT_FOUND', `“${short(words)}” is not in ${r.name}.`)
    return i
  }
  /** Fills in what subjects are made of, all as one. It adds to what is there, and changes only what has not been said yet. */
  async fill(d: { end?: string; subjects: ({ subject: string } & Detail)[] }, entry: string | null): Promise<Done> {
    if (!this.state()) throw new MenoError('NOT_FOUND', 'There is no plan yet.')
    const make = (): Decisions => {
      const p = this.plan(), to: Decisions = {}
      if (d.end?.trim() && !p['study.end']) to['study.end'] = one(d.end, END)
      for (const s of d.subjects) {
        const r = this.need(s.subject)
        Object.assign(to, Study.detail(r.id, { learn: s.learn, ...(!r.able && { able: s.able }), ...(!r.on.length && s.on?.length && { on: s.on }) }, r, (n) => this.find(n)?.id ?? null))
        if (!r.reason && s.reason?.trim()) to[`study.s:${r.id}`] = Study.row({ ...r, reason: s.reason })
      }
      return to
    }
    if (!Object.keys(make()).length) throw new MenoError('CONFLICT', 'All of that is in the plan already.')
    const names = [...new Set(d.subjects.map((s) => this.need(s.subject).name))]
    return this.set(names.length === 1 ? `Added detail to ${names[0]}` : 'Added detail to the plan', make, entry)
  }
  /** It is a goal from now on. The first one takes along what was changed on the Map before there was any. If they had said they work towards something else, that is a goal of its own from now on. */
  async start(entry: string | null): Promise<Done> {
    if (this.state() !== 'draft') throw new MenoError('CONFLICT', 'There is no plan to start.')
    const g = this.goals.need(this.goal), p = this.plan(), name = nameOf(p), had = !!p['goal.made']
    return this.goals.set(had ? `The plan for ${name} is started` : `${name} is a goal now`, () => {
      const loose = this.store.plan(''), first = !this.goals.all().length, of = (re: RegExp) => Object.fromEntries(Object.entries(loose).filter(([k]) => re.test(k)))
      const said = of(/^(goal|by)\./), map = first ? of(/^(off|light|order|add):/) : {}, is = (k: string) => topicKey(String(said[k] ?? '')), same = is('goal.text') === topicKey(String(p['goal.text'] ?? '')) || !said['goal.text']
      // A date they gave before goes along, unless this one has its own.
      const day = same && !p['goal.date'] && !p['by.words'] ? of(/^(goal\.date|by\.)/) : {}
      const made = (at: number) => ({ 'goal.made': new Date(at).toISOString() })
      return [
        [g, { ...map, ...day, 'study.state': 'on', 'study.begun': dateOf(this.now()), ...(!had && made(this.now())) }],
        ...(same || !Object.keys(said).length ? [] : [[newId('g'), { ...said, ...made(this.now() - 1) }] as const]),
        ['', Object.fromEntries(Object.keys({ ...said, ...map }).map((k) => [k, null]))],
      ]
    }, entry)
  }
  /** Not now, for a plan that waits for Start. A goal is put away with all of it. */
  aside(entry: string | null): Promise<Done> {
    const g = this.goals.need(this.goal)
    if (this.state() === 'on') return this.goals.putAway(g, entry)
    if (this.state() !== 'draft') throw new MenoError('CONFLICT', 'There is no plan here any more.')
    return this.set('Put the plan aside', () => ({ 'study.state': 'aside' }), entry)
  }
  async back(entry: string | null): Promise<Done | null> { return this.plan()['goal.away'] !== 1 && this.state() === 'aside' ? this.set('Brought the plan back', () => ({ 'study.state': 'draft' }), entry) : null }

  /** Only what can be done is offered. */
  would(w: Would): Would {
    const rows = this.rows(), off = w.off.flatMap((n) => this.find(n, rows)?.name ?? [])
    const stay = (n: string | null) => { const r = n ? this.find(n, rows) : undefined; return r && !off.includes(r.name) ? r.name : null }
    const out: Would = {
      of: this.goals.need(this.goal), goal: one(w.goal, 120), by: w.by, off, ...(w.end && { end: one(w.end, END) }),
      add: w.add.filter((s) => topicKey(s.name) && !this.find(s.name, rows)).map((s) => ({ ...s, name: one(s.name, 80), reason: one(s.reason), before: stay(s.before) })),
      up: w.up.flatMap((u) => { const name = stay(u.name), i = rows.findIndex((r) => r.name === name), b = stay(u.before), j = rows.findIndex((r) => r.name === b); return name && i > 0 && (b === null || j < i) ? [{ name, before: b, reason: one(u.reason) }] : [] }),
    }
    if (!out.goal) throw new MenoError('BAD_REQUEST', 'Say what they work towards now.')
    if (rows.length + out.add.length - off.length < 1) throw new MenoError('BAD_REQUEST', 'That would leave nothing in the plan.')
    return out
  }
  apply(w: Would, entry: string | null): Promise<Done> {
    const g = this.goals.need(this.goal)
    return this.goals.set(`Changed the plan to ${w.goal}`, () => {
      const was = this.plan(), to: Decisions = { 'goal.text': w.goal, ...(this.state() && { 'study.end': w.end ?? null }), ...(w.by && { 'goal.date': w.by.date, 'by.words': w.by.words, 'study.weeks': null }) }
      let rows = this.rows(was)
      const put = (r: Row) => { rows = [...rows.filter((x) => x.id !== r.id), r].sort((a, b) => a.at - b.at) }
      for (const n of w.off) { const r = this.find(n, rows); if (!r) continue; rows = rows.filter((x) => x !== r); Object.assign(to, this.without(r.id)) }
      const next = (b: string | null) => (b ? this.find(b, rows)?.id ?? null : null)
      for (const u of w.up) { const r = this.find(u.name, rows); if (!r) continue; const at = Study.place(rows, next(u.before) ?? rows.find((x) => x.id !== r.id)?.id ?? null, r.id); put({ ...r, at }); to[`study.at:${r.id}`] = at; to[`study.s:${r.id}`] = Study.row({ ...r, reason: u.reason || r.reason }) }
      for (const s of w.add) { if (this.find(s.name, rows)) continue; const id = newId('s'), at = Study.place(rows, next(s.before)); put({ name: s.name, reason: s.reason, learn: [], able: '', on: [], id, at }); to[`study.at:${id}`] = at; to[`study.s:${id}`] = Study.row(s); Object.assign(to, Study.detail(id, s, { learn: [] }, (n) => this.find(n, rows)?.id ?? null)) }
      const all = along(to, was)
      // Before there is any goal, what they work towards stands by itself as well, and it is the same.
      return [[g, all], ...(!was['goal.made'] && this.store.plan()['goal.text'] !== undefined ? [['', Object.fromEntries(Object.entries(all).filter(([k]) => /^(goal|by)\./.test(k)))] as const] : [])]
    }, entry)
  }
}
export const wouldBit = (w: Would): Bit => ({ kind: 'would', goal: w.goal, rows: [...w.add.map((s) => ({ do: 'add' as const, name: s.name, reason: s.reason })), ...w.up.map((u) => ({ do: 'up' as const, name: u.name, reason: u.reason })), ...w.off.map((name) => ({ do: 'off' as const, name, reason: '' }))] })
