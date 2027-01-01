/**
 * What happens to the learner's notes. Models only choose: which page, which passage, which
 * order. Code moves the text, so no word of a note is ever changed or lost on the way.
 */
import { forNobody, workOn } from '../traces/traces.ts'
import { z } from 'zod'
import type { BoxEvent, Folders, Hit, RecentRow, Talk, TreeNode } from '../../shared/api.ts'
import { applyOp, blocks, lessonRegion, type PageOp } from '../../shared/pageOps.ts'
import { MenoError } from '../errors.ts'
import { newId } from '../ids.ts'
import { LONG, type Entry, type Files } from '../learn/files.ts'
import { readBoard } from '../boards/rows.ts'
import { away, ModelError, type Gateway } from '../learn/gateway.ts'
import type { Scene } from '../../shared/board/ask.ts'
import { deriveRecord } from '../learn/record.ts'
import { teaches } from '../learn/types.ts'
import { bare } from '../search.ts'
import { inWords, pdfOf } from '../pdf.ts'
import type { Thread } from '../side.ts'
import { Sidebar } from '../sidebar.ts'
import type { Act, Group, Store, View } from '../store.ts'
import { START, adding, alike, answerTo, sure, linesOf, listed, marked, oneLine, remarked, sorted, stems, type Item, type Line } from './about.ts'
import { Memory, asGone } from './memory.ts'
import { topicKey } from '../lessons/jobs.ts'
import { Fresh, type Fix, type Waits } from './fresh.ts'
import * as P from './prompts.ts'
import { prompt } from '../prompts.ts'
import { NOTES, SURE as SURELY } from '../settings.ts'

const Them = prompt('shared/about-them')

type List = { items: Item[]; goal: boolean; more: number; forgot?: string[]; own?: string[]; parts?: string[] }
/** The box entry a reply belongs to. */
export type Asked = { entry: string; page: string; thread: string; text: string; signal: AbortSignal; emit: (e: BoxEvent) => void
  /** Told what would have been said, in place of saying it. */
  hear?: (parts: string[]) => void
  /** In a chat: the whiteboard made there that fills the screen, on which this was typed. It may do what a whiteboard may. */
  over?: string
  /** In a chat: the page that is open beside it. */
  beside?: string
  /** In a chat beside a lesson: the page of it that is in view, by its heading. */
  section?: string
  /** What they have marked on the page. */
  picked?: string
  /** The whiteboard that is open there, as it stands. */
  scene?: Scene }

/** Kept like a paste: in no history, and gone for good once it is settled. */
const listPath = (entry: string) => `.meno/local/imports/${entry}.json`
const FIXES = NOTES.moved
/** How often a line that no model can make sense of is read again. */
const AGAIN = 3
const PASSAGES = NOTES.passages
const WAITS = [60_000, 5 * 60_000]
/** After typing on the page about them has been quiet for this long, new lines are read. */
const SETTLED_MS = 4000
const WEEK_MS = 7 * 24 * 3600_000
/** More than this in one call would not be read properly. */
const MERGE_MOST = NOTES.merge

const Shelved = z.object({ on: z.array(z.string().nullable()).nullish(), subject: z.number().nullish(), name: z.string().nullish(), confidence: z.number() })
/** Sure enough to put a lesson in a subject. */
const SURE = SURELY.folder
/** Where words go: a page, or one that is still to be made. `after` is the lesson it stands beside. */
type Goes = { page: string; idea: null } | { name: string; folder: string | null; after?: string }
const About = z.object({ kind: z.enum(['teach', 'background', 'claim', 'plan', 'other']), pictures: z.enum(['off', 'on']).nullish().catch(null), subject: z.string().nullish(), knows: z.boolean().nullish(), replaces: z.number().nullish() })
const Order = z.object({ do: z.enum(['merge', 'folders', 'no_folders', 'rename', 'move', 'new_page', 'trash', 'belongs', 'forget', 'about', 'none']), pages: z.array(z.number()).nullish().transform((p) => p ?? []), to: z.number().nullish(), title: z.string().nullish(), words: z.string().nullish(), lines: z.array(z.number()).nullish().transform((l) => l ?? []), sure: z.number().nullish().transform((n) => n ?? 1) })
/** The folder something goes in, or the name of one that is still to be made. */
export type Shelf = { id: string; name: string } | { id: null; name: string }
/** An order with the pages it means, so that it still means them when "yes" comes later. */
export type Doing = { do: z.infer<typeof Order>['do'] | 'trash_folder' | /** In a folder, which is made for it when `title` says a name. `to`: the folder, or the one the new one goes in. */ 'place'; pages: string[]; to: string | null; title: string | null; words: string; lines: string[]; ask: string
  /** For the trash: the folders that go too, and in a sentence what is left alone. */
  folders?: string[]; stays?: string
  /** How each page was when they were asked. */
  seen?: Record<string, string> }
const Profile = z.object({ items: z.array(z.object({ text: z.string(), kind: z.string(), basis: z.string(), quote: z.string().nullish().transform((q) => q ?? null), subject: z.string().nullish().transform((q) => q ?? null), knows: z.boolean().nullish().transform((q) => q ?? null), pictures: z.enum(['off', 'on']).nullish().catch(null).transform((q) => q ?? null), against: z.number().nullish().transform((q) => q ?? null), forgot: z.boolean().nullish().transform((q) => !!q) })) })

const NAMES = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
const many = (n: number, one: string, more = `${one}s`): string => `${NAMES[n] ?? n} ${n === 1 ? one : more}`
const upper = (t: string): string => t.slice(0, 1).toUpperCase() + t.slice(1)
const named = (t: string): string => t || 'Untitled'
export const listing = (all: string[]): string => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`)
const single = (t: string): string => t.replace(/\s+/g, ' ').trim()
/** A note may not carry marks of Meno's own into a page. */
export const asNote = (t: string): string => t.replace(/<!--(\s*\/?meno:)/g, '<! --$1').trim()
const SMALL = /^(the|and|for|from|with|about|that|this|what|when|where|which|did|does|have|had|has|was|were|are|you|your|mine|any|all|write|wrote|written|note|notes|noted|down|say|said|show|find|something|anything|ever|into|page|pages)$/
const content = (t: string): string[] => (t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 2 && !SMALL.test(w))
const stem = (w: string): string => (w.length > 4 ? w.replace(/(ies|es|s|ing|ed)$/, '') : w)

export class Notes {
  private readonly behind = new Set<Promise<unknown>>()
  private line: Promise<unknown> = Promise.resolve()
  private readonly queued = new Set<string>()
  private again: NodeJS.Timeout | null = null
  /** What waits until Claude can be asked, by why it could not. */
  private readonly held = new Map<string, () => void>()
  /** How often a line on the page about them could not be read. */
  private readonly misread = new Map<string, number>()
  /** For tests. */
  waits = WAITS
  private settling: NodeJS.Timeout | null = null
  private closed = false

  readonly side: Sidebar
  readonly memory: Memory
  /** Their new notes, each a page of its own. */
  readonly fresh: Fresh
  /** The lines on the page about them, from before they began to type on it. */
  private before: Line[] | null = null
  /** Puts a whiteboard in a page. */
  onBoard: (board: string, page: string, entry: string) => Promise<void> = async () => {}
  constructor(private readonly store: Store, private readonly files: Files, private readonly models: Gateway, private readonly now: () => number, private readonly settledMs = SETTLED_MS,
    /** Reads a line again that no model could read when it was typed. */
    private readonly sort: (text: string, page: string) => Promise<string> = async () => 'note', waits?: Waits) {
    this.side = new Sidebar(store)
    this.fresh = new Fresh(store, this.side, models, () => this.fixes(), waits)
    this.memory = new Memory(store, files, models, now, { lines: () => this.lines(), claims: () => this.claims(), page: () => this.aboutPage(), today: () => this.today(), changed: (page) => this.changed(page), done: async (e) => { if (e.takenAs === 'about_me') await this.unshow(e); else this.changed(e.ctx.page) } })
    store.onWrote = (page, was, by) => {
      this.fresh.typed(page)
      if (page !== store.withRole('about')) return
      const old = linesOf(was)
      if (by === 'me') this.before ??= old
      // What Meno changed meanwhile was not taken off by them.
      else if (this.before) { const now = new Set(this.lines().map((l) => l.words)), gone = new Set(old.map((l) => l.words).filter((w) => !now.has(w))); this.before = this.before.filter((l) => !gone.has(l.words)) }
      this.readSoon()
    }
  }
  /** Whatever is under way stops at its next step. */
  async close(): Promise<void> {
    this.closed = true
    for (const t of [this.again, this.settling]) if (t) clearTimeout(t)
    for (const stop of this.held.values()) stop()
    await Promise.all(this.behind)
    await this.fresh.close()
    await this.memory.close()
  }
  /** When everything that was started is done. For tests. */
  async idle(): Promise<void> {
    if (this.settling) { clearTimeout(this.settling); this.settling = null; this.do(() => this.readPage()) }
    while (this.behind.size || this.memory.busy) { await Promise.all(this.behind); await this.memory.idle() }
    await this.fresh.idle()
  }
  /** One thing at a time, in the order it was typed. Nobody waits for it, so nothing it runs into may be thrown at anybody. */
  private do<T>(work: () => Promise<T>): Promise<T | undefined> {
    const p = this.line.then(() => (this.closed ? undefined : work())).catch((e: unknown) => {
      if (!(e instanceof ModelError) && !(e instanceof MenoError) && !this.closed) console.error('notes:', (e as Error).stack)
      return undefined
    }).finally(() => { this.behind.delete(p) })
    this.line = p
    this.behind.add(p)
    return p
  }
  private changed(page: string): void { this.store.tabs.all({ type: 'talk', page }) }
  plainTitle(page: string): string { return this.store.all().find((p) => p.id === page)?.title ?? '' }
  title(page: string): string { return named(this.store.all().find((p) => p.id === page)?.title ?? '') }
  private async tell(t: Asked, parts: string[], more: Record<string, unknown> = {}): Promise<void> {
    if (t.hear) { t.hear(parts); return }
    await this.files.say(t.page, t.thread, { text: parts, entry: t.entry, move: 'line', exercise: null, ...more }, null)
    t.emit({ type: 'reply', parts })
  }

  // ---------------------------------------------------------------- at launch, and when a model is back

  async settle(): Promise<void> {
    this.memory.settle()
    for (const e of [...this.files.entries.values()]) {
      if (e.via === 'button') continue
      const words = this.files.wordsOf(e.id)
      if (words === null) continue
      // A pasted profile with no list standing for it is not kept.
      if (this.keptApart(e, words)) { if (!this.threadWith(e.ctx.page, e.id)) await this.forgetPaste(e.id); continue }
      // Stopped before anybody could say what it is.
      if (!e.takenAs && !e.waits && !e.filed && !e.persona && this.store.has(e.ctx.page) && this.standsAlone(e) && !this.answering(e)) await this.files.took(e.id, { waits: 'read' })
    }
    for (const e of this.files.entries.values()) if (e.waits) this.look(e.id)
    this.fresh.settle()
    this.sweep()
    if (this.store.withRole('about')) this.do(() => this.readPage())
  }
  /** One taken out of the log, and not a long line that somebody once typed. */
  private keptApart(e: Entry, words: string): boolean {
    if (!e.textRef || !this.store.has(e.ctx.page)) return false
    return words.length <= LONG || this.files.turns(e.ctx.page).some((u) => u.by === 'me' && u.entry === e.id && u.text === PASTED)
  }
  /** Typed under a question of Meno's, so it may be the answer to it and is left there. */
  private answering(e: Entry): boolean {
    const turns = this.store.side(e.ctx.page).threads.find((t) => t.turns.some((u) => u.entry === e.id))?.turns ?? []
    return !!turns[turns.findIndex((u) => u.entry === e.id) - 1]?.asks
  }
  /** Shown where it was typed, and not replied to. */
  private standsAlone(e: Entry): boolean {
    const here = this.files.turns(e.ctx.page).filter((u) => u.entry === e.id && !u.removed)
    return here.some((u) => u.by === 'me') && !here.some((u) => u.by === 'meno')
  }
  /** `tries`: how often it has failed. */
  private later(e: ModelError, tries = 1): void {
    if (this.closed || e.why === 'cancelled') return
    const again = () => { for (const x of this.files.entries.values()) if (x.waits && x.waits !== 'about_me') this.look(x.id); this.do(() => this.readPage()) }
    if (away(e)) { if (!this.held.has(e.why)) this.held.set(e.why, this.models.later(e, () => { this.held.delete(e.why); again() })); return }
    if (this.again) return
    this.again = setTimeout(() => { this.again = null; forNobody(again) }, this.waits[Math.min(tries, this.waits.length) - 1])
    this.again.unref()
  }

  // ---------------------------------------------------------------- what was typed in the box, once it is known what it is

  /** `read`: nobody could say yet what it is. `note`: they said that it is one, and it becomes a page of its own. */
  async keep(entry: string, as: 'note' | 'about_me' | 'read'): Promise<void> {
    if (as === 'about_me') return this.memory.keep(entry)
    await this.files.took(entry, { waits: as, tries: 0 })
    this.look(entry)
  }
  private look(entry: string): void { workOn(this.models.traces, { entry, page: this.files.entries.get(entry)?.ctx.page ?? null }, () => this.lookAt(entry)) }
  private lookAt(entry: string): void {
    if (this.files.entries.get(entry)?.waits === 'about_me') { this.memory.look(entry); return }
    if (this.queued.has(entry)) return
    this.queued.add(entry)
    this.do(async () => {
      this.queued.delete(entry)
      const e = this.files.entries.get(entry), text = this.files.wordsOf(entry)
      if (!e?.waits) return
      if (text === null) return this.files.took(entry, { waits: null })
      try {
        let as = e.waits
        if (as === 'read') {
          const kind = await this.sort(text, e.ctx.page)
          // Anything else is read this once and left where it is.
          const next = kind === 'about_me' ? kind : null
          await this.files.took(entry, { waits: next, takenAs: kind, by: 'later' })
          if (kind === 'profile_import') {
            const thread = this.store.has(e.ctx.page) && this.store.side(e.ctx.page).threads.find((x) => x.turns.some((u) => u.entry === entry))
            if (thread) { await this.profile({ entry, page: e.ctx.page, thread: thread.id, text, signal: new AbortController().signal, emit: () => {} }); this.changed(e.ctx.page) }
          }
          if (!next) return
          as = next
        }
        if (as === 'about_me') { this.memory.look(entry); return }
        await this.asNew(e, text)
      } catch (x) {
        if (x instanceof ModelError) {
          // One that a model cannot make sense of is not tried for ever. It stays where it was typed.
          if (this.closed) return
          if (away(x) || x.why === 'cancelled') return this.later(x)
          const tries = x.never ? AGAIN : (e.tries ?? 0) + 1
          await this.files.took(entry, { tries, ...(tries >= AGAIN && { waits: null }) })
          if (tries < AGAIN) this.later(x, tries)
          return
        }
        throw x
      }
    })
  }
  /** Something typed in the box becomes a note of its own: in the subject of the page it was typed on, or else where it belongs. */
  private async asNew(e: Entry, text: string): Promise<string> {
    // Meno may have been stopped between making it and saying so.
    const page = e.filing ?? newId('p')
    if (!e.filing) await this.files.took(e.id, { filing: page })
    await this.fresh.make(asNote(text), { folder: this.fresh.homeOf(e.ctx.page), entry: e.id, id: page })
    await this.files.took(e.id, { filed: { page, idea: null }, filing: null, waits: null })
    await this.unshow(e)
    return page
  }
  /** The page that something typed in a chat is on now. */
  keptOn(e: Entry): string | null { const at = this.where(e); return at && this.store.has(at) ? at : e.takenAs === 'about_me' ? this.store.withRole('about') : null }
  /** Where a note is now, with what was moved since and not taken back. */
  where(e: Entry): string | null { return e.moves?.findLast((m) => !this.store.undone(m.action))?.to ?? e.filed?.page ?? null }
  /** Their own page beside a lesson, there already or not. */
  ofLesson(lesson: string): Goes { return this.free(`${this.title(lesson)} notes`, this.side.folderOf(lesson)?.id ?? null, lesson) }
  /** Words of theirs that were still waiting to be saved on a lesson from when it could be typed in. */
  async keepBeside(lesson: string, text: string): Promise<void> {
    const at = this.ofLesson(lesson), there = 'page' in at ? new Set(blocks(this.store.read(at.page).text).map((b) => b.text)) : null
    // A tab that loads again may bring the same words once more.
    if (there && blocks(text.trim()).every((b) => there.has(b.text))) return
    const { page, acts } = this.putting(at, text.trim())
    await this.store.act(`Put your words from ${this.title(lesson)} on a page of their own`, page, acts)
  }
  private shelves(): { id: string; name: string; pages: string[] }[] {
    const all = (n: TreeNode[]): string[] => n.flatMap((x) => [named(x.title), ...all(x.children)])
    return (this.side.shown()?.groups ?? []).map((g) => ({ id: g.id, name: this.side.path(g.id), pages: all(g.pages) }))
  }
  /** A page of theirs that has this name already is the one. A lesson's name is taken, so their page on it says that it is notes. */
  private free(name: string, folder: string | null, after?: string): Goes {
    const same = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    for (const title of [name, `${name} notes`]) {
      const had = this.store.all().filter((p) => !p.role && same(p.title) === same(title))
      const mine = had.find((p) => p.kind !== 'lesson' && p.author !== 'meno' && (this.side.folderOf(p.id)?.id ?? null) === folder)
      if (mine) return { page: mine.id, idea: null }
      if (!had.length) return { name: title, folder, ...(after && { after }) }
    }
    for (let n = 2; ; n++) if (!this.store.all().some((p) => same(p.title) === same(`${name} notes ${n}`))) return { name: `${name} notes ${n}`, folder, ...(after && { after }) }
  }
  /** What puts a note there, and the page it is then on. */
  private putting(to: Goes, note: string, id = newId('p')): { page: string; acts: () => Act[] } {
    if ('page' in to) return { page: to.page, acts: () => [{ op: 'edit', page: to.page, edit: { kind: 'append_note', text: note } }] }
    return { page: id, acts: () => this.side.making(id, to.name, note, { folder: this.store.view()?.groups.some((g) => g.id === to.folder) ? to.folder : null, after: to.after ?? null }) }
  }
  /** Where a paragraph goes that they said belongs with a lesson or in a subject. */
  private landing(to: string): Goes {
    // A page of its own, which gets its name afterwards.
    if (to.startsWith('f_')) return { name: '', folder: to }
    return this.store.all().find((p) => p.id === to)?.kind === 'lesson' ? this.free(`${this.title(to)} notes`, this.side.folderOf(to)?.id ?? null, to) : { page: to, idea: null }
  }
  /** Corrections, from which the next new note learns. Those from before notes were pages of their own named a page. */
  private fixes(): Fix[] {
    const name = (id: string | null): string | null => (!id ? null : id.startsWith('f_') ? this.store.view()?.groups.find((g) => g.id === id)?.name ?? null : this.store.has(id) ? this.side.folderOf(id)?.name ?? null : null)
    return this.store.db.all<{ data: string }>('select data from filing_example order by n').map((r) => JSON.parse(r.data) as { note: string; wrong: string | null; right: string; action: string }).filter((x) => !this.store.undone(x.action)).flatMap((x): Fix[] => { const right = name(x.right), wrong = name(x.wrong); return right && right !== wrong ? [{ note: x.note, wrong, right }] : [] }).slice(-FIXES)
  }
  private async learned(note: string, wrong: string | null, right: string, action: string): Promise<void> {
    await this.store.change((db) => db.run('insert into filing_example(data) values (?)', JSON.stringify({ at: new Date(this.now()).toISOString(), note: note.slice(0, 600), wrong, right, action })))
  }
  /** Once it is on its page it no longer stands beside this one. Something Meno has replied to stays. */
  private async unshow(e: Entry): Promise<void> {
    const { page } = e.ctx
    if (!this.store.has(page) || !this.standsAlone(e)) return
    // In a chat it stays where it was said.
    if (this.store.isChat(page)) { this.changed(page); return }
    await this.store.changeSide(page, (s) => ({ ...s, threads: s.threads.map((t) => ({ ...t, turns: t.turns.map((u) => (u.by === 'me' && u.entry === e.id ? { ...u, removed: true } : u)) })) }))
    this.changed(page)
  }
  /** "That was a note", or "note: ...": it is one of its own now, and they are told where, because they asked. */
  async retaken(entry: string): Promise<string | null> {
    const e = this.files.entries.get(entry), text = this.files.wordsOf(entry)
    if (!e || text === null) return null
    const at = this.where(e)
    return this.fresh.where(at && this.store.has(at) && at !== this.store.withRole('about') ? at : await this.asNew(e, text))
  }

  /** "The forest note belongs in Trees". */
  async belongs(t: Asked, words: string, dest: string, from: string | null): Promise<void> {
    // One that is being filed at this moment is found once that is done.
    await this.line
    const want = content(words).map(stem)
    const fits = (x: string) => { const have = x.toLowerCase(); return want.every((w) => have.includes(w)) }
    // The newest note of theirs that says that, whole. A page that has the name they gave comes first.
    const note = this.noteFor(want, fits, dest, t.page)
    if (note) return this.moveNote(t, note, dest)
    const typed = [...this.files.entries.values()].filter((e) => e.id !== t.entry && !e.forgotten && e.filed).reverse()
    const wanted = typed.flatMap((e) => { const text = this.files.wordsOf(e.id); return text !== null && fits(text) ? [{ e, note: asNote(text) }] : [] })
    for (const { e, note } of wanted) {
      const goes = this.landing(dest), to = 'page' in goes ? goes.page : null, last = this.where(e)!
      const at = [last, ...this.store.all().map((p) => p.id)].find((p) => this.store.has(p) && !!this.runOn(p, note) && (!from || p === from || p === last))
      if (!at) continue
      if (at === to) return this.tell(t, [`It is in ${this.title(at)} already.`])
      return this.moved(t, note, at, goes, e.id)
    }
    // One they typed on a page themselves.
    if (want.length) {
      const on = from ?? t.page
      const mine = this.own(on).findLast((b) => fits(b))
      if (mine) { const goes = this.landing(dest); if (!('page' in goes) || goes.page !== on) return this.moved(t, mine, on, goes, null) }
    }
    return this.tell(t, ['I could not find that note.'])
  }
  /** Notes of theirs that began as one: made in the box or in a chat, or written on a new page. Without words it is the one they have open, or else the newest. */
  private noteFor(want: string[], fits: (x: string) => boolean, dest: string, open: string): string | null {
    const made = new Set(this.fresh.made())
    const all = this.store.all().filter((p) => made.has(p.id) && p.id !== dest && !this.store.isBlank(p.id)).reverse()
    return (want.length ? all.find((p) => fits(p.title)) ?? all.find((p) => fits(p.text)) : all.find((p) => p.id === open) ?? all[0])?.id ?? null
  }
  /** A whole note goes to a subject, or to stand with the page they named. Nothing is ever put on that page. */
  private async moveNote(t: Asked, page: string, dest: string): Promise<void> {
    const folder = dest.startsWith('f_') ? dest : this.side.folderOf(dest)?.id ?? null, was = this.side.folderOf(page)?.id ?? null, title = this.title(page)
    const name = folder ? this.store.view()?.groups.find((g) => g.id === folder)?.name ?? '' : ''
    if (folder && was === folder) return this.tell(t, [`${title} is in ${name} already.`])
    const action = await this.side.move(page, folder ? { folder } : { parent: dest }, t.entry)
    if (!folder) return this.tell(t, [`Moved ${title} under ${this.title(dest)}.`])
    await this.learned(`${title}\n${bare(this.store.read(page).text)}`, was, folder, action)
    return this.tell(t, [`Moved ${title} to ${name}. I’ll put notes like that there from now on.`])
  }
  private runOn(page: string, note: string): boolean {
    const have = blocks(this.store.read(page).text).map((b) => b.text), want = blocks(note).map((b) => b.text)
    return want.length > 0 && have.some((_, i) => want.every((w, k) => have[i + k] === w))
  }
  /** The paragraphs of a page that the learner wrote. */
  private own(page: string): string[] {
    if (this.store.all().find((p) => p.id === page)?.author === 'meno' && !lessonRegion(this.store.read(page).text)) return []
    const { text } = this.store.read(page)
    const region = lessonRegion(text)
    return blocks(text).filter((b) => !(region && b.from >= region.from && b.from < region.to) && !/^#{1,6} [^\n]*$/.test(b.text)).map((b) => b.text)
  }
  private async moved(t: Asked, note: string, from: string, goes: Goes, entry: string | null): Promise<void> {
    const { page: to, acts } = this.putting(goes, note), anew = 'name' in goes && !goes.name
    const action = await this.store.act(`Moved a note to ${'name' in goes ? goes.name || 'a page of its own' : this.title(to)}`, to, () => [...acts(), { op: 'edit', page: from, edit: { kind: 'remove_block', block: note } }], t.entry)
    if (anew) await this.fresh.name(to)
    await this.learned(note, from, to, action)
    if (entry) await this.carried(entry, action, to)
    return this.tell(t, [anew ? `Moved. It is ${this.fresh.where(to)} now.` : `Moved. It is on ${this.title(to)} now.`])
  }

  /** What was typed in a lesson is on a page of its own now, and so is every note that had been filed there. */
  async wentAlong(from: string, to: string, action: string): Promise<void> {
    for (const e of this.files.entries.values()) { const text = this.files.wordsOf(e.id); if (text && this.where(e) === from && this.runOn(to, asNote(text))) await this.carried(e.id, action, to) }
    await this.store.change((db) => db.run("update activity set data = json_set(data, '$.page', ?) where page = ?", to, from))
  }
  private carried(entry: string, action: string, to: string): Promise<void> { return this.files.took(entry, { moves: [...(this.files.entries.get(entry)?.moves ?? []), { action, to }] }) }

  /** Where a lesson, or several that belong together, go: the folder of that field, or a new one called after it. `field`: what it is called then. Null when nobody can say, and it stands by itself. */
  async shelfFor(topic: string, folder: string | null, field = ''): Promise<Shelf | null> {
    const groups = this.store.view()?.groups ?? [], same = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), wish = single(field).slice(0, 60)
    const at = (id: string | null | undefined): Shelf | null => { const g = groups.find((x) => x.id === id); return g ? { id: g.id, name: g.name } : null }, called = (name: string) => (name ? at(groups.find((g) => same(g.name) === same(name))?.id) : null)
    const known = at(folder) ?? called(wish), list = this.shelves()
    if (known) return known
    if (!list.length && wish) return { id: null, name: wish }
    try {
      const r = await this.models.json({ role: 'shelf', system: P.SHELVE, text: P.shelveMsg(list.map((s, i) => ({ n: i + 1, name: s.name, pages: s.pages })), wish ? `${topic} (${wish})` : topic) }, Shelved)
      // A folder that is on nothing is not the place for anything, however sure it sounds.
      const sure = r.confidence >= SURE, there = sure && r.on?.[(r.subject ?? 0) - 1] !== null ? at(list[(r.subject ?? 0) - 1]?.id) : null, name = single(r.name ?? '').slice(0, 60)
      if (there) return there
      if (wish) return { id: null, name: wish }
      return called(name) ?? (sure && name && same(name) !== same(topic) ? { id: null, name } : null)
    } catch (e) { if (e instanceof ModelError) return wish ? { id: null, name: wish } : null; throw e }
  }
  /** Puts a lesson that has just been begun there. One that is in a folder already stays in it. Returns where it is. */
  async shelve(page: string, to: Shelf | null, entry: string | null): Promise<{ id: string; name: string; made: boolean } | null> {
    if (!this.store.has(page)) return null
    const now = this.side.folderOf(page)
    if (now || !to) return now && { id: now.id, name: now.name, made: false }
    const groups = this.store.view()?.groups ?? [], there = groups.find((g) => g.id === to.id) ?? groups.find((g) => g.name.toLowerCase() === to.name.toLowerCase())
    try {
      if (there) await this.side.move(page, { folder: there.id }, entry)
      const id = there?.id ?? (await this.side.create(to.name, page, entry)).id
      return { id, name: this.store.view()?.groups.find((g) => g.id === id)?.name ?? to.name, made: !there }
    } catch (e) { if (e instanceof MenoError) return null; throw e }
  }

  // ---------------------------------------------------------------- the page about them

  aboutPage(): Promise<string> { return this.store.ensure('about', 'About you', { text: START }) }
  lines(): Line[] { const id = this.store.withRole('about'); return id ? linesOf(this.store.read(id).text) : [] }
  today(): string { const d = new Date(this.now()); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
  private readSoon(): void {
    if (this.closed) return
    if (this.settling) clearTimeout(this.settling)
    // They are at it again, so a line that was given up gets one more try.
    for (const [l, n] of this.misread) if (n === AGAIN) this.misread.set(l, AGAIN - 1)
    this.settling = setTimeout(() => { this.settling = null; this.do(() => this.readPage()) }, this.settledMs)
    this.settling.unref()
  }
  /** Lines they typed on the page themselves, or changed. Until one has been read, the teacher does not see it. */
  private async readPage(): Promise<void> {
    const page = this.store.withRole('about'), { before } = this
    this.before = null
    if (!page) return
    if (before) await this.tookOff(before)
    const fresh = this.lines().filter((x) => !x.read)
    for (const l of fresh) {
      if ((this.misread.get(l.words) ?? 0) >= AGAIN) continue
      try {
        const had = this.lines().filter((x) => x.read && x.read.kind !== 'other'), r = await this.models.json({ role: 'about', system: P.ABOUT, text: P.aboutMsg(had.map((x) => x.words), l.words) }, About)
        const kind = r.kind === 'plan' ? 'other' : r.kind, subject = kind === 'claim' ? oneLine(r.subject ?? '') || l.words : null
        const to = remarked(l.line, this.today(), { kind, pictures: kind === 'teach' ? r.pictures : null, subject, knows: r.knows !== false })
        // The newest word counts, so what cannot be true together with it goes.
        const olds = kind === 'other' ? [] : had.filter((x, i) => i + 1 === r.replaces || (subject && (x.read!.kind === 'subject' || x.read!.kind === 'claim') && topicKey(x.read!.subject ?? '') === topicKey(subject))), claims = subject ? this.memory.claimsOn(subject) : []
        if (olds.length || claims.length) {
          const action = await this.store.act(olds.length ? `Took out “${olds[0]!.words.slice(0, 60)}”, because you wrote “${l.words.slice(0, 60)}”` : 'Read a line about you', page, [...olds.map((o): Act => ({ op: 'edit', page, edit: { kind: 'set_line', line: o.line, to: null } })), { op: 'edit', page, edit: { kind: 'set_line', line: l.line, to } }]).catch((e: unknown) => { if (e instanceof MenoError) return null; throw e })
          if (action && claims.length) await this.files.record(...claims.map((claim) => ({ type: 'claim_withdrawn' as const, claim, action })))
        } else await this.store.submit(page, { kind: 'set_line', line: l.line, to }).catch(() => {})
        this.misread.delete(l.words)
      } catch (e) {
        if (!(e instanceof ModelError) || e.why === 'cancelled') throw e
        if (away(e)) { this.later(e); break }
        // One that cannot be read holds up none of the others. It stays on the page as they typed it.
        const n = e.never ? Infinity : (this.misread.get(l.words) ?? 0) + 1
        this.misread.set(l.words, n)
        if (n < AGAIN) this.later(e, n)
      }
    }
    if (fresh.length) this.changed(page)
  }
  /** A line they deleted on the page is one they want forgotten. One that they typed over is not. */
  private async tookOff(before: Line[]): Promise<void> {
    const now = this.lines(), fresh = now.filter((l) => !before.some((x) => x.words === l.words)), gone = before.filter((l) => l.read && !now.some((x) => x.words === l.words))
    const off: Line[] = []
    // The line it stands under, among those that were left alone. What is new there now was typed over it.
    const over = (all: Line[], l: Line, others: Line[]) => all.slice(0, all.indexOf(l)).findLast((x) => others.some((y) => y.words === x.words))?.words ?? null
    for (const l of gone) {
      const spot = over(before, l, now), i = [fresh.findIndex((x) => alike(l.words, x.words)), fresh.findIndex((x) => over(now, x, before) === spot)].find((n) => n >= 0) ?? -1
      if (i < 0) off.push(l); else await this.memory.became(l.words, fresh.splice(i, 1)[0]!.words)
    }
    await this.memory.forget(off.map(asGone), null)
  }
  /** What a line on the page about them becomes when they type something else in its place. It is read again, so that no old sense stays with new words. */
  async lineFor(l: Line, text: string): Promise<string> {
    const lead = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/.exec(l.line)?.[0] ?? ''
    let read: Parameters<typeof marked>[2] = { kind: l.read?.kind === 'teach' || l.read?.kind === 'background' ? l.read.kind : 'other' }
    try {
      const r = await this.models.json({ role: 'about', behind: false, system: P.ABOUT, text: P.aboutMsg([], text) }, About), kind = r.kind === 'plan' ? 'other' : r.kind
      read = { kind, pictures: kind === 'teach' ? r.pictures : null, ...(kind === 'claim' && { subject: oneLine(r.subject ?? '') || text, knows: r.knows !== false }) }
    } catch (e) { if (!(e instanceof ModelError)) throw e }
    return lead + marked(text, this.today(), read)
  }
  /** Lines that are taken off for good, with what stood behind them. */
  async gone(lines: Line[], action: string, /** Those that are not to come back from anywhere. */ forget = lines): Promise<void> {
    for (const l of lines) if (l.read?.subject) await this.cover(l.read.subject, action)
    await this.memory.forget(forget.map(asGone), action)
  }
  /** What they once said about how well they know it counts no more. */
  async cover(subject: string, action: string): Promise<void> {
    const old = this.memory.claimsOn(subject)
    if (old.length) await this.files.record(...old.map((claim) => ({ type: 'claim_withdrawn' as const, claim, action })))
  }
  /** Something they once said they know, or do not. */
  async withdraw(claim: string, entry: string | null): Promise<{ text: string; action: string }> {
    const c = this.claims().find((x) => x.id === claim)
    if (!c) throw new MenoError('CONFLICT', 'That line has been changed since.')
    const page = await this.aboutPage(), text = `Removed “${c.said.slice(0, 60)}”`, action = await this.store.act(text, page, [{ op: 'none', page }], entry)
    // Older words on the same subject were only covered by it, and would be back.
    await this.files.record(...this.memory.claimsOn(c.subject).map((x) => ({ type: 'claim_withdrawn' as const, claim: x, action })))
    await this.memory.forget([{ words: c.said, subject: c.subject, knows: c.knows }], action)
    return { text, action }
  }
  /** Everything they have said about themselves. */
  said(): string[] { return [...this.lines().map((l) => l.words), ...this.claims().filter((c) => c.id).map((c) => c.said)] }
  /** Words of theirs that they want kept: a note of its own, or on the page they named. Returns where that is. */
  async keepNow(t: Asked, text: string, { page = null, folder = null, title = '' }: { page?: string | null; folder?: string | null; title?: string } = {}): Promise<string> {
    const note = asNote(text)
    if (!page) return this.fresh.where(await this.ofTheirs(note, { folder, title, entry: t.entry, stay: this.store.isChat(t.page) }))
    await this.store.act(`Kept a note on ${this.title(page)}`, page, [{ op: 'edit', page, edit: { kind: 'append_note', text: note } }], t.entry)
    return this.title(page)
  }
  /** What the teacher is told about them. What they say they know is not in it: that would make it go easy on them. A persona on a whiteboard has its own way, so it is told without `teaching`. */
  card(teaching = true): string {
    const all = this.lines()
    const of = (kind: string) => all.filter((l) => l.read?.kind === kind).map((l) => `- ${l.words}`)
    const teach = of('teach'), back = of('background')
    return [teaching && teach.length ? Them('how they want to be taught', { lines: teach.join('\n') }) : '', back.length ? Them('about them', { lines: back.join('\n') }) : ''].filter(Boolean).join('\n\n')
  }
  /** Whether they want pictures. The newest line that says so counts. */
  pictures(): 'off' | 'on' | null {
    return this.lines().filter((l) => l.read?.pictures).sort((a, b) => a.read!.on.localeCompare(b.read!.on)).at(-1)?.read?.pictures ?? null
  }
  /** What they say they know or do not, the newest for each subject. */
  claims(): { id: string | null; subject: string; knows: boolean; said: string }[] {
    const gone = new Set(this.files.events.flatMap((e) => (e.type === 'claim_withdrawn' && !(e.action && this.store.undone(e.action)) ? [e.claim] : [])))
    const out = new Map<string, { id: string | null; subject: string; knows: boolean; said: string }>()
    for (const e of this.files.events) if (e.type === 'claim' && !gone.has(e.id) && !(e.action && this.store.undone(e.action))) out.set(topicKey(e.subject), { id: e.id, subject: e.subject, knows: e.knows, said: e.said })
    for (const l of this.lines()) if (l.read?.kind === 'claim') { const subject = l.read.subject ?? l.words; out.set(topicKey(subject), { id: null, subject, knows: l.read.knows, said: l.words }) } else if (l.read?.kind === 'subject' && l.read.subject && l.read.level === 'solid') out.set(topicKey(l.read.subject), { id: null, subject: l.read.subject, knows: true, said: l.words })
    return [...out.values()]
  }
  /** Worked out each time the page is opened, and kept nowhere. */
  sees(page: string): Talk['sees'] {
    if (page !== this.store.withRole('about')) return []
    const known = deriveRecord(this.files.events)
    const lessons = this.store.all().flatMap((p) => {
      const l = this.files.lesson(p.id)
      if (!teaches(l) || !l.ideas.some((i) => known.get(i)?.newest)) return []
      return [{ label: named(p.title), result: `${l.ideas.filter((i) => known.get(i)?.status === 'shown').length} of ${many(l.ideas.length, 'idea').replace(/^\w+/, String(l.ideas.length))} shown` }]
    })
    return lessons
  }

  // ---------------------------------------------------------------- a profile from another AI

  /** Read a pasted profile and put a list before them. Nothing of it is kept until they say so. */
  async profile(t: Asked): Promise<void> {
    t.emit({ type: 'writing' })
    const lines = this.lines().filter((l) => l.read && l.read.kind !== 'other')
    await this.files.apart(t.entry)
    await this.hidePaste(t.page, t.entry)
    let raw: z.infer<typeof Profile>['items']
    try { raw = (await this.models.json({ role: 'profile', system: P.PROFILE, text: P.profileMsg(lines.map((l) => l.words), t.text, this.memory.forgotten()), signal: t.signal }, Profile)).items } catch (e) {
      // Nothing would ever come back to it, and a profile is not left lying about.
      await this.forgetPaste(t.entry)
      if (!(e instanceof ModelError) || e.why === 'cancelled') throw e
      return this.tell(t, ['I could not read that just now, and I have not kept it. Paste it again later.'])
    }
    const { items, ...rest } = sorted(raw, t.text, lines, (text, subject, knows) => !!this.memory.isForgotten(text, subject, knows))
    if (!items.length) { await this.forgetPaste(t.entry); return this.tell(t, [rest.forgot.length ? 'All I could use from it is what you removed from About you before, so I added nothing. If any of it is still true, tell me.' : 'There is nothing in it I could use to teach you.', /* This is kept in the chat, so it does not say what they removed. */ ...this.leftOut({ own: rest.own })]) }
    await this.setList(t.entry, { items, ...rest })
    await this.put(t, { items, ...rest })
  }
  private leftOut({ forgot = [], own = [] }: Pick<List, 'forgot' | 'own'>): string[] {
    return [...(forgot.length ? [`You removed ${forgot.map((w) => `“${w}”`).join(', ')} from About you before, so I left ${forgot.length === 1 ? 'it' : 'them'} out. If ${forgot.length === 1 ? 'it is' : 'they are'} still true, tell me and I will add ${forgot.length === 1 ? 'it' : 'them'}.`] : []), ...(own.length ? [`I also left out what goes against your own words: ${own.map((w) => `“${w}”`).join(', ')}.`.replace('also ', forgot.length ? 'also ' : '')] : [])]
  }
  private async put(t: Asked, list: List): Promise<void> {
    const parts = ['Here is what I would keep about you. Shall I?', listed(list.items), ...(list.more ? [`I left out ${list.more} more, so that the list stays short.`] : []), ...this.leftOut(list)]
    // The list itself is not in the conversation until it is settled, because that is kept.
    await this.files.say(t.page, t.thread, { text: 'A list to look over.', entry: t.entry, move: 'list', exercise: null, listRef: listPath(t.entry) }, null)
    await this.pend(t, 'profile', { from: listPath(t.entry) }, WEEK_MS)
    await this.setList(t.entry, { ...list, parts })
    t.emit({ type: 'reply', parts })
  }
  private setList(entry: string, list: List): Promise<unknown> { return this.store.change((db) => db.run('insert into blob(id, body) values (?, ?) on conflict(id) do update set body = excluded.body', listPath(entry), JSON.stringify(list))) }
  private list(at: string): List | null { const raw = this.store.text(at); return raw === null ? null : (JSON.parse(raw) as List) }
  private drop(...ids: (string | undefined)[]): Promise<void> { return this.store.change((db) => { for (const id of ids) if (id) db.run('delete from blob where id = ?', id); db.after(() => db.flush()) }) }
  /** The words of a turn, also of one whose list is kept apart. */
  shown(u: { text: string | string[]; listRef?: unknown }): string[] {
    const list = typeof u.listRef === 'string' ? this.list(u.listRef)?.parts : undefined
    return list ?? (Array.isArray(u.text) ? u.text : [u.text])
  }
  /** The same for a model, without what they had Meno forget since. What they highlighted in a PDF is said to be that. */
  told(u: { text: string | string[]; listRef?: unknown; at: string; entry?: string; bits?: { kind: string }[] }): string[] { const pdf = pdfOf(u); return [...(pdf ? [inWords(pdf)] : []), ...this.shown(u)].map((x) => this.memory.cut(x, u.at, u.entry ?? null)).filter((x) => x.trim()) }
  private async hidePaste(page: string, entry: string): Promise<void> {
    await this.store.changeSide(page, (s) => ({ ...s, threads: s.threads.map((x) => ({ ...x, turns: x.turns.map((u) => (u.by === 'me' && u.entry === entry ? { ...u, text: PASTED } : u)) })) }))
  }
  async forgetPaste(entry: string): Promise<void> {
    const e = this.files.entries.get(entry)
    if (e) await this.hidePaste(e.ctx.page, entry).catch(() => {})
    await this.drop(listPath(entry), e?.textRef)
  }
  /** Lists nobody answered for a week go, and the paste with them. */
  private sweep(): void {
    for (const p of this.store.all()) for (const th of this.store.side(p.id).threads) if (th.pending && Date.parse(th.pending.expires) < this.now()) this.do(() => this.clear(p.id, th))
  }
  private async saved(t: Asked, from: string, list: { items: Item[]; goal: boolean }): Promise<void> {
    const { items, goal } = list
    const page = await this.aboutPage()
    const claims = items.filter((x) => x.kind === 'claim'), kept = items.filter((x) => x.kind !== 'claim')
    const taken = new Set<string>()
    let now = this.store.read(page).text
    const acts = kept.map((x): Act => {
      const line = marked(x.text, this.today(), { kind: x.kind, pictures: x.pictures, from: x.basis === 'guess' ? 'meno' : 'import' })
      const old = x.against ? this.lines().find((l) => l.words === x.against!.words && !taken.has(l.line)) : undefined
      if (old) taken.add(old.line)
      const edit: PageOp = old ? { kind: 'set_line', line: old.line, to: line } : adding(now, line)
      now = applyOp(now, edit)
      return { op: 'edit', page, edit }
    })
    const action = await this.store.act('Added lines about you', page, acts.length ? acts : [{ op: 'none', page }], t.entry)
    if (claims.length) await this.files.record(...claims.map((c) => ({ type: 'claim' as const, subject: c.subject ?? c.text, knows: c.knows, said: c.text, entry: t.entry, action })))
    await this.clear(t.page, this.threadWith(t.page, from))
    return this.tell(t, [`Added ${many(items.length, 'line')} about you.${goal ? ' It also says what you are working towards. I left that out.' : ''}`])
  }

  // ---------------------------------------------------------------- something Meno has asked

  /** What Meno had asked on a page, when they said something else first. A yes can still come after that. */
  private readonly last = new Map<string, { until: number; all: Doing[] }>()
  /** The same with how it was when they were asked, if all of it was in the last question here. */
  wasAsked(page: string, d: Doing): Doing | null {
    const was = this.last.get(page), had = was && was.until > this.now() ? was.all.filter((x) => x.do === d.do) : []
    if (!d.pages.every((p) => had.some((x) => x.pages.includes(p))) || !(d.folders ?? []).every((f) => had.some((x) => x.folders?.includes(f)))) return null
    this.last.delete(page)
    return { ...d, seen: Object.assign({}, ...had.map((x) => x.seen)) as Record<string, string> }
  }
  /** What a page says and shows now, in a few letters. */
  private state(page: string): string { return [this.store.read(page).hash, ...this.store.db.all<{ id: string; revision: number }>('select id, revision from board where page = ? order by id', page).map((b) => `${b.id} ${b.revision}`)].join(' ') }
  private withSeen(d: Doing): Doing {
    if (d.do !== 'trash') return d
    const pages = [...d.pages.flatMap((p) => [p, ...this.side.beneath(p)]), ...(d.folders ?? []).flatMap((f) => this.side.holds(f).pages)]
    return { ...d, seen: Object.fromEntries(pages.map((p) => [p, this.state(p)])) }
  }
  async pend(t: Asked, kind: string, payload: { doing?: Doing; more?: Doing[]; [k: string]: unknown }, ms: number): Promise<void> {
    if (payload.doing) { this.last.delete(t.page); payload = { ...payload, doing: this.withSeen(payload.doing), ...(payload.more && { more: payload.more.map((d) => this.withSeen(d)) }) } }
    await this.store.changeSide(t.page, (s) => ({ ...s, threads: s.threads.map((x) => (x.id === t.thread ? { ...x, pending: { kind, payload: { entry: t.entry, ...payload }, expires: new Date(this.now() + ms).toISOString() } } : x)) }))
  }
  private threadWith(page: string, entry: string): Thread | undefined { return this.store.side(page).threads.find((x) => (x.pending?.payload as { entry?: string } | undefined)?.entry === entry) }
  /** The conversation on this page in which Meno waits for a yes or a no. */
  waiting(page: string): string | null { return this.store.side(page).threads.findLast((x) => x.pending && Date.parse(x.pending.expires) > this.now())?.id ?? null }
  private async clear(page: string, th: Thread | undefined): Promise<void> {
    if (!th?.pending) return
    const { kind } = th.pending, { entry, from } = th.pending.payload as { entry: string; from?: string }
    await this.store.changeSide(page, (s) => ({ ...s, threads: s.threads.map((x) => (x.id !== th.id ? x : { ...x, pending: null, turns: x.turns.map((u) => (typeof u.listRef === 'string' ? { ...u, listRef: undefined, removed: true } : u)) })) }))
    if (kind === 'profile') { await this.forgetPaste(entry); await this.drop(from) }
    this.changed(page)
  }
  /** Whether this line settles what Meno has asked. Anything else takes the question off the table and is read as usual. */
  async answers(t: Asked, unseen = false): Promise<boolean> {
    const th = this.store.side(t.page).threads.findLast((x) => x.pending)
    // Asked where it is out of sight now, it waits there.
    if (!th?.pending || unseen) return false
    const { kind, expires } = th.pending
    const payload = th.pending.payload as { entry: string; from?: string; doing?: Doing; more?: Doing[] }
    if (Date.parse(expires) <= this.now()) { await this.clear(t.page, th); return false }
    if (kind === 'do' && payload.doing) {
      const a = answerTo(t.text, 0)
      await this.clear(t.page, th)
      if (a?.do === 'yes' && sure(t.text)) { await this.carryAll(t, [payload.doing, ...(payload.more ?? [])]); return true }
      if (a?.do === 'no') { await this.tell(t, ['Nothing was changed.']); return true }
      this.last.set(t.page, { until: this.now() + 3600_000, all: [payload.doing, ...(payload.more ?? [])] })
      return false
    }
    const from = payload.from ?? ''
    const list = this.list(from)
    const a = list && answerTo(t.text, list.items.length)
    if (!list || !a) { await this.clear(t.page, th); return false }
    if (a.do === 'no') { await this.clear(t.page, th); await this.tell(t, ['Nothing was saved.']); return true }
    if (a.do === 'say') {
      const items = list.items.map((x, i): Item => (i === a.n - 1 ? { ...x, text: oneLine(a.text), basis: 'said', ...(x.kind === 'claim' && { subject: x.subject }) } : x))
      await this.store.changeSide(t.page, (s) => ({ ...s, threads: s.threads.map((x) => ({ ...x, pending: x.id === th.id ? null : x.pending, turns: x.turns.map((u) => (typeof u.listRef === 'string' ? { ...u, listRef: undefined, removed: true } : u)) })) }))
      await this.drop(from, this.files.entries.get(payload.entry)?.textRef)
      await this.put(t, { ...list, items })
      return true
    }
    await this.saved(t, payload.entry, { ...list, items: a.do === 'yes' ? list.items : list.items.filter((_, i) => a.keep.includes(i + 1)) })
    return true
  }

  // ---------------------------------------------------------------- things to do in the notebook

  /** What to give another AI, so that it says what it knows about them. */
  askAnother(t: Asked): Promise<void> { return this.tell(t, ['Give it this, and paste what it says here.', `\`\`\`\n${P.ASK_ANOTHER}\n\`\`\``]) }
  /** A note made for them out of their own words, which Recent shows as it shows what they type. */
  private async ofTheirs(note: string, more: Parameters<Fresh['make']>[1]): Promise<string> {
    const page = await this.fresh.make(note, more)
    await this.store.change(() => this.store.wrote(page, '', note))
    return page
  }
  async jot(t: Asked, words: string): Promise<void> {
    const page = await this.ofTheirs(asNote(words), { folder: this.fresh.homeOf(t.page), entry: t.entry })
    return this.tell(t, [`Saved as ${this.fresh.where(page)}.`])
  }
  pageFor = (title: string): string | null => {
    const key = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^(the|my) /, '').replace(/ (page|notes?)$/, '')
    return this.store.all().find((p) => p.role !== 'loose' && p.role !== 'chat' && p.title && key(p.title) === key(title))?.id ?? null
  }
  /** A page, or else a subject. */
  placeFor = (title: string): string | null => {
    const key = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^(the|my) /, '').replace(/ (folder|subject|notes?)$/, '')
    return this.pageFor(title) ?? this.store.view()?.groups.find((g) => key(g.name) === key(title))?.id ?? null
  }
  private shownPages() { return this.store.all().filter((p) => !p.role && this.visible().has(p.id)) }
  private visible(): Set<string> { const all = (n: TreeNode[]): string[] => n.flatMap((x) => [x.id, ...all(x.children)]); return new Set(all(this.store.tree())) }
  /** Something they want done. False when it is nothing Meno does. `may`: what can be done from where they are. Whatever cannot is told by `not`. */
  async order(t: Asked, unsure: boolean, may: (d: Doing) => boolean, not: () => Promise<void>): Promise<boolean> {
    const pages = this.shownPages()
    const at = (id: string) => pages.findIndex((p) => p.id === id) + 1
    const said = this.said()
    const r = await this.models.json({ role: 'order', system: P.ORDER, text: P.orderMsg(pages.map((p, i) => ({ n: i + 1, title: p.title, words: bare(p.text) })), (this.store.view()?.groups ?? []).map((g) => ({ name: this.side.path(g.id), pages: g.pages.map(at).filter(Boolean) })), said, at(t.over ?? t.page) || null, t.text), signal: t.signal }, Order)
    if (r.do === 'none') return false
    if (r.do === 'about') { await this.keep(t.entry, 'about_me'); return true }
    const doing: Doing = { do: r.do, pages: [...new Set(r.pages)].flatMap((n) => pages[n - 1]?.id ?? []), to: r.to ? pages[r.to - 1]?.id ?? null : r.do === 'belongs' && r.title ? this.placeFor(r.title) : null, title: single(r.title ?? '') || null, words: r.words ?? '', lines: [...new Set(r.lines)].flatMap((n) => said[n - 1] ?? []), ask: t.text }
    if (!may(doing)) { await not(); return true }
    // "Maybe get rid of this page?" is not a yes yet.
    if (!unsure && r.sure >= SURELY.wants) { await this.carryOut(t, doing); return true }
    const what = this.describe(doing)
    if (!what) { await this.tell(t, ['I could not tell what you want done.']); return true }
    await this.tell(t, what)
    await this.pend(t, 'do', { doing }, 12 * 3600_000)
    return true
  }
  /** What a page is, for somebody who has to know it again. */
  kindOf(page: string): string {
    const board = this.store.boardOf(page), text = this.store.read(page).text
    if (board) { const n = this.store.hasDrawing(page, board) ? Object.keys(readBoard(this.store.db, board)?.items ?? {}).length : 0; return n || text.trim() ? 'whiteboard' : 'empty whiteboard' }
    if (!text.trim()) return 'empty page'
    if (this.store.locked(page)) return 'lesson'
    const words = single(bare(text))
    return !words ? 'page with a drawing' : `“${words.length > 50 ? `${words.slice(0, 50).trimEnd()}…` : words}”`
  }
  /** What would go to the trash, each on a line of its own, with what tells apart those that are called the same. */
  private going(d: Doing): string[] {
    const all = this.store.all(), key = (t: string) => named(t).toLowerCase(), called = new Map<string, number>(), out = new Map<string, { name: string; says: string; n: number }>()
    for (const p of all) if (!p.role) called.set(key(p.title), (called.get(key(p.title)) ?? 0) + 1)
    const row = (name: string, says: string) => { const x = out.get(`${name}\n${says}`); if (x) x.n++; else out.set(`${name}\n${says}`, { name: /[*`$\\[\]]/.test(name) ? name : `**${name}**`, says, n: 1 }) }
    const gone = new Set((d.folders ?? []).flatMap((f) => [f, ...this.side.holds(f).folders]))
    for (const p of this.outermost(d.pages)) {
      const x = all.find((y) => y.id === p)!, folder = this.side.folderOf(p), under = this.side.beneath(p).length
      if (folder && gone.has(folder.id)) continue
      const alike = !x.title.trim() || called.get(key(x.title))! > 1
      row(named(x.title), [`${this.kindOf(p)}${alike && folder ? ` in ${folder.name}` : ''}`, ...(under ? [`with ${many(under, 'page')} under it`] : []), ...(alike ? [`made ${new Date(x.created).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`] : [])].join(', '))
    }
    for (const f of d.folders ?? []) {
      if (this.side.way(f).some((g) => g.id !== f && gone.has(g.id))) continue
      const { pages, folders } = this.side.holds(f), empty = pages.filter((p) => this.kindOf(p).startsWith('empty ')).length
      const inside = [...(folders.length ? [many(folders.length, 'folder')] : []), ...(pages.length ? [empty === pages.length ? many(pages.length, `empty ${pages.every((p) => this.store.boardOf(p)) ? 'whiteboard' : 'page'}`) : `${many(pages.length, 'page')}${` (${listing([...pages.slice(0, pages.length > 11 ? 10 : 11).map((p) => this.title(p)), ...(pages.length > 11 ? [`${pages.length - 10} more`] : [])])})`}`] : [])]
      row(this.side.path(f), inside.length ? `folder with ${listing(inside)} in it` : 'empty folder')
    }
    return [...out.values()].map(({ name, says, n }) => `- ${name} · ${n < 2 ? says : says.startsWith('empty ') ? says.replace(/^(empty (?:page|whiteboard))/, `${NAMES[n] ?? n} $1s`) : `${many(n, 'time')}, ${says}`}`)
  }
  /** The question they answer with yes or no. One question, whatever it is about. Several things stand in a list. */
  describe(d: Doing, more: Doing[] = []): string[] | null {
    const all = [d, ...more].filter((x) => x.do !== 'trash' || x.pages.length || x.folders?.length), [one] = all
    if (!one) return null
    const same = (p: string) => { const t = this.plainTitle(p).toLowerCase(); return !t || this.store.all().filter((x) => !x.role && x.title.toLowerCase() === t).length > 1 }
    const plain = one.do !== 'trash' || (one.pages.length === 1 && !one.folders?.length && !one.stays && !same(one.pages[0]!) && !this.side.beneath(one.pages[0]!).length)
    if (all.length === 1 && plain) { const q = this.question(one); return q === null ? null : [q] }
    const stays = all.map((x) => x.stays ?? '').filter(Boolean)
    const parts = all.flatMap((x) => { if (x.do === 'merge') return [`These would become one page${x.title ? ` called ${x.title}` : ''}:`, x.pages.map((p) => `- ${this.title(p)}`).join('\n')]; const rows = this.going(x); return [`${rows.length === 1 ? 'This' : 'These'} would go to the trash:`, rows.join('\n')] })
    return [...parts, ...stays, all.length > 1 ? 'Shall I do all of that?' : 'Shall I put that in the trash?']
  }
  private question(d: Doing): string | null {
    const all = d.pages.map((p) => this.title(p)), names = listing(all)
    if (d.do === 'merge' && all.length > 1) return `Shall I make one page out of ${names}?`
    if (d.do === 'merge' && all.length) return `Shall I put ${names} together with your loose notes about it?`
    if (d.do === 'belongs' && d.to) return `Shall I move that note to ${this.title(d.to)}?`
    if (d.do === 'folders') return 'Shall I put your pages in folders like that?'
    if (d.do === 'no_folders') return 'Shall I take the folders away? The pages stay.'
    if (d.do === 'rename' && all.length && d.title) return `Shall I rename ${names} to ${d.title}?`
    if (d.do === 'move' && all.length) return `Shall I put ${names} ${d.to ? `under ${this.title(d.to)}` : 'at the top'}?`
    if (d.do === 'place' && all.length && (d.to || d.title)) { const at = d.to ? this.side.path(d.to) : ''; return d.title ? `Shall I make a folder called ${d.title}${at ? ` in ${at}` : ''} and put ${names} in it?` : `Shall I put ${names} in ${at}?` }
    if (d.do === 'new_page') return `Shall I make a page${d.title ? ` called ${d.title}` : ''}?`
    if (d.do === 'trash' && all.length) return `Shall I put ${names} in the trash?`
    if (d.do === 'trash_folder') return `Shall I put ${this.store.view()?.groups.find((g) => g.id === d.to)?.name ?? 'that folder'} in the trash, with the pages in it?`
    if (d.do === 'forget' && d.lines.length) return `Shall I forget ${d.lines.map((l) => `“${l}”`).join(' and ')}?`
    return null
  }
  /** All that one yes was for. It is said in one reply, also what did not work. */
  async carryAll(t: Asked, all: Doing[]): Promise<void> {
    if (all.length === 1) return this.carryOut(t, all[0]!)
    const out: string[] = []
    for (const d of all) {
      try { await this.carryOut({ ...t, hear: (p) => { out.push(...p) } }, d) } catch (e) {
        if (!(e instanceof ModelError)) throw e
        if (t.signal.aborted) { out.push('Stopped. The rest is as it was.'); break }
        out.push(`${listing(d.pages.filter((p) => this.store.has(p)).map((p) => this.title(p)))} could not be put together just now, so they are as they were.`)
      }
    }
    return this.tell(t, out.map((x, i) => (i ? x.replace(/^Done\. /, '') : x)))
  }
  private async toTrash(t: Asked, d: Doing): Promise<void> {
    const here = { folders: (d.folders ?? []).filter((f) => this.store.view()?.groups.some((g) => g.id === f)), pages: d.pages.filter((p) => this.store.has(p)) }
    // What was written, drawn or put there since they were asked was not in the question.
    const same = (all: string[]) => !d.seen || all.every((p) => d.seen![p] === this.state(p))
    const folders = here.folders.filter((f) => same(this.side.holds(f).pages)), pages = this.outermost(here.pages.filter((p) => same([p, ...this.side.beneath(p)])))
    const left = [...here.pages.filter((p) => !same([p, ...this.side.beneath(p)])).map((p) => this.title(p)), ...here.folders.filter((f) => !folders.includes(f)).map((f) => `the folder ${this.side.path(f)}`)]
    const leaves = left.length ? `I left ${listing(left)}, because ${left.length === 1 ? 'it has' : 'they have'} changed since I asked.` : ''
    // Something may have gone there since they were asked.
    const gone = d.pages.length - here.pages.length + (d.folders?.length ?? 0) - here.folders.length
    if (!pages.length && !folders.length) return this.tell(t, [leaves ? `Nothing went to the trash. ${leaves}` : gone ? 'That is not there any more, so nothing was changed.' : 'I could not tell which page you mean.'])
    const boards = pages.filter((p) => this.store.boardOf(p)).length, names = pages.length <= 3 && !pages.some((p) => !this.plainTitle(p)) ? pages.map((p) => this.title(p)) : [...(pages.length > boards ? [many(pages.length - boards, 'page')] : []), ...(boards ? [many(boards, 'whiteboard')] : [])]
    const all = [...names, ...folders.map((f) => `the folder ${this.side.path(f)}`)], n = pages.length + folders.length, what = listing(all)
    await this.side.trashAll(`Put ${what} in the trash`, pages, folders, t.entry)
    const said = `${upper(what)} ${n === 1 ? 'is' : 'are'} in the trash.`
    // Their reply would go with the page it is on.
    if (!this.store.has(t.page)) { t.emit({ type: 'line', text: [said, leaves].filter(Boolean).join(' ') }); return }
    return this.tell(t, [`Done. ${said}${gone ? ` ${upper(many(gone, 'other'))} ${gone === 1 ? 'was' : 'were'} gone already.` : ''}${leaves && ` ${leaves}`}`])
  }
  async carryOut(t: Asked, d: Doing): Promise<void> {
    const [page] = d.pages.filter((p) => this.store.has(p))
    try {
      switch (d.do) {
        case 'merge': return await this.merge(t, d)
        case 'folders': return await this.folders(t, d)
        case 'no_folders': {
          if (!this.store.view()?.groups.length) return await this.tell(t, ['There are no folders.'])
          await this.store.act('Took the folders away', null, () => { const v = this.store.view(); return [{ op: 'view', page: '', from: v, to: v && (v.order || v.gone) ? { ...v, groups: [] } : null }] }, t.entry)
          return await this.tell(t, ['Done. Every page is still here.'])
        }
        case 'rename': {
          if (!page || !d.title) break
          await this.store.rename(page, d.title, false, t.entry)
          return await this.tell(t, [`Done. It is called ${this.title(page)} now.`])
        }
        case 'move': {
          if (!page || d.to === page || (d.to && !this.store.has(d.to))) break
          const pages = d.pages.filter((p) => this.store.has(p) && p !== d.to)
          await this.store.act(`Moved ${many(pages.length, 'page')}`, page, () => this.side.under(pages, d.to), t.entry)
          return await this.tell(t, [`Done. ${pages.map((p) => this.title(p)).join(', ')} ${pages.length === 1 ? 'is' : 'are'} ${d.to ? `under ${this.title(d.to)}` : 'at the top'} now.`])
        }
        case 'place': {
          if (!page || (d.to && !this.store.view()?.groups.some((g) => g.id === d.to))) break
          if (d.title) await this.side.create(d.title, page, t.entry, d.to)
          else await this.side.move(page, { folder: d.to }, t.entry)
          return await this.tell(t, [`Done. ${this.title(page)} is in ${this.side.path(this.side.folderOf(page)!.id)} now.`])
        }
        case 'new_page': { if (!d.title) { t.emit({ type: 'open', page: await this.fresh.begin({ on: t.page }) }); return } const id = newId('p'), title = (d.title ?? '').slice(0, 300); await this.store.act(`Made the page ${named(title)}`, id, [{ op: 'create', page: id, title, text: '', parent: null }], t.entry); t.emit({ type: 'open', page: id }); return }
        case 'trash': return await this.toTrash(t, d)
        // Asked before folders and pages could go together.
        case 'trash_folder': return await this.toTrash(t, { ...d, pages: [], folders: d.to ? [d.to] : [] })
        case 'belongs': if (d.to) return await this.belongs(t, d.words, d.to, d.pages.find((p) => p !== d.to) ?? null); break
        case 'forget': return await this.forget(t, d.lines)
      }
    } catch (e) {
      if (!(e instanceof MenoError)) throw e
      return this.tell(t, [e.message])
    }
    return this.tell(t, ['I could not tell which page you mean.'])
  }
  /** Without the pages that go along with another one of them. */
  private outermost(ids: string[]): string[] {
    const under = new Set(ids.flatMap((id) => this.side.beneath(id)))
    return ids.filter((id) => !under.has(id))
  }
  async forget(t: Asked, words: string[]): Promise<void> {
    // It may have been said a moment ago.
    await this.memory.settled()
    const page = this.store.withRole('about')
    const lines = this.lines().filter((l) => words.includes(l.words)), claims = this.claims().filter((c) => c.id && words.includes(c.said))
    if (!lines.length && !claims.length) {
      const waiting = words.filter((w) => this.memory.waiting(w))
      if (!waiting.length) return this.tell(t, ['I have nothing like that about you.'])
      await this.memory.forget(waiting.map((w) => ({ words: w })), null)
      return this.tell(t, ['Forgotten.'])
    }
    const covered = [...claims.map((c) => c.subject), ...lines.flatMap((l) => l.read?.subject ?? [])].flatMap((s) => this.memory.claimsOn(s))
    const acts = lines.map((l): Act => ({ op: 'edit', page: page!, edit: { kind: 'set_line', line: l.line, to: null } }))
    const action = await this.store.act('Forgot something about you', page ?? t.page, acts.length ? acts : [{ op: 'none', page: page ?? t.page }], t.entry)
    if (covered.length) await this.files.record(...[...new Set(covered)].map((claim) => ({ type: 'claim_withdrawn' as const, claim, action })))
    await this.memory.forget([...lines.map(asGone), ...claims.map((c) => ({ words: c.said, subject: c.subject, knows: c.knows }))], action)
    for (const e of this.files.entries.values()) if (words.includes(oneLine(this.files.wordsOf(e.id) ?? ''))) await this.files.took(e.id, { forgotten: true, forgotBy: action })
    return this.tell(t, ['Forgotten.'])
  }

  private async folders(t: Asked, d: Doing): Promise<void> {
    t.emit({ type: 'writing' })
    const pages = this.shownPages()
    const at = (id: string) => pages.findIndex((p) => p.id === id) + 1
    const was = this.store.view()
    const r = await this.models.json({ role: 'folders', system: P.FOLDERS, signal: t.signal, text: P.foldersMsg(pages.map((p, i) => ({ n: i + 1, title: p.title, words: bare(p.text) })), d.pages.flatMap((id) => { const p = pages.find((x) => x.id === id); return p ? [{ title: p.title, text: bare(p.text).slice(0, 30_000) }] : [] }), (was?.groups ?? []).map((g) => ({ name: this.side.path(g.id), pages: g.pages.map(at).filter(Boolean) })), d.ask) }, z.object({ groups: z.array(z.object({ name: z.string(), pages: z.array(z.number()) })) }))
    const seen = new Set<number>()
    const groups = r.groups.map((g) => ({ name: single(g.name).slice(0, 600), pages: g.pages.filter((n) => pages[n - 1] && !seen.has(n) && !!seen.add(n)).map((n) => pages[n - 1]!.id) })).filter((g) => g.name && (g.pages.length || this.meant(g.name) || d.ask.toLowerCase().includes(g.name.split(' / ').at(-1)!.toLowerCase())))
      .filter((g, i, a) => a.findIndex((x) => x.name === g.name) === i)
    if (!groups.length) return this.tell(t, ['I could not make folders out of that.'])
    await this.store.act('Put the pages in folders', null, () => { const v = this.store.view(); return [{ op: 'view', page: '', from: v, to: { ...v, groups: this.arranged(v?.groups ?? [], groups) } }] }, t.entry)
    return this.tell(t, [`Done. ${upper(many(groups.length, 'folder'))}. Every page is still here.`])
  }
  /** The folder that is meant by a name as it was given to a model, with the folders it is in before it, or by its own name when no other has that. */
  private meant(name: string): Group | null {
    const all = this.store.view()?.groups ?? [], own = all.filter((g) => g.name === name)
    return all.find((g) => this.side.path(g.id) === name) ?? (own.length === 1 ? own[0]! : null)
  }
  /** The folders there are, with these pages in them, and new ones for the rest. One that another stands in stays. */
  private arranged(was: Group[], to: { name: string; pages: string[] }[]): Group[] {
    const out: Group[] = []
    const put = (name: string, pages: string[]): Group => {
      const had = this.meant(name), there = out.find((g) => (had ? g.id === had.id : called.get(g.id) === name))
      if (there) { there.pages.push(...pages); return there }
      // The folders it stands in come first, also when they were not named.
      const at = had ? -1 : name.lastIndexOf(' / '), up = had?.inside && was.some((g) => g.id === had.inside) ? put(this.side.path(had.inside), []) : at > 0 ? put(name.slice(0, at), []) : null
      const g: Group = { id: had?.id ?? newId('f'), name: had?.name ?? name.slice(at < 0 ? 0 : at + 3).slice(0, 80), pages: [...pages], ...(up && { inside: up.id }) }
      called.set(g.id, name)
      out.push(g)
      return g
    }
    const called = new Map<string, string>()
    for (const g of to) put(g.name, g.pages)
    return out
  }
  /** The sidebar in folders and in the order somebody gave it, or null while there is neither. */
  sidebar(): Folders | null { return this.side.shown() }

  /** Several pages become one. A model gives the order of their paragraphs, and code puts them there, so none can change or go missing. */
  private async merge(t: Asked, d: Doing): Promise<void> {
    // A whiteboard goes into a page whole.
    const boards = d.pages.filter((p) => this.store.has(p) && this.store.boardOf(p)), into = d.pages.filter((p) => this.store.has(p) && !this.store.boardOf(p))
    if (boards.length === 1 && into.length === 1 && !this.store.locked(into[0]!)) {
      const what = `Done. ${this.title(boards[0]!)} is in ${this.title(into[0]!)} now.`
      await this.onBoard(boards[0]!, into[0]!, t.entry)
      // Their reply would go with the whiteboard it was asked on.
      if (this.store.has(t.page)) await this.tell(t, [what])
      if (!this.store.isChat(t.page)) t.emit({ type: 'open', page: into[0]! })
      return
    }
    const all = this.store.all(), sources = d.pages.flatMap((id) => all.find((p) => p.id === id) ?? [])
    const lessons = sources.filter((p) => lessonRegion(p.text) || teaches(this.files.lesson(p.id)) || this.files.lesson(p.id).made)
    // A lesson stays as it is. What was to go in it becomes their page beside it.
    const [lesson] = lessons
    const from = sources.filter((p) => !lessons.includes(p)), home = lesson && this.free(`${named(lesson.title)} notes`, this.side.folderOf(lesson.id)?.id ?? null, lesson.id)
    if (home && 'page' in home && !from.some((p) => p.id === home.page)) from.push(...all.filter((p) => p.id === home.page))
    if (lesson && !from.length) return this.tell(t, ['A lesson stays as it is, so there is nothing to merge.'])
    const loosePage = all.find((p) => p.role === 'loose')
    let n = 0
    const cut = (text: string) => blocks(text).map((b) => ({ n: ++n, text: b.text, head: /^#{1,6} [^\n]*$/.test(b.text) }))
    const pieces = from.map((p) => ({ page: p, list: cut(this.store.asText(p.id)) })), loose = loosePage ? cut(loosePage.text) : []
    if (sources.length < 2 && !loose.length) return this.tell(t, ['I found only one page about that.'])
    if (from.reduce((sum, p) => sum + p.text.length, 0) > MERGE_MOST) return this.tell(t, ['That is more than I can put in order at once. Try fewer pages.'])
    t.emit({ type: 'writing' })
    const r = await this.models.json({ role: 'merge', system: P.MERGE, signal: t.signal, text: P.mergeMsg(pieces.map((x) => ({ title: x.page.title, pieces: x.list })), loose, d.ask) }, z.object({ title: z.string(), order: z.array(z.number()) }))
    const of = new Map([...pieces.flatMap((x) => x.list), ...loose].map((x) => [x.n, x]))
    const order = [...new Set(r.order)].filter((x) => of.has(x))
    // One that was left out goes in after the one it stood behind.
    for (const { list } of pieces) for (const [i, x] of list.entries()) if (!x.head && !order.includes(x.n)) order.splice(i ? order.indexOf(list.slice(0, i).findLast((y) => order.includes(y.n))?.n ?? -1) + 1 : 0, 0, x.n)
    const used = loose.filter((x) => order.includes(x.n))
    if (sources.length + used.length < 2 || !sources.length) return this.tell(t, [sources.length ? 'I found only one page about that.' : 'I found no pages about that.'])
    const id = newId('p')
    // Its drawings come along as copies, so that a page taken out of the trash still has its own.
    const drawings: Act[] = []
    const text = order.map((x) => of.get(x)!.text.replace(/\]\(board:(b_\w+)\)/g, (_all, board: string) => {
      const as = newId('b'), home = from.find((p) => this.store.hasDrawing(p.id, board))
      if (home) drawings.push({ op: 'copy_drawing', page: id, from: home.id, board, as })
      return `](board:${as})`
    })).join('\n\n')
    const parents = new Set(from.map((p) => p.parent)), [parent] = parents
    const title = single(d.title ?? (home ? ('name' in home ? home.name : this.title(home.page)) : r.title)).slice(0, 300) || named(from[0]!.title)
    const deep = (p: { parent: string | null }): number => { const up = all.find((x) => x.id === p.parent); return up ? 1 + deep(up) : 0 }
    const view = this.store.view()
    const acts: Act[] = [
      { op: 'create', page: id, title, text, author: from.every((p) => p.author === 'meno') ? 'meno' : 'me', meno: from.flatMap((p) => this.store.menosOn(p.id)), parent: parents.size === 1 && parent && !d.pages.includes(parent) ? parent : null },
      ...drawings,
      // What stood under one of them stands under the new one.
      ...all.filter((p) => p.parent && from.some((s) => s.id === p.parent) && !sources.includes(p)).map((p): Act => ({ op: 'move', page: p.id, from: p.parent, to: id })),
      ...from.flatMap((p): Act[] => { const ids = this.store.side(p.id).threads.filter((x) => x.turns.some((u) => !u.removed)).map((x) => x.id); return ids.length ? [{ op: 'threads', page: id, from: p.id, ids }] : [] }),
      ...used.map((x): Act => ({ op: 'edit', page: loosePage!.id, edit: { kind: 'remove_block', block: x.text } })),
      ...(view ? [{ op: 'view' as const, page: '' as const, from: view, to: this.instead(view, from.map((p) => p.id), id, lesson?.id) }] : []),
      ...[...from].sort((a, b) => deep(b) - deep(a)).map((p): Act => ({ op: 'trash', page: p.id })),
    ]
    const read = [...sources, ...(used.length ? [loosePage!] : [])]
    const action = await this.store.act(`Merged ${many(from.length + used.length, 'note')} into ${title}`, id, acts, t.entry, () => read.every((p) => this.store.has(p.id) && this.store.read(p.id).text === p.text))
    for (const e of this.files.entries.values()) { const at = this.where(e); if (at && (from.some((p) => p.id === at) || (used.length && at === loosePage!.id && used.some((u) => u.text === asNote(this.files.wordsOf(e.id) ?? ''))))) await this.carried(e.id, action, id) }
    const parts = [lesson ? `Done. They are in ${title}, beside the lesson.` : `Done. They are one page now, ${title}, with every word kept.`, this.store.isChat(t.page) ? `The ${many(from.length, 'original page')} ${from.length === 1 ? 'is' : 'are'} in the trash.` : `The ${many(from.length + used.length, 'original')} ${from.length + used.length === 1 ? 'is' : 'are'} kept. Say “undo that” to get ${from.length + used.length === 1 ? 'it' : 'them'} back.`]
    // The conversation went along if it was on one of them. Otherwise the reply is where they asked.
    const on = this.store.has(t.page) ? t.page : id
    if (t.hear) t.hear(parts)
    else { await this.files.say(on, t.thread, { text: parts, entry: t.entry, move: 'line', exercise: null }, null); this.changed(on); t.emit({ type: 'reply', parts }) }
    // In a chat it stands under the reply, and they stay where they are.
    if (id !== t.page && !this.store.isChat(t.page)) t.emit({ type: 'open', page: id })
  }
  private instead(view: View, gone: string[], to: string, beside?: string): View {
    const at = beside && this.side.folderOf(beside)?.id
    if (beside) return { ...view, groups: view.groups.map((g) => { const pages = g.pages.filter((p) => !gone.includes(p)); if (g.id !== at) return { ...g, pages }; const i = pages.indexOf(beside); return { ...g, pages: i < 0 ? [...pages, to] : [...pages.slice(0, i + 1), to, ...pages.slice(i + 1)] } }) }
    let there = view.groups.some((g) => g.pages.includes(to))
    return { ...view, groups: view.groups.map((g) => ({ ...g, pages: g.pages.flatMap((p) => { if (!gone.includes(p)) return [p]; if (there) return []; there = true; return [to] }) })) }
  }
  /** A page made of what was drawn and said on a whiteboard. Making it can be undone. */
  async notesFrom(b: { title: string; digest: string; talk: string; signal?: AbortSignal; entry?: string }): Promise<string> {
    const { title: called, text } = await this.models.json({ role: 'write', system: P.NOTES, text: P.notesMsg(b.title, b.digest, b.talk), signal: b.signal }, z.object({ title: z.string(), text: z.string().min(1) }))
    // Two things with one name side by side cannot be told apart.
    const title = oneLine(called).toLowerCase() === oneLine(b.title).toLowerCase() ? `${oneLine(called)} notes` : called
    const id = newId('p'), entry = b.entry ?? null
    await this.store.act(`Made the page ${named(title)}`, id, [{ op: 'create', page: id, title: single(title).slice(0, 300), text: asNote(text), parent: null, author: 'meno' }], entry)
    return id
  }

  // ---------------------------------------------------------------- finding things again

  /** An order or a question about the notes is not something to be found, and neither is the reply to it. */
  private passing(entry: string | null): boolean { const e = entry ? this.files.entries.get(entry) : undefined; return !!e && (!!e.own || (!!e.forgotten && !(e.forgotBy && this.store.undone(e.forgotBy))) || ['command', 'profile_import', 'drawing_ask'].includes(e.takenAs ?? '')) }
  /** Something found by what it means, or null when it is not to be found, or what was to be forgotten is in it. */
  clean(h: Hit): Hit | null {
    if (this.passing(h.entry) || (h.when && this.memory.cut(h.text, h.when, h.entry) !== h.text)) return null
    return this.memory.names(h.page, content(h.title)) ? (h.when ? { ...h, title: 'A chat' } : null) : h
  }
  search(q: string): Hit[] {
    const names = new Map<string, boolean>(), gives = (page: string) => names.get(page) ?? names.set(page, this.memory.names(page, want)).get(page)!
    const want = content(q), left = (h: Hit): Hit[] => {
      const text = h.when ? this.memory.cut(h.text, h.when, h.entry) : h.text
      // The name of a chat can tell it too.
      if (gives(h.page)) { if (!h.when) return []; h = { ...h, title: 'A chat' } }
      // Without what was to be forgotten there may be nothing left that they looked for.
      return text === h.text ? [h] : stems(text).some((w) => want.some((x) => x.startsWith(w) || w.startsWith(x))) ? [{ ...h, text }] : []
    }
    const map = this.store.withRole('week')
    const all = this.store.find(q), best = all[0]?.score ?? 0
    // Of several words, one that only shares a word as common as "the" is far behind the others, and is noise under them.
    const hits = all.filter((h) => !/\s/.test(q.trim()) || h.score >= best * 0.2).filter((h) => !this.passing(h.entry)).map((h) => (h.page === map ? { ...h, title: this.title(h.page) } : h)).flatMap(left)
    const ideas = !want.length ? [] : this.files.ideas.filter((i) => i.home && this.store.has(i.home) && want.every((w) => `${i.label} ${i.statement}`.toLowerCase().includes(w)) && !hits.some((h) => h.page === i.home))
    return [...hits, ...ideas.map((i): Hit => ({ page: i.home!, title: this.title(i.home!), text: i.statement, at: 0, by: 'meno', entry: null, when: null, score: 0 }))]
  }

  /** "What did I write about leakage?" The answer is their own words and nothing else. */
  async quote(t: Asked): Promise<void> {
    await this.files.took(t.entry, { own: true })
    t.emit({ type: 'writing' })
    const { terms } = await this.models.json({ role: 'terms', system: P.TERMS, text: P.termsMsg(t.text), signal: t.signal }, z.object({ terms: z.array(z.string()) })).catch((e: unknown) => { if (e instanceof ModelError && (e.why === 'timeout' || e.why === 'failed')) return { terms: [] as string[] }; throw e })
    const words = content(t.text).join(' ')
    const mine = (h: Hit) => { if (h.by !== 'me' || !h.text || /^#{1,6} [^\n]*$/.test(h.text)) return false; const e = h.entry ? this.files.entries.get(h.entry) : null; return !e || (!e.own && ['note', 'assertion', 'about_me', 'goal', 'answer'].includes(e.takenAs ?? '')) }
    const own = words ? this.search(words) : [], near = terms.length ? this.search(terms.slice(0, 12).join(' ')) : []
    // Notes that were filed under an idea the question is about.
    const about = this.files.ideas.filter((i) => [...content(t.text), ...terms.map((x) => x.toLowerCase())].some((w) => w.length > 3 && i.label.toLowerCase().includes(w))).map((i) => i.id)
    const tied = [...this.files.entries.values()].filter((e) => e.filed?.idea && about.includes(e.filed.idea)).flatMap((e): Hit[] => { const x = asNote(this.files.wordsOf(e.id) ?? ''), at = this.where(e)!; return x && this.store.has(at) && this.runOn(at, x) ? [{ page: at, title: this.title(at), text: x, at: 0, by: 'me', entry: null, when: e.at, score: 0 }] : [] })
    const latest = words ? [] : this.store.all().flatMap((p) => this.own(p.id).map((x): Hit => ({ page: p.id, title: p.title, text: bare(x), at: 0, by: 'me', entry: null, when: null, score: 0 }))).slice(-PASSAGES)
    const seen = new Set<string>()
    const all = [own.slice(0, PASSAGES), tied, near, latest].flatMap((l) => l.filter(mine)).filter((h) => { const k = `${h.page} ${single(h.text)}`; return !seen.has(k) && !!seen.add(k) }).slice(0, PASSAGES)
    const none = 'I found nothing you wrote about that.'
    if (!all.length) return this.tell(t, [none])
    const { quotes } = await this.models.json({ role: 'quotes', system: P.QUOTES, text: P.quotesMsg(t.text, all.map((h, i) => ({ n: i + 1, title: named(h.title), text: h.text.slice(0, 3000) }))), signal: t.signal }, z.object({ quotes: z.array(z.object({ n: z.number(), quote: z.string() })) }))
    const real = quotes.flatMap((q) => { const h = all[q.n - 1], said = single(q.quote).replace(/^[“"](.*)[”"]$/, '$1'); return h && said.length > 2 && single(h.text).includes(said) ? [{ title: named(h.title), said }] : [] }).filter((q, i, a) => a.findIndex((x) => x.said === q.said && x.title === q.title) === i)
    if (!real.length) return this.tell(t, [none])
    return this.tell(t, [real.length === 1 ? 'You wrote about it once.' : `You wrote about it in ${many(real.length, 'place')}.`, ...real.map((q) => `In ${q.title}: “${q.said}”`)])
  }

  /** What they wrote, newest first. Nothing Meno wrote is in it. */
  recent(): RecentRow[] {
    const pages = new Map(this.store.all().map((p) => [p.id, named(p.title)]))
    const typed = this.store.db.all<{ data: string }>('select data from activity order by n').map((r) => JSON.parse(r.data) as { at: string; page: string; words: string }).flatMap((a): RecentRow[] => { const text = bare(a.words); return pages.has(a.page) && text ? [{ at: a.at, text, page: a.page, title: pages.get(a.page)!, entry: null }] : [] })
    const said = [...this.files.entries.values()].flatMap((e): RecentRow[] => {
      if (e.via === 'button' || (e.forgotten && !(e.forgotBy && this.store.undone(e.forgotBy))) || e.own || ['command', 'chat', 'answer', 'profile_import', 'drawing_ask', 'meet'].includes(e.takenAs ?? '')) return []
      const text = single(this.memory.cut(this.files.wordsOf(e.id) ?? '', e.at))
      const last = this.where(e), there = last && pages.has(last) ? last : null
      const page = there ?? (pages.has(e.ctx.page) ? e.ctx.page : null)
      return text && page && !(last && !there) ? [{ at: e.at, text: text.slice(0, 300), page, title: pages.get(page)!, entry: there ? null : e.id }] : []
    })
    return [...typed, ...said].sort((a, b) => b.at.localeCompare(a.at))
  }
}
/** What stands in the conversation for a pasted profile, so that the paste itself is in nothing that is kept. */
export const PASTED = 'A profile from another AI'
