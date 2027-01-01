/**
 * The route, what is due and how far they are. All of it is worked out from the
 * record, the lessons and what they decided, each time it is asked for. Nothing here is stored or calls a model.
 */
import type { MapNode } from '../../shared/api.ts'
import { LADDER, daysBetween, holdOf, type Hold, type Known } from '../learn/record.ts'

/** What they decided, one value for each thing, so that one change can be taken back without the others. */
export type Decisions = Record<string, string | number | null>
export type Record_ = Map<string, Known>
/** Something to learn. One without a page is a name they asked for or say they know. */
export type Topic = {
  key: string; page: string | null; title: string; area: string
  ideas: { id: string; label: string; prereqs: string[] }[]
  /** How many of its ideas nothing was ever asked on, and the ideas that a test can still be asked on. */
  left: number; testable: string[]
  claimed: boolean
  /** Its place in the study plan that is running, and the subject of it that it belongs to. */
  rank?: number; row?: string
  /** It belongs only to goals that were put away, so nothing about it is asked. */
  away?: boolean
}
export type Around = { topics: Topic[]; record: Record_; plan: Decisions; now: number }

export const DAY = 86_400_000
export const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const
const pad = (n: number) => String(n).padStart(2, '0')
export const dateOf = (t: number): string => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
/** Noon, so that a clock change never moves it to another day. */
export const timeOf = (date: string): number => { const [y, m, d] = date.split('-').map(Number); return new Date(y!, m! - 1, d!, 12).getTime() }
export const plusDays = (date: string, n: number): string => { const d = new Date(timeOf(date)); d.setDate(d.getDate() + n); return dateOf(d.getTime()) }

/** "12 Feb", or "12 February". The year only when it is another one. */
export const shortDate = (date: string, whole = false): string => new Date(timeOf(date)).toLocaleDateString('en-GB', { day: 'numeric', month: whole ? 'long' : 'short', ...(!date.startsWith(String(new Date().getFullYear())) && { year: 'numeric' }) })
const text = (v: Decisions[string] | undefined): string | null => (typeof v === 'string' ? v : null)
export const goalDate = (p: Decisions): string | null => text(p['goal.date'])
/** What the date is for, in their words. */
export const goalName = (plan: Decisions): string => text(plan['goal.text']) ?? text(plan['by.words']) ?? 'Your date'

export type Standing = 'shown' | 'claimed' | 'part' | 'none'
export function standingOf(t: Topic, record: Record_): Standing {
  const all = t.ideas.map((i) => record.get(i.id)?.status ?? 'none')
  if (all.length && all.every((s) => s === 'shown')) return 'shown'
  if (all.every((s) => s === 'none')) return t.claimed ? 'claimed' : 'none'
  return all.every((s) => s === 'none' || s === 'tried') ? 'none' : 'part'
}
/** A topic that is shown is as faded as its most faded idea. */
export function topicHold(t: Topic, record: Record_, on: number): Hold | null {
  if (standingOf(t, record) !== 'shown') return null
  const all = t.ideas.map((i) => holdOf(record.get(i.id), on))
  return all.includes('faded') ? 'faded' : all.includes('fading') ? 'fading' : 'fresh'
}

const off = (a: Around, t: Topic) => a.plan[`off:${t.key}`] === 1
const light = (a: Around, t: Topic) => a.plan[`light:${t.key}`] === 1
/** What is still to be learned, in order: what comes before what, then the study plan, then what they said, then a topic with a slip. */
export function route(a: Around): Topic[] {
  const slips = (t: Topic) => t.ideas.some((i) => a.record.get(i.id)?.slips.length)
  const wish = (t: Topic) => { const v = a.plan[`order:${t.key}`]; return typeof v === 'number' ? v : null }
  const open = a.topics.filter((t) => !off(a, t) && !light(a, t) && !t.away && !['shown', 'claimed'].includes(standingOf(t, a.record)))
  const sorted = open.map((t, i) => ({ t, i })).sort((x, y) => (x.t.rank ?? 1e6) - (y.t.rank ?? 1e6) || (wish(x.t) ?? 0) - (wish(y.t) ?? 0) || Number(slips(y.t)) - Number(slips(x.t)) || x.i - y.i).map((x) => x.t)
  const out: Topic[] = []
  const put = (t: Topic, above: Topic[]) => {
    if (out.includes(t) || above.includes(t)) return
    for (const b of before(t, sorted)) put(b, [...above, t])
    out.push(t)
  }
  for (const t of sorted) put(t, [])
  return out
}
/** The topics that hold an idea this one builds on. */
export const before = (t: Topic, all: Topic[]): Topic[] => { const want = new Set(t.ideas.flatMap((i) => i.prereqs)); return all.filter((x) => x !== t && x.ideas.some((i) => want.has(i.id))) }

/** The step an idea would be on after a pass on that day. */
export function stepAfter(k: Known, on: number): number {
  if (k.status !== 'shown') return 1
  const gap = daysBetween(Date.parse(k.lastPass!.at), on)
  return gap >= k.step / 2 ? LADDER.find((x) => x > k.step && x > gap) ?? LADDER.at(-1)! : k.step
}
export const holdsOn = (k: Known, date: number): boolean => k.status === 'shown' && !k.recheck && daysBetween(Date.parse(k.lastPass!.at), date) <= k.step
const RANK = { recheck: 0, slipped: 1, goal: 2, faded: 3, told: 4, tried: 5, led: 6, fading: 7, claimed: 8, none: 9 }
export type Due = { idea: string; topic: Topic; why: keyof typeof RANK }
/** What a test is worth asking on, the most first. `untouched` adds the ideas nothing has happened to. */
export function due(a: Around, o: { untouched?: boolean } = {}): Due[] {
  const today = dateOf(a.now), goal = goalDate(a.plan)
  const near = !!goal && goal >= today && daysBetween(a.now, timeOf(goal)) <= 7
  const out: (Due & { at: string })[] = []
  for (const topic of a.topics) {
    if (off(a, topic) || topic.away) continue
    for (const { id } of topic.ideas) {
      const k = a.record.get(id)
      if (!topic.testable.includes(id)) continue
      const add = (why: Due['why']) => { out.push({ idea: id, topic, why, at: k?.newest?.at ?? '' }) }
      if (k?.recheck) { add('recheck'); continue }
      if (!k || k.status === 'none') { if (topic.claimed) add('claimed'); else if (o.untouched || light(a, topic)) add('none'); continue }
      if (k.status !== 'shown') { add(k.status); continue }
      const hold = holdOf(k, a.now)!
      if (hold !== 'fresh') { add(near && hold === 'fading' ? 'goal' : hold); continue }
      // It would not hold on the day, and a pass now carries it over.
      if (near && goal > today && !holdsOn(k, timeOf(goal)) && daysBetween(a.now, timeOf(goal)) <= stepAfter(k, a.now)) add('goal')
    }
  }
  return out.sort((x, y) => RANK[x.why] - RANK[y.why] || x.at.localeCompare(y.at)).map(({ at: _, ...d }) => d)
}

/** Where every idea they need stands, as of the goal date. */
export function readiness(a: Around) {
  const goal = goalDate(a.plan), on = goal ? timeOf(goal) : a.now
  const out = { holds: 0, once: 0, taught: 0, claimed: 0, untouched: 0, all: 0, days: goal ? daysBetween(a.now, timeOf(goal)) : null }
  for (const t of a.topics) {
    if (off(a, t) || t.away) continue
    for (const { id } of t.ideas) {
      const k = a.record.get(id)
      out.all++
      if (k?.status === 'shown') { if (holdsOn(k, on)) out.holds++; else out.once++ }
      else if (!k || k.status === 'none') { if (t.claimed) out.claimed++; else out.untouched++ }
      else out.taught++
    }
  }
  return out
}

const AGAIN: ReadonlySet<Due['why']> = new Set(['recheck', 'slipped', 'goal', 'faded', 'fading'])
/** What they had shown and is worth asking again now. Nobody is reminded of it: the map marks it, and they can ask. What was missed comes back the day after. */
export const rechecks = (a: Around): Due[] => due(a).filter((d) => AGAIN.has(d.why) && !(d.why === 'slipped' && daysBetween(Date.parse(a.record.get(d.idea)!.newest!.at), a.now) < 1))

// ---------------------------------------------------------------- the map

/** At most this many topics are written out. The rest are dots under the name of their folder. */
export const CROWD = 14
/** Where everything is drawn. A place once given stays, so nothing moves when something is added. */
export function map(a: Around, places: Record<string, { x: number; y: number }>): { nodes: MapNode[]; route: string[]; edges: [string, string][]; placed: Record<string, { x: number; y: number }> } {
  const way = route(a)
  const crowded = a.topics.length > CROWD
  const spots = { ...places }
  /** A subject of the plan that has no page yet. Its place is worked out each time, so that these read in the order of the plan. */
  const planned = (t: Topic) => t.key.startsWith('plan:')
  const dot = (t: Topic) => crowded && !planned(t) && standingOf(t, a.record) === 'none' && !(way.indexOf(t) >= 0 && way.indexOf(t) < 5)
  const taken = () => Object.values(spots)
  // Six across, going back and forth, so that the route reads as one path.
  const spot = (n: number) => { const row = Math.floor(n / 5), col = n % 5; return { x: 130 + (row % 2 ? 4 - col : col) * 215 + (row % 2 ? 40 : 0), y: 130 + row * 130 + (col % 2 ? 44 : 0) } }
  const free = () => { let n = 0; while (taken().some((p) => Math.abs(p.x - spot(n).x) < 150 && Math.abs(p.y - spot(n).y) < 60)) n++; return spot(n) }
  for (const t of [...a.topics.filter((x) => !way.includes(x)), ...way]) if (!dot(t) && !planned(t)) spots[t.key] ??= free()
  const placed = { ...spots }
  for (const t of [...way, ...a.topics]) if (planned(t)) spots[t.key] ??= free()
  const again = new Set(rechecks(a).map((d) => d.topic))
  const nodes: MapNode[] = a.topics.map((t) => {
    const s = standingOf(t, a.record), hold = topicHold(t, a.record, a.now)
    const look: MapNode['look'] = s === 'shown' ? (hold === 'fresh' ? 'shown' : hold!) : s
    return { key: t.key, page: t.page, title: t.title, area: t.area, look, next: way[0] === t, due: again.has(t), dot: dot(t), ...(spots[t.key] ?? { x: 0, y: 0 }) }
  })
  return { nodes, route: way.map((t) => t.key), edges: a.topics.flatMap((t) => before(t, a.topics).map((b): [string, string] => [b.key, t.key])), placed }
}
