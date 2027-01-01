/** What the teacher keeps: entries, the record, ideas, lessons and conversations. All writing goes through the Store. */
import type { Db } from '../db.ts'
import { newId } from '../ids.ts'
import { readLesson, writeLesson } from './rows.ts'
import { Side, writeSide, type Thread, type Turn } from '../side.ts'
import type { Store } from '../store.ts'
import { Idea, Lesson, type Event, type Exercise, type State } from './types.ts'

/** Longer lines are kept by themselves. */
export const LONG = 2000
/** Under which name the words are kept that must not stay for ever. They are in no history and in no copy as files. */
export const pasteOf = (entry: string): string => `.meno/local/pastes/${entry}.md`
/** Something that was typed, and what became of it. */
export type Entry = { id: string; at: string; text?: string; textRef?: string; via: Via; ctx: { page: string; /** The whiteboard it was typed at. */ board?: string | null; /** The page of the lesson that was in view. */ section?: string; /** Typed where nothing Meno said was in sight. */ unseen?: true }; takenAs?: string
  /** The page a note went to, and the idea it is about. */
  filed?: { page: string; idea: string | null }
  /** Still to be looked at, as what. `filing` is the page it was on its way to. */
  waits?: 'note' | 'about_me' | 'read' | null; filing?: string | null; tries?: number; triedAt?: string
  /** Said to a persona on a whiteboard, so nothing in it is kept about them. */
  persona?: boolean
  /** About their own notes, so it is not one of them. */
  own?: boolean; forgotten?: boolean
  /** The lines about them to keep of it, when that is not all of it. */
  says?: string[]
  /** It is a thought too, and is filed as one once what it tells about them is kept. */
  thought?: boolean
  /** The lines about them that it told. */
  told?: string[]
  /** The action that made Meno forget it. Taken back, it counts again. */
  forgotBy?: string
  /** Actions that took the note to another page after it was filed. One that was undone does not count. */
  moves?: { action: string; to: string }[] }
/** An event before it has an id and a time. */
export type NewEvent = Event extends infer E ? (E extends Event ? Omit<E, 'id' | 'at'> : never) : never

export type Via = 'typed' | 'button' | 'voice'
/** `on`: the board it was asked on, and what was meant there. `apart`: what is shown in place of words that are not kept for ever. */
export type Aside = { /** What stands with it besides its words. */ bits?: { kind: string }[]; on?: { board: string; selection: string[] } | null; apart?: string | null; section?: string | null; unseen?: boolean }
export class Files {
  private readonly log: Event[]
  /** The record. A correction that was taken back with "undo that" is not in it. */
  get events(): Event[] {
    return this.log.some((e) => (e.type === 'recheck' || e.type === 'result_void') && e.action && this.store.undone(e.action)) ? this.log.filter((e) => !((e.type === 'recheck' || e.type === 'result_void') && e.action && this.store.undone(e.action))) : this.log
  }
  readonly entries = new Map<string, Entry>()
  ideas: Idea[]
  private readonly lessons = new Map<string, Lesson>()

  constructor(readonly store: Store, readonly now: () => number) {
    const all = <T>(table: string, order = 'n') => store.db.all<{ data: string }>(`select data from ${table} order by ${order}`).map((r) => JSON.parse(r.data) as T)
    this.log = all<Event>('event')
    for (const e of all<Entry>('entry')) this.entries.set(e.id, e)
    this.ideas = all<unknown>('idea', 'place').flatMap((i) => Idea.safeParse(i).data ?? [])
  }
  private at = (): string => new Date(this.now()).toISOString()
  private keep(db: Db, e: Entry): void {
    db.run('insert into entry(id, data) values (?, ?) on conflict(id) do update set data = excluded.data', e.id, JSON.stringify(e))
    db.after(() => this.entries.set(e.id, e))
  }
  /** All that was typed, also when it was too long to stand with the others. Null when it has been deleted. */
  wordsOf(entry: string): string | null {
    const e = this.entries.get(entry)
    return !e ? null : e.textRef ? this.store.text(e.textRef) : e.text ?? null
  }

  /** Save what was typed, and show it on the page, before anything is made of it. `apart` is shown for words that are not kept for ever. */
  async entry(page: string, thread: string | null, text: string, via: Via, { on = null, apart = null, section = null, unseen = false, bits }: Aside = {}): Promise<{ entry: string; thread: string; turn: string }> {
    const entry = newId('e'), turn = newId('u')
    const at = this.at()
    const long = apart !== null || text.length > LONG ? pasteOf(entry) : null
    const words = long ? { textRef: long } : { text }
    const side = this.store.side(page)
    const into = side.threads.find((t) => t.id === thread) ?? { id: newId('t'), anchor: { after: 'end' }, session: null, pending: null, turns: [] }
    await this.store.change((db) => {
      if (long) db.run('insert into blob(id, body) values (?, ?)', long, text)
      const line = { id: entry, at, ...words, via, ctx: { page, board: on?.board ?? null, selection: on?.selection ?? null, ...(unseen && { unseen }), ...(section !== null && { section }) } }
      this.keep(db, line)
      if (via === 'button') return
      const now = this.store.side(page)
      const mine: Turn = { id: turn, by: 'me', at, entry, text: apart ?? (long ? `${text.slice(0, 280)}…` : text), ...(long && { textRef: long }), ...(apart !== null && { pasted: text.trim().split('\n').filter((l) => l.trim()).length }), ...(section !== null && { section }), ...(bits && { bits }) }
      const next: Side = { ...now, threads: now.threads.some((t) => t.id === into.id) ? now.threads.map((t) => (t.id === into.id ? { ...t, turns: [...t.turns, mine] } : t)) : [...now.threads, { ...into, turns: [mine] }] }
      writeSide(db, page, Side.parse(next))
    })
    return { entry, thread: into.id, turn }
  }
  /** Take the words out of an entry, which is kept for ever, and keep them apart until they are settled. */
  async apart(entry: string): Promise<void> {
    const e = this.entries.get(entry), text = this.wordsOf(entry)
    if (!e || e.textRef || text === null) return
    const textRef = pasteOf(entry)
    await this.store.change((db) => {
      db.run('insert into blob(id, body) values (?, ?) on conflict(id) do update set body = excluded.body', textRef, text)
      const next = { ...this.entries.get(entry)!, textRef }
      delete next.text
      this.keep(db, next)
    })
  }
  took(entry: string, what: Record<string, unknown>): Promise<void> {
    return this.store.change((db) => { const had = this.entries.get(entry); if (had) this.keep(db, { ...had, ...what }) })
  }

  /** All the lines of one turn in one write. */
  record(...lines: NewEvent[]): Promise<Event[]> {
    const done = lines.map((l) => ({ id: newId('ev'), at: this.at(), ...l }) as Event)
    return this.store.change((db) => { for (const e of done) db.run('insert into event(data) values (?)', JSON.stringify(e)); db.after(() => this.log.push(...done)); return done })
  }
  /** Nothing that was said on this page is kept, neither here nor among what was typed. */
  forget(page: string): Promise<void> {
    return this.store.change((db) => {
      const typed = [...this.entries.values()].filter((e) => e.ctx?.page === page)
      writeSide(db, page, { threads: [] })
      for (const e of typed) { if (e.textRef) db.run('delete from blob where id = ?', e.textRef); db.run('delete from entry where id = ?', e.id) }
      db.after(() => { this.store.onGone({ pages: [page] }); for (const e of typed) this.entries.delete(e.id); db.flush() })
    })
  }
  thread(page: string, id: string): Thread | undefined { return this.store.side(page).threads.find((t) => t.id === id) }
  /** Everything said on a page, oldest first, whatever conversation it is in. */
  turns(page: string): (Turn & { thread: string })[] {
    return this.store.side(page).threads.flatMap((t) => t.turns.map((u) => ({ ...u, thread: t.id }))).sort((a, b) => a.at.localeCompare(b.at))
  }
  /** A reply goes right after what it answers, also when more was typed in the meantime. */
  async say(page: string, thread: string, turn: Omit<Turn, 'id' | 'at' | 'by'>, session: string | null, at = this.at()): Promise<string> {
    const id = newId('u')
    const said: Turn = { ...turn, id, by: 'meno', at } as Turn
    await this.store.changeSide(page, (s) => ({ ...s, threads: s.threads.some((t) => t.id === thread)
      ? s.threads.map((t) => { if (t.id !== thread) return t; const i = t.turns.findLastIndex((u) => !!u.entry && u.entry === said.entry); const at = i < 0 ? t.turns.length : i + 1; return { ...t, session: session ?? t.session, turns: [...t.turns.slice(0, at), said, ...t.turns.slice(at)] } })
      : [...s.threads, { id: thread, anchor: { after: 'end' }, session, pending: null, turns: [said] }] }))
    return id
  }

  /** Change the newest reply that is like that. */
  async changeTurn(page: string, like: (u: Turn) => boolean, to: (u: Turn) => Turn): Promise<void> {
    const id = this.turns(page).findLast((u) => u.by === 'meno' && !u.removed && like(u))?.id
    if (id) await this.store.changeSide(page, (s) => ({ ...s, threads: s.threads.map((t) => ({ ...t, turns: t.turns.map((u) => (u.id === id ? to(u) : u)) })) }))
  }

  lesson(page: string): Lesson {
    const had = this.lessons.get(page)
    if (had) return had
    const raw = readLesson(this.store.db, page)
    const read = raw === null ? null : Lesson.safeParse(raw)
    if (read && !read.success) this.store.db.problems.push(`The lesson on this page could not be read (${page}).`)
    const l = read?.data ?? Lesson.parse({ v: 1, topic: page })
    // One that could not be read is not remembered, so it is never written over.
    if (!read || read.success) this.lessons.set(page, l)
    return l
  }
  async putLesson(page: string, change: (l: Lesson) => Lesson): Promise<void> {
    await this.store.change((db) => {
      const next = Lesson.parse(change(this.lesson(page)))
      if (!this.lessons.has(page)) return
      writeLesson(db, page, next)
      db.after(() => this.lessons.set(page, next))
    })
  }
  async addIdeas(...ideas: Idea[]): Promise<void> {
    const unknown = () => ideas.filter((i) => !this.ideas.some((h) => h.id === i.id))
    if (!unknown().length) return
    await this.store.change((db) => {
      // Somebody else may have added one of them while this waited.
      const fresh = unknown()
      for (const [i, x] of fresh.entries()) db.run('insert into idea(id, place, data) values (?, ?, ?)', x.id, this.ideas.length + i, JSON.stringify(x))
      db.after(() => { this.ideas = [...this.ideas, ...fresh] })
    })
  }
  exercise(page: string, id: string | null): Exercise | null {
    if (!id) return null
    // One of another page's lesson, asked here. It keeps that name, so that it is known again.
    const [from, own] = id.split('/')
    if (own) { const x = this.store.has(from!) ? this.exercise(from!, own) : null; return x && { ...x, id } }
    const l = this.lesson(page)
    return l.exercises[id] ?? Object.values(l.adhoc).flat().find((x) => x.id === id) ?? null
  }
  /** Exercises the learner has been asked on this page. */
  asked(page: string): Set<string> {
    return new Set([...this.store.side(page).threads.flatMap((t) => t.turns.flatMap((u) => (u.asks ? [u.asks] : []))), ...this.lastAsked(page).keys()])
  }
  /** When each question of this page's lesson was last asked, on whatever page. */
  lastAsked(page: string): Map<string, string> {
    const out = new Map<string, string>()
    for (const e of this.log) {
      if (!('next' in e) || !e.next.now) continue
      const [from, own] = e.next.now.includes('/') ? e.next.now.split('/') : [e.next.page, e.next.now]
      if (from === page) out.set(own!, e.at)
    }
    return out
  }
  laterPoints(s: State): { id: string; text: string }[] {
    return s.chain.flatMap((id) => this.exercise(s.page, id)?.rubric.essential.map((p) => ({ id: `${id}:${p.id}`, text: p.text })) ?? [])
  }
}
