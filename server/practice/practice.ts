/**
 * Practice: a page of topics, and one sheet of questions on the one that is clicked. The questions are made on that click,
 * all of them are marked at the end, and what was right or wrong goes on the record like any other test.
 * Review is the same sheet on what they had shown and that is worth asking again.
 */
import { z } from 'zod'
import type { BoxEvent } from '../../shared/api.ts'
import { answered, type Answer, type Mark, type OffWhy, type PracticeData, type Sheet } from '../../shared/practice.ts'
import { MenoError } from '../errors.ts'
import { newId } from '../ids.ts'
import type { Files, NewEvent } from '../learn/files.ts'
import { ModelError, type Gateway, type Role } from '../learn/gateway.ts'
import { GRADER, VERSION as GRADED, graderMsg } from '../learn/prompts.ts'
import { daysBetween, deriveRecord, handedLately, ideaLines, type Known } from '../learn/record.ts'
import { Exercise, Graded, type Idea } from '../learn/types.ts'
import { SURE, verdictOf } from '../learn/verdict.ts'
import { topicKey } from '../lessons/jobs.ts'
import type { Plans } from '../plan/plans.ts'
import { rechecks, stepAfter, type Topic } from '../plan/route.ts'
import type { Store } from '../store.ts'
import { CHECKER, MAKER, VERSION, againMsg, checkMsg, firstMsg, type Want } from './prompts.ts'
import { Checked, agrees, blind, fits, markOf, readQuestion, told, type Asked } from './questions.ts'
import { prompt } from '../prompts.ts'
import { PRACTICE } from '../settings.ts'

const Quiz = prompt('practice/quiz-in-words')

/** Questions on one sheet. */
export const COUNT = PRACTICE.questions
/** Never more calls of a model than this to make one sheet, whatever goes wrong. It takes three when nothing does. */
export const MOST_CALLS = PRACTICE.calls
/** Ideas of theirs that the writer is shown, so that a part they have already is not made twice. */
const SHOWN = PRACTICE.shown
/** On this step of the ladder and above, an idea has to be come up with, and not picked from a list. */
const OWN = PRACTICE.own

/** `removed`: what took it off the page. Undone, it is there again, and so it is when they name it again. */
/** What a topic consists of. `page`: the lesson on it, when there was one. `asked`: the ideas that were answered on a sheet of it. */
export type Practised = { key: string; name: string; page: string | null; parts: string[]; asked: string[]; at: string; removed?: string }
type Kept = Omit<Asked, 'part'> & { id: string; topic: string; idea: string; at: string; by: { maker: string; checker: string; prompt: string }; disputed?: true }
/** `calls` and `first`: how many calls making it took, and after how many milliseconds the first question was there. */
type Saved = { id: string; topic: string | null; title: string; page: string | null; state: Sheet['state']; questions: string[]; answers: Record<string, Answer | null>; marks: Record<string, Mark & { action?: string }>; note: string | null; at: string; checked: string | null; calls: number; first: number | null; /** The chat it was asked for in, last. */ chat?: string; /** Questions whose answer Meno gave in that chat before they were checked. */ given?: string[] }
/** One idea to ask about. */
type Part = { idea: Idea; topic: string }
const Head = z.object({ parts: z.array(z.unknown()) })
/** One part that is no good leaves the others as they are. */
const Piece = z.union([z.object({ idea: z.number().int() }), z.object({ label: z.string().trim().min(1).transform((t) => t.slice(0, 120)), statement: z.string().trim().min(1).transform((t) => t.slice(0, 500)) })])
type Asker = { entry: string; page: string; thread: string; emit: (e: BoxEvent) => void }

export class Practice {
  private readonly making = new Map<string, Promise<void>>()
  private readonly marking = new Set<string>()
  private readonly reading = new Map<string, Promise<void>>()
  private readonly stop = new AbortController()
  constructor(private readonly store: Store, private readonly files: Files, private readonly models: Gateway, private readonly plans: Plans, private readonly pictures: () => boolean, private readonly now: () => number, private readonly away: (e: ModelError) => string) {}
  async close(): Promise<void> { this.stop.abort(); await this.idle() }
  async idle(): Promise<void> { while (this.making.size || this.reading.size) await Promise.all([...this.making.values(), ...this.reading.values()]) }

  // ---------------------------------------------------------------- what is kept

  private rows<T>(sql: string, ...v: string[]): T[] { return this.store.db.all<{ data: string }>(sql, ...v).map((r) => JSON.parse(r.data) as T) }
  /** Every topic that questions were made on. */
  topics(): Practised[] { return this.every().filter((t) => !this.gone(t)) }
  private every(): Practised[] { return this.rows<Practised>('select data from practice_topic order by rowid') }
  private gone(t: Practised): boolean { return !!t.removed && !this.store.undone(t.removed) }
  /** Those, and the ones whose first sheet was not made to its end but is there to go on with. */
  private begun(): Pick<Practised, 'key' | 'name' | 'page'>[] {
    const all = this.every()
    return [...all.filter((t) => !this.gone(t)), ...this.rows<Saved>("select data from practice_sheet where topic is not null and state in ('making', 'open') order by n").flatMap((s) => (all.some((t) => t.key === s.topic) ? [] : [{ key: s.topic!, name: s.title, page: s.page }]))]
  }
  /** What a sheet is called, or null when it is gone. */
  titleOf(id: string): string | null { try { return this.sheet(id).title } catch { return null } }
  private sheet(id: string): Saved { const s = this.rows<Saved>('select data from practice_sheet where id = ?', id)[0]; if (!s) throw new MenoError('NOT_FOUND', 'That sheet is not here any more.'); return s }
  private question(id: string): Kept { return this.rows<Kept>('select data from practice_question where id = ?', id)[0]! }
  private async put(id: string, change: (s: Saved) => Saved): Promise<Saved> {
    const next = await this.store.change((db) => { const s = change(this.sheet(id)); db.run('update practice_sheet set data = ? where id = ?', JSON.stringify(s), id); return s })
    this.store.tabs.all({ type: 'practice', sheet: id })
    return next
  }
  /** From what is kept at that moment, so that two changes at once both count. */
  private keepTopic(key: string, change: (now: Practised | undefined) => Practised): Promise<void> { return this.store.change((db) => { const t = change(this.every().find((x) => x.key === key)); db.run('insert into practice_topic(key, data) values (?, ?) on conflict(key) do update set data = excluded.data', t.key, JSON.stringify(t)) }) }
  /** The one that is not finished, of this topic or, for null, of Review. One whose written answer is still to be read is not finished either. */
  private open(topic: string | null): Saved | null {
    const all = this.rows<Saved>(`select data from practice_sheet where topic ${topic === null ? 'is null' : '= ?'} order by n desc limit 20`, ...(topic === null ? [] : [topic]))
    return all.find((s) => s.state !== 'checked') ?? (topic === null ? null : all.find((s) => this.unread(s).length)) ?? null
  }
  /** Written answers that nobody has read yet. */
  private unread(s: Saved): string[] { return s.state === 'checked' ? s.questions.filter((q) => s.marks[q]?.points === null) : [] }

  /** What came out of earlier chats on a topic, for who writes the questions. */
  notes: (topic: string) => Promise<string> = async () => ''

  // ---------------------------------------------------------------- the page

  /** Everything there is to practise, or what the chosen goal is made of. No model is asked. */
  home(): PracticeData {
    const { goals, one } = this.plans.shown(), a = this.plans.around(one ? one.id : goals.some((g) => !g.away) ? null : '')
    const mine = one ? a.topics.filter((t) => t.row || one.plan[t.key] !== undefined) : a.topics
    const all = mine.filter((t) => a.plan[`off:${t.key}`] !== 1).map((t) => ({ key: t.key, title: t.title, area: t.area, of: topicKey(t.title) }))
    if (!one) for (const t of this.begun()) if (!a.topics.some((x) => this.is(t, x))) all.push({ key: `practice:${t.key}`, title: t.name, area: '', of: t.key })
    const groups = new Map<string, { key: string; title: string }[]>(), seen = new Set<string>()
    for (const { key, title, area, of } of all) { if (seen.has(of)) continue; seen.add(of); groups.set(area, [...(groups.get(area) ?? []), { key, title }]) }
    // What is in no folder comes last, under no name.
    return { groups: [...groups].map(([name, topics]) => ({ name, topics })).sort((x, y) => Number(!x.name) - Number(!y.name)), goals, shown: one?.id ?? null }
  }
  private is(t: Pick<Practised, 'key' | 'page'>, x: Pick<Topic, 'page' | 'title'>): boolean { return (!!t.page && t.page === x.page) || t.key === topicKey(x.title) }
  /** What they had shown and that is worth asking again, the longest overdue first. */
  private due(): { idea: string; topic: Topic }[] {
    const { goals } = this.plans.shown(), a = this.plans.around(goals.some((g) => !g.away) ? null : ''), seen = new Set<string>()
    const over = (k: Known | undefined) => (k?.lastPass ? daysBetween(Date.parse(k.lastPass.at), a.now) - k.step : 0)
    // The questions are new ones, so it does not matter whether its lesson has any left.
    return rechecks({ ...a, topics: a.topics.map((t) => ({ ...t, testable: t.ideas.map((i) => i.id) })) }).filter((d) => !seen.has(d.idea) && !!seen.add(d.idea))
      .sort((x, y) => over(a.record.get(y.idea)) - over(a.record.get(x.idea)))
  }
  /** Whether Review is there to be clicked. Once one is finished it is not, for the rest of the day. No model is asked. */
  ready(): boolean {
    const last = this.rows<Saved>("select data from practice_sheet where topic is null and state = 'checked' order by n desc limit 1")[0]
    if (last?.checked && daysBetween(Date.parse(last.checked), this.now()) < 1) return false
    return !!this.open(null)?.questions.length || this.due().length > 0
  }

  // ---------------------------------------------------------------- a sheet

  /** Take a topic they named themselves off the page. Its questions and results are kept, and it is asked about no more. */
  async remove(of: string): Promise<{ text: string; action: string }> {
    const t = this.begun().find((x) => `practice:${x.key}` === of)
    if (!t) throw new MenoError('NOT_FOUND', 'That topic is not here any more.')
    const removed = await this.store.act(`Removed “${t.name}” from Practice`, null, [{ op: 'none', page: '' }])
    await this.keepTopic(t.key, (now) => ({ parts: [], asked: [], at: new Date(this.now()).toISOString(), ...t, ...now, removed }))
    this.store.tabs.all({ type: 'tree' })
    return { text: `“${t.name}” is removed`, action: removed }
  }
  /** The sheet on a topic of the page, on one they name, or of Review. One that is not finished opens again as they left it, and nothing is made. */
  async begin(want: { topic: string } | { name: string } | { review: true }): Promise<string> {
    // What they wrote on an earlier one and nobody could read then. A sheet of Review is not opened again, so it is not left to that.
    for (const s of this.rows<Saved>("select data from practice_sheet where state = 'checked' order by n desc limit 50")) this.settle(s)
    if ('review' in want) {
      const had = this.open(null)
      if (had?.questions.length || (had && this.making.has(had.id))) return had.id
      if (!this.due().length) throw new MenoError('CONFLICT', 'There is nothing to review now.')
      return had ? this.again(had.id) : this.start({ topic: null, title: 'Review', page: null })
    }
    const { key, title, page } = 'topic' in want ? this.find(want.topic) : this.byName(want.name)
    const kept = this.every().find((t) => t.key === key)
    if (kept?.removed) await this.keepTopic(key, (now = kept) => ({ ...now, removed: undefined }))
    const had = this.open(key)
    if (had) return this.again(had.id)
    return this.start({ topic: key, title, page })
  }
  private find(of: string): { key: string; title: string; page: string | null } {
    const { goals } = this.plans.shown(), t = this.plans.around(goals.some((g) => !g.away) ? null : '').topics.find((x) => x.key === of) ?? this.plans.around().topics.find((x) => x.key === of)
    const had = this.begun().find((x) => (t ? this.is(x, t) : `practice:${x.key}` === of))
    if (!t && !had) throw new MenoError('NOT_FOUND', 'That topic is not here any more.')
    return { key: had?.key ?? topicKey(t!.title), title: t?.title ?? had!.name, page: t?.page ?? null }
  }
  private byName(said: string): { key: string; title: string; page: string | null } {
    const name = said.replace(/\s+/g, ' ').trim().slice(0, 120), key = topicKey(name)
    if (!key) throw new MenoError('BAD_REQUEST', name ? 'Name the topic in words.' : 'A topic needs a name.')
    const { goals } = this.plans.shown(), t = this.plans.around(goals.some((g) => !g.away) ? null : '').topics.find((x) => topicKey(x.title) === key)
    return t ? this.find(t.key) : { key, title: [...this.every(), ...this.begun()].find((x) => x.key === key)?.name ?? name.charAt(0).toUpperCase() + name.slice(1), page: null }
  }
  private async start(of: Pick<Saved, 'topic' | 'title' | 'page'>): Promise<string> {
    // Two clicks at once are one sheet.
    const id = await this.store.change((db) => {
      const had = this.open(of.topic)
      if (had) return had.id
      const s: Saved = { ...of, id: newId('sh'), state: 'making', questions: [], answers: {}, marks: {}, note: null, at: new Date(this.now()).toISOString(), checked: null, calls: 0, first: null }
      db.run('insert into practice_sheet(id, data) values (?, ?)', s.id, JSON.stringify(s))
      return s.id
    })
    this.make(id)
    return id
  }
  /** Go on with one. When it has no question on it, that is another try. */
  async again(id: string): Promise<string> {
    const s = this.sheet(id)
    if (this.making.has(id) || s.questions.length) { this.settle(s); return id }
    await this.put(id, (x) => ({ ...x, state: 'making', note: null, calls: 0, first: null, at: new Date(this.now()).toISOString() }))
    this.make(id)
    return id
  }
  /** Meno was closed while it was being made or read. What is there is what it is. */
  private settle(s: Saved): void { if (this.unread(s).length) this.read(s.id) }
  view(id: string): Sheet {
    const s = this.sheet(id), cut = s.state === 'making' && !this.making.has(id)
    const state = cut ? (s.questions.length ? 'open' : 'failed') : s.state
    return {
      id, title: s.title, review: s.topic === null, ...(s.chat && this.store.has(s.chat) && { chat: s.chat }), state, reading: this.reading.has(id), note: cut && state === 'failed' ? 'Meno was closed before there was a question.' : s.note ?? (this.unread(s).length && !this.reading.has(id) ? 'What you wrote has not been read yet.' : null),
      questions: s.questions.map((q) => { const k = this.question(q), m = s.marks[q]; return { id: q, text: k.text, ask: k.ask, answer: s.answers[q] ?? null, mark: m ? { right: m.right, key: m.key, why: m.why, ...(m.points !== undefined && { points: m.points }), ...(this.isOff(m) && { off: m.off }) } : null } }),
    }
  }

  /** Taking it off can itself be taken back, here or with "undo". */
  private isOff(m: Saved['marks'][string]): boolean { return !!m.off && !!m.action && !this.store.undone(m.action) }

  // ---------------------------------------------------------------- making the questions

  private make(id: string): void {
    if (this.making.has(id)) return
    const start = performance.now()
    const p = this.write(id, start).catch(async (e: unknown) => {
      if (this.stop.signal.aborted) return
      if (!(e instanceof ModelError || e instanceof MenoError)) console.error('a sheet could not be made:', (e as Error).stack)
      const note = e instanceof ModelError && ['limit', 'offline', 'login'].includes(e.why) ? this.away(e) : e instanceof MenoError ? e.message : 'The questions could not be made.'
      // What is there already can be answered.
      await this.put(id, (s) => (s.questions.length ? { ...s, state: 'open' } : { ...s, state: 'failed', note }))
    }).catch((e: unknown) => { if (!this.stop.signal.aborted) console.error((e as Error).stack) }).finally(() => { this.making.delete(id); if (!this.stop.signal.aborted) this.store.tabs.all({ type: 'practice', sheet: id }) })
    this.making.set(id, p)
  }
  private async write(id: string, start: number): Promise<void> {
    const s = this.sheet(id), had = s.topic === null ? undefined : this.every().find((t) => t.key === s.topic || (!!s.page && t.page === s.page))
    const ideas = new Map(this.files.ideas.map((i) => [i.id, i])), pictures = this.pictures()
    let calls = 0
    const call = async (role: Role, system: string, text: string, onText?: (t: string) => void): Promise<string> => {
      if (calls >= MOST_CALLS) throw new ModelError('failed', 'That was enough calls for one sheet.')
      calls++
      return this.models.run({ role, system, text, onText, signal: this.stop.signal, fresh: true })
    }
    /** What to ask about, or null while it is not known what the topic consists of. */
    let parts: Part[] | null = s.topic === null ? this.reviewed() : had?.parts.length ? this.chosen(had.parts.flatMap((i) => (ideas.has(i) ? [{ idea: ideas.get(i)!, topic: s.title }] : []))) : null
    if (parts && !parts.length) { if (s.topic === null) throw new MenoError('CONFLICT', 'There is nothing to review now.'); parts = null }
    let shown = 0
    const show = async (all: (Asked & Part)[]): Promise<void> => {
      if (!all.length) return
      const at = new Date(this.now()).toISOString(), by = { maker: this.models.model('maker'), checker: this.models.model('checker'), prompt: VERSION }
      const kept = all.map(({ part: _, idea, topic, ...q }): Kept => ({ ...q, id: newId('q'), topic: topicKey(topic), idea: idea.id, at, by }))
      await this.files.addIdeas(...all.map((q) => q.idea))
      await this.store.change((db) => { for (const q of kept) db.run('insert into practice_question(id, data) values (?, ?)', q.id, JSON.stringify(q)) })
      shown += kept.length
      await this.put(id, (x) => ({ ...x, questions: [...x.questions, ...kept.map((q) => q.id)], calls, first: x.first ?? Math.round(performance.now() - start) }))
    }
    /** A second model answers them without knowing what is right. What the two do not agree on is never shown. */
    const check = async (all: (Asked & Part)[]): Promise<void> => {
      if (!all.length) return
      const text = checkMsg(all.map(blind)), read = (t: string) => { try { return Checked.safeParse(JSON.parse(/\{[\s\S]*\}/.exec(t)?.[0] ?? '')).data } catch { return undefined } }
      const got = read(await call('checker', CHECKER, text))
      await show(all.filter((q, i) => agrees(q, got?.answers.find((a) => a.n === i + 1))))
    }
    for (let round = 0; round < 2 && !shown && calls + 2 <= MOST_CALLS; round++) {
      const fresh = parts === null, known = fresh ? this.known(s.page, s.title) : null, wants = parts && this.wants(parts, s.topic === null)
      let list: Part[] = parts ?? [], places: (Part | null)[] = list, read = 0, first: Promise<void> | null = null
      const taken = new Set<string>(), rest: (Asked & Part)[] = []
      let none = false, wrote = false
      const lines = (text: string, all: boolean) => {
        const rows = text.split('\n')
        for (; read < rows.length - Number(!all); read++) {
          let j: unknown
          try { j = JSON.parse(rows[read]!.trim().replace(/^```\w*$/, '')) } catch { continue }
          if (fresh && !list.length) {
            const head = Head.safeParse(j).data
            if (!head) continue
            // The questions go by the number of their part, so one that is left out keeps its place.
            places = head.parts.slice(0, 20).map((x): Part | null => { const p = Piece.safeParse(x).data, idea = !p ? undefined : 'idea' in p ? known!.ideas[p.idea - 1] : this.newIdea(p.label, p.statement); return idea ? { idea, topic: s.title } : null })
            list = places.filter((p) => p !== null)
            none = !head.parts.length
            continue
          }
          const q = readQuestion(j), part = q && places[q.part - 1], want = q && wants?.[q.part - 1]
          if (!q || !part || taken.has(part.idea.id) || taken.size >= (parts?.length ?? COUNT)) continue
          // Asked the same way again, or in a way that shows less than it should.
          if (want && (want.own ? !['write', 'chart'].includes(q.ask.form) : q.ask.form === want.not)) continue
          if (!pictures && (q.ask.form === 'graphs' || q.ask.form === 'chart')) continue
          if (q.ask.form === 'write') { if (wrote) continue; wrote = true }
          taken.add(part.idea.id)
          const one = { ...q, ...part }
          // The first is checked by itself, so that there is something to do while the others come.
          if (first) rest.push(one); else { first = check([one]); first.catch(() => {}) }
        }
      }
      const text = parts ? againMsg(s.topic === null ? null : s.title, wants!, pictures) : firstMsg(s.title, known!.ideas, known!.first, COUNT, pictures), before = s.topic === null ? '' : await this.notes(s.title)
      try { lines(await call('maker', MAKER, before ? `${before}\n\n${text}` : text, (t) => lines(t, false)), true) } catch (e) { if (!first) throw e }
      if (none) throw new MenoError('CONFLICT', `Meno cannot make questions on “${s.title}”. Try another name for it.`)
      // What the lesson teaches is a part of its topic too, whether or not it was named.
      if (fresh && list.length && s.topic !== null) {
        await this.files.addIdeas(...list.map((p) => p.idea))
        await this.keepTopic(s.topic, (now) => ({ ...(now?.removed && { removed: now.removed }), key: s.topic!, name: s.title, page: s.page, parts: [...new Set([...known!.own, ...list.map((p) => p.idea.id)])], asked: now?.asked ?? had?.asked ?? [], at: new Date(this.now()).toISOString() }))
        // Should none of these questions be good enough, the next ones are on the same parts.
        parts = this.chosen(list)
      }
      await first
      await check(rest)
    }
    if (!shown) throw new ModelError('failed', 'No question was good enough.')
    await this.put(id, (x) => ({ ...x, state: 'open', calls }))
  }
  private newIdea(label: string, statement: string): Idea { return { id: newId('k'), label, statement, home: null, prereqs: [], createdBy: 'practice', createdAt: new Date(this.now()).toISOString() } }
  /** The ideas they have, those of the lesson on this topic first, and which of them should be asked before anything else. */
  private known(page: string | null, title: string): { ideas: Idea[]; own: string[]; first: number[] } {
    const own = page && this.store.has(page) ? this.files.lesson(page).ideas : [], mine = own.flatMap((i) => this.files.ideas.find((x) => x.id === i) ?? [])
    const words = new Set(topicKey(title).split(' ').filter((w) => w.length > 2)), near = (i: Idea) => topicKey(`${i.label} ${i.statement}`).split(' ').filter((w) => words.has(w)).length
    const others = this.files.ideas.filter((i) => !own.includes(i.id)).map((i) => ({ i, n: near(i) })).sort((a, b) => b.n - a.n).map((x) => x.i)
    const ideas = [...mine, ...others].slice(0, SHOWN), record = deriveRecord(this.files.events)
    return { ideas, own, first: mine.flatMap((i, n) => (this.rank(record.get(i.id)) === 0 ? [n + 1] : [])).slice(0, COUNT) }
  }
  /** 0: due, or not got yet. 1: never asked. 2: missed today, whose answer they have just read. 3: it holds. */
  private rank(k: Known | undefined): number {
    if (!k || k.status === 'none') return k?.recheck ? 0 : 1
    if (k.status !== 'shown') return k.newest && daysBetween(Date.parse(k.newest.at), this.now()) < 1 ? 2 : 0
    return k.recheck || daysBetween(Date.parse(k.lastPass!.at), this.now()) > k.step ? 0 : 3
  }
  private own(k: Known | undefined): boolean { return k?.status === 'shown' && k.step < OWN && stepAfter(k, this.now()) >= OWN }
  private few(all: Part[]): Part[] {
    const record = deriveRecord(this.files.events)
    let hard = 0
    // Two at most have to be answered in their own words or on a chart. The others wait for another day.
    return all.filter((p) => !this.own(record.get(p.idea.id)) || ++hard <= 2).slice(0, COUNT)
  }
  private chosen(all: Part[]): Part[] {
    const record = deriveRecord(this.files.events), at = (p: Part) => record.get(p.idea.id)?.newest?.at ?? ''
    return this.few(all.map((p, i) => ({ p, i, r: this.rank(record.get(p.idea.id)) })).sort((a, b) => a.r - b.r || at(a.p).localeCompare(at(b.p)) || a.i - b.i).map((x) => x.p))
  }
  private reviewed(): Part[] { return this.few(this.due().flatMap((d) => { const idea = this.files.ideas.find((i) => i.id === d.idea); return idea ? [{ idea, topic: d.topic.title }] : [] })) }
  private wants(parts: Part[], review: boolean): Want[] {
    const record = deriveRecord(this.files.events)
    return parts.map((p, i) => {
      const before = this.rows<Kept>('select data from practice_question where idea = ? order by n desc limit 3', p.idea.id)
      return { n: i + 1, ...(review && { topic: p.topic }), label: p.idea.label, statement: p.idea.statement, not: before[0]?.ask.form ?? null, own: this.own(record.get(p.idea.id)), before: before.map((q) => q.text) }
    })
  }

  // ---------------------------------------------------------------- answering and marking

  async answer(id: string, question: string, answer: Answer | null): Promise<void> {
    const s = this.sheet(id)
    if (!s.questions.includes(question) || !fits(this.question(question).ask, answer)) throw new MenoError('BAD_REQUEST', 'That is no answer to it.')
    await this.store.change((db) => {
      const now = this.sheet(id)
      if (now.state !== 'checked') db.run('update practice_sheet set data = ? where id = ?', JSON.stringify({ ...now, answers: { ...now.answers, [question]: answer } }), id)
    })
  }
  /** Check all. Until here nothing is on the record. What code can mark is there at once, and what they wrote as soon as it is read. */
  async check(id: string, answers: Record<string, Answer | null>): Promise<void> {
    for (const [q, a] of Object.entries(answers)) await this.answer(id, q, a)
    if (this.marking.has(id)) return
    this.marking.add(id)
    try {
      const s = this.sheet(id)
      if (s.state === 'checked') return
      if (this.making.has(id) || !s.questions.length) throw new MenoError('CONFLICT', 'There is more on the way.')
      const all = s.questions.map((q) => this.question(q))
      if (!all.every((q) => answered(q.ask, s.answers[q.id] ?? null))) throw new MenoError('CONFLICT', 'There is a question without an answer.')
      const marks: Saved['marks'] = {}, lines: NewEvent[] = []
      for (const q of all) {
        const m = markOf(q, s.answers[q.id]!)
        if (!m) { marks[q.id] = { right: false, key: null, why: q.why, points: null }; continue }
        const { some, ...mark } = m
        marks[q.id] = mark
        lines.push(this.line(s, q, mark.right ? 'right' : some ? 'partial' : 'wrong'))
      }
      await this.files.record(...lines)
      await this.put(id, (x) => ({ ...x, state: 'checked', checked: new Date(this.now()).toISOString(), marks }))
      const t = this.every().find((x) => x.key === s.topic)
      if (t) await this.keepTopic(t.key, (now = t) => ({ ...now, asked: [...new Set([...now.asked, ...all.map((q) => q.idea)])] }))
    } finally { this.marking.delete(id) }
    this.store.tabs.all({ type: 'tree' })
    this.settle(this.sheet(id))
  }
  private line(s: Saved, q: Kept, label: 'right' | 'partial' | 'wrong' | 'no_attempt', more: object = {}): NewEvent {
    const now = this.now(), { events } = this.files
    // Somebody who has read the answer today and gives it has not shown anything.
    const read = handedLately(events, q.idea, now) || ideaLines(events).some((e) => e.idea === q.idea && e.where === 'practice' && e.session !== s.id && e.label !== 'right' && daysBetween(Date.parse(e.at), now) < 1)
    return { idea: q.idea, where: 'practice', exercise: q.id, checked: true, test: true, page: '', thread: '', session: s.id, entry: s.id, label, hints: 0, cold: label === 'right' && !read && !s.given?.includes(q.id), ...more }
  }
  /** Read what they wrote, against the points of the question. */
  private read(id: string): void {
    if (this.reading.has(id)) return
    const p = this.grade(id).then(() => null, (e: unknown) => {
      if (!(e instanceof ModelError)) console.error('an answer could not be read:', (e as Error).stack)
      return e instanceof ModelError && ['limit', 'offline', 'login'].includes(e.why) ? this.away(e) : 'What you wrote could not be read yet.'
    }).then(async (note) => { this.reading.delete(id); if (!this.stop.signal.aborted) await this.put(id, (s) => ({ ...s, note })) }).catch((e: unknown) => { this.reading.delete(id); if (!this.stop.signal.aborted) console.error((e as Error).stack) })
    this.reading.set(id, p)
    this.store.tabs.all({ type: 'practice', sheet: id })
  }
  private async grade(id: string): Promise<void> {
    const s = this.sheet(id)
    for (const of of this.unread(s)) {
      const q = this.question(of), said = String(s.answers[of] ?? '')
      const ex = Exercise.parse({ id: q.id, kind: 'case', checked: true, prompt: q.text, rubric: { essential: q.points.map((text, i) => ({ id: `e${i + 1}`, idea: q.idea, text })) }, askBack: '', hints: ['-'], answer: q.why })
      const ask = (role: Role) => this.models.json({ role, system: GRADER, text: graderMsg(ex, [], '(nothing)', said), signal: this.stop.signal }, Graded)
      let g = await ask('grader')
      // A pass that the one who marks is not sure of is read once more, as everywhere else.
      if (verdictOf(ex, g, said, []) === 'right' && g.confidence < SURE) g = await ask('second')
      const verdict = verdictOf(ex, g, said, []), right = verdict === 'right', met = (i: number) => right || g.points.some((p) => p.id === `e${i + 1}` && p.mark === 'met')
      const label = right ? 'right' : verdict === 'wrong' || verdict === 'partial' ? verdict : 'no_attempt'
      await this.files.record(this.line(s, q, label, { said: said.slice(0, 300), grader: { model: this.models.model('grader'), prompt: GRADED, confidence: g.confidence } }))
      await this.put(id, (x) => ({ ...x, marks: { ...x.marks, [of]: { ...x.marks[of]!, right, points: q.points.map((text, i) => ({ text, met: met(i) })) } } }))
    }
    this.store.tabs.all({ type: 'tree' })
  }

  /** "I misread it", "I got lucky" or "that question is wrong": it does not count. Null counts it after all. */
  async off(id: string, question: string, why: OffWhy | null, /** What they said to have it so. */ by: string | null = null): Promise<void> {
    const s = this.sheet(id), m = s.marks[question]
    if (!m || m.points === null) throw new MenoError('CONFLICT', 'That is not marked yet.')
    if (why === null) {
      if (!this.isOff(m)) return
      await this.store.undo(m.action)
      if (this.isOff(m)) throw new MenoError('CONFLICT', 'That cannot be put back.')
    } else {
      if (this.isOff(m)) return
      const q = this.question(question), lines = ideaLines(this.files.events).filter((e) => e.session === id && e.exercise === question)
      const was = deriveRecord(this.files.events).get(q.idea)?.status
      const action = await this.store.act('Took a result off the record', null, [{ op: 'none', page: '' }], by)
      await this.files.record(...lines.map((e): NewEvent => ({ type: 'result_void', result: e.id, reason: why, entry: id, action })))
      // Without the miss it would be shown again, and nobody has tested that.
      if (!m.right && was !== 'shown' && deriveRecord(this.files.events).get(q.idea)?.status === 'shown') await this.files.record({ type: 'recheck', idea: q.idea, reason: 'a miss was taken off', entry: id, action })
      await this.put(id, (x) => ({ ...x, marks: { ...x.marks, [question]: { ...x.marks[question]!, off: why, action } } }))
    }
    this.store.tabs.all({ type: 'tree' })
    this.store.tabs.all({ type: 'practice', sheet: id })
  }

  // ---------------------------------------------------------------- asked for in Chat

  has(id: string): boolean { return this.titleOf(id) !== null }
  /** How far it is, for its card. */
  brief(id: string): string {
    const v = this.view(id), n = v.questions.length, counted = v.questions.filter((q) => q.mark && !q.mark.off)
    if (v.state === 'failed') return 'Could not be made'
    if (v.state === 'making') return 'Writing the questions'
    if (v.state === 'open') return n === 1 ? '1 question' : `${n} questions`
    return v.questions.some((q) => q.mark?.points === null) ? (v.reading ? 'Reading your answer' : 'One answer not read yet') : counted.length ? `${counted.filter((q) => q.mark!.right).length} of ${counted.length} right` : 'Nothing counted'
  }
  /** The sheet for the one who talks with them about it. What is right is in it only once they have had it checked. */
  inWords(id: string): string {
    const s = this.sheet(id), v = this.view(id), done = v.state === 'checked'
    const rows = v.questions.map((q, i) => {
      const { points: _, ...asks } = blind({ ...this.question(q.id), part: 1 }) as { points?: unknown }, m = q.mark, known = this.question(q.id)
      const mark = !m ? [] : m.points === null ? ['MARK: not read yet'] : [`MARK: ${m.off ? 'does not count, they took it off' : m.right ? 'right' : 'not right'}`, ...(m.key !== null ? [`RIGHT IS: ${told(q.ask, m.key)}`] : []), ...(m.points ? [`WHAT IT HAD TO SAY: ${m.points.map((p) => `${p.text} (${p.met ? 'said' : 'missing'})`).join('; ')}`] : []), `WHY: ${known.why}`]
      return [`QUESTION ${i + 1}: ${JSON.stringify(asks)}`, `THEIR ANSWER: ${told(q.ask, q.answer)}`, ...mark, ...(!done && s.given?.includes(q.id) ? [Quiz('you told them')] : [])].join('\n')
    })
    return [done ? Quiz('it is checked') : v.state === 'open' ? Quiz('it is not checked') : v.state === 'making' ? Quiz('it is being written') : Quiz('it was not made'), ...rows].join('\n\n')
  }
  /** They want to be told. From then on, a right answer to it no longer shows that they know it. */
  async give(id: string, n: number): Promise<string> {
    const s = this.sheet(id), q = s.questions[n - 1]
    if (!q) throw new MenoError('BAD_REQUEST', `There is no question ${n} on it.`)
    const k = this.question(q)
    if (s.state !== 'checked') await this.put(id, (x) => ({ ...x, given: [...new Set([...(x.given ?? []), q])] }))
    return Quiz('the answer', { answer: k.ask.form === 'write' ? k.points.join('; ') : told(k.ask, k.key), why: k.why })
  }
  /** By its number on the sheet. */
  async offNumber(id: string, n: number, why: OffWhy | null, by: string): Promise<string> {
    const q = this.sheet(id).questions[n - 1]
    if (!q) throw new MenoError('BAD_REQUEST', `There is no question ${n} on it.`)
    await this.off(id, q, why, by)
    return why ? `Question ${n} does not count now.` : `Question ${n} counts again.`
  }

  /** They want to be tested. That happens on a sheet, which opens. */
  async called(t: Asker, topic: string): Promise<string> {
    if (!topic.trim()) { t.emit({ type: 'open', page: 'practice' }); return 'Pick a topic to practise.' }
    const near = this.plans.named(topic), id = await this.begin(near ? { topic: near.topic } : { name: topic })
    if (this.store.isChat(t.page)) {
      const had = Object.values(this.sheet(id).answers).some((a) => a !== null)
      await this.put(id, (s) => ({ ...s, chat: t.page }))
      t.emit({ type: 'open', page: `sheet:${id}`, made: true })
      // Whether there will be questions is not known yet. The card says how it went.
      const { title, state } = this.sheet(id)
      return had ? `Here is your quiz on ${title}, as you left it.` : state === 'making' ? `I’m writing a quiz on ${title}.` : `Here is your quiz on ${title}.`
    }
    t.emit({ type: 'open', page: `sheet:${id}` })
    return `${this.sheet(id).title} is open in Practice.`
  }
}
