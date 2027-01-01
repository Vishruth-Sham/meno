/**
 * What they work towards. A goal is a plan with a name, with or without a date, and there can be several. All a goal is made
 * of are its values in `plan_value`, so whatever is done to one is an act like any other, and is taken back like one.
 * There is one notebook and one Map. A goal chosen at the top of the Map is what that shows, and what is meant when they name none.
 */
import type { GoalRow } from '../../shared/api.ts'
import { MenoError } from '../errors.ts'
import { topicKey } from '../lessons/jobs.ts'
import type { Act, Store } from '../store.ts'
import { goalDate, shortDate, type Decisions } from './route.ts'

export type Done = { text: string; action: string }
export type Goal = { id: string; name: string; plan: Decisions; away: boolean; made: string }
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)
const SHOWN = 'goalShown'

/** What it is called: what they work towards in their words, or else what its plan begins with. */
export function nameOf(p: Decisions): string {
  const rows = Object.entries(p).flatMap(([k, v]) => (k.startsWith('study.s:') && typeof v === 'string' ? [{ at: Number(p[`study.at:${k.slice(8)}`] ?? 0), name: (JSON.parse(v) as { name: string }).name }] : [])).sort((a, b) => a.at - b.at)
  return str(p['goal.text']) ?? str(p['by.words']) ?? (rows.length ? `${rows[0]!.name}${rows.length > 1 ? ' and more' : ''}` : 'My goal')
}

export class Goals {
  constructor(private readonly store: Store) {}
  /** The oldest first. One that was never started is not among them. */
  all(): Goal[] {
    return this.store.planned().flatMap((id): Goal[] => { const plan = this.store.plan(id), made = str(plan['goal.made']); return made ? [{ id, name: nameOf(plan), plan, away: plan['goal.away'] === 1, made }] : [] }).sort((a, b) => a.made.localeCompare(b.made))
  }
  /** Those that were not put away. */
  live(): Goal[] { return this.all().filter((g) => !g.away) }
  /** The plan that waits for Start, or that they did not want for now. There is one at most, and nothing goes by it. */
  waiting(): { id: string; aside: boolean } | null { const id = this.store.planned().find((x) => !this.store.plan(x)['goal.made']); return id ? { id, aside: this.store.plan(id)['study.state'] === 'aside' } : null }
  /** The one the Map shows. Null while it shows everything. */
  shown(): Goal | null { const id = this.store.setting<string>(SHOWN); return this.live().find((g) => g.id === id) ?? null }
  async show(id: string | null): Promise<void> {
    if (id && !this.live().some((g) => g.id === id)) throw new MenoError('NOT_FOUND', 'That goal is not here any more.')
    await this.store.change(() => this.store.keepSetting(SHOWN, id))
    this.store.tabs.all({ type: 'tree' })
  }
  /** Which one is meant when nobody says: the one they look at, or the only one there is. Without any it is '', for what belongs to none. Null when there are several and none is chosen. */
  here(): string | null {
    const live = this.live()
    return this.shown()?.id ?? (live.length === 1 ? live[0]!.id : live.length ? null : '')
  }
  /** The same with a plan that waits for Start, when there is nothing else. */
  orWaiting(): string | null { const at = this.here(), w = at === '' ? this.waiting() : null; return w ? w.id : at }
  /** Where something they say about what they work towards goes: to the goal that is meant. Before there is any it is kept for itself, and a plan that waits for Start follows it. */
  forWords(): string[] { const at = this.need(this.here()), w = at === '' ? this.waiting() : null; return w && !w.aside ? ['', w.id] : [at] }
  find(name: string, from = this.all()): Goal | undefined {
    const k = topicKey(name), has = (a: string, b: string) => ` ${a} `.includes(` ${b} `)
    const near = from.filter((g) => { const n = topicKey(g.name); return !!k && !!n && (has(n, k) || has(k, n)) })
    return from.find((g) => g.id === name) ?? from.find((g) => topicKey(g.name) === k) ?? (near.length === 1 ? near[0] : undefined)
  }
  sameName(id: string, name: string): boolean { return topicKey(nameOf(this.store.plan(id))) === topicKey(name) }
  /** Whose plan holds this subject, by its id. */
  withRow(row: string): string | undefined { return ['', ...this.store.planned()].find((g) => this.store.plan(g)[`study.s:${row}`] !== undefined) }
  need(id: string | null): string { if (id === null) throw new MenoError('CONFLICT', 'There are several goals. Say which one.'); return id }
  private goal(id: string): Goal { const g = this.all().find((x) => x.id === id); if (!g) throw new MenoError('NOT_FOUND', 'That goal is not here any more.'); return g }
  rows(): GoalRow[] { return this.all().map((g) => { const d = goalDate(g.plan); return { id: g.id, name: g.name, by: d ? shortDate(d, true) : str(g.plan['by.words']) ?? '', short: d ? shortDate(d) : '', away: g.away } }) }

  // ---------------------------------------------------------------- changing them

  /** These values for one goal, as one act that can be taken back. */
  act(goal: string, to: Decisions): Act { const was = this.store.plan(goal); return { op: 'plan', page: '', set: Object.entries(to).filter(([k, v]) => (was[k] ?? null) !== v).map(([key, v]) => ({ ...(goal && { goal }), key, from: was[key] ?? null, to: v })) } }
  async set(text: string, to: () => (readonly [goal: string, to: Decisions])[], entry: string | null): Promise<Done> {
    const action = await this.store.act(text, null, () => to().flatMap(([g, x]) => { const a = this.act(g, x); return a.op === 'plan' && a.set.length ? [a] : [] }), entry)
    return { text, action }
  }
  rename(id: string, name: string, entry: string | null): Promise<Done> {
    const g = this.goal(id), to = name.replace(/\s+/g, ' ').trim().slice(0, 120)
    if (!to) throw new MenoError('BAD_REQUEST', 'A goal needs a name.')
    return this.set(`Renamed ${g.name} to ${to}`, () => [[id, { 'goal.text': to, 'goal.from': null }]], entry)
  }
  /** Everything of it stays as it is. */
  putAway(id: string, entry: string | null): Promise<Done> { const g = this.goal(id); if (g.away) throw new MenoError('CONFLICT', `${g.name} is put away already.`); return this.set(`Put ${g.name} away`, () => [[id, { 'goal.away': 1 }]], entry) }
  bringBack(id: string, entry: string | null): Promise<Done> { const g = this.goal(id); if (!g.away) throw new MenoError('CONFLICT', `${g.name} is not put away.`); return this.set(`Brought ${g.name} back`, () => [[id, { 'goal.away': null }]], entry) }
  /** Only the plan goes. Notes, lessons and what they have shown belong to no goal. */
  remove(id: string, entry: string | null): Promise<Done> { const g = this.goal(id); return this.set(`Deleted the goal ${g.name}`, () => [[id, Object.fromEntries(Object.keys(this.store.plan(id)).map((k) => [k, null]))]], entry) }
}
