/**
 * What came out of their chats, as short lines under topics. Once a chat has been quiet for a while, one call reads what is
 * new in it, and code keeps only what rests on words that stand there. It all happens beside the replies.
 *
 * A line is there as long as the words it rests on are: when they have a message forgotten, take it away or throw the chat
 * out, the line is gone from everywhere too, and it is back when they take that back.
 */
import { forNobody, workOn } from '../traces/traces.ts'
import { z } from 'zod'
import type { Remembered, RememberedLine } from '../../shared/api.ts'
import type { Db } from '../db.ts'
import { MenoError } from '../errors.ts'
import { newId } from '../ids.ts'
import type { Files } from '../learn/files.ts'
import { away, ModelError, type Gateway } from '../learn/gateway.ts'
import { topicKey } from '../lessons/jobs.ts'
import { alike, flat, oneLine, stems } from '../notes/about.ts'
import type { Notes } from '../notes/notes.ts'
import { pdfOf } from '../pdf.ts'
import type { Turn } from '../side.ts'
import type { Store } from '../store.ts'
import { Sitting, type Books } from '../reading/books.ts'
import { SITTING } from '../reading/prompts.ts'
import { GATHER, JOTTER, gatherMsg, jotterMsg } from './prompts.ts'
import { MEMORY } from '../settings.ts'

const KINDS = ['covered', 'clicked', 'stuck', 'example', 'building', 'said'] as const
export type Kind = (typeof KINDS)[number]
const Note = z.object({
  topic: z.number().nullish().catch(null), name: z.string().nullish(), kind: z.enum(KINDS), line: z.string(),
  from: z.array(z.object({ message: z.number(), quote: z.string() })).catch([]), same: z.number().nullish().catch(null),
  replaces: z.union([z.number().transform((n) => [n]), z.array(z.number())]).nullish().catch(null).transform((r) => r ?? []),
})
const Reply = z.object({ notes: z.array(z.unknown()).transform((a) => a.flatMap((n) => Note.safeParse(n).data ?? [])), pdf: Sitting.optional() })
type Note = z.infer<typeof Note>
const Gathered = z.object({ topics: z.array(z.object({ n: z.number(), subject: z.string() })) })

type State = 'live' | 'retired' | 'fixed' | 'forgotten'
type Row = { n: number; id: string; topic: string; kind: Kind; line: string; from_at: string; until_at: string | null; made_at: string; replaced_by: string | null; by: 'me' | 'meno'; state: State; action: string | null; made_by: string | null }
type Source = { note: string; chat: string; turn: string; quote: string }
export type Kept = { id: string; topic: string; kind: Kind; line: string; at: string; until: string | null; by: 'me' | 'meno'; chat: string }
type Topic = { id: string; name: string; home: string | null; subject: string | null }

/** After so long without a word a chat is read. */
const QUIET = MEMORY.quiet
/** One beside a PDF is read when it is over, since within the hour the next highlight goes on in it. That makes it one call for a whole sitting. */
const SITTING_MS = MEMORY.sitting
const WAITS = [30, 120, 600].map((s) => s * 1000)
const MOST = MEMORY.lines, WORDS = MEMORY.words, PART = MEMORY.part
const LONG = MEMORY.message
/** Of these it has to be them who said it. */
const THEIRS: ReadonlySet<Kind> = new Set(['clicked', 'stuck', 'building', 'said'])
/** What is said while they set Meno up, or pasted from another AI, is kept elsewhere. */
const ELSEWHERE: ReadonlySet<string> = new Set(['meet', 'profile_import'])

export class Lines {
  private line: Promise<unknown> = Promise.resolve()
  private readonly behind = new Set<Promise<unknown>>()
  private readonly timers = new Map<string, NodeJS.Timeout>()
  private readonly queued = new Set<string>()
  /** What waits until Claude can be asked, by chat, or by what else it is. */
  private readonly held = new Map<string, () => void>()
  private readonly tries = new Map<string, number>()
  private readonly stop = new AbortController()
  private reading = false
  private oldAgain: NodeJS.Timeout | undefined
  /** Old chats that could not be read this time. They stay on the list. */
  private readonly not = new Set<string>()
  /** For tests. */
  quiet = QUIET
  sitting = SITTING_MS
  /** The notes on PDFs, which are written when the chat beside one is read. */
  books: Books | null = null
  waits = WAITS

  constructor(private readonly store: Store, private readonly files: Files, private readonly models: Gateway, private readonly notes: Notes, private readonly now: () => number,
    /** Everything on the Map, by name. */ private readonly places: () => { key: string; title: string }[],
    /** A reply is being written in this chat. */ private readonly busy: (chat: string) => boolean) {
    notes.memory.lines = () => this.all(true)
    notes.memory.swept = () => this.changed()
  }

  async close(): Promise<void> { this.stop.abort(); for (const t of this.timers.values()) clearTimeout(t); for (const stop of this.held.values()) stop(); clearTimeout(this.oldAgain); clearTimeout(this.gatherAgain); await Promise.all(this.behind) }
  async idle(): Promise<void> { while (this.behind.size) await Promise.all(this.behind) }
  private at = (): string => new Date(this.now()).toISOString()

  // ---------------------------------------------------------------- when a chat is read

  /** At launch: what was not read before Meno was closed is read now. Chats from before there were such lines are read only when that is asked for. */
  async settle(): Promise<void> {
    if (this.store.setting('jot.since') === null) await this.store.change(() => this.store.keepSetting('jot.since', this.at()))
    for (const c of this.store.chats()) if (!this.isOld(c) && this.unread(c.id).length) this.heard(c.id, Date.parse(c.at))
    if (this.store.setting('jot.old') !== null) this.nextOld()
    this.gather()
  }
  /** Something was said in it. It is read once it has been quiet for a while. */
  heard(chat: string, last = this.now()): void {
    if (this.store.isChat(chat)) this.later(chat, Math.max(0, last + this.waitsFor(chat) - this.now()))
  }
  private waitsFor(chat: string): number { return this.store.pdfOf(chat) ? this.sitting : this.quiet }
  /** They went on to another chat, so what was said in the others can be read. One beside a PDF goes on when they are back in it. */
  left(but: string): void { for (const chat of [...this.timers.keys()]) if (chat !== but && !this.store.pdfOf(chat)) this.look(chat) }
  private later(chat: string, ms: number): void {
    if (this.stop.signal.aborted) return
    clearTimeout(this.timers.get(chat))
    const t = setTimeout(() => this.look(chat), ms)
    t.unref()
    this.timers.set(chat, t)
  }
  private hold(what: string, e: ModelError, again: () => void): void {
    if (this.stop.signal.aborted) return
    this.held.get(what)?.()
    this.held.set(what, this.models.later(e, () => { this.held.delete(what); again() }))
  }
  private look(chat: string): void {
    this.held.get(chat)?.()
    this.held.delete(chat)
    clearTimeout(this.timers.get(chat))
    this.timers.delete(chat)
    if (this.queued.has(chat) || this.stop.signal.aborted) return
    this.queued.add(chat)
    forNobody(() => this.do(async () => {
      this.queued.delete(chat)
      if (this.busy(chat)) return this.later(chat, this.waitsFor(chat))
      try { await this.read(chat); this.tries.delete(chat) } catch (e) {
        if (!(e instanceof ModelError) || e.why === 'cancelled') throw e
        if (away(e)) return this.hold(chat, e, () => this.look(chat))
        const n = e.never ? this.waits.length : this.tries.get(chat) ?? 0
        this.tries.set(chat, n + 1)
        // After that it waits until something is said in it again, or Meno is started again.
        if (n < this.waits.length) this.later(chat, this.waits[n]!)
      }
    }))
  }
  private do(work: () => Promise<void>): void {
    const p = this.line.then(() => (this.stop.signal.aborted ? undefined : work())).catch((e: unknown) => { if (!(e instanceof ModelError) && !(e instanceof MenoError) && !this.stop.signal.aborted) console.error('lines:', (e as Error).stack) }).finally(() => { this.behind.delete(p) })
    this.line = p
    this.behind.add(p)
  }

  /** From before there were such lines, and nothing was said in it since. */
  private isOld(c: { id: string; at: string }): boolean { return c.at < (this.store.setting<string>('jot.since') ?? '') && !this.store.db.get('select 1 from note_read where chat = ?', c.id) }
  /** The old chats that nobody has read yet, the oldest first. */
  private old(): string[] { return this.store.chats().filter((c) => this.isOld(c) && this.unread(c.id).length).reverse().map((c) => c.id) }
  async readOld(on: boolean): Promise<void> {
    await this.store.change((db) => { if (on) this.store.keepSetting('jot.old', true); else db.run("delete from setting where key = 'jot.old'") })
    this.not.clear()
    if (on) this.nextOld()
    this.changed()
  }
  /** One after another, so that they can be stopped, and go on where they were after Meno was closed. */
  private nextOld(tries = 0): void {
    if (this.reading) return
    this.reading = true
    this.do(async () => {
      this.reading = false
      if (this.store.setting('jot.old') === null) return
      const chat = this.old().find((c) => !this.not.has(c))
      if (!chat) { await this.store.change((db) => db.run("delete from setting where key = 'jot.old'")); this.changed(); return }
      try {
        await this.read(chat)
      } catch (e) {
        if (!(e instanceof ModelError) || e.why === 'cancelled') throw e
        if (away(e)) return this.hold('old', e, () => this.nextOld(tries))
        if (!e.never && tries < 2) { clearTimeout(this.oldAgain); this.oldAgain = setTimeout(() => this.nextOld(tries + 1), this.waits[tries]); this.oldAgain.unref(); return }
        // One that cannot be read holds up none of the others.
        this.not.add(chat)
      }
      if (this.store.setting('jot.old') === null) return
      this.changed()
      this.nextOld()
    })
  }

  // ---------------------------------------------------------------- reading one

  private upTo(db: Db, chat: string, last: Turn): void { db.run('insert into note_read(chat, turn, at) values (?, ?, ?) on conflict(chat) do update set turn = excluded.turn, at = excluded.at', chat, last.id, last.at) }
  /** What was said since it was read last. Nothing when they said nothing. */
  private unread(chat: string): Turn[] {
    const all = this.files.turns(chat), read = this.store.db.get<{ turn: string; at: string }>('select turn, at from note_read where chat = ?', chat), i = read ? all.findIndex((u) => u.id === read.turn) : -1
    const rest = i >= 0 ? all.slice(i + 1) : read ? all.filter((u) => u.at > read.at) : all
    return rest.some((u) => u.by === 'me' && this.counts(u)) ? rest : []
  }
  private counts(u: Turn): boolean {
    const e = u.entry ? this.files.entries.get(u.entry) : undefined
    return !u.removed && !(e && (ELSEWHERE.has(e.takenAs ?? '') || e.persona || (e.forgotten && !(e.forgotBy && this.store.undone(e.forgotBy)))))
  }
  private words(u: Turn): string { return this.counts(u) ? this.notes.told(u).join('\n\n').trim() : '' }

  private async read(chat: string): Promise<void> {
    if (!this.store.has(chat)) return
    const rest = this.unread(chat)
    for (let i = 0; i < rest.length;) {
      const part: { u: Turn; text: string }[] = []
      let size = 0, last = rest[i]!
      for (; i < rest.length && (size < PART || !part.length); i++) {
        last = rest[i]!
        const all = this.words(last), most = LONG[last.by], text = all.length > most ? `${all.slice(0, most)} …` : all
        if (text) part.push({ u: last, text })
        size += text.length
      }
      if (part.some((p) => p.u.by === 'me')) await this.readPart(chat, part, last)
      else await this.store.change((db) => this.upTo(db, chat, last))
      if (this.stop.signal.aborted) return
    }
  }
  private async readPart(chat: string, part: { u: Turn; text: string }[], last: Turn): Promise<void> {
    const topics = this.topics(), places = this.places(), named = new Map<string, { name: string; topic: Topic | null; home: string | null }>()
    for (const t of topics) named.set(topicKey(t.name), { name: t.name, topic: t, home: t.home })
    for (const p of places) { const k = topicKey(p.title), had = named.get(k); if (!had) named.set(k, { name: p.title, topic: null, home: p.key }) }
    const list = [...named.values()].slice(0, 300), lines = this.near(chat, part.map((p) => p.text).join('\n'), topics)
    const beside = (await this.books?.sitting(chat, part)) ?? null
    const { notes, pdf } = await workOn(this.models.traces, { page: chat }, () => this.models.json({ ...(beside ? { role: 'sitting', system: SITTING } : { role: 'jotter', system: JOTTER }), signal: this.stop.signal, fresh: true, text: `${jotterMsg({
      topics: list.map((t) => t.name), lines, forgotten: [...this.notes.memory.forgotten(), ...this.gone().map((l) => l.line)].slice(0, 60), name: this.notes.plainTitle(chat) || 'A chat', date: last.at.slice(0, 10), messages: part.map((p) => ({ by: p.u.by, text: p.text })),
    })}${beside ? `\n\n${beside.text}` : ''}` }, Reply))
    // They may have thrown it away meanwhile.
    if (!this.store.has(chat)) return
    const here = this.all().filter((l) => !l.until), gone = this.gone()
    await this.store.change((db) => {
      let kept = 0
      for (const n of notes) {
        if (kept >= MOST) break
        const line = oneLine(n.line), from = this.rests(n, part)
        if (!line || line.split(' ').length > WORDS || !from.length || (n.same && lines[n.same - 1])) continue
        if (here.some((l) => alike(l.line, line)) || gone.some((g) => alike(g.line, line)) || this.notes.memory.isForgotten(line)) continue
        const t = list[(n.topic ?? 0) - 1] ?? named.get(topicKey(n.name ?? '')) ?? (oneLine(n.name ?? '') ? { name: oneLine(n.name!).slice(0, 80), topic: null, home: null } : null)
        if (!t) continue
        if (!t.topic) {
          t.topic = { id: newId('k'), name: t.name.charAt(0).toUpperCase() + t.name.slice(1), home: t.home, subject: null }
          named.set(topicKey(t.name), t)
          db.run('insert into topic(id, name, home, made) values (?, ?, ?, ?)', t.topic.id, t.topic.name, t.topic.home, this.at())
        }
        const id = newId('l'), at = from.map((f) => f.u.at).sort().at(-1)!
        db.run("insert into note(id, topic, kind, line, from_at, made_at, by) values (?, ?, ?, ?, ?, ?, 'meno')", id, t.topic.id, n.kind, line, at, this.at())
        for (const f of from) db.run('insert or ignore into note_source(note, chat, turn, quote) values (?, ?, ?, ?)', id, chat, f.u.id, f.quote)
        // An old chat that is read late takes nothing away that was said after it.
        for (const x of new Set(n.replaces)) { const l = lines[x - 1]; if (l && l.at <= at) db.run("update note set state = 'retired', until_at = ?, replaced_by = ?, action = null where id = ? and until_at is null", at, id, l.id) }
        here.push({ id, topic: t.topic.id, kind: n.kind, line, at, until: null, by: 'meno', chat })
        kept++
      }
      if (beside && pdf) beside.keep(db, pdf)
      this.upTo(db, chat, last)
    })
    this.changed()
    if (beside) this.books?.kept()
    this.gatherTries = 0
    this.gather()
  }
  private gathering = false
  private gatherTries = 0
  private gatherAgain: NodeJS.Timeout | undefined
  /** New topics are put with a subject, beside everything else. What fails is done again a little later, a few times. After that it waits until another chat was read. */
  private gather(): void {
    clearTimeout(this.gatherAgain)
    this.held.get('gather')?.()
    this.held.delete('gather')
    if (this.stop.signal.aborted || this.gathering || !this.topics().some((t) => !t.subject)) return
    this.gathering = true
    this.do(async () => {
      this.gathering = false
      try { await this.sortTopics() } catch (e) {
        if (!(e instanceof ModelError) || e.why === 'cancelled') throw e
        if (away(e)) return this.hold('gather', e, () => this.gather())
        if (!e.never && this.gatherTries < this.waits.length) { this.gatherAgain = setTimeout(() => this.gather(), this.waits[this.gatherTries++]); this.gatherAgain.unref() }
      }
    })
  }
  private async sortTopics(): Promise<void> {
    const live = this.all().filter((l) => !l.until)
    // One whose lines are all hidden is not told to anybody.
    const none = this.topics().filter((t) => !t.subject && live.some((l) => l.topic === t.id))
    for (let i = 0; i < none.length; i += 60) {
      const part = none.slice(i, i + 60), had = [...new Set(this.topics().flatMap((t) => (t.subject && live.some((l) => l.topic === t.id) ? [t.subject] : [])))]
      const { topics } = await this.models.json({ role: 'gather', system: GATHER, signal: this.stop.signal, fresh: true, text: gatherMsg(had, part.map((t) => ({ name: t.name, line: live.find((l) => l.topic === t.id)?.line ?? '' }))) }, Gathered)
      await this.store.change((db) => { for (const { n, subject } of topics) { const t = part[n - 1], name = oneLine(subject).slice(0, 60); if (t && name) db.run('update topic set subject = ? where id = ?', had.find((h) => topicKey(h) === topicKey(name)) ?? name, t.id) } })
      this.changed()
    }
  }
  /** The messages it says it rests on that do have those words in them. What they highlighted in a PDF are the words of whoever wrote that, so no line rests on it. */
  private rests(n: Note, part: { u: Turn; text: string }[]): { u: Turn; quote: string }[] {
    const from = n.from.flatMap((f) => { const p = part[f.message - 1], quote = f.quote.trim(); return p && !pdfOf(p.u) && flat(quote).length > 2 && flat(p.text).includes(flat(quote)) ? [{ u: p.u, quote }] : [] })
    return THEIRS.has(n.kind) && !from.some((f) => f.u.by === 'me') ? [] : from
  }
  /** The lines of the five topics that this may be about. Those that came from this chat before are among them. */
  private near(chat: string, text: string, topics: Topic[]): Kept[] {
    const live = this.all().filter((l) => !l.until), said = new Set(stems(text))
    const score = (t: Topic) => { const own = live.filter((l) => l.topic === t.id), name = stems(t.name); return (own.some((l) => l.chat === chat) ? 100 : 0) + (name.length && name.every((w) => said.has(w)) ? 10 : 0) + Math.max(0, ...own.map((l) => { const w = stems(l.line); return w.length ? w.filter((x) => said.has(x)).length / w.length : 0 })) }
    const best = topics.map((t) => ({ t, s: score(t) })).filter((x) => x.s > 0.2).sort((a, b) => b.s - a.s).slice(0, 5)
    return best.flatMap(({ t }) => live.filter((l) => l.topic === t.id).slice(0, 20))
  }

  // ---------------------------------------------------------------- what there is

  topics(): Topic[] { return this.store.db.all<Topic>('select id, name, home, subject from topic order by made, rowid') }
  private stateOf(r: Row): State | null {
    if (r.made_by && this.store.undone(r.made_by)) return null
    return (r.state === 'fixed' || r.state === 'forgotten') && r.action && this.store.undone(r.action) ? (r.until_at ? 'retired' : 'live') : r.state
  }
  private rows(): { r: Row; state: State }[] { return this.store.db.all<Row>('select * from note order by from_at desc, n desc').flatMap((r) => { const state = this.stateOf(r); return state ? [{ r, state }] : [] }) }
  /** What they had forgotten line by line. It is not written again. */
  private gone(): Row[] { return this.rows().filter((x) => x.state === 'forgotten').map((x) => x.r) }
  /** Every line that counts or did once, the newest first. What does not rest on anything any more is not there. */
  all(/** Also those that tell of something they had Meno forget. */ hidden = false): Kept[] {
    const { memory } = this.notes, turns = new Map<string, string>(), sources = new Map<string, Source[]>()
    for (const s of this.store.db.all<Source>('select * from note_source')) sources.set(s.note, [...(sources.get(s.note) ?? []), s])
    const said = (s: Source): string => {
      const had = turns.get(s.turn)
      if (had !== undefined) return had
      const row = this.store.has(s.chat) ? this.store.db.get<{ data: string }>('select u.data from turn u join thread t on t.n = u.thread where u.id = ? and t.page = ?', s.turn, s.chat) : undefined, text = row ? flat(this.words(JSON.parse(row.data) as Turn)) : ''
      turns.set(s.turn, text)
      return text
    }
    const rows = this.rows(), by = new Map(rows.map((x) => [x.r.id, x]))
    const stands = (r: Row): boolean => { const all = sources.get(r.id) ?? []; return all.length > 0 && all.every((s) => said(s).includes(flat(s.quote))) }
    // What took its place may have gone with its chat. Then this one counts again.
    const back = (r: Row): boolean => { let x = r.replaced_by ? by.get(r.replaced_by) : undefined; while (x?.state === 'fixed' && x.r.replaced_by) x = by.get(x.r.replaced_by); return !x || (x.state !== 'forgotten' && !stands(x.r)) }
    return rows.flatMap(({ r, state }) => {
      if (state !== 'live' && state !== 'retired') return []
      // With one of the places it rests on forgotten, what the line says may be just that.
      if (!stands(r)) return []
      if (!hidden && ((r.by === 'meno' && memory.isForgotten(r.line)) || memory.cut(r.line, r.made_at) !== r.line || memory.hides(r.id, r.line, r.made_at))) return []
      return [{ id: r.id, topic: r.topic, kind: r.kind, line: r.line, at: r.from_at, until: state === 'retired' && !back(r) ? r.until_at : null, by: r.by, chat: sources.get(r.id)![0]!.chat }]
    })
  }
  /** For the Map and for Settings. */
  view(): Pick<Remembered, 'topics' | 'old'> {
    const places = this.places(), keys = new Set(places.map((p) => p.key)), names = new Map(places.map((p) => [topicKey(p.title), p.key])), all = this.all(), chats = new Map(this.store.chats().map((c) => [c.id, c.name]))
    return {
      topics: this.topics().flatMap((t) => {
        const lines = all.filter((l) => l.topic === t.id).map((l): RememberedLine => ({ id: l.id, kind: l.kind, line: l.line, at: l.at, until: l.until, by: l.by, chat: { id: l.chat, name: chats.get(l.chat) ?? 'A chat' } }))
        // A lesson that was made since stands on the Map under the same name.
        return lines.length ? [{ id: t.id, name: t.name, subject: t.subject, on: t.home && keys.has(t.home) ? t.home : names.get(topicKey(t.name)) ?? null, lines }] : []
      }),
      old: { left: this.old().length, reading: this.store.setting('jot.old') !== null },
    }
  }

  // ---------------------------------------------------------------- by hand

  private one(id: string): Kept {
    const l = this.all().find((x) => x.id === id)
    if (!l) throw new MenoError('NOT_FOUND', 'That line is not here any more.')
    return l
  }
  /** Their own words from here on. */
  async fix(id: string, text: string): Promise<{ text: string; action: string }> {
    const old = this.one(id), line = oneLine(text).slice(0, 300)
    if (!line) return this.forget(id)
    if (old.until) throw new MenoError('CONFLICT', 'That line does not count any more.')
    if (line === old.line) return { text: 'It says that already', action: '' }
    const what = 'Changed the line', action = await this.store.act(what, null, [{ op: 'none', page: '' }]), now = newId('l')
    await this.store.change((db) => {
      db.run("insert into note(id, topic, kind, line, from_at, made_at, by, made_by) select ?, topic, kind, ?, from_at, ?, 'me', ? from note where id = ?", now, line, this.at(), action, id)
      db.run('insert into note_source(note, chat, turn, quote) select ?, chat, turn, quote from note_source where note = ?', now, id)
      db.run("update note set state = 'fixed', action = ?, replaced_by = ? where id = ?", action, now, id)
    })
    this.changed()
    return { text: what, action }
  }
  async forget(id: string): Promise<{ text: string; action: string }> {
    this.one(id)
    const what = 'Forgot the line', action = await this.store.act(what, null, [{ op: 'none', page: '' }])
    await this.store.change((db) => db.run("update note set state = 'forgotten', action = ? where id = ?", action, id))
    this.changed()
    return { text: what, action }
  }
  /** The Map and Settings show it. */
  private changed(): void { this.store.tabs.all({ type: 'lines' }) }
}
