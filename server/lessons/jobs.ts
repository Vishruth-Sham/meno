/** Making lessons in the background, one at a time. What a job was told is kept, so it carries on after a restart. */
import { workOn, type Traces } from '../traces/traces.ts'
import fs from 'node:fs'
import path from 'node:path'
import type Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import type { Making, Sources, TreeNode } from '../../shared/api.ts'
import { without } from '../../shared/diagram.ts'
import { NOTES, partOf } from '../../shared/pageOps.ts'
import { MenoError } from '../errors.ts'
import { hashOf, newId } from '../ids.ts'
import type { Files } from '../learn/files.ts'
import { ModelError } from '../learn/gateway.ts'
import { quoted } from '../learn/prompts.ts'
import { deriveRecord, standing } from '../learn/record.ts'
import { teaches, type Idea } from '../learn/types.ts'
import type { Store } from '../store.ts'
import { Credits, CreditsFirst, type LessonsPay } from './credits.ts'
import { LoginModels } from './login.ts'
import * as C from './chapter.ts'
import { change, compose, fairlyChecked, type Done, type Idea as Taught, type Kept, type Section, type Source, type Together, type Work } from './compose.ts'
import { MODELS, castOf, type Cast, readKey, type LessonModels } from './models.ts'
import { NoPython, runner, type Runner } from './run.ts'
import { CapError, SPEND_DIR, Spend } from './spend.ts'
import { prompt } from '../prompts.ts'
import { WRITER } from '../settings.ts'

const Told = prompt('lessons/message')

/** Sites a search is told to begin with. Suggestions, never a limit: whether a page is good enough is judged by what it says. The list in `lessons.json`, beside the ledger, comes before this one. */
const SITES = [
  'scikit-learn.org', 'pytorch.org', 'tensorflow.org', 'xgboost.readthedocs.io', 'lightgbm.readthedocs.io', 'numpy.org', 'pandas.pydata.org', 'docs.python.org', 'postgresql.org', 'developer.mozilla.org',
  'd2l.ai', 'deeplearningbook.org', 'web.stanford.edu', 'hastie.su.domains', 'stanford.edu', 'mit.edu', 'cmu.edu', 'berkeley.edu', 'cornell.edu',
  'sre.google', 'research.google', 'aws.amazon.com', 'docs.aws.amazon.com', 'cloud.google.com', 'learn.microsoft.com', 'usenix.org', 'rfc-editor.org', 'redis.io', 'kafka.apache.org', 'cassandra.apache.org', 'kubernetes.io', 'developers.cloudflare.com', 'martinfowler.com',
]
const Step = z.object({ model: z.enum(['opus', 'sonnet']), effort: z.enum(['low', 'medium', 'high']) }).partial()
const Settings = z.object({ route: z.enum(['api', 'login']).default('login'), /** Who writes lessons. */ writer: z.enum(['opus', 'sonnet', 'mixed']).default(WRITER),
   /** One step by itself on another model or with another effort. What is not named here stays as `writer` has it. */ steps: z.object({ write: Step, review: Step, final: Step }).partial().default({}),
   sites: z.array(z.string().regex(/^[a-z\d-]+(\.[a-z\d-]+)+(\/[\w./-]*)?$/)).default(SITES) })
export type Settings = z.infer<typeof Settings>
export const castFor = ({ writer, steps }: Pick<Settings, 'writer' | 'steps'>): Cast => { const c = castOf(writer), of = (k: keyof Cast) => { const s = steps[k]; return { model: s?.model ? MODELS[s.model] : c[k].model, effort: s?.effort ?? c[k].effort } }; return { write: of('write'), review: of('review'), final: of('final') } }
export function readSettings(dir = SPEND_DIR): Settings {
  const f = path.join(dir, 'lessons.json')
  const read = !fs.existsSync(f) ? Settings.parse({}) : (() => { try { return Settings.safeParse(JSON.parse(fs.readFileSync(f, 'utf8'))).data } catch { return undefined } })()
  if (!read) throw new ModelError('failed', 'lessons.json could not be read.')
  // A copy that is only being tried out can be kept off the key.
  return process.env.MENO_LESSONS === 'login' ? { ...read, route: 'login' } : read
}

/** A part, what goes in it, and what exactly is taught there in order. */
const Agreed = z.object({ title: z.string(), text: z.string(), points: z.array(z.string()).optional() })
/** What a lesson was asked for with. `hard`: how hard it is to be, as it was agreed. `chat`: what was said until then. */
const Wish = z.object({ about: z.string(), field: z.string(), hard: z.string(), chat: z.string(),
  /** The parts it has, in their order, and what goes in each, as they saw it in the outline. None for one from before there were outlines. */ parts: z.array(Agreed).optional(),
  /** Its goal, how deep it goes, its main example, and what it takes from others and leaves to them. */ plan: z.string().optional(),
  /** What has a lesson of its own beside this one. */ known: z.array(z.object({ name: z.string(), teaches: z.string(), page: z.string() })).optional() })
export type Wish = z.infer<typeof Wish>
const By = z.object({ model: z.string(), effort: z.enum(['low', 'medium', 'high']) })
const Job = z.object({ id: z.string(), page: z.string(), topic: z.string(), at: z.string(), state: z.enum(['queued', 'running', 'waiting', 'done', 'parked']), done: z.number().default(0), tries: z.number().default(0), why: z.string().default(''), anyway: z.boolean().default(false),
  /** A new lesson, everything that one on its page still lacks, or one thing to add to it. */
  what: z.enum(['new', 'all', 'add']).default('new'), wants: z.string().default(''),
  /** The lesson as it was when this began. A second try starts from here, not from what the first had already put on the page. */
  from: z.string().nullable().default(null),
  /** What they typed in a chat to have it, and what was last said there of how it went. */
  asked: z.string().nullable().default(null), told: z.string().default(''),
  /** What the lesson was made for. Kept, because another brief would mean asking, and paying, for everything again. */
  brief: z.object({ topic: z.string(), shown: z.array(z.string()), covered: z.array(z.string()).optional(), unknown: z.array(z.string()), notes: z.string(), pictures: z.boolean().optional(), about: z.string().optional(), plan: z.string().optional(), who: z.string().optional(), parts: z.array(Agreed).optional(), beside: z.array(z.object({ name: z.string(), page: z.string() })).optional(), /** The part of `who` that came out of earlier chats. */ past: z.string().optional() }).nullable().default(null),
  wish: Wish.nullable().default(null),
  /** Who makes it. Kept from when it began, so that another pick changes nothing in the middle of a lesson. */
  by: z.object({ write: By, review: By, final: By }).nullable().default(null),
  /** Its pages as they were planned, all of which are written. On one from before there were outlines, those that are not `core` were left out. */
  pages: z.array(z.object({ title: z.string(), core: z.boolean().optional() })).default([]),
  /** Of the pages that were left out, the ones that they want now, with what each covers. All of them when this is not there. `order`: where they go among the others. */
  only: z.array(Agreed).optional(), order: z.array(z.string()).optional(),
  /** The job that wrote the lesson, when this one adds pages to it. Both are one lesson, also in what it may cost. */
  of: z.string().nullable().default(null), /** Stopped by them. */ halted: z.boolean().default(false) })
type Job = z.infer<typeof Job>
const STEPS = ['Writing', 'Reviewing', 'Writing the final version', 'Finishing']
/** How a lesson was planned until 30 Dec 2026, in calls of its own. Kept by the jobs from then. */
type Planned = { title: string; items: { name: string; teach: string }[] }
class Gone extends Error {}
export type Maker = { settings: () => Settings; spend: Spend; /** What writes them now. On purpose not shown in Settings. */ pays: () => LessonsPay; models: (route: Settings['route'], job: string, signal: AbortSignal) => LessonModels; ready: (route: Settings['route']) => boolean; run: Runner }
/** The credits of the month pay for a lesson as long as they can, and the Claude plan does the rest. A copy that is kept off the key has only the plan. */
export const maker = (spend = new Spend(), api?: () => Anthropic, plan: (signal: AbortSignal) => LessonModels = (signal) => new LoginModels(signal)): Maker => {
  const credits = new Credits(spend), off = () => process.env.MENO_LESSONS === 'login'
  return { settings: () => readSettings(), spend, pays: () => (off() ? { by: 'plan', credits: null } : credits.pays()), models: (_route, job, signal) => (off() ? plan(signal) : new CreditsFirst(credits, job, plan(signal), signal, api)), ready: (route) => route === 'login' || !!readKey(), run: runner() }
}

export const topicKey = (t: string): string => t.toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim()
const title = (t: string): string => { const s = t.trim().replace(/\s+/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1) }

/** Minutes until it is tried again by itself, after the first time in a row, the second and so on. Only when nobody said how long. */
const WAITS = { limit: [15, 30], offline: [1, 2, 5, 15, 30], busy: [5, 15, 30] }
/** How often in a row a lesson finds Claude too busy, with nothing done in between, before it is given up. */
const BUSY = 12
/** Claude itself is in trouble, which says nothing about the lesson. */
const busy = (e: unknown): boolean => e instanceof ModelError && e.why === 'failed' && ['overloaded', 'server_error'].includes(e.message)
const TRIES = 2, STOPPED = 'Stopped before it was finished.', LOGIN = 'Paused. Claude did not accept the key or the sign-in.'
/** "Add a diagram of how a split works": only a picture is asked for, and what it is of. Without that, it is of what needs one most. */
const DRAWING = /^(?:an? |the |one |some )?(?:small |simple |little )?(?:diagram|drawing|picture|sketch|flow ?chart)s?(?: (?:of|for|on|about|showing|that shows|to show|with|from) (.+))?$/i
const MORE = /\b(?:and|with|plus) (?:also )?(?:an? |the |some |more )?(?:\w+ )?(?:section|part|paragraph|table|plot|formula|code|example|explanation|text|words?|questions?)s?\b/i
export function drawingOf(wants: string): { of: string } | null { const m = DRAWING.exec(wants.trim()); return m && !MORE.test(wants) ? { of: m[1] ?? '' } : null }

/** The most that is kept of one page, and of all pages of a job from before 30 Dec 2026, in letters. */
const LONG = 30_000, MOST = 120_000
/** Sections that are added go after the last one that comes before them in the whole lesson. Without one they go to the end, before the closing one on what people ask. */
function placed<T extends { title: string }>(there: T[], fresh: T[], order: string[]): T[] {
  const out = [...there], at = (t: string) => order.findIndex((x) => topicKey(x) === topicKey(t))
  for (const p of fresh) {
    const from = at(p.title), prev = Math.max(-1, ...order.slice(0, Math.max(0, from)).map((t) => out.findIndex((x) => topicKey(x.title) === topicKey(t)))), last = out.at(-1)
    out.splice(prev >= 0 ? prev + 1 : last && /\bask(s|ed)?\b|\bquestions?\b/i.test(last.title) ? out.length - 1 : out.length, 0, p)
  }
  return out
}
export class Lessons {
  private readonly jobs = new Map<string, Job>()
  /** Topics and pages that are being dealt with this moment, so that asking twice at once is asking once. */
  private readonly starting = new Map<string, Promise<unknown>>()
  private readonly stop = new AbortController()
  private busy: Promise<void> | null = null
  /** What the lessons that are being written go by. */
  private readonly briefs = new Map<string, NonNullable<Job['brief']>>()
  /** The one that is being written, so that it can be stopped by itself. */
  private now_: { id: string; stop: AbortController } | null = null
  private readonly again: NodeJS.Timeout
  /** Nothing is tried again by itself before then: the limit ends, or it has been offline for a while. */
  private rest: { until: number; n: number; why: string } = { until: 0, n: 0, why: '' }
  /** By lesson, since it last was finished, given up or asked for. */
  private readonly busies = new Map<string, number>()
  /** Who makes a lesson, after what they picked. */
  cast: (own: Cast) => Cast = (own) => own
  /** Does something once they have signed in again, or once there is a connection. */
  whenBack: (e: ModelError, again: () => void) => void = () => {}
  /** The outline that the lesson on this page was planned in with others, and its place there. */
  setOf: (page: string) => { title: string; kind: string; parts: string[]; at: number; notation?: string[]; rows: { name: string; line: string; owns?: string; covers: string; page: string | null }[] } | null = () => null
  /** Only for the record of a lesson, so one that is written is never lost over it. */
  private cost(job: string): number { try { return this.maker.spend.spent(job).lesson } catch { return 0 } }
  constructor(private readonly store: Store, private readonly files: Files, private readonly maker: Maker, private readonly now: () => number = Date.now, private readonly ready: (page: string) => Promise<void> = async () => {}, private readonly pictures: () => 'off' | 'on' | null = () => null, private readonly who: (topic: string) => Promise<{ who: string; past: string }> = async () => ({ who: '', past: '' }),
    /** Says in the chat where it was asked for what became of a lesson, when that is not what was said there. `asked`: what they typed. */
    private readonly tell: (page: string, asked: string, text: string) => Promise<void> = async () => {}) {
    for (const r of store.db.all<{ data: string }>('select data from job order by id')) { const j = Job.safeParse(JSON.parse(r.data)).data; if (j) this.jobs.set(j.id, j) }
    // A limit ends, or the network comes back. Asking costs nothing when it has not.
    let n = 0
    this.again = setInterval(() => { if (this.rest.until ? this.now() >= this.rest.until : ++n % 15 === 0) this.on() }, 60_000)
    this.again.unref()
  }
  private anew(id: string): void { this.busies.delete(id) }
  private on(): void { this.rest.until = 0; this.wake(); this.go() }
  /** At launch, and after a wait: whatever is not finished is tried again. */
  resume(): void { this.wake(true); this.go() }
  /** They picked another model. One that is being written stays with those it began with. One that waits, such as for a limit, goes on right away with the new ones. */
  async turned(): Promise<void> { for (const j of [...this.jobs.values()]) if (j.state === 'waiting') await this.save({ ...j, by: null }); if (this.rest.until || [...this.jobs.values()].some((j) => j.state === 'waiting')) this.on() }
  /** Asked for again by the learner: this one gets a new try, whatever stopped it. */
  private async retry(j: Job): Promise<void> { this.anew(j.id); if (j.state === 'waiting' || j.state === 'parked') await this.save({ ...j, state: 'queued', tries: 0 }); this.go() }
  /** Only what can pass by itself is tried again by itself. What failed twice waits to be asked for again, because a try can cost money. */
  private wake(launch = false): void { for (const j of this.jobs.values()) if (j.state === 'running' || j.state === 'waiting' || (launch && j.state === 'parked' && j.tries < TRIES)) { if (!(j.state === 'running' && this.busy)) this.jobs.set(j.id, { ...j, state: 'queued' }) } }
  /** They have signed in, so what stopped for that goes on. That counts as a try, so that a sign-in which works everywhere but here ends it. */
  private async signedIn(): Promise<void> {
    for (const j of [...this.jobs.values()]) if (j.state === 'parked' && j.why === LOGIN && j.tries < TRIES) await this.save({ ...j, tries: j.tries + 1, state: 'queued', why: '' })
    this.go()
  }
  /** What came out of earlier chats is not used from here on. */
  async withoutPast(): Promise<void> {
    const cut = (b: NonNullable<Job['brief']>) => { if (b.past) { b.who = (b.who ?? '').replace(b.past, '').replace(/\n{3,}/g, '\n\n').trim(); delete b.past } }
    for (const b of this.briefs.values()) cut(b)
    for (const j of [...this.jobs.values()]) if (j.brief?.past) { const brief = { ...j.brief }; cut(brief); await this.save({ ...this.jobs.get(j.id)!, brief }) }
  }
  async close(): Promise<void> { clearInterval(this.again); this.stop.abort(); await this.busy }
  /** When nothing is being made. For tests. */
  async idle(): Promise<void> { while (this.busy) await this.busy }

  private pageOf(topic: string, not = ''): string | null {
    const all = (n: TreeNode[]): string[] => n.flatMap((x) => [x.id, ...all(x.children)])
    return all(this.store.tree()).find((id) => { const l = this.files.lesson(id); return id !== not && l.made && topicKey(l.topic) === topicKey(topic) }) ?? null
  }
  /** The page this lesson is on, or will be. Asked for again, it is the same page. */
  start(topic: string, entry: string | null = null, wish: Wish | null = null, asked = entry): Promise<string> { return this.single(topicKey(topic), () => this.begin(topic, entry, wish, asked)) }
  /** The page of a lesson on this, when there is one. */
  has(topic: string): string | null { return this.pageOf(topic) }
  private single<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const p = this.starting.get(key) ?? fn().finally(() => this.starting.delete(key))
    this.starting.set(key, p)
    return p as Promise<T>
  }
  /** The same, but never taken for what is being done there now: it comes after that. */
  private async after<T>(key: string, fn: () => Promise<T>): Promise<T> {
    for (let p; (p = this.starting.get(key)); ) await p.catch(() => {})
    return this.single(key, fn)
  }
  private async begin(topic: string, act: string | null, wish: Wish | null, entry: string | null): Promise<string> {
    const had = this.pageOf(topic)
    if (had) {
      let j = this.jobOn(had)
      if (this.files.lesson(had).status === 'unsourced') { await this.anyway(had, wish, entry); return had }
      if (j && entry && j.state !== 'done') { j = { ...j, asked: entry, told: '' }; await this.save(j) }
      // Nothing was asked for it yet, so it is made as they want it now.
      if (j && wish && !j.brief && j.state !== 'done' && j.state !== 'running') { j = { ...j, wish }; await this.save(j) }
      // It was planned as something else before, so it is planned again.
      else if (j && wish?.parts?.length && j.what === 'new' && j.state !== 'done' && j.state !== 'running' && JSON.stringify([wish.parts, wish.about, wish.plan]) !== JSON.stringify([j.wish?.parts, j.wish?.about, j.wish?.plan])) {
        await this.replanned(j.id, j.wish?.parts ?? [], wish.parts)
        j = { ...j, wish, brief: null, pages: [], done: 0 }
        await this.save(j)
      }
      if (j && j.state !== 'done') await this.retry(j)
      return had
    }
    const page = newId('p')
    await this.store.act(`Started the lesson ${title(topic)}`, page, [{ op: 'create', page, title: title(topic), text: '', parent: null, lesson: true }], act)
    await this.files.putLesson(page, (l) => ({ ...l, topic, made: true, status: 'queued' }))
    await this.add(page, topic, false, 'new', '', wish, entry)
    return page
  }
  /** Its outline is another one now. Of what was written, the sections stay whose words in the outline are the same, and all that was found and put right since is done again. */
  private async replanned(id: string, was: Section[], now: Section[]): Promise<void> {
    const key = (p: Section) => JSON.stringify([p.title, p.text, p.points ?? []]), same = new Set(was.map(key)), stay = new Set(now.filter((p) => same.has(key(p))).map((p) => topicKey(p.title)))
    const r = this.store.db.get<{ data: string }>("select data from job_step where job = ? and key = 'drafted'", id), left = r ? (JSON.parse(r.data) as [number, C.Part][]).filter(([, p]) => stay.has(topicKey(p.title))) : []
    await this.store.change((db) => {
      db.run("delete from job_step where job = ? and key in ('plan', 'drafted', 'written', 'review', 'final', 'final:begun')", id)
      if (left.length) db.run("insert into job_step(job, key, data) values (?, 'drafted', ?)", id, JSON.stringify(left))
    })
  }
  /** They want no more of it. What is written stays on its page, and it goes on only when they ask. False when nothing was on its way there. */
  halt(page: string): Promise<boolean> {
    return this.after(page, async () => {
      const j = this.jobOn(page)
      if (!j || j.state === 'done' || (j.state === 'parked' && j.tries >= TRIES)) return false
      // One that had just failed may have begun again by then, so it is looked at until it is not being written. What was told to stop is not queued again, so that ends.
      while (this.now_?.id === j.id) {
        const over = this.busy
        this.now_.stop.abort()
        await over
        // It was finished before it could be stopped.
        if (this.jobs.get(j.id)!.state === 'done') return j.what !== 'new'
      }
      await this.stopped(this.jobs.get(j.id)!)
      return true
    })
  }
  /** Something that was to be added to a lesson leaves it as it was. A new lesson waits, and says that it was stopped. */
  private stopped(j: Job): Promise<void> { return this.save({ ...j, ...(j.what === 'new' ? { state: 'parked' as const, tries: TRIES, why: STOPPED } : { state: 'done' as const, halted: true }) }) }
  /** It is not wanted any more. A page with something on it stays, and an empty one goes to the trash. */
  async drop(page: string): Promise<void> {
    if (!this.store.has(page) || !(await this.halt(page).then(() => true)) || teaches(this.files.lesson(page))) return
    if (!this.files.lesson(page).markdown) await this.store.quietly(() => [{ op: 'trash', page }])
  }
  /** The title of the section that is being written, by the page of its lesson. */
  private readonly nowOn = new Map<string, Set<string>>()
  private onNow(page: string, title: string): void {
    this.nowOn.set(page, new Set([title]))
    this.store.tabs.all({ type: 'making', pages: this.all() })
  }
  /** Its first writing is done, so that pages are only added to it. */
  over(page: string): boolean { const j = this.jobOn(page); return teaches(this.files.lesson(page)) && (!j || j.what !== 'new' || j.state === 'done') }
  /** What its pages are called, in their order. */
  private titles(page: string): string[] { return partOf(this.store.read(page).text).titles.filter((t) => `## ${t}` !== NOTES) }
  /** Nothing is on its page yet, and its turn has not come or they stopped it before it did. */
  unbegun(page: string): boolean { const l = this.files.lesson(page), j = l.made && !l.markdown ? this.jobOn(page) : undefined; return j?.state === 'queued' || (j?.state === 'parked' && j.why === STOPPED) }
  /** How far the lesson on this page is, for its outline. `wants`: the pages it is being written for, or null when that is all of them. */
  where(page: string): { state: 'plan' | 'waiting' | 'writing' | 'ready' | 'stopped'; why: string; written: string[]; now: string[]; wants: string[] | null } {
    const l = this.store.has(page) ? this.files.lesson(page) : null
    if (!l?.made) return { state: 'plan', why: '', written: [], now: [], wants: [] }
    const j = this.jobOn(page), there = this.titles(page)
    const wants = !j ? [] : j.what === 'new' ? (j.wish?.parts?.length ? j.wish.parts.map((p) => p.title) : j.pages.length ? j.pages.map((p) => p.title) : null) : j.of ? j.only?.map((p) => p.title) ?? null : []
    const is = (state: 'waiting' | 'writing' | 'ready' | 'stopped', why = '') => ({ state, why, wants, written: there, now: state === 'writing' ? [...this.nowOn.get(page) ?? []] : [] })
    if (teaches(l) && (!j || (j.state === 'done' && !(j.halted && j.of)) || (j.what !== 'new' && !j.of))) return is('ready')
    if (j?.state === 'queued') return is('waiting')
    if (j?.state === 'running') return is('writing')
    // Its page is there, whatever became of the rest.
    if (j?.state === 'done' && !j.halted && there.length) return is('ready')
    return is('stopped', j?.why ?? '')
  }
  /** What stands still goes on from where it was. */
  goOn(page: string, entry: string | null = null): Promise<boolean> {
    return this.after(page, async () => {
      const j = this.jobOn(page)
      if (this.files.lesson(page).status === 'unsourced') return this.unvouched(page)
      if (!j) return false
      const now = entry && { asked: entry, told: '' }
      if (j.state === 'done') return j.halted && j.of ? this.further(page, entry, j.only, j.order) : false
      if (j.state === 'queued' || j.state === 'running') return false
      this.anew(j.id)
      // They set it going again themselves, so it goes by what is picked now.
      await this.save({ ...j, state: 'queued', tries: 0, why: '', by: null, ...now })
      this.go()
      return true
    })
  }
  /** What was planned for the lesson on this page, page by page, and which of it is not there. For the outline of a lesson that never had one. */
  planOf(page: string): { title: string; line: string; there: boolean }[] {
    const there = this.titles(page), base = [...this.jobs.values()].findLast((j) => j.page === page && j.what === 'new')
    const kept = base && this.store.db.get<{ data: string }>("select data from job_step where job = ? and key = 'plan'", base.id), plan = kept ? (JSON.parse(kept.data) as { plan: Planned[] }).plan : []
    const names = [...plan.map((p) => p.title), ...(base?.pages ?? []).map((p) => p.title)].filter((t, i, all) => all.findIndex((x) => topicKey(x) === topicKey(t)) === i), is = (t: string) => there.some((x) => topicKey(x) === topicKey(t))
    const lines = (t: string) => plan.find((p) => topicKey(p.title) === topicKey(t))?.items.map((i) => i.name).filter((n) => topicKey(n) !== topicKey(t)).slice(0, 4).join(', ') ?? ''
    // In the order of the page, and what is missing after the one it was planned after.
    const out = there.map((t) => ({ title: t, line: lines(t), there: true }))
    names.forEach((t, i) => { if (is(t)) return; const prev = names.slice(0, i).reverse().map((x) => out.findIndex((y) => topicKey(y.title) === topicKey(x))).find((n) => n >= 0) ?? -1; out.splice(prev + 1, 0, { title: t, line: lines(t), there: false }) })
    return out
  }
  /** The job that planned the lesson on this page, and which of its pages are not there. Read off the page itself, so that it holds whatever was added or stopped since. */
  private left(page: string): { base: Job; titles: string[] } | null {
    const base = [...this.jobs.values()].findLast((j) => j.page === page && j.what === 'new' && j.pages.length > 0), l = this.files.lesson(page)
    if (!base || base.state !== 'done' || !teaches(l) || typeof l.markdown !== 'string') return null
    const there = new Set([...l.markdown.matchAll(/^## +(.+)$/gm)].map((m) => topicKey(m[1]!))), titles = base.pages.map((p) => p.title).filter((t) => !there.has(topicKey(t)))
    return titles.length ? { base, titles } : null
  }
  /** Writes pages that were left out, beside those that are there. `only`: the ones they want, and otherwise all. One that was stopped goes on, with what it had. */
  private async further(page: string, asked: string | null = null, only?: { title: string; text: string }[], order?: string[]): Promise<boolean> {
    const base = only ? [...this.jobs.values()].findLast((j) => j.page === page && j.what === 'new' && j.state === 'done') : this.left(page)?.base
    if (!only && !base) return false
    const at = new Date(this.now()).toISOString(), had = [...this.jobs.values()].findLast((j) => j.page === page && !!j.of && j.halted), want = only && { only, ...(order && { order }) }
    this.already.delete(page)
    if (had && only && JSON.stringify(had.only) !== JSON.stringify(only)) await this.replanned(had.id, had.only ?? [], only)
    if (had) await this.save({ ...had, ...want, at, state: 'queued', halted: false, from: null, tries: 0, done: 0, why: '', by: null, asked, told: '' })
    else {
      const id = newId('j'), next = Job.parse({ id, page, topic: base?.topic ?? this.files.lesson(page).topic, at, state: 'queued', anyway: this.files.lesson(page).status === 'unverified', what: 'all', wish: base?.wish ?? null, brief: base?.brief ?? null, of: base?.id ?? id, asked, ...want })
      await this.store.change((db) => { db.run('insert into job(id, data) values (?, ?)', next.id, JSON.stringify(next)); if (base) db.run("insert into job_step(job, key, data) select ?, key, data from job_step where job = ? and key = 'plan'", next.id, base.id) })
      await this.save(next)
    }
    this.go()
    return true
  }
  /** Pages that are added to a lesson which is there. Not a word of the others changes. */
  more(page: string, only: Section[], order: string[], asked: string | null = null): Promise<boolean> {
    return this.after(page, async () => { const j = this.jobOn(page); if (j && j.state !== 'done' && j.state !== 'parked') return false; if (j?.state === 'parked') await this.save({ ...j, state: 'done', halted: !!j.of }); return this.further(page, asked, only, order) })
  }
  /** Lessons that are being written or wait to be, and those that stand still. */
  going(): { page: string; stop: boolean; go: boolean }[] {
    return [...this.jobs.values()].filter((j) => this.store.has(j.page) && this.jobOn(j.page) === j && (j.state !== 'done' || (j.halted && !!j.of))).map((j) => ({ page: j.page, stop: j.state === 'queued' || j.state === 'running' || j.state === 'waiting', go: j.state === 'parked' || j.state === 'waiting' || j.state === 'done' }))
  }
  /** The newest first, so that none begins because the one before it was stopped. */
  async haltAll(): Promise<void> { for (const x of this.going().toReversed()) if (x.stop) await this.halt(x.page) }
  /** One that was given up when no page of a listed site was on it, which no longer stops any. It begins again. */
  anyway(page: string, wish: Wish | null = null, entry: string | null = null): Promise<boolean> { return this.after(page, () => this.unvouched(page, wish, entry)) }
  private async unvouched(page: string, wish: Wish | null = null, entry: string | null = null): Promise<boolean> {
    const l = this.files.lesson(page)
    if (l.status !== 'unsourced') return false
    await this.files.putLesson(page, (x) => ({ ...x, status: 'queued' }))
    const j = this.jobOn(page)
    if (!j) await this.add(page, l.topic, false, 'new', '', wish, entry)
    // What was planned then rested on other pages, so it is looked for anew.
    else { await this.store.change((db) => db.run('delete from job_step where job = ?', j.id)); await this.save({ ...j, state: 'queued', tries: 0, done: 0, why: '', by: null, ...(wish && { wish, brief: null }), ...(entry && { asked: entry, told: '' }) }); this.go() }
    return true
  }
  /** Pages where a patch found nothing to add. Said until something else is asked for. */
  private readonly already = new Set<string>()
  /** The lesson on this page gets what it lacks, or the one thing that is asked for. The rest of it stays word for word. */
  patch(page: string, wants = ''): Promise<'none' | 'busy' | 'started'> {
    return this.single(page, async () => {
      const l = this.files.lesson(page), j = this.jobOn(page)
      if (!l.made || !l.markdown) return 'none'
      if (j && j.state !== 'done' && (j.what === 'new' || j.state === 'queued' || j.state === 'running')) return 'busy'
      if (j && j.state !== 'done' && j.wants === wants) { await this.retry(j); return 'started' }
      if (j?.state === 'waiting') return 'busy'
      // One that gave up makes room. Started again later, it would put back an older page.
      if (j && j.state !== 'done') await this.save({ ...j, state: 'done' })
      this.already.delete(page)
      // What a lesson lacks that has pages left out, is those.
      if (!wants && (await this.further(page))) return 'started'
      // A lesson that rests on nothing stays marked so when one thing is added.
      await this.add(page, l.topic, l.status === 'unverified' && !!wants, wants ? 'add' : 'all', wants)
      return 'started'
    })
  }
  private async add(page: string, topic: string, anyway: boolean, what: Job['what'] = 'new', wants = '', wish = this.jobOn(page)?.wish ?? null, asked: string | null = null): Promise<void> {
    await this.save(Job.parse({ id: newId('j'), page, topic, at: new Date(this.now()).toISOString(), state: 'queued', anyway, what, wants, wish, asked }))
    this.go()
  }
  private jobOn(page: string): Job | undefined { return [...this.jobs.values()].filter((j) => j.page === page).sort((a, b) => a.at.localeCompare(b.at)).at(-1) }
  /** What the page says while its lesson is being made, or why it is not. */
  making(page: string): Making | null {
    const l = this.files.lesson(page)
    if (l.made && l.status === 'unsourced') return { step: 'This one was not written yet.', done: 0, of: 0, can: 'write' }
    const j = this.jobOn(page), none = this.already.has(page) ? 'There was nothing to add. The lesson already covers it.' : ''
    if (!j || j.state === 'done') {
      return none ? { step: none, done: 0, of: 0 } : null
    }
    const behind = j.state === 'queued' && !!this.busy
    const still = j.state === 'waiting' || j.state === 'parked'
    return { step: still ? j.why : behind ? 'Waiting for another lesson' : (STEPS[j.done] ?? 'Finishing'), done: j.done, of: still || behind ? 0 : STEPS.length, can: j.state === 'parked' ? 'go' : 'stop', ...(j.state !== 'parked' && { all: this.going().filter((x) => x.stop).length }) }
  }
  working(page: string): boolean { const j = this.jobOn(page); return !!j && j.state !== 'done' && j.state !== 'parked' }
  /** Pages with a lesson on its way, for the sidebar. */
  all(): { page: string; done: number; of: number }[] { return [...this.jobs.values()].filter((j) => (j.state === 'queued' || j.state === 'running') && this.store.has(j.page)).map((j) => ({ page: j.page, done: j.done, of: STEPS.length })) }

  private async save(j: Job, ready = false): Promise<void> {
    this.jobs.set(j.id, j)
    await this.store.change((db) => db.run('insert into job(id, data) values (?, ?) on conflict(id) do update set data = excluded.data', j.id, JSON.stringify(j)))
    this.store.tabs.all({ type: 'talk', page: j.page })
    this.store.tabs.all({ type: 'making', pages: this.all(), ...(ready && { ready: j.page }) })
  }
  /** Records the calls, while that is turned on. */
  traces: Traces | null = null
  /** What a job is about and how far it is. */
  jobAt(id: string): { topic: string; done: number; of: number } | null { const j = this.jobs.get(id); return j ? { topic: j.topic, done: j.state === 'done' ? STEPS.length : j.done, of: STEPS.length } : null }
  private go(): void {
    if (this.busy || this.stop.signal.aborted) return
    const j = [...this.jobs.values()].filter((x) => x.state === 'queued').sort((a, b) => a.at.localeCompare(b.at))[0]
    if (!j) return
    this.busy = workOn(this.traces, { page: j.page, job: j.id }, () => this.run(j)).catch((e: unknown) => { console.error('lesson job failed:', (e as Error).message) }).finally(() => { this.busy = null; this.go() })
  }

  /** How far a lesson is: its finished sections, its finished stages, and what the one that broke off had already changed. What code ran for it is no progress. */
  private far(job: string): number {
    const rows = this.store.db.all<{ key: string; data: string }>("select key, data from job_step where job = ? and key in ('plan', 'read', 'reread', 'drafted', 'written', 'review', 'changed', 'changed:begun', 'final', 'final:begun')", job)
    return rows.reduce((n, r) => n + (r.key === 'drafted' ? (JSON.parse(r.data) as unknown[]).length : r.key.endsWith(':begun') ? new Set((JSON.parse(r.data) as { name: string }[]).map((x) => x.name)).size : 1), 0)
  }
  private async run(j: Job): Promise<void> {
    // Thrown away. It waits, in case the page is put back.
    if (!this.store.has(j.page)) return this.save({ ...j, state: 'parked', why: '' })
    // It was put back after the same lesson had been asked for again.
    if (this.pageOf(j.topic, j.page)) return this.save({ ...j, state: 'done' })
    const stop = new AbortController(), signal = AbortSignal.any([this.stop.signal, stop.signal])
    this.now_ = { id: j.id, stop }
    const steps = () => this.far(j.id), had = steps()
    try {
      await this.save({ ...j, state: 'running', why: '', done: 0 })
      await this.make(j, signal)
      if (j.what === 'new' && teaches(this.files.lesson(j.page))) await this.ready(j.page)
      this.rest = { until: 0, n: 0, why: '' }
      this.anew(j.id)
      // Claude answers, so whatever waited for that goes on.
      this.wake()
      const was = this.jobs.get(j.id)!
      await this.save({ ...was, state: 'done' }, teaches(this.files.lesson(j.page)))
    } catch (e) {
      if (this.stop.signal.aborted) return
      if (stop.signal.aborted) return this.stopped(this.jobs.get(j.id)!)
      const now = this.jobs.get(j.id)!
      if (e instanceof Gone || !this.store.has(j.page)) return this.save({ ...now, state: 'parked', why: '' })
      if (steps() > had) this.busies.delete(j.id)
      const wait = this.waiting(e, j.id)
      if (wait) {
        const parked = (e instanceof CapError && e.cap === 'lesson') || (e instanceof ModelError && e.why === 'login')
        const state = parked ? 'parked' as const : 'waiting' as const, says = `${wait}${parked || e instanceof NoPython ? '' : ' It goes on by itself after that.'}`
        await this.save({ ...now, state, why: wait })
        // It would be the same for those behind it, so they wait as well and do not ask. Not when it is this one again and again that finds Claude busy: that may be this one.
        const others = !(e instanceof ModelError) || (busy(e) && this.busies.get(j.id)! > 2) ? [] : [...this.jobs.values()].filter((x) => x.state === 'queued').sort((a, b) => a.at.localeCompare(b.at))
        // One that they stopped meanwhile stays stopped.
        for (const { id } of others) { const x = this.jobs.get(id)!; if (x.state === 'queued') await this.save({ ...x, state, why: wait }) }
        if (e instanceof ModelError) {
          if (e.why === 'login') this.whenBack(e, () => void this.signedIn())
          else {
            const why = e.why === 'failed' ? 'busy' : e.why as 'limit' | 'offline', n = this.rest.why === why ? this.rest.n : 0, of = WAITS[why]
            this.rest = { until: e.until ?? this.now() + of[Math.min(n, of.length - 1)]! * 60_000, n: n + 1, why }
            if (why === 'offline') this.whenBack(new ModelError('offline', undefined, this.rest.until), () => { if (this.rest.why === 'offline') this.on() })
          }
        }
        for (const x of [j, ...others]) if (this.jobs.get(x.id)!.why === wait) await this.said(x.id, says)
        return
      }
      console.error('lesson:', (e as Error).message)
      // Only failures with nothing done in between count. It cannot go on for ever: every answer is kept, and a lesson has only so many.
      const tries = (e instanceof ModelError && e.never) || busy(e) ? TRIES : steps() > had ? 1 : now.tries + 1
      if (tries >= TRIES) this.anew(j.id)
      const why = busy(e) ? 'Stopped. Claude could not answer for hours.' : 'Meno could not finish this lesson.'
      // What was answered is kept, so a second try only asks for what is missing.
      await this.save({ ...now, tries, state: tries < TRIES ? 'queued' : 'parked', why: tries < TRIES ? '' : why })
      if (tries >= TRIES) await this.said(j.id, `It stopped before it was finished, because ${busy(e) ? 'Claude could not answer for hours' : 'something went wrong on my side'}. What is written stays on its page. Tell me to carry on with it, and I try again.`)
    } finally { this.now_ = null }
  }
  /** In the chat where it was asked for, and the same thing only once. */
  private async said(id: string, text: string): Promise<void> {
    const j = this.jobs.get(id)!
    if (!j.asked || j.told === text) return
    // What holds up all of them is said with the first.
    const once = text.startsWith('Paused') && [...this.jobs.values()].some((x) => x !== j && x.state !== 'done' && x.asked === j.asked && x.told === text)
    await this.save({ ...j, told: text })
    if (once) return
    await this.tell(j.page, j.asked, text).catch((e: unknown) => { console.error('lesson, telling:', (e as Error).message) })
  }
  private waiting(e: unknown, id: string): string | null {
    if (e instanceof NoPython) return 'Paused. Python for lessons is not set up on this Mac.'
    if (e instanceof CapError) return e.cap === 'month' ? 'Paused. There are no credits for lessons now.' : `Stopped here. One lesson may cost $${e.limit} at most.`
    if (!(e instanceof ModelError)) return null
    if (e.why === 'limit') return 'Paused. Claude is at its limit for now.'
    if (e.why === 'offline') return 'Paused. There is no connection.'
    if (e.why === 'login') return LOGIN
    if (busy(e)) { const n = (this.busies.get(id) ?? 0) + 1; this.busies.set(id, n); if (n <= BUSY) return 'Paused. Claude cannot answer just now.' }
    return null
  }

  private async make(j: Job, stop: AbortSignal): Promise<void> {
    const { store } = this
    const kept: Kept = {
      get: (k) => { const r = store.db.get<{ data: string }>('select data from job_step where job = ? and key = ?', j.id, k); return r && JSON.parse(r.data) },
      put: async (k, v) => { await store.change((db) => db.run('insert into job_step(job, key, data) values (?, ?, ?) on conflict(job, key) do update set data = excluded.data', j.id, k, JSON.stringify(v))) },
    }
    const run: Runner = async (parts, signal = stop) => {
      const k = hashOf(JSON.stringify(['run', parts])), had = kept.get(k)
      if (had) return had as Awaited<ReturnType<Runner>>
      const ran = await this.maker.run(parts, signal)
      await kept.put(k, ran)
      return ran
    }
    try { await this.steps(j, this.maker.models(this.maker.settings().route, j.of ?? j.id, stop), run, stop, kept) } finally { this.briefs.delete(j.id); this.nowOn.delete(j.page) }
  }
  /** A lesson that is there to be read. One that failed is not. That it was read or understood is another thing, and only the record says that. */
  private covers(page: string): boolean { const l = this.store.has(page) ? this.files.lesson(page) : null; return !!l && teaches(l) && l.status !== 'failed' }
  /** What the other lessons of its set cover, so that this one goes on from them. One from before they said so themselves is known by its outline, its ideas and the names it explained. */
  private together(page: string): Together | null {
    const set = this.setOf(page)
    if (!set) return null
    const { store, files } = this, ideas = new Map(files.ideas.map((i) => [i.id, i.statement]))
    const short = (r: { covers: string; page: string | null }): string => {
      const l = r.page && r.page !== page && store.has(r.page) ? files.lesson(r.page) : null
      if (!l || !this.covers(r.page!)) return ''
      const names = [...new Set([...(typeof l.markdown === 'string' ? l.markdown.replace(/^(`{3,}|~{3,})[\s\S]*?^\1$/gm, '') : '').matchAll(/\*\*([^*\n]{2,60})\*\*/g)].map((m) => m[1]!).filter((t) => !/[:.]$/.test(t)))].slice(0, 50)
      return l.summary || [r.covers, l.ideas.length ? `It teaches: ${l.ideas.flatMap((i) => ideas.get(i) ?? []).join('; ')}` : '', names.length ? `Names it explains: ${names.join(', ')}` : ''].filter(Boolean).join('\n') || 'It is written.'
    }
    return { title: set.title, kind: set.kind, parts: set.parts, at: set.at, ...(set.notation?.length && { notation: set.notation }), rows: set.rows.map((r) => ({ name: r.name, line: r.line, ...(r.owns && { owns: r.owns }), page: r.page, short: short(r) })) }
  }
  /** The page of theirs that a link in a lesson goes to. A model sometimes writes an id that is none; then it is the one lesson with that name, in its set before all others. */
  private linkTo(page: string, id: string, words: string): string | null {
    const { store } = this
    if (store.has(id)) return id
    const named = (all: { name: string; page: string | null }[]) => [...new Set(all.flatMap((x) => (x.page && x.page !== page && store.has(x.page) && topicKey(x.name) === topicKey(words) ? [x.page] : [])))]
    const near = named(this.setOf(page)?.rows ?? []), all = near.length ? near : named(store.all().filter((p) => p.kind === 'lesson').map((p) => ({ name: p.title, page: p.id })))
    return all.length === 1 ? all[0]! : null
  }
  private async steps(j: Job, models: LessonModels, run: Runner, stop: AbortSignal, kept: Kept): Promise<void> {
    const set = this.maker.settings(), { route, sites } = set, writer = j.by ?? this.cast(castFor(set))
    if (!j.by) await this.save({ ...this.jobs.get(j.id)!, by: writer })
    if (!fairlyChecked()) throw new Error('A lesson cannot be reviewed by the model that wrote it.')
    const { store, files } = this, { page } = j, fresh = j.what === 'new', before = files.lesson(page)
    const from = j.from ?? (typeof before.markdown === 'string' ? before.markdown : '')
    if (!fresh && j.from === null) await this.save({ ...this.jobs.get(j.id)!, from })
    const still = () => { if (!store.has(page)) throw new Gone(); if (stop.aborted) throw new ModelError('cancelled') }
    const step = async (done: number) => { still(); this.nowOn.delete(page); await this.save({ ...this.jobs.get(j.id)!, done }) }

    // One that is changed while it is written, when they turn off what it was given from earlier chats.
    let b = j.brief && { ...j.brief }
    if (!b) {
      const record = deriveRecord(files.events)
      const shown = files.ideas.filter((i) => record.get(i.id)?.status === 'shown').map((i) => i.statement)
      const { about = '', field = '', hard = '', chat = '', plan = '', parts = [], known = [] } = j.wish ?? {}, { who, past } = await this.who(j.topic), others = known.filter((x) => this.covers(x.page))
      b = { topic: field && !topicKey(j.topic).includes(topicKey(field)) ? `${j.topic}, in ${field}` : j.topic, ...(about && { about }), ...(plan && { plan }), ...(parts.length && { parts }), ...(others.length && { beside: others.map(({ name, page }) => ({ name, page })) }), shown, ...(others.length && { covered: others.map((x) => `${x.name}: ${x.teaches}`) }), unknown: files.ideas.filter((i) => !shown.includes(i.statement)).map((i) => i.label).slice(0, 20), notes: '', ...(this.pictures() === 'off' && { pictures: false }),
        ...(past && { past }), ...((who || past || hard || chat) && { who: [who, past, hard && Told('how hard it is to be', { hard: quoted('hard', hard) }), chat && Told('what was said when they asked', { text: quoted('chat', chat) })].filter(Boolean).join('\n\n') }) }
      await this.save({ ...this.jobs.get(j.id)!, brief: { ...b } })
    }
    this.briefs.set(j.id, b)
    const at = new Date(this.now()).toISOString()
    // A diagram shows what the page says already, so nothing new is looked up for it.
    const drawing = j.what === 'add' ? drawingOf(j.wants) : null
    // Something added to an older lesson that was never checked and says so at its top.
    const alone = !fresh && j.anyway
    const { agreed, sources } = await this.begunBefore(j, models, b.parts ?? null, kept, drawing !== null)
    const madeBy = { writer: writer.write.model, checker: writer.review.model, final: writer.final.model, route, weighed: true }
    if (fresh) await files.putLesson(page, (l) => ({ ...l, status: 'making', madeBy }))

    const page_ = C.parts(fresh ? '' : from), own = files.ideas, there = page_.parts
    // Read while the rest is on its way. After a restart the page may be further than this already.
    let shown = fresh && typeof before.markdown === 'string' ? C.parts(before.markdown).parts.length : 0
    const work: Work = {
      models, writer, brief: b, set: this.together(page), run, kept, sites, sources, there, taken: [...before.sources, ...sources].map((s) => s.id), ideas: own.map(({ id, statement }) => ({ id, statement })),
      agreed: fresh ? agreed : j.of ? this.wanted(j, agreed ?? [], there) : null,
      right: (id, words) => this.linkTo(page, id, words),
      wrote: async (all, of) => { still(); if (!fresh || all.length <= shown) return; shown = all.length; await this.publish(page, await C.draft(run, of, all)) },
      on: (t) => this.onNow(page, t), step, ...(j.what === 'all' && !j.of && { open: before.gaps }),
    }
    if (fresh && work.agreed) await this.save({ ...this.jobs.get(j.id)!, pages: work.agreed.map(({ title }) => ({ title })) })
    const adds = fresh || !!j.of
    if (adds && work.agreed && !work.agreed.length) { this.already.add(page); return }
    const got: Done & { touched?: Set<string>; any?: boolean } = adds ? await compose(work) : await change(work, j.what === 'add' ? j.wants : '', drawing && drawing.of)
    still()
    // One that is looked at as a whole was given everything that was open, so what it does not list again is over, unless the page itself still says it.
    const again = j.what === 'all' && !j.of
    const stands = (md: string, x: string): boolean => { const said = /^.*?: “([\s\S]*)” /.exec(x)?.[1], t = /^(.*?): /.exec(x)?.[1] ?? ''; return said ? md.split('\n\n').some((p) => C.holds(C.flat(p), C.flat(said)) && /\*\((?:this may be wrong|could not be confirmed|not checked against a source)\)\*/.test(p)) : /\*This (?:code did not run|part could not be drawn)/.test(md.split(/^## /m).find((p) => p.startsWith(`${t}\n`)) ?? '') }
    if (!adds && !got.any) { this.already.add(page); if (again && before.gaps.length) await files.putLesson(page, (l) => ({ ...l, gaps: l.gaps.filter((x) => stands(from, x)) })); return }
    if (fresh && !work.agreed) await this.save({ ...this.jobs.get(j.id)!, pages: got.parts.map((p) => ({ title: p.part.title })) })

    // Sections that nobody changed stay word for word, with every mark they have.
    const laid = got.parts.map(({ part, looked }) => ({ title: part.title, looked, text: got.touched && !got.touched.has(part.title) && part.raw !== undefined ? part.raw : C.laidOut(part, looked, page_.was), is: !got.touched || got.touched.has(part.title) }))
    const all: { title: string; looked: C.Looked | null; text: string; is: boolean }[] = j.of ? placed<{ title: string; looked: C.Looked | null; text: string; is: boolean }>([...there.map((p) => ({ title: p.title, looked: null, text: p.raw ?? '', is: false }))], laid, j.order ?? (b.parts ?? []).map((p) => p.title)) : laid.map((x) => ({ ...x, looked: x.is ? x.looked : null }))
    const lacks = fresh || (j.what === 'all' && !j.of) ? [] : page_.lacks.filter((x) => !all.some((p) => topicKey(p.title) === topicKey(x)) && topicKey(x) !== topicKey(j.wants)), markdown = `${alone ? `${C.UNHELD}\n\n` : ''}${C.whole(all, lacks)}`
    await this.publish(page, markdown)
    const ids = await this.ideas(got.ideas, page, at), changed = new Set(all.filter((x) => x.is).map((x) => x.title))
    // What was open stays open where nobody touched the page, and as long as it is still said.
    const fresh_ = all.flatMap((x) => x.looked?.issues.map((i) => C.said(x.title, i)) ?? []), about = (x: string) => /^.*?: “([\s\S]*)” /.exec(x)?.[1]
    const open = [...before.gaps.filter((x) => { if (again) return stands(markdown, x) && !(about(x) && fresh_.some((y) => about(y) === about(x))); const [, t = '', rest = ''] = /^(.*?): ([\s\S]*)$/.exec(x) ?? [], name = /^Not in this lesson yet: (.*?)\. /.exec(x)?.[1], said = /^“([\s\S]*)” /.exec(rest)?.[1]; return !fresh && (name ? lacks.some((l) => topicKey(l) === topicKey(name)) : !changed.has(t) || (said ? C.holds(markdown, said) : j.what === 'add')) }), ...fresh_]
    const rests = [...(fresh ? [] : before.sources.filter((s) => !got.sources.some((x) => x.id === s.id))), ...got.sources.map(({ id, url, title: t }) => ({ id, url, title: t, kind: 'primary', fetched: at }))]
    await files.putLesson(page, (l) => ({
      ...l, version: l.version + 1, madeBy, sources: rests, status: drawing ? l.status : alone ? 'unverified' : 'review', ideas: [...new Set([...(fresh ? [] : l.ideas), ...ids])],
      // One from before there were summaries is known by all of its page, and not only by what was added.
      summary: j.of ? l.summary && `${l.summary}\n${got.summary}` : got.summary || l.summary,
      // What an older version of the page rested on stays, as long as it is still said there and was not looked at again.
      proofs: [...(fresh ? [] : l.proofs.filter((x) => (C.holds(markdown, x.text) && !got.proofs.some((y) => y.text === x.text)) || !!Object.values(l.exercises).find((e) => e.prompt === x.in))), ...got.proofs],
      gaps: [...new Set(open)], cost: this.cost(j.of ?? j.id),
    }))
  }
  /** What each section is to cover, and what a job from before 30 Dec 2026 had already planned, read and written, which it goes on from. */
  private async begunBefore(j: Job, models: LessonModels, parts: Section[] | null, kept: Kept, drawing: boolean): Promise<{ agreed: Section[] | null; sources: Source[] }> {
    const old = kept.get('plan') as { plan: Planned[]; sources: (Source & { kind: string })[] } | undefined
    const agreed = parts ?? old?.plan.map((p) => ({ title: p.title, text: p.items.map((i) => i.teach).join(' ') })) ?? null
    if (j.what === 'new' && agreed && (old || parts) && !kept.get('drafted')) {
      const had = agreed.flatMap((p, n): [number, C.Part][] => { const x = (kept.get(parts ? `page:${hashOf(JSON.stringify([p.title, p.text]))}` : `page:${n}`)) as C.Part | undefined; return x ? [[n, { title: p.title, body: x.body }]] : [] })
      if (had.length) await kept.put('drafted', had)
    }
    if (!old) return { agreed, sources: j.what === 'new' || drawing ? [] : await this.reread(j, models, kept) }
    let room = MOST
    return { agreed, sources: old.sources.filter((s) => s.kind === 'primary').flatMap((s) => { const text = s.text.slice(0, Math.min(LONG, room)); room -= text.length; return text ? [{ id: s.id, url: s.url, title: s.title, text }] : [] }) }
  }
  /** The pages that a lesson rests on, as they are now, when something in it is changed. One that leads to another site by now is not that page any more. */
  private async reread(j: Job, models: LessonModels, kept: Kept): Promise<Source[]> {
    const had = kept.get('reread') as Source[] | undefined
    if (had) return had
    const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return '' } }
    const got = (await Promise.all(this.files.lesson(j.page).sources.filter((s) => s.kind === 'primary').slice(0, 4).map(async (s): Promise<Source[]> => { const p = await models.page(s.url); return p && host(p.url) === host(s.url) ? [{ id: s.id, url: s.url, title: s.title || p.title, text: p.text.slice(0, LONG) }] : [] }))).flat()
    await kept.put('reread', got)
    return got
  }
  /** The sections that are to be added to a lesson: the ones they named, or all that were planned and are not there. */
  private wanted(j: Job, agreed: Section[], there: C.Part[]): Section[] {
    const is = (t: string) => there.some((p) => topicKey(p.title) === topicKey(t)), base = this.jobs.get(j.of!)?.pages ?? []
    const all = j.only ?? [...agreed, ...base.filter((p) => !agreed.some((a) => topicKey(a.title) === topicKey(p.title))).map((p) => ({ title: p.title, text: '' }))]
    return all.filter((p) => !is(p.title))
  }
  private async publish(page: string, markdown: string): Promise<void> {
    const l = this.files.lesson(page), had = typeof l.markdown === 'string' ? l.markdown : null
    // After a restart the page is already this far.
    if (had === markdown) return
    const version = (typeof l.region === 'number' ? l.region : 0) + 1
    await this.store.submit(page, { kind: 'publish_lesson', version, markdown,
      // Stopped between the two writes, the page is already ahead of what is known of it. Its own new text is not the learner's.
      previous: had && `${had}\n\n${markdown}` })
    await this.files.putLesson(page, (x) => ({ ...x, markdown, region: version }))
  }
  /** The ideas of this lesson. One that is already known here under other words stays the same idea. */
  private async ideas(taught: Taught[], page: string, at: string): Promise<string[]> {
    const old = new Map(this.files.ideas.flatMap((i) => [[i.id, i.id], [topicKey(i.statement), i.id]])), out: string[] = [], fresh: Idea[] = []
    for (const i of taught) {
      const had = old.get(i.same) ?? old.get(topicKey(i.statement)), id = had ?? newId('k')
      if (!had) { fresh.push({ id, label: i.label, statement: i.statement, home: page, prereqs: [], createdBy: 'lesson', createdAt: at }); old.set(topicKey(i.statement), id) }
      out.push(id)
    }
    await this.files.addIdeas(...fresh)
    return [...new Set(out)]
  }

  // ---------------------------------------------------------------- what a person may say about it

  proofs(page: string): Sources {
    const l = this.files.lesson(page)
    if (!l.made) throw new MenoError('NOT_FOUND', 'There are no sources for this page.')
    const by = new Map(l.sources.map((s) => [s.id, s.url]))
    // What a question asks for is only shown once the question is behind them.
    const done = new Set(standing(this.files.events).flatMap((e) => (e.type === 'step' && ['confirm', 'tell', 'ladder_tell'].includes(e.move) ? [e.exercise, ...e.skipped] : [])))
    const ahead = new Set(Object.values(l.exercises).filter((x) => !done.has(x.id)).map((x) => x.prompt))
    const rests = l.sources.filter((s) => s.kind === 'primary')
    return { status: l.status, open: l.gaps, known: (l.madeBy as { weighed?: boolean } | undefined)?.weighed === true, sources: (rests.length || l.status !== 'unverified' ? rests : l.sources).map((s) => ({ url: s.url, title: s.title, primary: s.kind === 'primary' })), proofs: l.proofs.filter((p) => !ahead.has(p.in)).map((p) => ({ ...p, in: without(p.in), source: by.get(p.source) ?? '' })) }
  }
  /** From here on its questions count. */
  async approve(page: string): Promise<boolean> {
    if (this.files.lesson(page).status !== 'review') return false
    await this.files.putLesson(page, (l) => ({ ...l, status: 'ready', exercises: Object.fromEntries(Object.entries(l.exercises).map(([k, x]) => [k, { ...x, checked: x.passed && x.disputed === null }])) }))
    return true
  }
  async dispute(page: string, exerciseId: string, reason: string): Promise<boolean> {
    if (!this.files.lesson(page).exercises[exerciseId]) return false
    await this.files.putLesson(page, (l) => ({ ...l, exercises: { ...l.exercises, [exerciseId]: { ...l.exercises[exerciseId]!, checked: false, disputed: reason } } }))
    return true
  }
}
