/**
 * The Store: the only code that changes the notebook. Everything is in one database file.
 * Every change goes through one queue, so two never overlap, and is written whole or not at all.
 */
import fs from 'node:fs'
import path from 'node:path'
import { OpError, applyChanges, applyOp, blocks, inverseOf, lineAt, type Change, type PageOp } from '../shared/pageOps.ts'
import { diffChange } from '../shared/merge.ts'
import { LIMITS, THEMES, type AppState, type Hit, type PageData, type PendingOp, type Theme, type TrashItem, type TreeNode, type UndoReply } from '../shared/api.ts'
import { readBoard, words, writeBoard } from './boards/rows.ts'
import { Crash, Db, type DbOptions } from './db.ts'
import { MenoError } from './errors.ts'
import { lock, unlock } from './lock.ts'
import { pageAt, pageChanged, versions, type Hand, type Version } from './history.ts'
import { hashOf, newId } from './ids.ts'
import { find, foundBy, indexBoard, indexPage, type Found } from './search.ts'
import { pdfOf } from './pdf.ts'
import { Side, readSide, saved, writeSide } from './side.ts'
import { Tabs } from './tabs.ts'

/** Pages Meno keeps for a purpose of its own. They are found by this mark, whatever they are called. */
/** `week` holds what is said on the map. It was once shared with a screen for the week. */
export type Role = 'about' | 'loose' | 'week' | 'chat'
/** Who made a page: the person, or Meno. */
export type Author = 'me' | 'meno'
/** What a new page starts with. */
type Start = { id?: string; text?: string; role?: Role; hidden?: boolean; board?: string | null; author?: Author; /** One that Meno is going to write a lesson on. */ lesson?: boolean; meno?: string[] }
/** Pages grouped under names in the sidebar. No page moves. `inside` is the folder it is in. All of them stand in one list, and those in one folder in the order of that list. */
export type Group = { id: string; name: string; pages: string[]; inside?: string }
/** `order` is how pages were put by hand, wherever they stand. `gone` are the folders in the trash. */
export type View = { groups: Group[]; order?: string[]; gone?: Gone[] }
/** `with` are the pages that went to the trash with it, `place` is where it stood. */
export type Gone = Group & { at: string; with?: string[]; place?: number }
type Page = { id: string; title: string; parent: string | null; created: string; changed: string; hidden: boolean; role: string | null; board: string | null; kind: 'note' | 'lesson'; author: Author; text: string; hash: string }

/** One thing an action did, and how to take it back. Both must still apply, or the step is refused. */
export type Act =
  | { op: 'rename'; page: string; from: string; to: string }
  | { op: 'move'; page: string; from: string | null; to: string | null }
  /** `is`: only while the page still says this, by its hash. */
  | { op: 'trash'; page: string; is?: string }
  | { op: 'restore'; page: string; is?: string }
  | { op: 'edit'; page: string; edit: PageOp }
  | { op: 'create'; page: string; title: string; text: string; parent: string | null; board?: string | null; author?: Author; lesson?: boolean; /** The paragraphs on it that Meno wrote, on a page of theirs. */ meno?: string[]; /** It is not taken back once somebody has written on it. */ kept?: boolean }
  /** Conversations go along to the page the text went to. */
  | { op: 'threads'; page: string; from: string; ids: string[] }
  /** Everything the page says, in place of what it said. `open`: it is a lesson that can be typed in afterwards. */
  | { op: 'text'; page: string; from: string; to: string; open: boolean }
  | { op: 'view'; page: ''; from: View | null; to: View | null }
  /** What they decided about a plan, one value for each thing. `goal`: whose it is, or nothing for what belongs to none. */
  | { op: 'plan'; page: ''; set: { goal?: string; key: string; from: string | number | null; to: string | number | null }[] }
  /** A file about them goes to the trash, or comes back. */
  | { op: 'file'; page: ''; file: string; away: boolean }
  /** Nothing on a page, so that something kept elsewhere can be taken back with "undo that". */
  | { op: 'none'; page: string }
  /** Take a drawing from one page to another. */
  | { op: 'drawing'; page: string; from: string; board: string }
  /** The same drawing again, under a name of its own, on another page. `gone`: take the copy out of sight again. */
  | { op: 'copy_drawing'; page: string; from: string; board: string; as: string; gone?: boolean }
type ActStep = { group: number; do: Act; undo: Act | null; /** The page it made. Taken back and done again, it is only brought back. */ made?: string }
const madeIn = (a: Action): string[] => a.steps.flatMap((s) => (s.made ? [s.made] : s.do.op === 'create' ? [s.do.page] : []))
/** `commit` is there on those from before the database. */
type Action = { id: string; at: string; what: string; entry: string | null; commit?: string | null; page: string | null; steps: ActStep[]; undone: boolean; changed: string; times: number }

export type StoreOptions = DbOptions & {
  tabs?: Tabs
  /** How long a tab gets to save an operation or its typing before the server goes on without it. */
  waitMs?: number
  /** Called before every single write. Tests throw from it to stand in for a crash at that point. */
  beforeWrite?: (what: string) => void
}
/** The database in a notebook's folder. */
export const FILE = 'meno.db'

const LIVE = 'select id, title, parent, created, changed, hidden, role, board, kind, author, body as text, hash from page where bin is null'
const now = () => new Date().toISOString()

export class Store {
  readonly root: string
  readonly db: Db
  readonly tabs: Tabs
  readonly boot = newId('boot')
  /** The pages that are not in the trash. Read again after something was taken back. */
  private live: Map<string, Page> | null = null
  private done: Map<string, Action> | null = null
  private pending = new Map<string, PendingOp & { timer: NodeJS.Timeout | null; done: (() => void)[]; failed: ((e: Error) => void)[] }>()
  private finished = new Set<string>()
  /** The last save each tab made of each page, so a tab whose answer got lost can find out that it arrived. */
  private lastSave = new Map<string, string>()
  private queue: Promise<unknown> = Promise.resolve()
  private acting: Promise<unknown> = Promise.resolve()
  private lastActivity = new Map<string, number>()
  private closed = false
  private last = 0
  /** Whether Meno still has to name a new note or find its place. */
  isFresh: (page: string) => boolean = () => false
  /** Told when the text of a page has changed. */
  onWrote: (page: string, was: string, by: Hand) => void = () => {}
  /** A page has come back out of the trash. */
  onBack: (page: string) => void = () => {}
  /** A file about them came out of the trash. Called while that is being written. */
  onFile: (file: string) => void = () => {}

  private constructor(root: string, private readonly opts: StoreOptions) {
    fs.mkdirSync(root, { recursive: true, mode: 0o700 })
    this.root = fs.realpathSync(root)
    lock(this.root)
    try { this.db = new Db(path.join(this.root, FILE), opts) } catch (e) { unlock(this.root); throw e }
    if (opts.beforeWrite) this.db.beforeWrite = opts.beforeWrite
    this.db.onRollback = () => { this.live = null }
    this.tabs = opts.tabs ?? new Tabs()
  }

  static async open(root: string, opts: StoreOptions = {}): Promise<Store> {
    const s = new Store(root, opts)
    try { await s.start() } catch (e) { if (!(e instanceof Crash)) { s.db.close(); unlock(s.root) } throw e }
    return s
  }
  private async start(): Promise<void> {
    // What was on its way to an open page when Meno stopped.
    for (const o of this.db.all<{ id: string; page: string; op: string }>('select id, page, op from pending_op order by n')) {
      this.hold({ id: o.id, page: o.page, op: JSON.parse(o.op) as PageOp })
      await this.applyPending(o.id).catch(this.unlessCrash)
    }
    this.finished.clear()
    // Only a notebook that begins here is a new one. One that holds anything is never asked.
    if (!this.db.get('select 1 from page')) await this.whole(() => { this.create(''); this.keepSetting('first', true) })
  }
  private readonly unlessCrash = (e: unknown) => {
    if (e instanceof Crash) throw e
    this.db.problems.push((e as Error).message)
  }

  /** Told what is not there any more: something that was said, or pages and chats that went to the trash. */
  onGone: (what: { entries?: string[]; pages?: string[] }) => void = () => {}

  /** One change at a time, each of them whole. */
  private whole<T>(fn: () => T): Promise<T> {
    const work = () => this.db.tx(fn)
    const p = this.queue.then(work, work)
    this.queue = p.catch(() => {})
    return p
  }

  // ---------------------------------------------------------------- reading

  private get pages(): Map<string, Page> {
    this.live ??= new Map(this.db.all<Omit<Page, 'hidden'> & { hidden: number }>(LIVE).map((p) => [p.id, { ...p, ...(p.role === 'week' && { title: 'Map' }), hidden: !!p.hidden }]))
    return this.live
  }
  private get actions(): Map<string, Action> {
    this.done ??= new Map(this.db.all<{ data: string }>('select data from action order by n').map((r) => { const a = JSON.parse(r.data) as Action; return [a.id, a] }))
    return this.done
  }
  /** Now, but never the same twice: undo and redo go by what was done last. */
  private moment(): string { this.last = Math.max(Date.now(), this.last + 1); return new Date(this.last).toISOString() }
  private treeChanged(): void { this.db.after(() => this.tabs.all({ type: 'tree' })) }

  private page(id: string): Page {
    const p = this.pages.get(id)
    if (!p) throw new MenoError('NOT_FOUND', 'That page is not here any more.')
    return p
  }
  /** Change what is kept about a page besides its text. */
  private set(p: Page, to: Partial<Pick<Page, 'title' | 'parent'>>): void {
    const next = { ...p, ...to }
    // The name its file had, when it was a file, is of no use once it is called something else.
    this.db.run('update page set title = ?, parent = ?, file = iif(title = ?1, file, null) where id = ?', next.title, next.parent, p.id)
    this.pages.set(p.id, next)
    if (next.title !== p.title) indexPage(this.db, p.id, next.title, p.text, p.author, true)
    this.treeChanged()
  }
  tree(): TreeNode[] {
    const under = new Map<string | null, Page[]>()
    for (const p of this.pages.values()) {
      if (p.hidden) continue
      const list = under.get(p.parent) ?? []
      list.push(p)
      under.set(p.parent, list)
    }
    const build = (parent: string | null): TreeNode[] => {
      // Children follow the order of their links in the parent's text, then the order they were made in.
      const text = parent ? this.pages.get(parent)?.text ?? '' : ''
      const place = (id: string) => { const i = text.indexOf(`](page:${id})`); return i < 0 ? Infinity : i }
      return (under.get(parent) ?? [])
        .sort((a, b) => { const x = place(a.id), y = place(b.id); return x === y ? a.created.localeCompare(b.created) || a.id.localeCompare(b.id) : x - y })
        .map((p) => ({ id: p.id, title: p.title, children: build(p.id), ...(p.board && { board: p.board }), ...(p.kind === 'lesson' && { lesson: true as const }), ...(p.role === 'about' && { about: true as const }), ...(this.isBlank(p.id) && { blank: true as const }) }))
    }
    return build(null)
  }
  read(id: string, tab = ''): PageData {
    const p = this.page(id)
    return { id, title: p.title, text: p.text, hash: p.hash, ...(this.locked(id) && { locked: true as const }), ...(tab && { saved: this.lastSave.get(`${tab}:${id}`) ?? null }) }
  }
  find(q: string): Hit[] {
    return find(this.db, q).map((f) => this.asHit(f))
  }
  private asHit(f: Found): Hit { return { page: f.page!, title: f.title, text: f.text, at: f.board ? Math.max(0, this.page(f.page!).text.indexOf(`](board:${f.board})`)) : f.at, by: f.by, entry: f.entry, when: f.when, score: f.score } }
  /** The same for one thing, by its number in the index. */
  hitOf(doc: number): Hit | null { const f = foundBy(this.db, doc); return f && this.asHit(f) }
  /** Every page with its text, the hidden ones as well. */
  all(): { id: string; title: string; text: string; parent: string | null; role: string | null; created: string; changed: string; kind: 'note' | 'lesson'; author: Author }[] {
    return [...this.pages.values()].map((p) => ({ id: p.id, title: p.title, text: p.text, parent: p.parent, role: p.role, created: p.created, changed: p.changed, kind: p.kind, author: p.author })).sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id))
  }
  /** The page as text to be put into another: a whiteboard is a drawing there. */
  asText(id: string): string {
    const p = this.page(id)
    return [...(p.board ? [`![${p.title.replace(/[[\]\n]/g, ' ')}](board:${p.board})`] : []), p.text].filter((x) => x.trim()).join('\n\n')
  }
  /** False for a drawing that nothing was ever drawn on. */
  hasDrawing(page: string, board: string): boolean { return !!this.db.get('select 1 from board where id = ? and page = ?', board, page) }
  /** The page with this role, or null while there is none. */
  withRole(role: Role): string | null { return [...this.pages.values()].find((p) => p.role === role)?.id ?? null }
  /** The same, made when it is not there. */
  ensure(role: Role, title: string, start: Omit<Start, 'role'> = {}): Promise<string> {
    return this.whole(() => this.withRole(role) ?? this.create(title, null, { ...start, role }))
  }
  /** What was decided for this goal, or, without one, what belongs to none. */
  plan(goal = ''): Record<string, string | number | null> {
    return Object.fromEntries(this.db.all<{ key: string; value: string }>('select key, value from plan_value where goal = ? order by rowid', goal).map((r) => [r.key, JSON.parse(r.value) as string | number]))
  }
  /** Whose values there are, goals and drafts alike. */
  planned(): string[] { return this.db.all<{ goal: string }>("select goal from plan_value where goal <> '' group by goal order by min(rowid)").map((r) => r.goal) }
  /** Null while nothing has been put in folders or in an order. */
  view(): View | null {
    const pages = new Map<string, string[]>()
    for (const r of this.db.all<{ folder: string; page: string }>('select folder, page from folder_page order by folder, place')) pages.set(r.folder, [...(pages.get(r.folder) ?? []), r.page])
    const all = this.db.all<{ id: string; name: string; trashed: string | null; took: string | null; stood: number | null; inside: string | null }>('select id, name, trashed, took, stood, inside from folder order by place').map((f) => ({ ...f, group: { id: f.id, name: f.name, pages: pages.get(f.id) ?? [], ...(f.inside !== null && { inside: f.inside }) } }))
    const groups = all.filter((f) => f.trashed === null).map((f) => f.group)
    const gone = all.filter((f) => f.trashed !== null).map((f): Gone => ({ ...f.group, ...(f.took !== null && { with: JSON.parse(f.took) as string[] }), ...(f.stood !== null && { place: f.stood }), at: f.trashed! }))
    const order = this.db.all<{ page: string }>('select page from page_order order by place').map((r) => r.page)
    return groups.length || gone.length || order.length ? { groups, ...(order.length && { order }), ...(gone.length && { gone }) } : null
  }
  /** The paragraphs Meno wrote on a page that is not a lesson. */
  menosOn(id: string): string[] {
    const p = this.page(id), some = new Set(this.setting<string[]>(`meno:${id}`) ?? [])
    return blocks(p.text).map((b) => b.text).filter((t) => p.author === 'meno' || some.has(t))
  }
  has(id: string): boolean { return this.pages.has(id) }
  /** A new note that nothing has been put on yet. */
  isBlank(id: string): boolean { const p = this.pages.get(id); return !!p && !p.title.trim() && !p.text.trim() && this.isFresh(id) && !this.above(id) && !this.side(id).threads.some((t) => t.turns.some((u) => !u.removed)) }
  private above(id: string): boolean { return [...this.pages.values()].some((p) => p.parent === id) }
  pageIds(): string[] { return [...this.pages.keys()] }
  /** The drawing a page is made of, when it is a whiteboard. */
  boardOf(id: string): string | null { return this.pages.get(id)?.board ?? null }
  /** What the page said before, newest first, and one of those. */
  versions(id: string): Version[] { this.page(id); return versions(this.db, id) }
  version(id: string, n: number): string { return pageAt(this.db, id, n, this.page(id).text) }

  // ---------------------------------------------------------------- writing pages

  private create(title = '', parent: string | null = null, start: Start = {}): string {
    if (parent) this.page(parent)
    const { id = newId('p'), text = '', hidden = false, role = null, board = null } = start
    const kind = start.lesson ? 'lesson' : 'note', author = kind === 'lesson' ? 'meno' : start.author ?? 'me', at = now()
    const p: Page = { id, title, parent, created: at, changed: at, hidden, role, board, kind, author, text, hash: hashOf(text) }
    this.db.run('insert into page(id, parent, title, body, hash, kind, author, role, hidden, board, created, changed) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', id, parent, title, text, p.hash, kind, author, role, hidden ? 1 : 0, board, at, at)
    this.pages.set(id, p)
    if (start.meno?.length) this.keepSetting(`meno:${id}`, start.meno)
    indexPage(this.db, id, title, text, author)
    this.treeChanged()
    return id
  }
  createPage(title = '', parent: string | null = null, more: Pick<Start, 'board' | 'author' | 'lesson'> = {}): Promise<string> {
    if (title.length > LIMITS.title) throw new MenoError('BAD_REQUEST', 'That title is too long.')
    return this.whole(() => this.create(title, parent, more))
  }

  /**
   * Save the text of a page. `base` is the hash of what the tab loaded: if the page has moved on since, nothing is written
   * and the tab gets the current text to merge. `ops` are the operations this text already contains.
   */
  save(id: string, what: string | Change, base: string, ops: string[] = [], tab: string | null = null, saveId = ''): Promise<{ hash: string }> {
    return this.whole(() => {
      const p = this.page(id)
      if (this.locked(id)) throw new MenoError('REFUSED', 'A lesson is not typed in.')
      // Only what changed was sent, which means something only against the text it was changed from.
      const text = typeof what === 'string' ? what : p.hash === base ? applyChanges(p.text, [what]) : null
      const body = text?.replace(/\r\n?/g, '\n') ?? ''
      if (body.length > LIMITS.page) throw new MenoError('BAD_REQUEST', 'This page is too long to save.')
      const hash = hashOf(body)
      if (text === null || (p.hash !== base && p.hash !== hash)) {
        throw new MenoError('STALE', 'This page has changed since it was opened.', { text: p.text, hash: p.hash, applied: ops.filter((o) => this.finished.has(o)), saved: this.lastSave.get(`${tab}:${id}`) ?? null })
      }
      this.put(p, body, ops.filter((o) => this.pending.has(o)), tab, 'me')
      if (tab && saveId) this.db.after(() => this.lastSave.set(`${tab}:${id}`, saveId))
      return { hash }
    })
  }
  private put(p: Page, text: string, ops: string[], tab: string | null, by: Hand): void {
    for (const id of ops) this.db.run('delete from pending_op where id = ?', id)
    if (ops.length) this.db.after(() => { for (const id of ops) this.settled(id) })
    const was = p.text
    if (was === text) return
    // Only Meno makes a lesson, and it stays one.
    const at = now(), kind = p.kind === 'lesson' || (by !== 'me' && ops.some((id) => this.pending.get(id)?.op.kind === 'publish_lesson')) ? 'lesson' : 'note', author = kind === 'lesson' ? 'meno' : p.author
    const next: Page = { ...p, text, hash: hashOf(text), kind, author, changed: at }
    pageChanged(this.db, p.id, was, text, { made: p.changed, at, by })
    this.db.run('update page set body = ?, hash = ?, kind = ?, author = ?, changed = ? where id = ?', text, next.hash, kind, author, at, p.id)
    this.pages.set(p.id, next)
    indexPage(this.db, p.id, p.title, text, author)
    this.db.after(() => this.tabs.all({ type: 'page', id: p.id, hash: next.hash, tab }))
    // What Meno put there is not something they wrote.
    if (tab) this.wrote(p.id, ops.reduce((t, id) => { try { return applyOp(t, this.pending.get(id)!.op) } catch { return t } }, was), text)
    const links = (t: string) => (t.match(/\]\(page:\w+/g) ?? []).join()
    if (links(was) !== links(text)) this.treeChanged()
    this.db.after(() => this.onWrote(p.id, was, by))
  }
  /** One line per page per ten minutes for Recent, with the first words written. */
  wrote(page: string, was: string, is: string): void {
    const at = Date.now()
    if (at - (this.lastActivity.get(page) ?? 0) < 600_000) return
    const words = diffChange(was, is)?.insert.replace(/\s+/g, ' ').trim()
    if (!words) return
    this.db.after(() => this.lastActivity.set(page, at))
    this.db.run('insert into activity(data) values (?)', JSON.stringify({ at: new Date(at).toISOString(), page, words: words.slice(0, 120) }))
  }

  // ---------------------------------------------------------------- conversations

  side(id: string): Side { return readSide(this.db, id) }
  /** Change the conversations on a page. Ones that cannot be read are never written over. */
  changeSide(id: string, change: (now: Side) => Side): Promise<Side> {
    return this.whole(() => {
      this.page(id)
      const was = this.side(id), next = Side.parse(change(was))
      writeSide(this.db, id, next)
      const here = new Set(next.threads.flatMap((t) => t.turns.flatMap((u) => (u.removed ? [] : [u.id])))), gone = was.threads.flatMap((t) => t.turns.flatMap((u) => (u.entry && !u.removed && !here.has(u.id) ? [u.entry] : [])))
      if (gone.length) this.db.after(() => this.onGone({ entries: gone }))
      return next
    })
  }
  /** Every chat is a page of its own that is never shown as one. The one that was made last comes first. */
  chats(): { id: string; name: string; at: string; lesson?: string }[] {
    const said = new Map(this.db.all<{ page: string; at: string }>(`select t.page as page, max(u.at) as at from turn u join thread t on t.n = u.thread join page p on p.id = t.page where p.role = 'chat' and coalesce(u.removed, 0) = 0 and ${saved('t.page')} group by t.page`).map((r) => [r.page, r.at]))
    return [...this.pages.values()].filter((p) => p.role === 'chat' && said.has(p.id)).map((p) => { const lesson = this.lessonOf(p.id); return { id: p.id, name: p.title || this.firstWords(p.id), at: said.get(p.id)!, ...(lesson && { lesson }) } }).sort((a, b) => b.at.localeCompare(a.at))
  }
  /** What a chat is called until Meno has answered in it. */
  private firstWords(id: string): string {
    const u = this.side(id).threads.flatMap((t) => t.turns).find((x) => x.by === 'me' && !x.removed), first = String(u?.text || (u && pdfOf(u)?.name) || '').replace(/\s+/g, ' ').trim()
    return first.length > 40 ? `${first.slice(0, 40).replace(/\s\S*$/, '')}…` : first
  }
  isChat(id: string): boolean { return this.pages.get(id)?.role === 'chat' }
  /** The lesson a chat was begun beside, for as long as that is there. */
  lessonOf(chat: string): string | null { const on = this.besideOf(chat); return on && this.has(on) ? on : null }
  /** The same, also when that lesson is gone. */
  besideOf(chat: string): string | null { return this.setting<string>(`beside:${chat}`) ?? null }
  /** One in which nothing has been said yet is used again. `lesson`: it is begun beside that lesson. */
  newChat(lesson: string | null = null): Promise<string> {
    return this.whole(() => {
      const had = [...this.pages.values()].find((p) => p.role === 'chat' && !this.pdfOf(p.id) && this.setting<string>(`beside:${p.id}`) === lesson && !this.db.get('select 1 from turn u join thread t on t.n = u.thread where t.page = ?', p.id))?.id
      if (had) return had
      const id = this.create('', null, { role: 'chat', hidden: true })
      if (lesson) this.keepSetting(`beside:${id}`, lesson)
      return id
    })
  }
  /** The PDF that a chat is about, by where it is. */
  pdfOf(chat: string): string | null { return this.setting<string>(`pdf:${chat}`) ?? null }
  newPdfChat(at: string): Promise<string> { return this.whole(() => { const id = this.create('', null, { role: 'chat', hidden: true }); this.keepSetting(`pdf:${id}`, at); return id }) }
  nameChat(id: string, name: string): Promise<void> { return this.whole(() => { if (this.isChat(id)) this.set(this.page(id), { title: name.slice(0, LIMITS.title) }) }) }

  /** For everything else that is kept: its changes wait their turn like every other one, and each is whole. */
  change<T>(fn: (db: Db) => T): Promise<T> { return this.whole(() => fn(this.db)) }
  /** Text that is kept by itself, such as a long paste. */
  text(id: string): string | null { return this.db.get<{ body: string }>('select body from blob where id = ?', id)?.body ?? null }

  // ---------------------------------------------------------------- operations on a page that may be open

  /**
   * Change a named place in a page. If a tab has the page open, that tab applies it to the text being typed and its next
   * save carries it. If the tab does not answer in time, it goes into the page here. Resolves once it is saved.
   * The same id is never applied twice, so a caller may simply ask again after a crash.
   */
  async submit(page: string, op: PageOp, id = newId('o')): Promise<void> {
    if (this.finished.has(id)) return
    if (op.kind !== 'publish_lesson' && this.locked(page)) throw new MenoError('REFUSED', 'A lesson is not changed by hand.')
    let settled: Promise<void> | null = null
    await this.whole(() => {
      this.page(page)
      if (!this.pending.has(id)) this.db.run('insert into pending_op(id, page, op) values (?, ?, ?)', id, page, JSON.stringify(op))
      this.db.after(() => {
        if (!this.pending.has(id)) this.hold({ id, page, op })
        const w = this.pending.get(id)!
        settled = new Promise((done, failed) => { w.done.push(done); w.failed.push(failed) })
        // Nobody types in a lesson, so there is nothing in a tab to wait for.
        const owner = this.locked(page) ? null : this.tabs.owner(page)
        if (owner) {
          owner.send({ type: 'op', op: { id, page, op } })
          w.timer = setTimeout(() => void this.applyPending(id).catch(() => {}), this.opts.waitMs ?? 3000)
        }
      })
    })
    if (!this.pending.get(id)?.timer) void this.applyPending(id).catch(() => {})
    await settled
  }
  private hold(op: PendingOp): void {
    this.pending.set(op.id, { ...op, timer: null, done: [], failed: [] })
  }
  private async applyPending(id: string): Promise<void> {
    try {
      await this.whole(() => {
        const w = this.pending.get(id)
        if (!w) return
        const p = this.page(w.page)
        this.put(p, applyOp(p.text, w.op), [id], null, 'meno')
      })
    } catch (e) {
      const w = this.pending.get(id)
      if (!w) throw e
      if (!(e instanceof Crash)) {
        if (w.timer) clearTimeout(w.timer)
        this.pending.delete(id)
        await this.whole(() => this.db.run('delete from pending_op where id = ?', id)).catch(this.unlessCrash)
      }
      for (const f of w.failed) f(e as Error)
      throw e
    }
  }
  private settled(id: string): void {
    const w = this.pending.get(id)
    if (!w) return
    if (w.timer) clearTimeout(w.timer)
    this.pending.delete(id)
    this.finished.add(id)
    for (const f of w.done) f()
  }

  // ---------------------------------------------------------------- actions, undo and redo

  private family(id: string): string[] {
    const under = new Map<string, string[]>()
    for (const p of this.pages.values()) if (p.parent) under.set(p.parent, [...(under.get(p.parent) ?? []), p.id])
    const all = (x: string): string[] => [x, ...(under.get(x) ?? []).flatMap(all)]
    return all(id)
  }
  /** Do something the learner asked for, as one action that "undo that" can take back. */
  act(what: string, page: string | null, acts: Act[] | (() => Act[]), entry: string | null = null, still: () => boolean = () => true): Promise<string> {
    return this.oneAction(async () => {
      const list = typeof acts === 'function' ? acts() : acts
      if (!list.length) return ''
      await this.ready(list)
      return this.whole(() => {
        if (!still()) throw new MenoError('CONFLICT', 'One of those pages has changed meanwhile, so nothing was done.')
        const action: Action = { id: newId('a'), at: this.moment(), what, entry, page, steps: list.map((a) => ({ group: 0, do: a, undo: null })), undone: true, changed: '', times: 0 }
        const failed = this.perform(action, 'do')
        if (failed.length) throw failed[0]!
        return action.id
      })
    })
  }
  /** The same, for what Meno does by itself while they do something else. It is no step of theirs, so "undo" passes over it. */
  quietly(acts: () => Act[]): Promise<void> {
    return this.oneAction(() => this.whole(() => { for (const a of acts()) this.runAct(a) }))
  }
  /** Meno's name for a page that they have given none. */
  nameIt(id: string, title: string): Promise<void> { return this.oneAction(() => this.whole(() => { const p = this.pages.get(id); if (p && !p.title.trim()) this.set(p, { title: title.slice(0, LIMITS.title) }) })) }
  /** What was done for this line and still stands, the newest first. */
  doneFor(entry: string): { id: string; what: string }[] { return [...this.actions.values()].filter((a) => a.entry === entry && !a.undone).reverse().map((a) => ({ id: a.id, what: a.what })) }
  didFor(entry: string, but: ReadonlySet<string> = new Set()): 'can' | 'done' | null { const all = [...this.actions.values()].filter((a) => a.entry === entry && !but.has(a.id)); return !all.length ? null : all.some((a) => !a.undone) ? 'can' : 'done' }
  /** What was done under a name like that and still stands. */
  did(like: RegExp): { id: string; what: string; entry: string | null; page: string | null }[] { return [...this.actions.values()].filter((a) => !a.undone && like.test(a.what)) }
  /** The pages that were made for a line, and are still there. */
  madeFor(entry: string): string[] { return [...new Set((this.of().get(entry) ?? []).flatMap(madeIn))].filter((p) => this.has(p) && !this.isChat(p) && !this.pages.get(p)?.role) }
  /** The same for those that are in the trash now. */
  binnedFor(entry: string): { page: string; title: string }[] {
    const ids = [...new Set((this.of().get(entry) ?? []).filter((a) => !a.undone).flatMap(madeIn))]
    return ids.flatMap((id) => { const p = this.has(id) ? undefined : this.db.get<{ title: string }>('select title from page where id = ? and bin is not null', id); return p ? [{ page: id, title: p.title }] : [] })
  }
  /** Each page that was made for something they said, with what that was. */
  makers(): Map<string, string> { this.of(); return this.maker }
  /** The actions that made a page, for each line, until something else is done. */
  private byEntry: Map<string, Action[]> | null = null
  private maker = new Map<string, string>()
  private of(): Map<string, Action[]> {
    if (this.byEntry) return this.byEntry
    const all = this.byEntry = new Map<string, Action[]>()
    this.maker = new Map()
    for (const a of this.actions.values()) if (a.entry !== null) { const made = madeIn(a); if (made.length) { all.set(a.entry, [...(all.get(a.entry) ?? []), a]); for (const p of made) this.maker.set(p, a.entry) } }
    return all
  }
  /** Takes all of that back, the newest first, and stops at one that cannot be. */
  async undoFor(entry: string): Promise<UndoReply> {
    let last: UndoReply = { nothing: true }
    for (const a of this.doneFor(entry)) { last = await this.undo(a.id); if ('nothing' in last || last.failed.length) break }
    return last
  }
  /** The newest of what was done for lines like that. */
  async undoLast(of: (entry: string, page: string | null) => boolean): Promise<UndoReply> {
    const last = [...this.actions.values()].findLast((a) => !a.undone && a.entry !== null && of(a.entry, a.page))
    return last ? this.undo(last.id) : { nothing: true }
  }
  /** Whether it can be taken back as things are: what it did still stands, and nothing newer has taken its place. */
  stands(action: string): boolean {
    const a = this.actions.get(action), plans = new Map<string, ReturnType<Store['plan']>>(), planOf = (goal = '') => plans.get(goal) ?? plans.set(goal, this.plan(goal)).get(goal)!
    // What belongs to a study plan goes back into one that is there, and not into nothing.
    const sets = a?.steps.flatMap(({ undo: u }) => (u?.op === 'plan' ? u.set : [])) ?? []
    const over = sets.some((c) => c.key.startsWith('study.') && c.to !== null && !('study.state' in planOf(c.goal)) && !sets.some((x) => x.key === 'study.state' && (x.goal ?? '') === (c.goal ?? '')))
    return !!a && !a.undone && !over && a.steps.every(({ undo: u }) => !u || (u.op === 'plan' ? u.set.every((c) => [c.from, c.to].includes(planOf(c.goal)[c.key] ?? null)) : u.op === 'edit' && u.edit.kind === 'set_line' ? !!u.edit.back || lineAt(this.pages.get(u.page)?.text ?? '', u.edit.line) >= 0 : u.op === 'edit' && u.edit.kind === 'remove_block' ? !!this.pages.get(u.page)?.text.includes(u.edit.block) : true))
  }
  undone(action: string): boolean { return this.actions.get(action)?.undone ?? false }
  private oneAction<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.acting.then(fn, fn)
    this.acting = p.catch(() => {})
    return p
  }
  /** Open editors save first, and nothing goes ahead while a page it touches still has unsaved typing. */
  private async ready(acts: Act[]): Promise<void> {
    const ids = [...new Set(acts.flatMap((a) => this.family(a.page)))]
    if (!(await this.tabs.settle(ids, this.opts.waitMs ?? 3000))) throw new MenoError('UNSAVED', 'That page still has typing that is not saved.')
    for (const w of [...this.pending.values()]) if (ids.includes(w.page)) await this.applyPending(w.id).catch(this.unlessCrash)
  }
  /** Run an action forwards or backwards. Groups succeed or fail on their own, and one that fails leaves nothing behind. */
  private perform(action: Action, way: 'do' | 'undo'): Error[] {
    const groups = [...new Set(action.steps.map((s) => s.group))]
    if (way === 'undo') groups.reverse()
    const failed: Error[] = []
    let steps = action.steps
    for (const g of groups) {
      const next = steps.map((s) => ({ ...s })), mine = next.filter((s) => s.group === g)
      if (way === 'undo') mine.reverse()
      try {
        this.db.tx(() => {
          for (const s of mine) {
            const act = way === 'do' ? s.do : s.undo
            if (!act) throw new MenoError('CONFLICT', 'That cannot be taken back.')
            const back = this.runAct(act)
            // Doing it again may find a slightly different place, so the way back is always the newest one.
            if (back) { if (way === 'do') s.undo = back; else { if (s.do.op === 'create') s.made = s.do.page; s.do = back } }
          }
        })
        steps = next
      } catch (e) {
        if (e instanceof Crash) throw e
        failed.push(e as Error)
      }
    }
    if (failed.length < groups.length) {
      const line: Action = { ...action, steps, undone: way === 'undo', changed: this.moment(), times: action.times + 1 }
      this.db.run('insert into action(id, data) values (?, ?) on conflict(id) do update set data = excluded.data', line.id, JSON.stringify(line))
      this.db.after(() => { this.actions.set(line.id, line); this.byEntry = null })
    }
    return failed
  }
  /** Do one act and return the act that takes it back. */
  private runAct(a: Act): Act | null {
    if (a.op === 'none') return a
    if (a.op === 'text') {
      const p = this.page(a.page), open = this.openLessons()
      if (p.text !== a.to && p.text !== a.from) throw new MenoError('CONFLICT', `"${p.title}" has been changed since.`)
      this.put(p, a.to, [], null, 'action')
      this.keepSetting('openLessons', a.open ? [...new Set([...open, a.page])] : open.filter((x) => x !== a.page))
      return { op: 'text', page: a.page, from: a.to, to: a.from, open: !a.open }
    }
    if (a.op === 'edit') {
      if (this.locked(a.page)) throw new MenoError('CONFLICT', 'A lesson is not changed by hand.')
      const p = this.page(a.page), inverse = inverseOf(p.text, a.edit)
      this.put(p, applyOp(p.text, a.edit), [], null, 'action')
      return inverse && { op: 'edit', page: a.page, edit: inverse }
    }
    if (a.op === 'view') {
      const is = this.view()
      if (!sameView(is, a.to)) {
        const to = sameView(is, a.from) ? a.to : mergeViews(is, a.from, a.to)
        if (to === undefined) throw new MenoError('CONFLICT', 'The folders have been changed since.')
        writeView(this.db, to)
        this.treeChanged()
        return { op: 'view', page: '', from: to, to: is }
      }
      return { op: 'view', page: '', from: a.to, to: a.from }
    }
    if (a.op === 'plan') {
      for (const c of a.set) { const v = this.plan(c.goal)[c.key] ?? null; if (v !== c.to && v !== c.from) throw new MenoError('CONFLICT', 'The plan has been changed since.') }
      for (const c of a.set) if (c.to === null) this.db.run('delete from plan_value where goal = ? and key = ?', c.goal ?? '', c.key)
      else this.db.run('insert into plan_value(goal, key, value) values (?, ?, ?) on conflict(goal, key) do update set value = excluded.value', c.goal ?? '', c.key, JSON.stringify(c.to))
      this.treeChanged()
      return { op: 'plan', page: '', set: a.set.map((c) => ({ ...c, from: c.to, to: c.from })) }
    }
    if (a.op === 'file') {
      if (!this.db.get('select 1 from file where id = ?', a.file)) throw new MenoError('NOT_FOUND', 'That file is not here any more.')
      this.db.run('update file set trashed = ? where id = ?', a.away ? now() : null, a.file)
      if (!a.away) this.onFile(a.file)
      this.treeChanged()
      return { ...a, away: !a.away }
    }
    if (a.op === 'create') {
      const back = (): Act => ({ op: 'trash', page: a.page, ...(a.kept && { is: this.page(a.page).hash }) })
      if (this.pages.has(a.page)) return back()
      // Taken back and done again: it is still in the trash, with all that came after.
      if (this.binned(a.page)) this.putBack(a.page)
      else this.create(a.title, a.parent && this.pages.has(a.parent) ? a.parent : null, { id: a.page, text: a.text, board: a.board ?? null, ...(a.author && { author: a.author }), ...(a.lesson && { lesson: true }), ...(a.meno && { meno: a.meno }) })
      return back()
    }
    if (a.op === 'threads') {
      for (const id of [a.from, a.page]) this.page(id)
      const go = this.db.all<{ n: number; id: string }>('select n, id from thread where page = ? order by place, n', a.from).filter((t) => a.ids.includes(t.id))
      const last = this.db.get<{ place: number }>('select coalesce(max(place), -1) as place from thread where page = ?', a.page)!.place
      for (const [i, t] of go.entries()) this.db.run('update thread set page = ?, place = ? where n = ?', a.page, last + 1 + i, t.n)
      if (go.length) this.db.after(() => { for (const page of [a.from, a.page]) this.tabs.all({ type: 'talk', page }) })
      return { op: 'threads', page: a.from, from: a.page, ids: a.ids }
    }
    if (a.op === 'restore') {
      if (!this.pages.has(a.page)) this.putBack(a.page)
      return { op: 'trash', page: a.page, ...(a.is && { is: a.is }) }
    }
    if (a.op === 'trash') {
      if (a.is && this.pages.has(a.page) && this.page(a.page).hash !== a.is) throw new MenoError('CONFLICT', `"${this.page(a.page).title}" has been changed since.`)
      if (this.pages.has(a.page) || !this.binned(a.page)) this.throwAway(this.page(a.page))
      return { op: 'restore', page: a.page, ...(a.is && { is: a.is }) }
    }
    if (a.op === 'copy_drawing') {
      this.page(a.page)
      // A copy stays when it is undone: nothing points at it, and a redo finds what was drawn on it since.
      if (a.gone) indexBoard(this.db, a.as, { me: [], meno: [] })
      else {
        const copy = this.hasDrawing(a.page, a.as) ? readBoard(this.db, a.as) : null, from = copy ?? (this.hasDrawing(a.from, a.board) ? readBoard(this.db, a.board) : null)
        if (!from) throw new MenoError('NOT_FOUND', 'That drawing is not here any more.')
        if (copy) words(this.db, copy)
        else writeBoard(this.db, a.page, { ...from, id: a.as }, 'action')
      }
      return { ...a, gone: !a.gone }
    }
    if (a.op === 'drawing') {
      this.page(a.page)
      if (!this.hasDrawing(a.page, a.board)) {
        if (!this.hasDrawing(a.from, a.board)) throw new MenoError('NOT_FOUND', 'That drawing is not here any more.')
        this.db.run('update board set page = ? where id = ?', a.page, a.board)
      }
      return { op: 'drawing', page: a.from, from: a.page, board: a.board }
    }
    const p = this.page(a.page)
    if (a.op === 'rename') {
      const back: Act = { op: 'rename', page: a.page, from: a.to, to: a.from }
      if (p.title === a.to) return back
      if (p.title !== a.from) throw new MenoError('CONFLICT', `"${p.title}" has been renamed since.`)
      this.set(p, { title: a.to })
      return back
    }
    const back: Act = { op: 'move', page: a.page, from: a.to, to: a.from }
    if (p.parent === a.to) return back
    if (p.parent !== a.from) throw new MenoError('CONFLICT', `"${p.title}" has been moved since.`)
    if (a.to && this.family(p.id).includes(this.page(a.to).id)) throw new MenoError('BAD_REQUEST', 'A page cannot go inside itself.')
    this.set(p, { parent: a.to })
    return back
  }
  private binned(id: string): boolean { return !!this.db.get('select 1 from page where id = ? and bin = id', id) }
  /** What is under it goes along. Each of them remembers with which page it went. */
  private throwAway(p: Page): void {
    const pages = [...this.family(p.id)]
    this.db.after(() => this.onGone({ pages }))
    for (const id of pages) {
      this.db.run('update page set bin = ?, trashed = ? where id = ?', p.id, id === p.id ? now() : null, id)
      this.pages.delete(id)
    }
    this.treeChanged()
  }
  private putBack(id: string): void {
    const card = this.db.get<{ parent: string | null }>('select parent from page where id = ? and bin = id', id)
    if (!card) throw new MenoError('NOT_FOUND', 'That page is not in the trash.')
    this.db.run('update page set trashed = null, parent = ? where id = ?', card.parent && this.pages.has(card.parent) ? card.parent : null, id)
    const back = this.db.all<{ id: string }>('select id from page where bin = ?', id).map((r) => r.id)
    this.db.run('update page set bin = null where bin = ?', id)
    this.db.after(() => { for (const x of back) this.onBack(x) })
    this.live = null
    this.treeChanged()
  }

  /** `step`: it can be taken back, also when it is the first name the page gets. */
  async rename(id: string, title: string, step = false, entry: string | null = null): Promise<void> {
    const to = title.replace(/\s+/g, ' ').trim()
    if (to.length > LIMITS.title) throw new MenoError('BAD_REQUEST', 'That title is too long.')
    const from = this.page(id).title
    if (from === to) return
    // Naming a page for the first time is part of writing it, not something to undo.
    if (!from && !step) { await this.oneAction(() => this.whole(() => { this.set(this.page(id), { title: to }) })); return }
    await this.act(`Renamed ${from || 'Untitled'} to ${to || 'nothing'}`, id, () => (this.page(id).title === to ? [] : [{ op: 'rename', page: id, from: this.page(id).title, to }]), entry)
  }
  async move(id: string, parent: string | null): Promise<void> {
    const from = this.page(id).parent
    if (parent) this.page(parent)
    if (from !== parent) await this.act(`Moved ${this.page(id).title || 'a page'}`, id, [{ op: 'move', page: id, from, to: parent }])
  }
  async trash(id: string): Promise<void> {
    await this.act(`Put ${this.page(id).title || 'a page'} in the trash`, id, [{ op: 'trash', page: id }])
  }
  async restore(id: string, entry: string | null = null): Promise<void> {
    if (!this.binned(id)) throw new MenoError('NOT_FOUND', 'That page is not in the trash.')
    await this.act('Put a page back', id, [{ op: 'restore', page: id }], entry)
  }
  trashed(): TrashItem[] { return this.db.all('select id, title, trashed as at from page where bin = id order by trashed desc, id') }

  /** What was done to a file that was deleted forever can be neither taken back nor done again, so it is passed over. */
  private readonly can = (a: Action): boolean => a.steps.every((s) => s.do.op !== 'file' || !!this.db.get('select 1 from file where id = ?', s.do.file))
  /** Take back the newest action that still stands, or a named one. */
  undo(id?: string): Promise<UndoReply> {
    return this.back('undo', () => (id ? this.actions.get(id) : [...this.actions.values()].filter((a) => !a.undone && this.can(a)).sort((a, b) => b.id.localeCompare(a.id))[0]))
  }
  /** Put back the last thing undone, unless something new has been done since. */
  redo(of: (a: { entry: string | null; page: string | null }) => boolean = () => true): Promise<UndoReply> {
    const newest = [...this.actions.values()].reduce((m, a) => (a.at > m ? a.at : m), '')
    return this.back('do', () => [...this.actions.values()].filter((a) => a.undone && a.changed >= newest && this.can(a) && of(a)).sort((a, b) => b.changed.localeCompare(a.changed))[0])
  }
  private back(way: 'do' | 'undo', pick: () => Action | undefined): Promise<UndoReply> {
    return this.oneAction(async () => {
      const a = pick()
      if (!a || a.undone !== (way === 'do')) return { nothing: true }
      await this.ready(a.steps.map((s) => s.do))
      const failed = await this.whole(() => this.perform(a, way))
      return { what: a.what, page: a.page, failed: failed.map((e) => (e instanceof MenoError || e instanceof OpError ? e.message : 'That could not be put back.')) }
    })
  }

  // ---------------------------------------------------------------- the rest

  setting<T>(key: string): T | null { const r = this.db.get<{ value: string }>('select value from setting where key = ?', key); return r ? (JSON.parse(r.value) as T) : null }
  keepSetting(key: string, value: unknown): void { this.db.run('insert into setting(key, value) values (?, ?) on conflict(key) do update set value = excluded.value', key, JSON.stringify(value)) }
  /** Lessons from when they could be typed in, with words in them that could not be taken out. */
  private openLessons(): string[] { return this.setting<string[]>('openLessons') ?? [] }
  leaveOpen(page: string): Promise<void> { return this.whole(() => this.keepSetting('openLessons', [...new Set([...this.openLessons(), page])])) }
  /** A lesson: only Meno writes in it. */
  locked(page: string): boolean { return this.pages.get(page)?.kind === 'lesson' && !this.openLessons().includes(page) }
  /** Whether the calls to the models are recorded. Known from when Meno was started. */
  traced = false
  getState(): AppState {
    const lastPage = this.setting<string>('lastPage'), theme = this.setting<Theme>('theme')
    return { lastPage: lastPage && this.pages.has(lastPage) ? lastPage : null, theme: theme && THEMES.includes(theme) ? theme : 'white', ...(this.setting('first') === true && { first: true }), ...(this.traced && { traces: true as const }) }
  }
  keepModels(to: Record<string, string>): Promise<void> { return this.whole(() => this.keepSetting('models', to)) }
  keepFolder(to: { path: string; name: string } | null): Promise<void> { return this.whole(() => this.keepSetting('folder', to)) }
  setState(next: Partial<AppState>): Promise<void> {
    return this.whole(() => {
      for (const [key, value] of Object.entries(next)) if (value !== undefined && value !== this.setting(key)) this.keepSetting(key, value)
    })
  }
  health(): { workspace: string; pages: number; problems: string[] } {
    return { workspace: this.root, pages: this.pages.size, problems: [...new Set(this.db.problems)] }
  }
  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    await this.acting
    for (const id of [...this.pending.keys()]) await this.applyPending(id).catch(() => {})
    await this.queue
    this.db.close()
    unlock(this.root)
  }
  /** Tests only: drop everything on the floor, as if the process had died. */
  abandon(): void {
    this.closed = true
    for (const w of this.pending.values()) if (w.timer) clearTimeout(w.timer)
    this.db.close()
    unlock(this.root)
  }
}
/** What was changed from one to the other, changed on what is there now. Undefined when both touched the same thing. */
export function mergeViews(is: View | null, from: View | null, to: View | null): View | undefined {
  const now = structuredClone(is ?? { groups: [] }), was = from ?? { groups: [] }, will = to ?? { groups: [] }
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b), ids = (g: Group[]) => g.map((x) => x.id)
  const at = (g: Group[], page: string) => g.find((x) => x.pages.includes(page))?.id ?? null
  for (const page of new Set([...was.groups, ...will.groups].flatMap((g) => g.pages))) {
    const a = at(was.groups, page), b = at(will.groups, page)
    if (a === b) continue
    if (at(now.groups, page) !== a) return undefined
    for (const g of now.groups) g.pages = g.pages.filter((p) => p !== page)
  }
  for (const g of was.groups) {
    const next = will.groups.find((x) => x.id === g.id), here = now.groups.find((x) => x.id === g.id)
    // Something was put in it since, or it has another name.
    if (!next) { if (here && (here.pages.length || here.name !== g.name || now.groups.some((x) => x.inside === g.id && !was.groups.some((y) => y.id === x.id && y.inside === g.id)))) return undefined; now.groups = now.groups.filter((x) => x !== here); continue }
    if (!here) { if (same(g, next)) continue; return undefined }
    if (g.name !== next.name) { if (here.name !== g.name) return undefined; here.name = next.name }
    if (g.inside !== next.inside) {
      if (here.inside !== g.inside) return undefined
      // Where it goes may have been put in it since.
      for (let up = next.inside; up; up = now.groups.find((x) => x.id === up)?.inside) if (up === g.id) return undefined
      if (next.inside) here.inside = next.inside; else delete here.inside
    }
  }
  for (const [i, g] of will.groups.entries()) {
    let here = now.groups.find((x) => x.id === g.id)
    if (!here) { if (was.groups.some((x) => x.id === g.id)) continue; here = { ...g, pages: [] }; now.groups.splice(i, 0, here) }
    const old = was.groups.find((x) => x.id === g.id)?.pages ?? []
    for (const page of g.pages) if (!old.includes(page)) {
      const before = g.pages.slice(0, g.pages.indexOf(page)).findLast((p) => here.pages.includes(p))
      here.pages.splice(before ? here.pages.indexOf(before) + 1 : 0, 0, page)
    }
    const stay = old.filter((p) => g.pages.includes(p)), order = g.pages.filter((p) => old.includes(p))
    if (!same(stay, order)) { if (!same(here.pages.filter((p) => stay.includes(p)), stay) || here.pages.length !== g.pages.length) return undefined; here.pages = g.pages }
  }
  const both = ids(was.groups).filter((x) => ids(will.groups).includes(x)), order = ids(will.groups).filter((x) => both.includes(x))
  if (!same(both, order)) { if (!same(ids(now.groups), ids(was.groups))) return undefined; now.groups.sort((a, b) => ids(will.groups).indexOf(a.id) - ids(will.groups).indexOf(b.id)) }
  if (!same(was.order ?? [], will.order ?? [])) {
    if (same(now.order ?? [], was.order ?? [])) now.order = will.order ?? []
    else { const gone = (was.order ?? []).filter((p) => !will.order?.includes(p)); now.order = [...(now.order ?? []).filter((p) => !gone.includes(p)), ...(will.order ?? []).filter((p) => !was.order?.includes(p) && !now.order?.includes(p))] }
  }
  const bin = (v: View) => v.gone ?? []
  for (const g of bin(was)) if (!bin(will).some((x) => x.id === g.id)) now.gone = bin(now).filter((x) => x.id !== g.id)
  for (const g of bin(will)) if (!bin(was).some((x) => x.id === g.id) && !bin(now).some((x) => x.id === g.id)) now.gone = [...bin(now), g]
  if (now.groups.some((g) => bin(now).some((x) => x.id === g.id))) return undefined
  if (!now.order?.length) delete now.order
  if (!now.gone?.length) delete now.gone
  return now
}
/** Having no folders is the same however it is said. Those from before folders had an id are known by their place. */
function sameView(x: View | null, y: View | null): boolean {
  const plain = (v: View | null) => JSON.stringify([(v?.groups ?? []).map((g, i) => [g.id ?? `f_old${i}`, g.name, g.pages, g.inside ?? null]), v?.order ?? [], (v?.gone ?? []).map((g) => [g.id, g.name, g.pages, g.at, g.with ?? null, g.place ?? null, g.inside ?? null])])
  return plain(x) === plain(y)
}
export function writeView(db: Db, v: View | null): void {
  const all = [...(v?.groups ?? []).map((g, i): Gone & { at: string } => ({ ...g, id: g.id ?? `f_old${i}`, at: '' })), ...(v?.gone ?? [])]
  const pages = (id: string) => db.all<{ page: string }>('select page from folder_page where folder = ? order by place', id).map((r) => r.page)
  for (const f of db.all<{ id: string }>('select id from folder')) if (!all.some((g) => g.id === f.id)) db.run('delete from folder where id = ?', f.id)
  for (const [place, g] of all.entries()) {
    db.run('insert into folder(id, name, place, trashed, took, stood, inside) values (?, ?, ?, ?, ?, ?, ?) on conflict(id) do update set name = excluded.name, place = excluded.place, trashed = excluded.trashed, took = excluded.took, stood = excluded.stood, inside = excluded.inside', g.id, g.name, place, g.at || null, g.with ? JSON.stringify(g.with) : null, g.place, g.inside)
    if (pages(g.id).join() === g.pages.join()) continue
    db.run('delete from folder_page where folder = ?', g.id)
    for (const [i, p] of g.pages.entries()) db.run('insert into folder_page(folder, place, page) values (?, ?, ?)', g.id, i, p)
  }
  const order = v?.order ?? []
  if (db.all<{ page: string }>('select page from page_order order by place').map((r) => r.page).join() !== order.join()) {
    db.run('delete from page_order')
    for (const [i, p] of order.entries()) db.run('insert into page_order(place, page) values (?, ?)', i, p)
  }
}
