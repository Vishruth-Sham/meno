/** What they are working towards and what comes next. Code changes the plan and says what changed. A model only reads the line. */
import { z } from 'zod'
import type { BoxEvent, GoalRow, MapData } from '../../shared/api.ts'
import type { Files } from '../learn/files.ts'
import { MenoError } from '../errors.ts'
import { newId } from '../ids.ts'
import { ModelError, type Gateway } from '../learn/gateway.ts'
import { quoted } from '../learn/prompts.ts'
import { prompt } from '../prompts.ts'
import { dayWords, daysBetween, deriveRecord, holdOf, ideaLines } from '../learn/record.ts'
import { teaches } from '../learn/types.ts'
import { topicKey } from '../lessons/jobs.ts'
import type { Notes } from '../notes/notes.ts'
import type { Practised } from '../practice/practice.ts'
import type { Store } from '../store.ts'
import { MOST, Study, along } from './study.ts'
import { nameOf, type Goal, type Goals } from './goals.ts'
import { dateOf, due, goalDate, goalName, map, readiness, rechecks, route, standingOf, timeOf, topicHold, type Around, type Decisions, type Topic } from './route.ts'
import { PRACTICE } from '../settings.ts'

/** A question they have had may be asked again after this many days, when no new one is left. */
const AGAIN = PRACTICE.again
/** A day that exists, and that is near enough to plan for. */
const real = (d: string): boolean => dateOf(timeOf(d)) === d && Math.abs(timeOf(d) - Date.now()) < 5 * 366 * 86_400_000
const Call = z.object({
  do: z.enum(['add', 'remove', 'first', 'goal', 'other_goal', 'tells', 'no_goal', 'know', 'not_know', 'lighter', 'normal_depth', 'rusty']),
  topics: z.array(z.number()).nullish().transform((x) => x ?? []), before: z.number().nullish().catch(null), name: z.string().nullish(),
  date: z.string().regex(/^\d{4}-\d\d-\d\d$/).refine(real).nullish().catch(null), text: z.string().nullish(), of: z.number().nullish().catch(null),
})
type Call = z.infer<typeof Call>
const Calls = z.object({ calls: z.array(z.unknown()).transform((a) => a.flatMap((c) => Call.safeParse(c).data ?? [])) })

const todayIs = (now: number): string => `${new Date(now).toLocaleDateString('en-GB', { weekday: 'long' })} ${dateOf(now)}`
const Planner = prompt('plan/change-by-a-line'), Them = prompt('shared/about-them')
export const PLANNER = Planner('instructions')

type Asked = { entry: string; page: string; thread: string; text: string; signal: AbortSignal; emit: (e: BoxEvent) => void; hear?: (parts: string[]) => void }
const and = (a: string[]) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`)
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const OTHER = 'A new goal is made in Chat.'
const FULL = `A plan holds ${MOST} subjects at most.`
const many = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`

/** What several goals say as one. A date or an order is only ever that of one goal, and what is off in one is still learned for another. */
function together(goals: Goal[]): Decisions {
  const out: Decisions = {}
  for (const g of goals) for (const [k, v] of Object.entries(g.plan)) if (k.startsWith('add:') || (/^(off|light):/.test(k) && goals.every((x) => x.plan[k] === v))) out[k] ??= v
  return out
}

export class Plans {
  constructor(private readonly store: Store, private readonly files: Files, private readonly models: Gateway, private readonly notes: Notes, private readonly study: Study, private readonly goals: Goals, private readonly now: () => number) {}

  /** What was practised, which is part of a topic also when no lesson teaches it. */
  practised: () => Practised[] = () => []

  // ---------------------------------------------------------------- what there is

  /** A question for a test: one they have not had, or the one they had longest ago. `on` is the page it is asked on. */
  testFor(idea: string, page: string, on: string, not = ''): string | null {
    const l = this.files.lesson(page)
    if (!teaches(l)) return null
    const had = this.files.lastAsked(page)
    const all = (l.cases[idea] ?? []).filter((id) => id !== not && l.exercises[id]?.disputed === null && (l.exercises[id]!.checked || l.status !== 'ready'))
    const id = all.find((x) => !had.has(x)) ?? all.filter((x) => daysBetween(Date.parse(had.get(x)!), this.now()) >= AGAIN).sort((a, b) => had.get(a)!.localeCompare(had.get(b)!))[0]
    return !id ? null : page === on ? id : `${page}/${id}`
  }
  /** Everything they learn, in the order of this goal's plan, or, for null, of all goals that are not put away. */
  around(which: string | null = this.goals.here()): Around {
    const all = this.goals.all(), live = all.filter((g) => !g.away), of = which === null ? live : which ? all.filter((g) => g.id === which) : []
    const plan = of.length === 1 ? of[0]!.plan : of.length ? together(of) : this.store.plan(''), record = deriveRecord(this.files.events)
    const pages = this.store.all(), names = new Map(pages.map((p) => [p.id, p.title]))
    const folder = new Map((this.store.view()?.groups ?? []).flatMap((g) => g.pages.map((p) => [p, this.notes.side.way(g.id)[0]!.name] as const)))
    const labels = new Map(this.files.ideas.map((i) => [i.id, i]))
    const claims = this.notes.claims().filter((c) => c.knows).map((c) => c.subject)
    const used = new Set<string>()
    const same = (a: string, b: string) => { const x = topicKey(a), y = topicKey(b); return !!x && !!y && (x === y || ` ${y} `.includes(` ${x} `) || ` ${x} `.includes(` ${y} `)) }
    // While a study plan runs, everything stands in its order. A subject that is in several stands where the first of them has it.
    const inPlans = (some: Goal[]) => { const seen = new Set<string>(); return some.flatMap((g) => (g.plan['study.state'] === 'on' ? this.study.rows(g.plan) : [])).filter((r) => { const k = topicKey(r.name); return !seen.has(k) && !!seen.add(k) }) }
    const rows = inPlans(of), livening = inPlans(live), resting = inPlans(all.filter((g) => g.away))
    const place = (title: string, area: string): Pick<Topic, 'rank' | 'row' | 'away'> => {
      const k = topicKey(title), at = (list: { name: string }[]) => [(n: string) => topicKey(n) === k, (n: string) => !!area && topicKey(n) === topicKey(area), (n: string) => same(n, title)].reduce((i, fits) => (i < 0 ? list.findIndex((r) => fits(r.name)) : i), -1), i = at(rows)
      return i < 0 ? (resting.length && at(livening) < 0 && at(resting) >= 0 ? { away: true } : {}) : { rank: i, row: rows[i]!.id }
    }
    const topics = pages.flatMap((p): Topic[] => {
      const l = this.files.lesson(p.id)
      if (!teaches(l) || !l.ideas.length) return []
      const claimed = claims.filter((c) => same(c, p.title) || l.ideas.some((i) => same(c, labels.get(i)?.label ?? '')))
      for (const c of claimed) used.add(c)
      const area = folder.get(p.id) ?? (p.parent ? names.get(p.parent) ?? '' : '')
      return [{
        key: p.id, page: p.id, title: p.title || 'Untitled', area, ...place(p.title, area),
        // Where a lesson does not say what an idea builds on, it is the one it teaches before.
        ideas: l.ideas.flatMap((id) => { const i = labels.get(id); return i ? [{ id, label: i.label, prereqs: i.prereqs }] : [] }),
        left: l.ideas.filter((i) => !record.get(i)?.newest).length,
        // One without questions of its own is asked about in Practice, where they are written.
        testable: l.ideas.filter((i) => !l.cases[i]?.length || this.testFor(i, p.id, p.id)), claimed: claimed.length > 0,
      }]
    })
    const bare = (key: string, title: string, claimed: boolean): Topic => ({ key, page: null, title: upper(title), area: '', ideas: [], left: 0, testable: [], claimed, ...place(title, '') })
    for (const [k, v] of Object.entries(plan)) if (k.startsWith('add:') && typeof v === 'string' && !topics.some((t) => topicKey(t.title) === topicKey(v))) topics.push(bare(k, v, false))
    // A subject of the plan stands there itself, unless what is still to be learned of it does.
    rows.forEach((r, i) => {
      if (topics.some((t) => t.row === r.id && (topicKey(t.title) === topicKey(r.name) || (t.left && !t.claimed && plan[`off:${t.key}`] !== 1 && plan[`light:${t.key}`] !== 1)))) return
      const known = claims.find((c) => topicKey(c) === topicKey(r.name))
      if (known) used.add(known)
      topics.push({ ...bare(`plan:${topicKey(r.name)}`, r.name, !!known), title: r.name, rank: i, row: r.id })
    })
    for (const c of claims) if (!used.has(c) && !topics.some((t) => same(t.title, c))) topics.push(bare(`say:${topicKey(c)}`, c, true))
    // Of a lesson, what it leaves out counts once it was asked. Of a topic without one, all that belongs to it does as soon as anything was.
    for (const p of this.practised()) {
      if (!p.asked.length) continue
      const at = topics.find((t) => !!t.page && t.page === p.page) ?? topics.find((t) => topicKey(t.title) === p.key), t = at ?? bare(`practice:${p.key}`, p.name, false)
      const more = (t.page ? p.asked : p.parts).flatMap((id) => { const i = labels.get(id); return i && !t.ideas.some((x) => x.id === id) ? [{ id, label: i.label, prereqs: i.prereqs }] : [] })
      t.ideas = [...t.ideas, ...more]
      t.testable = [...t.testable, ...more.map((i) => i.id)]
      if (!at) topics.push(t)
    }
    return { topics, record, plan, now: this.now() }
  }
  /** What is said on the map is kept on a page of its own, which is not in the sidebar. */
  talk(): Promise<string> { return this.store.ensure('week', 'Map', { hidden: true }) }
  /** The goals, and the one that is chosen at the top of the Map and of Practice. */
  shown(): { goals: GoalRow[]; one: Goal | null } { return { goals: this.goals.rows(), one: this.goals.shown() } }
  /** One Map. Everything is on it, or, with a goal chosen, only what is in the plan of that one, with the route through it. */
  async map(): Promise<MapData> {
    const goals = this.goals.rows(), one = this.goals.shown(), rest = { talk: this.store.withRole('week'), goals, shown: one?.id ?? null }
    if (one) {
      const a = this.around(one.id), own = a.topics.some((t) => t.row) ? a.topics.filter((t) => t.row || one.plan[t.key] !== undefined) : []
      // Laid out in the order of its plan each time. What stands where on the whole Map is not touched by it.
      if (own.length) { const { nodes, route, edges } = map({ ...a, topics: own }, {}); return { nodes, route, edges, ...rest } }
    }
    const was = Object.fromEntries(this.store.db.all<{ key: string; x: number; y: number }>('select key, x, y from map_place').map(({ key, x, y }) => [key, { x, y }])), live = goals.some((g) => !g.away)
    const { nodes, route, edges, placed } = map(this.around(one ? one.id : live ? null : ''), was)
    if (Object.keys(placed).length !== Object.keys(was).length) await this.store.change((db) => { for (const [key, p] of Object.entries(placed)) db.run('insert into map_place(key, x, y) values (?, ?, ?) on conflict(key) do update set x = excluded.x, y = excluded.y', key, p.x, p.y) })
    // The route belongs to a goal. Among all of them there is no one way.
    return live && !one ? { nodes: nodes.map((n) => ({ ...n, next: false })), route: [], edges, ...rest } : { nodes, route, edges, ...rest }
  }
  /** Everything that stands on the Map, by name. */
  topics(): { key: string; title: string }[] { return this.around(this.goals.rows().some((g) => !g.away) ? null : '').topics.map(({ key, title }) => ({ key, title })) }
  /** What they have shown in tests, by the names of its lessons. */
  proved(): string[] { const a = this.around(''); return a.topics.filter((t) => standingOf(t, a.record) === 'shown').map((t) => t.title) }
  /** What has gone rusty of a goal since it was put away, and can be asked. */
  rusty(goal: string, on: string): { ask: string; why: string } | null {
    const a = this.around(goal), own = a.topics.filter((t) => t.row)
    for (const d of rechecks({ ...a, topics: own.length ? own : a.topics })) { const ask = d.topic.page ? this.testFor(d.idea, d.topic.page, on) : null; if (ask) return { ask, why: this.why(d.why, d.topic, d.idea, a) } }
    return null
  }
  /** What a test is most worth asking on. Null when nothing is. */
  pick(on: string, only: string | null, not: ReadonlySet<string> = new Set()): { idea: string; ask: string; why: string } | null {
    const a = this.around()
    // Of the goal they look at, and when nothing of that needs it, of everything.
    const own = !only && this.goals.shown() ? [a.topics.filter((t) => t.row), a.topics] : [only ? a.topics.filter((t) => t.key === only).map((t) => ({ ...t, away: false })) : a.topics]
    for (const topics of own) for (const d of due({ ...a, topics }, { untouched: !!only })) {
      const ask = !not.has(d.idea) && d.topic.page ? this.testFor(d.idea, d.topic.page, on) : null
      if (ask) return { idea: d.idea, ask, why: this.why(d.why, d.topic, d.idea, a) }
    }
    return null
  }
  /** The topic most worth a sheet in Practice, when no question is ready for a test. Null when nothing needs one. */
  sheetFor(only: string | null, goal: string | null = null): string | null {
    const a = goal === null ? this.around() : this.around(goal), own = a.topics.filter((t) => t.row)
    const topics = only ? a.topics.filter((t) => t.key === only).map((t) => ({ ...t, away: false })) : goal !== null && own.length ? own : a.topics
    const [first] = goal === null ? due({ ...a, topics }, { untouched: !!only }) : rechecks({ ...a, topics })
    return first?.topic.title ?? null
  }
  private why(why: string, t: Topic, idea: string, a: Around): string {
    const k = a.record.get(idea)
    const last = k?.newest ? dayWords(k.newest.at, a.now) : ''
    switch (why) {
      case 'slipped': return `A question on ${t.title}. You missed it ${last}.`
      case 'told': return `A question on ${t.title}. You were given that answer ${last}.`
      case 'tried': return `A question on ${t.title}. You had not got it ${last}.`
      case 'led': return `A question on ${t.title}. You were led to that answer ${last}, so it is the one most worth checking.`
      case 'claimed': return `A question on ${t.title}. You say you know it, and it has not been tested.`
      default: return `A question on ${t.title}.${k?.lastPass ? ` You last showed it ${dayWords(k.lastPass.at, a.now)}.` : ''}`
    }
  }
  /** The topic they mean by a name, or the one idea of it. */
  named(name: string): { topic: string; idea: string | null } | null {
    const said = topicKey(name), all = this.around().topics.filter((t) => t.ideas.length)
    const has = (x: string) => ` ${topicKey(x)} `.includes(` ${said} `)
    const hit = all.find((t) => topicKey(t.title) === said) ?? all.find((t) => has(t.title))
    if (hit) return { topic: hit.key, idea: null }
    const [one] = all.flatMap((t) => t.ideas.filter((i) => has(i.label)).map((i) => ({ topic: t.key, idea: i.id })))
    return one ?? null
  }

  /** Everything that may be said about their progress and plan, worked out here so that nobody makes up a number. */
  facts(): string[] {
    const a = this.around(), r = readiness(a), lines = ideaLines(this.files.events)
    const name = (t: Topic) => t.title
    const goal = goalDate(a.plan), live = this.goals.live()
    const several = live.length > 1 ? [`Their goals: ${live.map((g) => `${quoted('goal', g.name)}${goalDate(g.plan) ? ` by ${goalDate(g.plan)!}` : ''}`).join(', ')}. ${this.goals.shown() ? `What follows is about ${quoted('goal', this.goals.shown()!.name)}, which they look at on their Map` : 'What follows is about all of them together'}`] : []
    const way = route(a), next = way[0], again = rechecks(a), topicsAgain = [...new Set(again.map((d) => d.topic))]
    const fading = a.topics.flatMap((t) => t.ideas.flatMap((i) => { const k = a.record.get(i.id), h = holdOf(k, a.now); return h && h !== 'fresh' ? [`${t.title}, "${i.label}", was last shown ${dayWords(k!.lastPass!.at, a.now)}. It was expected to hold for ${many(k!.step, 'day')}, so it is ${h === 'faded' ? 'long overdue' : 'due'} a check, and one right answer brings it back`] : [] }))
    const weakest = due(a).filter((d) => ['slipped', 'told', 'tried', 'led'].includes(d.why)).slice(0, 4).map((d) => `${d.topic.title}, "${d.topic.ideas.find((i) => i.id === d.idea)!.label}" (${{ slipped: 'missed after it had been shown', told: 'the answer was given', tried: 'not got yet', led: 'reached with help' }[d.why as 'led']})`)
    const deep = a.topics.filter((t) => t.ideas.length && t.ideas.every((i) => { const k = a.record.get(i.id); return k?.status === 'shown' && k.coldRights >= 2 }))
    const since = lines.filter((e) => daysBetween(Date.parse(e.at), a.now) <= 7), then = deriveRecord(this.files.events.filter((e) => daysBetween(Date.parse(e.at), a.now) > 7))
    const gained = [...a.record].filter(([i, k]) => k.status === 'shown' && then.get(i)?.status !== 'shown').length
    return [
      ...several, goal ? `Goal: ${quoted('goal', String(a.plan['goal.text'] ?? a.plan['by.words'] ?? 'a date they gave'))}, ${r.days! < 0 ? 'that date has passed' : r.days === 0 ? 'today' : `in ${many(r.days!, 'day')}`}` : live.length ? `Goal: ${live.map((g) => quoted('goal', g.name)).join(', ')}. No date is set` : 'They have not said what they work towards or by when',
      `Of ${many(r.all, 'idea')}${goal ? ' for it' : ''}: ${r.holds} ${goal ? 'would hold on that day' : 'hold now'}, ${r.once} shown but need one more check, ${r.taught} taught but not proven, ${r.claimed} they say they know and that have not been tested, ${r.untouched} not started`,
`Still to learn, in this order: ${way.length ? `${way.slice(0, 20).map(name).join(', ')}${way.length > 20 ? `, and ${way.length - 20} more` : ''}` : 'nothing'}`,
      Them('how long it takes'),
      ...a.topics.map((t) => { const s = standingOf(t, a.record), h = topicHold(t, a.record, a.now); return `${name(t)}: ${s === 'shown' ? `shown${h === 'fresh' ? '' : `, ${h}`}` : s === 'claimed' ? 'they say they know it, no test yet' : `${t.ideas.filter((i) => a.record.get(i.id)?.status === 'shown').length} of ${many(t.ideas.length, 'idea')} shown`}` }).slice(0, 40),
      ...fading.slice(0, 6), ...(weakest.length ? [`Weakest: ${weakest.join('; ')}`] : []),
      next ? `Next on their route: ${name(next)}` : 'Nothing is left on their route', ...(deep.length ? [`Known in depth, with two different tests passed on every idea: ${and(deep.map(name))}`] : []),
      `In the last seven days: ${many(new Set(since.filter((e) => e.exercise).map((e) => `${e.session} ${e.exercise}`)).size, 'question')} answered, ${many(gained, 'idea')} newly shown`,
      again.length ? `Due for a recheck now: ${topicsAgain.map((t) => `${t.title} (${again.filter((d) => d.topic === t).map((d) => `"${t.ideas.find((i) => i.id === d.idea)!.label}"`).join(', ')})`).join('; ')}. “Test me on” with its name asks it` : 'Nothing is due for a recheck now',
    ]
  }

  // ---------------------------------------------------------------- changing it

  private dayName(date: string): string {
    const n = daysBetween(this.now(), timeOf(date)), d = new Date(timeOf(date))
    return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 1 && n < 7 ? d.toLocaleDateString('en-GB', { weekday: 'long' }) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })
  }
  private async tell(t: Asked, parts: string[]): Promise<void> {
    if (t.hear) { t.hear(parts); return }
    await this.files.say(t.page, t.thread, { text: parts, entry: t.entry, move: 'line', exercise: null }, null)
    t.emit({ type: 'reply', parts })
  }
  /** Set these, as one thing that "undo that" takes back. */
  private async set(what: string, entry: string, all: (readonly [goal: string, to: Decisions])[]): Promise<string> {
    return (await this.goals.set(what, () => all.map(([g, to]) => [g, along(to, this.store.plan(g))] as const), entry)).action
  }
  /** Whatever else they said about the plan. False when it was not about that. */
  async take(t: Asked, goal: string | null = this.goals.here()): Promise<boolean> {
    // With several goals and none of them chosen, it is worked out from what they say which one they mean.
    const live = this.goals.live(), a = this.around(goal)
    // Also the ones they took off, so that they can be brought back.
    const topics = a.topics
    const text = [
      Planner('today', { today: todayIs(a.now) }),
      goal === null ? Planner('goals', { goals: live.map((g, i) => `${i + 1}. ${quoted('goal', g.name)} ${goalDate(g.plan) ?? ''}, with ${this.study.rows(g.plan).map((r) => quoted('title', r.name)).join(', ') || 'no plan yet'}`).join('\n') }) : Planner('goal', { goal: `${quoted('goal', goal ? nameOf(a.plan) : String(a.plan['goal.text'] ?? '(none)'))} ${goalDate(a.plan) ?? ''}` }),
      Planner('topics', { topics: topics.map((x, i) => `${i + 1}. ${quoted('title', x.title)}${x.area ? ` in ${quoted('folder', x.area)}` : ''}`).join('\n') || '(none)' }),
      quoted('line', t.text.slice(0, 2000)),
    ].join('\n\n')
    const { calls } = await this.models.json({ role: 'planner', system: PLANNER, text, signal: t.signal }, Calls)
    if (!calls.length) return false
    const sets = new Map<string, { a: Around; topics: Topic[]; to: Decisions }>(), said: string[] = [], keeps: true[] = [], later: ((action: string) => Promise<unknown>)[] = []
    /** What there is, as the goal has it that this call is about. */
    const setOf = (g: string) => { const had = sets.get(g); if (had) return had; const own = goal === null ? this.around(g) : a, x = { a: own, topics: goal === null ? topics.map((y) => own.topics.find((z) => z.key === y.key) ?? { ...y, rank: undefined, row: undefined } as Topic) : topics, to: {} }; sets.set(g, x); return x }
    for (const c of calls.slice(0, 8)) {
      const g = goal ?? (['know', 'not_know', 'rusty', 'other_goal', 'tells'].includes(c.do) ? '' : live[(c.of ?? 0) - 1]?.id)
      if (g === undefined) { await this.tell(t, [`Which goal is that for: ${live.map((x) => x.name).join(' or ')}? Say it again with its name.`]); return true }
      // About no goal at all, it needs nothing but the topics.
      this.apply(c, { ...(g || goal !== null ? setOf(g) : { a, topics, to: {} }), goal: g, said, keeps, later, entry: t.entry, words: t.text })
    }
    // Something about them that is no goal is kept with the rest of what they said about themself.
    if (keeps.length) { await this.notes.keep(t.entry, 'about_me'); if (!said.length) said.push('Noted.') }
    if (!said.length) { await this.tell(t, ['I could not tell what to change in your plan.']); return true }
    const what = said[0]!.replace(/\.$/, ''), all = [...sets].flatMap(([g, x]) => (Object.keys(x.to).length ? [[g, x.to] as const] : []))
    const action = all.length ? await this.set(what, t.entry, all) : later.length ? await this.store.act(what, null, [{ op: 'none', page: t.page }], t.entry) : ''
    for (const f of later) await f(action)
    if (later.length) this.store.tabs.all({ type: 'tree' })
    await this.tell(t, [said.join(' ')])
    return true
  }
  /** The date in a line they typed. Null when it holds none, or nobody can read it now. */
  async readDate(line: string): Promise<string | null> {
    const now = this.now()
    try {
      const { calls } = await this.models.json({ role: 'planner', system: PLANNER, text: Planner('only a date', { today: todayIs(now), line: quoted('line', line.slice(0, 500)) }) }, Calls)
      return calls.find((c) => c.date && c.date >= dateOf(now))?.date ?? null
    } catch (e) { if (e instanceof ModelError) throw new MenoError('REFUSED', 'Claude could not be reached to read that, so nothing is changed.'); throw e }
  }
  /** The topic others are to come before. One that is not on the route has no place there. */
  private ahead(n: number | null | undefined, topics: Topic[], a: Around): Topic | undefined { const t = n ? topics[n - 1] : undefined; return t && route(a).includes(t) ? t : undefined }
  /** Puts these right before another topic. The rest of the route keeps the order it has. */
  private put(keys: string[], next: Topic, a: Around, to: Decisions): void {
    const rest = route(a).map((t) => t.key).filter((k) => !keys.includes(k)), at = rest.indexOf(next.key)
    rest.splice(at < 0 ? rest.length : at, 0, ...keys)
    rest.forEach((k, i) => { to[`order:${k}`] = i - rest.length })
  }
  /** The same in the study plan, which is what everything follows while it runs. What was not in it is now. False when it is full. */
  private lineUp(of: Topic[], next: Topic | null | 'end', a: Around, to: Decisions): boolean {
    let rows = this.study.rows({ ...a.plan, ...to })
    const mine = new Set(of.flatMap((t) => t.row ?? []))
    // Two lessons of one subject: the plan stays as it is.
    if (next && next !== 'end' && next.row && mine.has(next.row)) return true
    const at = next ? (next === 'end' ? null : next.row ?? null) : rows.find((r) => !mine.has(r.id))?.id ?? null, done = new Set<string>()
    if (rows.length + of.filter((t) => !t.row).length > MOST) return false
    for (const t of of) {
      const id = t.row ?? newId('s')
      if (done.has(id)) continue
      done.add(id)
      const place = Study.place(rows, at, id)
      if (!t.row) to[`study.s:${id}`] = Study.row({ name: t.title, reason: '' })
      to[`study.at:${id}`] = place
      rows = this.study.rows({ ...a.plan, ...to })
    }
    return true
  }
  private apply(c: Call, x: { /** Whose plan it is about, or '' when it belongs to none. */ goal: string; a: Around; topics: Topic[]; to: Decisions; said: string[]; keeps: true[]; later: ((action: string) => Promise<unknown>)[]; entry: string; words: string }): void {
    const { a, to, said } = x, today = dateOf(a.now), study = this.study.of(x.goal)
    const of = [...new Set(c.topics)].flatMap((n) => x.topics[n - 1] ?? []), names = and(of.map((t) => t.title)), be = (one: string, more: string) => (of.length === 1 ? one : more)
    const name = c.name?.replace(/\s+/g, ' ').trim().slice(0, 80)
    const date = c.date && c.date >= today ? c.date : null
    switch (c.do) {
      case 'add': {
        if (of.length) { for (const t of of) to[`off:${t.key}`] = null; said.push(`${names} ${be('is', 'are')} back on your route.`); return }
        if (!name) return
        const next = this.ahead(c.before, x.topics, a), had = x.topics.find((t) => topicKey(t.title) === topicKey(name))
        const key = had?.key ?? `add:${topicKey(name)}`
        if (study.state() === 'on' && !had?.row) {
          if (!had && study.find(name)) { said.push(`${upper(name)} is in your plan already.`); return }
          const it: Topic = had ?? { key, page: null, title: upper(name), area: '', ideas: [], left: 0, testable: [], claimed: false }
          if (!this.lineUp([it], next ?? 'end', a, to)) { said.push(FULL); return }
          if (a.plan[`off:${key}`] === 1) to[`off:${key}`] = null
          said.push(`${it.title} is in your plan now${next ? `, before ${next.title}` : ''}.`)
          return
        }
        if (next && next.key !== key) { if (had?.row) this.lineUp([had], next, a, to); this.put([key], next, a, to) }
        if (had) {
          const off = a.plan[`off:${key}`] === 1
          if (off) to[`off:${key}`] = null
          said.push(`${had.title} is ${off ? 'back' : standingOf(had, a.record) === 'shown' ? 'shown already, so it is not' : 'already'} on your route${next ? `, before ${next.title}` : ''}.`)
          return
        }
        to[key] = name
        said.push(`${upper(name)} is on your route${next ? `, before ${next.title}` : ''}.`)
        return
      }
      case 'remove': {
        if (!of.length) return
        const rows = study.state() === 'on' ? study.rows() : [], gone = new Set(of.flatMap((t) => (t.row && topicKey(rows.find((r) => r.id === t.row)?.name ?? '') === topicKey(t.title) ? [t.row] : [])))
        if (gone.size && gone.size === rows.length) { said.push('That is all there is in your plan, so it stays.'); return }
        for (const id of gone) Object.assign(to, study.without(id))
        for (const t of of) if (t.key.startsWith('add:')) to[t.key] = null; else if (!t.key.startsWith('plan:')) to[`off:${t.key}`] = 1
        said.push(`${names} ${be('is', 'are')} off your route.`)
        return
      }
      case 'first': {
        if (!of.length) return
        const next = this.ahead(c.before, x.topics, a), before = next && !of.includes(next) ? next : null
        if (study.state() === 'on' && !this.lineUp(of, before, a, to)) { said.push(FULL); return }
        if (before) { this.put(of.map((t) => t.key), before, a, to); said.push(`${names} ${be('comes', 'come')} before ${before.title}.`); return }
        const low = Math.min(0, ...Object.entries(a.plan).flatMap(([k, v]) => (k.startsWith('order:') && typeof v === 'number' ? [v] : [])))
        of.forEach((t, i) => { to[`order:${t.key}`] = low - of.length + i })
        said.push(`${names} ${be('comes', 'come')} first.`)
        return
      }
      case 'goal': {
        const text = c.text?.trim().slice(0, 80), name = x.goal ? nameOf(a.plan) : ''
        if (!text && !date) return
        if (x.goal) {
          // What it is called is changed at the top of the Map, and another one is made in Chat.
          const other = !!text && !` ${topicKey(name)} `.includes(` ${topicKey(text)} `) && !` ${topicKey(text)} `.includes(` ${topicKey(name)} `)
          // A date for something that is called otherwise may not be meant for this one.
          if (date && other) { x.keeps.push(true); said.push(`Noted. The date for ${name} stays as it is.`) }
          else if (date) { to['goal.date'] = date; said.push(`${name}, ${this.dayName(date)}.`) } else if (other) said.push(OTHER)
          return
        }
        if (text) to['goal.text'] = upper(text)
        if (date) to['goal.date'] = date
        const what = upper(text ?? goalName(a.plan))
        said.push(date ? `${what}, ${this.dayName(date)}.` : `You are working towards ${text}. I have no date for it.`)
        return
      }
      case 'other_goal': said.push(OTHER); return
      case 'tells': x.keeps.push(true); return
      case 'no_goal': for (const k of x.goal ? ['goal.date'] : ['goal.text', 'goal.date']) to[k] = null; said.push('The date is off your plan.'); return
      case 'know': case 'not_know': {
        const subjects = of.length ? of.map((t) => t.title) : name ? [name] : []
        const claims = this.notes.claims()
        for (const subject of subjects) x.later.push((action) => this.files.record({ type: 'claim', subject, knows: c.do === 'know', said: x.words.slice(0, 300), entry: x.entry, action }, ...claims.filter((q) => q.id && topicKey(q.subject) === topicKey(subject)).map((q) => ({ type: 'claim_withdrawn' as const, claim: q.id!, action }))))
        if (subjects.length) said.push(c.do === 'know' ? `${and(subjects)} ${subjects.length > 1 ? 'count' : 'counts'} as something you say you know. A test will settle it.` : `${and(subjects)} ${subjects.length > 1 ? 'are' : 'is'} back on your route.`)
        return
      }
      case 'lighter': {
        const asks = of.filter((t) => t.testable.length), none = of.filter((t) => !t.testable.length)
        for (const t of asks) to[`light:${t.key}`] = 1
        if (asks.length) said.push(`${and(asks.map((t) => t.title))} ${asks.length > 1 ? 'are one question each' : 'is one question'} now, with no lesson.`)
        if (none.length) said.push(`There is no question on ${and(none.map((t) => t.title))} yet.`)
        return
      }
      case 'normal_depth': if (of.length) { for (const t of of) to[`light:${t.key}`] = null; said.push(`${names} ${be('gets a full lesson', 'get full lessons')} again.`) } return
      case 'rusty': {
        const ideas = of.flatMap((t) => t.ideas.map((i) => i.id))
        if (ideas.length) { x.later.push((action) => this.files.record(...ideas.map((idea) => ({ type: 'recheck' as const, idea, reason: 'gone rusty', entry: x.entry, action })))); said.push(`${names} ${be('comes', 'come')} first in the next test.`) }
      }
    }
  }
  /** "I misread that", or "I got lucky": the newest result of that kind no longer counts. It never adds a pass. */
  async takeOff(t: Asked, what: 'miss' | 'pass'): Promise<void> {
    // Only of what they have just answered here. Something else that was once missed is not meant.
    const last = ideaLines(this.files.events).findLast((e) => e.exercise && e.page === t.page && this.now() - Date.parse(e.at) < 12 * 3600_000 && (what === 'pass' ? e.label === 'right' : ['wrong', 'partial', 'no_attempt'].includes(e.label)))
    if (!last) return this.tell(t, [what === 'miss' ? 'There is no miss to take off.' : 'There is no right answer to take off.'])
    const lines = ideaLines(this.files.events).filter((e) => e.session === last.session && e.exercise === last.exercise && (what === 'pass' ? e.label === 'right' : ['wrong', 'partial', 'no_attempt'].includes(e.label)))
    const ideas = [...new Set(lines.map((e) => e.idea))]
    const label = and(ideas.map((id) => this.files.ideas.find((i) => i.id === id)?.label ?? 'That'))
    const action = await this.store.act(`Took a result off the record`, t.page, [{ op: 'none', page: t.page }], t.entry)
    await this.files.record(...lines.map((e) => ({ type: 'result_void' as const, result: e.id, reason: t.text.slice(0, 200), entry: t.entry, action })))
    const now = deriveRecord(this.files.events), back = ideas.filter((id) => what === 'miss' && now.get(id)?.status === 'shown')
    // Without the miss it would be shown again, and nobody has tested that.
    if (back.length) await this.files.record(...back.map((idea) => ({ type: 'recheck' as const, idea, reason: 'a miss was taken off', entry: t.entry, action })))
    this.store.tabs.all({ type: 'tree' })
    return this.tell(t, [what === 'miss' ? `Taken off. That miss on “${label}” no longer counts. It is not a pass either.` : `Taken off. “${label}” needs a new test.`])
  }
}
