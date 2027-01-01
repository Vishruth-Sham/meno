/**
 * New notes. Each is a page of its own from the start. Meno gives it a name when they gave it none, and puts it in the
 * subject it belongs to when it was not begun in one. The words are never touched, and neither is a name or a place they chose.
 */
import { workOn } from '../traces/traces.ts'
import { z } from 'zod'
import type { TreeNode } from '../../shared/api.ts'
import { hashOf, newId } from '../ids.ts'
import { away, ModelError, type Gateway } from '../learn/gateway.ts'
import { bare } from '../search.ts'
import type { Sidebar } from '../sidebar.ts'
import type { Store } from '../store.ts'
import * as P from './prompts.ts'
import { SURE as SURELY } from '../settings.ts'

/** What Meno still has to do for a note. `seen` is what it said when that was last tried. */
type Todo = { name: boolean; place: boolean; tries: number; seen: string | null }
type All = Record<string, Todo>
/** What the notes were like that they moved, and between which subjects. */
export type Fix = { note: string; wrong: string | null; right: string }
export type Waits = { /** The note is still open, and nothing was typed for this long. */ quiet: number; /** It was left. */ left: number }

const KEY = 'newNotes', MADE = 'notesMade'
/** At this and above it goes in the subject, below it stays with the notes that are in none. */
export const SURE = SURELY.folder
/** How often a note is looked at before its place is left to them. */
const TRIES = 5
/** How long after a time that nothing came back the next try comes. After the last one it is named by its first words. */
const SLOW = [1, 5, 15].map((m) => m * 60_000)
const Placed = z.object({ name: z.string().nullish(), subject: z.number().nullish(), confidence: z.number().nullish() })
const single = (t: string): string => t.replace(/\s+/g, ' ').trim()
const same = (x: string): string => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

export class Fresh {
  private readonly timers = new Map<string, NodeJS.Timeout>()
  /** What waits until Claude can be asked. */
  private readonly held = new Map<string, () => void>()
  private readonly late = new Map<string, number>()
  /** For tests. */
  slow = SLOW
  private readonly wrote = new Map<string, number>()
  private readonly running = new Map<string, Promise<void>>()
  /** Asked for twice at once, it is still one note. */
  private beginning: Promise<unknown> = Promise.resolve()
  private closed = false
  constructor(private readonly store: Store, private readonly side: Sidebar, private readonly models: Gateway, private readonly fixes: () => Fix[], private readonly waits: Waits = { quiet: 45_000, left: 1500 }) {
    side.byHand = (pages) => this.theirs(pages)
    store.isFresh = (page) => page in this.all()
    store.tabs.onLeft = (page) => { if (page in this.all()) this.soon(page) }
  }
  /** The page an empty notebook begins with is a new note like any other: out of sight until something is on it. */
  async adopt(): Promise<void> {
    for (const p of this.store.all()) if (!p.role && p.kind === 'note' && !p.title && !p.text && p.created === p.changed && !this.store.boardOf(p.id) && !(p.id in this.all())) await this.keep(p.id, { name: true, place: true, tries: 0, seen: null })
  }
  /** At launch. */
  settle(): void { for (const page of Object.keys(this.all())) this.soon(page) }
  async close(): Promise<void> {
    this.closed = true
    for (const t of this.timers.values()) clearTimeout(t)
    this.timers.clear()
    for (const stop of this.held.values()) stop()
    await Promise.all(this.running.values())
  }
  /** Everything that is due is done now. For tests. */
  async idle(): Promise<void> { for (const page of [...this.timers.keys()]) await this.look(page); await Promise.all(this.running.values()) }

  private all(): All { return this.store.setting<All>(KEY) ?? {} }
  private keep(page: string, to: Todo | null): Promise<void> {
    return this.store.change(() => { const all = this.all(); if (to) all[page] = to; else delete all[page]; this.store.keepSetting(KEY, all); if (to && !this.made().includes(page)) this.store.keepSetting(MADE, [...this.made(), page]) })
  }
  /** They put it somewhere, so that is where it stays. */
  private async theirs(pages: string[]): Promise<void> {
    for (const page of pages) { const t = this.all()[page]; if (t?.place) await this.keep(page, t.name ? { ...t, place: false } : null) }
  }
  /** The subject that a note begun on this page belongs to. */
  homeOf(page: string | null): string | null { return page && this.store.has(page) ? this.side.folderOf(page)?.id ?? null : null }

  /** A lesson that is in no subject is a place too: what is begun on it, or on a page under it, stays beside it. */
  private withLesson(page: string | null): boolean {
    const all = new Map(this.store.all().map((p) => [p.id, p]))
    for (let p = page ? all.get(page) : undefined; p; p = p.parent ? all.get(p.parent) : undefined) if (p.kind === 'lesson') return true
    return false
  }
  /** An empty note to write on. One that was begun and never written on is used again. */
  begin(at: { folder?: string | null; on?: string | null; tab?: string | null }): Promise<string> {
    const p = this.beginning.then(() => this.empty(at))
    this.beginning = p.catch(() => {})
    return p
  }
  private async empty({ folder = null, on = null, tab = null }: { folder?: string | null; on?: string | null; tab?: string | null }): Promise<string> {
    const home = folder ?? this.homeOf(on), place = !home && !this.withLesson(on), had = Object.keys(this.all()).find((p) => this.store.isBlank(p) && !this.store.tabs.elsewhere(p, tab))
    if (had) {
      if ((this.side.folderOf(had)?.id ?? null) !== home) await this.side.quietly(had, home)
      await this.keep(had, { name: true, place, tries: 0, seen: null })
      return had
    }
    const id = home ? await this.side.createIn(home, '', null) : await this.store.createPage('')
    await this.keep(id, { name: true, place, tries: 0, seen: null })
    return id
  }
  /** Words that they had kept as a note. It has its name and its place when this is done, if a model could be asked. */
  async make(text: string, { folder = null, title = '', entry = null, id = newId('p'), stay = false }: { /** It is in no folder until they ask for that. */ stay?: boolean; folder?: string | null; title?: string; entry?: string | null; id?: string } = {}): Promise<string> {
    if (!this.store.has(id)) await this.store.act('Made a note', id, () => this.side.making(id, title, text, { folder }), entry)
    await this.keep(id, { name: !title, place: !folder && !stay, tries: 0, seen: null })
    await this.look(id)
    return id
  }
  /** Only a name is wanted: they said where it goes. */
  async name(page: string): Promise<void> { await this.keep(page, { name: true, place: false, tries: 0, seen: null }); await this.look(page) }
  /** Every page that began as a new note, the oldest first. */
  made(): string[] { return this.store.setting<string[]>(MADE) ?? [] }
  /** Where it is, in words. */
  where(page: string): string {
    const title = this.store.all().find((p) => p.id === page)?.title, folder = this.side.folderOf(page)?.name
    return `${title ? `“${title}”` : 'a note'}${folder ? ` in ${folder}` : ''}`
  }

  /** It is out of the trash again. */
  back(page: string): void { if (page in this.all()) this.soon(page) }
  /** Something was typed on it. */
  typed(page: string): void { if (!(page in this.all())) return; this.wrote.set(page, Date.now()); this.soon(page) }
  private soon(page: string, ms?: number): void {
    if (this.closed) return
    clearTimeout(this.timers.get(page))
    const open = !!this.store.tabs.owner(page), since = Date.now() - (this.wrote.get(page) ?? 0)
    const t = setTimeout(() => void this.look(page), ms ?? (open ? Math.max(this.waits.left, this.waits.quiet - since) : this.waits.left))
    t.unref()
    this.timers.set(page, t)
  }
  private look(page: string): Promise<void> { return workOn(this.models.traces, { page }, () => this.lookAt(page)) }
  private lookAt(page: string): Promise<void> {
    clearTimeout(this.timers.get(page))
    this.timers.delete(page)
    this.held.get(page)?.()
    this.held.delete(page)
    const now = this.running.get(page)
    if (now) return now.then(() => { if (page in this.all()) this.soon(page) })
    const p = this.work(page).catch((e: unknown) => { if (!this.closed && !(e instanceof ModelError)) console.error('new note:', (e as Error).stack) }).finally(() => { this.running.delete(page) })
    this.running.set(page, p)
    return p
  }
  private read(page: string): { title: string; words: string; drawn: boolean; hash: string } {
    const { title, text } = this.store.read(page), words = bare(text.replace(/!\[[^\]]*\]\(board:\w+\)/g, '')).trim()
    return { title: single(title), words, drawn: text.includes('](board:'), hash: hashOf(`${title}\n${text}`) }
  }
  /** What is left to do. They may have named it or put it somewhere themselves. */
  private todo(page: string): Todo | null {
    const t = this.all()[page]
    if (!t || !this.store.has(page)) return null
    const p = this.store.all().find((x) => x.id === page)!
    return { ...t, name: t.name && !p.title.trim(), place: t.place && !p.parent && !this.side.folderOf(page) }
  }
  private async work(page: string): Promise<void> {
    if (this.closed || !this.store.has(page)) return
    const t = this.todo(page)
    if (!t?.name && !t?.place) return this.keep(page, null)
    const was = this.read(page)
    if (this.store.isBlank(page) || was.hash === t.seen) return
    // Only a drawing, or a sign or two: there is nothing to go by.
    if (this.store.tabs.typing(page)) { this.soon(page, this.waits.quiet); return }
    const subjects = this.subjects()
    let got: z.infer<typeof Placed>
    try {
      if ((!was.words && !was.title) || (!t.name && !subjects.length)) got = {}
      else got = await this.models.json({ role: 'filer', system: P.NEW_NOTE, text: P.newNoteMsg(subjects, this.fixes(), was.title, was.words) }, Placed)
    } catch (e) {
      if (!(e instanceof ModelError) || this.closed || e.why === 'cancelled') throw e
      if (away(e)) { this.held.get(page)?.(); this.held.set(page, this.models.later(e, () => { this.held.delete(page); this.soon(page) })); return }
      const n = this.late.get(page) ?? 0
      if (e.why === 'timeout' && n < this.slow.length) { this.late.set(page, n + 1); this.soon(page, this.slow[n]); return }
      // One that no model can make sense of still gets a name.
      got = {}
    }
    this.late.delete(page)
    if (this.closed || !this.store.has(page)) return
    // They went on with it meanwhile, so it is looked at again when they are done.
    if (this.read(page).hash !== was.hash || this.store.tabs.typing(page)) { this.soon(page); return }
    const to = (got.confidence ?? 1) >= SURE ? subjects[(got.subject ?? 0) - 1]?.id ?? null : null
    let now = this.todo(page)
    if (now?.name) await this.store.nameIt(page, this.free(single(got.name ?? '').replace(/^["“'#*\s]+|["”'*.\s]+$/g, '').slice(0, 80) || begins(was.words, was.drawn)))
    now = this.todo(page)
    if (now?.place && to && this.store.view()?.groups.some((g) => g.id === to)) await this.side.quietly(page, to)
    now = this.todo(page)
    const tries = t.tries + 1
    await this.keep(page, now?.place && tries < TRIES ? { ...now, tries, seen: this.read(page).hash } : null)
  }
  private subjects(): { id: string; name: string; pages: string[] }[] {
    const all = (n: TreeNode[]): string[] => n.flatMap((x) => [x.title, ...all(x.children)])
    return (this.side.shown()?.groups ?? []).map((g) => ({ id: g.id, name: this.side.path(g.id), pages: all(g.pages).filter(Boolean) }))
  }
  /** No two pages have one name, because they are asked for by it. */
  private free(name: string): string {
    const all = new Set(this.store.all().filter((p) => p.role !== 'chat').map((p) => same(p.title))), lesson = this.store.all().some((p) => p.kind === 'lesson' && same(p.title) === same(name))
    const first = lesson ? `${name} notes` : name
    for (let n = 1; ; n++) { const x = n === 1 ? first : `${first} ${n}`; if (!all.has(same(x))) return x }
  }
}
/** The first words of it, for when there is no better name. */
function begins(words: string, drawn: boolean): string {
  const first = single(words.split('\n').find((l) => l.trim()) ?? '').replace(/^[#>*\-\s]+/, '')
  return !first && drawn ? 'Drawing' : first.length > 40 ? first.slice(0, 40).replace(/\s\S*$/, '') : first || 'Note'
}
