/**
 * What Meno goes by about them, one row for each thing. Lines about themselves and their subjects are lines on the page
 * About you. What they work towards and by when are part of the plan, and stand nowhere else. What they once said about their time is
 * still there for them to see. Nothing asks for it or goes by it.
 */
import type { AboutRow, AboutYou, Level } from '../../shared/api.ts'
import { MenoError } from '../errors.ts'
import { hashOf } from '../ids.ts'
import { quoted } from '../learn/prompts.ts'
import { prompt } from '../prompts.ts'
import { topicKey } from '../lessons/jobs.ts'
import { Study, along, towards } from '../plan/study.ts'
import type { Done, Goals } from '../plan/goals.ts'
import { DAYS, dateOf, timeOf, type Decisions } from '../plan/route.ts'
import type { Act, Store } from '../store.ts'
import { adding, oneLine, subjectLine, type Line } from './about.ts'
import type { Notes } from './notes.ts'

const Them = prompt('shared/about-them')
const FROM = { said: null, import: 'import', guess: 'meno' } as const
export const fromOf = (f: unknown): AboutRow['from'] => (f === 'import' ? 'import' : f === 'meno' || f === 'guess' ? 'guess' : 'said')
export const markOf = (f: AboutRow['from']): string | null => FROM[f]
/** A day that exists and is near enough to plan for. */
export const realDate = (d: string): boolean => /^\d{4}-\d\d-\d\d$/.test(d) && dateOf(timeOf(d)) === d && Math.abs(timeOf(d) - Date.now()) < 10 * 366 * 86_400_000
const cut = (t: string, most: number) => oneLine(t).slice(0, most)
export const LINE = 300, NAME = 80, GOAL = 120

/** What sets the goal or the date. The words stay as they said them. */
export const goalIs = (text: string, from: AboutRow['from'] = 'said'): Decisions => ({ 'goal.text': cut(text, GOAL), 'goal.from': markOf(from) })
export const byIs = (words: string, date: string | null, from: AboutRow['from'] = 'said'): Decisions => ({ 'by.words': cut(words, GOAL), 'goal.date': date, 'by.from': markOf(from) })
const NO_TIME: Decisions = { 'time.words': null, 'time.from': null, ...Object.fromEntries(DAYS.map((d) => [`time:${d}`, null])) }

export class You {
  constructor(private readonly store: Store, private readonly notes: Notes, readonly study: Study, readonly goals: Goals,
    /** Reads a date out of what they typed. */
    readonly readDate: (text: string) => Promise<string | null>,
    /** The file that a line came from. */
    private readonly fileOf: (l: Line) => { id: string; name: string } | null = () => null) {}

  private keyed(): { id: string; l: Line }[] {
    const seen = new Map<string, number>()
    return this.notes.lines().map((l) => { const h = hashOf(l.line).slice(0, 12), n = seen.get(h) ?? 0; seen.set(h, n + 1); return { id: `l_${h}${n ? `_${n}` : ''}`, l } })
  }
  lineOf(id: string): Line | null { return this.keyed().find((x) => x.id === id)?.l ?? null }
  rows(): AboutRow[] {
    const p = this.store.plan(), lines = this.keyed(), time = towards(p).time
    const row = ({ id, l }: { id: string; l: Line }): AboutRow => l.read?.kind === 'subject' ? { id, group: 'subjects', what: 'subject', text: l.read.subject ?? l.words, level: l.read.level, words: l.read.own, from: fromOf(l.read.from) } : { id, group: l.read?.kind === 'claim' ? 'subjects' : 'you', what: 'line', text: l.words, from: fromOf(l.read?.from), ...(this.fileOf(l) && { file: this.fileOf(l)! }) }
    const all = lines.map(row)
    const claims = this.notes.claims().flatMap((c): AboutRow[] => (c.id ? [{ id: `c_${c.id}`, group: 'subjects', what: 'line', text: c.said, from: 'said' }] : []))
    return [
      ...all.filter((r) => r.group === 'you'),
      ...this.towards(), ...(time ? [{ id: 'time', group: 'towards' as const, what: 'time' as const, text: time, from: fromOf(p['time.from']) }] : []),
      ...all.filter((r) => r.group === 'subjects'), ...claims,
    ]
  }
  /** What they said they work towards while there was no goal, and each goal that is not put away, with its date. */
  private towards(): AboutRow[] {
    return [{ id: '', name: '', plan: this.store.plan() }, ...this.goals.live()].flatMap(({ id, name, plan: p }): AboutRow[] => {
      const t = towards(p), at = id && `:${id}`, goal = t.goal ?? name
      return [...(goal ? [{ id: `goal${at}`, group: 'towards' as const, what: 'goal' as const, text: goal, from: fromOf(p['goal.from']) }] : []), ...(t.by && t.by !== goal ? [{ id: `by${at}`, group: 'towards' as const, what: 'by' as const, text: t.by, from: fromOf(p['by.from']) }] : [])]
    })
  }
  all(): AboutYou { return { page: this.store.withRole('about'), rows: this.rows(), plans: this.goals.live().flatMap((g) => { const p = this.study.of(g.id).shown(); return p?.on ? [p] : [] }) } }
  /** For whoever plans or chats with them. What somebody says they know is no reason to go easy in a test, so it is not told to the one who tests. */
  words(): string {
    const subjects = this.rows().filter((r) => r.group === 'subjects'), live = this.goals.live(), shown = this.goals.shown(), waits = this.goals.waiting(), away = this.goals.all().filter((g) => g.away)
    const one = (p: Decisions, plan: string | null, name = '') => { const t = towards(p), goal = t.goal ?? name; return Them('one goal', { goal: goal ? quoted('goal', goal) : '(not said)', by: t.by ? `${quoted('by', t.by)}${t.date ? ` ${t.date}` : ''}` : '(not said)', plan: plan ?? '(none)' }) }
    return [
      Them('where they stand', { subjects: subjects.map((r) => `- ${r.what === 'subject' ? `${quoted('name', r.text)}: ${r.level ?? 'not said'}${r.words ? `, ${quoted('words', r.words)}` : ''}` : quoted('line', r.text)}`).join('\n') || '(nothing said)' }),
      ...(live.length ? [Them('their goals', { count: live.length, which: shown ? Them('they look at one', { goal: quoted('goal', shown.name) }) : live.length > 1 ? Them('they look at all') : '' }), ...live.map((g) => one(g.plan, this.study.of(g.id).words(), g.name))] : waits ? [] : [one(this.store.plan(), null)]),
      ...(waits ? [((goal) => (waits.aside ? Them('a plan they did not want', { goal }) : Them('a plan that waits', { goal })))(one(this.store.plan(waits.id), this.study.of(waits.id).words()))] : []),
      ...(away.length ? [Them('goals put away', { goals: away.map((g) => quoted('goal', g.name)).join(', ') })] : []),
    ].join('\n\n')
  }
  subject(name: string): { id: string; l: Line } | null { const k = topicKey(name); return this.keyed().find(({ l }) => l.read?.kind === 'subject' && topicKey(l.read.subject ?? '') === k) ?? null }

  // ---------------------------------------------------------------- changing it

  private async act(text: string, page: string | null, acts: () => Act[], entry: string | null): Promise<Done> { return { text, action: await this.store.act(text, page, acts, entry) } }
  setAct(to: Decisions, goal = ''): Act[] { const a = this.goals.act(goal, along(to, this.store.plan(goal))); return a.op === 'plan' && a.set.length ? [a] : [] }
  /** Words typed over a row. A date is read again. */
  async change(id: string, to: { text?: string; level?: Level | null }, entry: string | null = null): Promise<Done> {
    const text = to.text === undefined ? null : oneLine(to.text)
    if (text === '') throw new MenoError('BAD_REQUEST', 'That line is empty.')
    const [what, of] = this.which(id)
    if (what) {
      if (!text) throw new MenoError('BAD_REQUEST', 'There is nothing to change.')
      if (what === 'goal') return this.setGoal(text, entry, of)
      if (what === 'by') return this.setBy(text, await this.readDate(text), entry, of)
      return this.act(`Changed your time to ${cut(text, GOAL)}`, null, () => this.setAct({ ...NO_TIME, 'time.words': cut(text, GOAL) }), entry)
    }
    const l = this.lineOf(id), page = this.store.withRole('about')
    if (!l || !page) throw new MenoError('CONFLICT', 'That line has been changed since.')
    if (l.read?.kind === 'subject') return this.setSubject(l.read.subject ?? '', { ...(text && { name: text }), ...(to.level !== undefined && { level: to.level, words: null }) }, entry)
    if (!text) throw new MenoError('BAD_REQUEST', 'There is nothing to change.')
    const line = await this.notes.lineFor(l, text.slice(0, LINE))
    const done = await this.act(`Changed “${short(l.words)}”`, page, () => [{ op: 'edit', page, edit: { kind: 'set_line', line: l.line, to: line } }], entry)
    await this.notes.memory.became(l.words, text.slice(0, LINE))
    return done
  }
  async remove(id: string, entry: string | null = null): Promise<Done> {
    const [what, of] = this.which(id)
    if (what) {
      // A goal is more than its name, so taken off here it is put away with all of it.
      if (what === 'goal' && of[0]) return this.goals.putAway(of[0], entry)
      const says = { goal: 'what you work towards', by: 'the date', time: 'what you said about your time' }[what]
      const to: Decisions = what === 'goal' ? { 'goal.text': null, 'goal.from': null } : what === 'by' ? { 'by.words': null, 'by.from': null, 'goal.date': null, 'study.weeks': null } : NO_TIME
      const goal = what === 'goal' ? towards(this.store.plan()).goal : null, done = await this.act(`Removed ${says}`, null, () => of.flatMap((g) => this.setAct(to, g)), entry)
      if (goal) await this.notes.memory.forget([{ words: goal }], done.action)
      return done
    }
    if (id.startsWith('c_')) return this.notes.withdraw(id.slice(2), entry)
    const l = this.lineOf(id), page = this.store.withRole('about')
    if (!l || !page) throw new MenoError('CONFLICT', 'That line has been changed since.')
    const name = l.read?.kind === 'subject' ? l.read.subject : null, off = name ? this.inPlans(name).filter((s) => s.rows().length > 1).map((s) => [s.goal!, s.without(name)] as const) : []
    const done = await this.act(name ? `Removed ${name}${off.length ? ', also from the plan' : ''}` : `Removed “${short(l.words)}”`, page, () => [{ op: 'edit', page, edit: { kind: 'set_line', line: l.line, to: null } }, ...off.flatMap(([g, to]) => this.setAct(to, g))], entry)
    await this.notes.gone([l], done.action)
    return done
  }
  /** Which of these a row is, and whose it is. */
  private which(id: string): ['goal' | 'by' | 'time' | null, string[]] {
    const m = /^(goal|by|time)(?::(.+))?$/.exec(id)
    if (!m) return [null, []]
    if (m[2] && !this.goals.live().some((g) => g.id === m[2])) throw new MenoError('CONFLICT', 'That goal is not here any more.')
    const w = m[2] || m[1] === 'time' ? null : this.goals.waiting()
    return [m[1] as 'goal' | 'by' | 'time', [m[2] ?? '', ...(w && !w.aside ? [w.id] : [])]]
  }
  /** The plans that are shown and have this subject in them. */
  private inPlans(name: string): Study[] { return [...this.goals.live().map((g) => g.id), this.goals.waiting()?.id ?? []].flat().map((g) => this.study.of(g)).filter((s) => s.state() && s.state() !== 'aside' && s.find(name)) }
  setGoal(text: string, entry: string | null, of = this.goals.forWords()): Promise<Done> { const goal = cut(text, GOAL); return this.act(`Changed what you work towards to ${goal}`, null, () => of.flatMap((g) => this.setAct(goalIs(goal), g)), entry) }
  setBy(words: string, date: string | null, entry: string | null, of = this.goals.forWords()): Promise<Done> { return this.act(`Changed the date: ${cut(words, GOAL)}`, null, () => of.flatMap((g) => this.setAct(byIs(words, date), g)), entry) }
  /** A subject and where they stand on it. One that is not there yet is added. */
  async setSubject(name: string, to: { name?: string; level?: Level | null; words?: string | null }, entry: string | null): Promise<Done> {
    const page = await this.notes.aboutPage(), had = this.subject(name), was = had?.l.read
    const next = cut(to.name ?? was?.subject ?? name, NAME)
    if (!topicKey(next)) throw new MenoError('BAD_REQUEST', 'A subject needs a name.')
    if (topicKey(next) !== topicKey(was?.subject ?? '') && this.subject(next)) throw new MenoError('CONFLICT', `${next} is there already.`)
    const level = to.level !== undefined ? to.level : was?.level ?? null, own = to.words !== undefined ? (to.words && cut(to.words, 200)) || null : was?.own ?? null
    const line = subjectLine(next, level, own, this.notes.today(), null)
    const renamed = was ? this.inPlans(was.subject ?? '').flatMap((s) => { const r = s.find(was.subject ?? '')!; return topicKey(next) !== topicKey(r.name) && !s.find(next) ? [[s.goal!, { [`study.s:${r.id}`]: Study.row({ name: next, reason: r.reason }) }] as const] : [] }) : []
    const text = !had ? `Added ${next}${level ? `, ${level}` : ''}` : next !== was?.subject ? `Renamed ${was?.subject} to ${next}` : `${next} is ${level ?? 'without a level'} now`
    const done = await this.act(text, page, () => (had && (had.l.line === line || (next === was?.subject && level === was?.level && to.level !== undefined)) ? [] : [{ op: 'edit', page, edit: had ? { kind: 'set_line', line: had.l.line, to: line } : adding(this.store.read(page).text, line) }, ...renamed.flatMap(([g, x]) => this.setAct(x, g))]), entry)
    // What they said about it before does not stand beside it.
    if (done.action) await this.notes.cover(next, done.action)
    return done
  }
}
export const short = (t: string): string => (t.length > 60 ? `${t.slice(0, 60).replace(/\s\S*$/, '')}…` : t)
