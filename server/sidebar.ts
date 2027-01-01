/**
 * The order and the folders of the sidebar. A folder groups pages under a name and is not a page, so nothing
 * that points at a page changes when it moves. What somebody does here by hand is one action each, like anything Meno does.
 */
import { LIMITS, type Folders, type TrashItem, type TreeNode } from '../shared/api.ts'
import { MenoError } from './errors.ts'
import { newId } from './ids.ts'
import type { Act, Author, Gone, Group, Store, View } from './store.ts'

/** Where to put something. In a folder, under a page, or at the top when neither is given. `before` is the one it goes in front of. */
export type Place = { folder?: string | null; parent?: string | null; before?: string | null }

const EMPTY: View = { groups: [] }
const named = (t: string) => t || 'Untitled'
const nameFor = (t: string): string => {
  const name = t.replace(/\s+/g, ' ').trim()
  if (!name) throw new MenoError('BAD_REQUEST', 'A folder needs a name.')
  if (name.length > LIMITS.title) throw new MenoError('BAD_REQUEST', 'That name is too long.')
  return name
}
const into = (list: string[], one: string, before: string | null | undefined): string[] => {
  const rest = list.filter((x) => x !== one), at = before ? rest.indexOf(before) : -1
  return at < 0 ? [...rest, one] : [...rest.slice(0, at), one, ...rest.slice(at)]
}
/** Nothing kept is the same as never having had folders. */
const kept = (v: View): View | null => (v.groups.length || v.order?.length || v.gone?.length ? v : null)

export class Sidebar {
  /** Told when they put pages somewhere themselves, before that is done. */
  byHand: (pages: string[]) => Promise<void> = async () => {}
  constructor(private readonly store: Store) {}

  private view(): View { return this.store.view() ?? EMPTY }
  private group(id: string): Group {
    const g = this.view().groups.find((x) => x.id === id)
    if (!g) throw new MenoError('NOT_FOUND', 'That folder is not here any more.')
    return g
  }
  private nodes(): Map<string, TreeNode> {
    const all = new Map<string, TreeNode>()
    const walk = (n: TreeNode[]) => { for (const x of n) { all.set(x.id, x); walk(x.children) } }
    walk(this.store.tree())
    return all
  }
  /** Two folders of one name in one place could not be told apart. The second gets a number. */
  private free(name: string, inside: string | undefined, own?: string): string {
    const taken = new Set(this.view().groups.filter((g) => g.id !== own && g.inside === inside).map((g) => g.name.toLowerCase()))
    for (let n = 1; ; n++) { const s = n === 1 ? name : `${name} ${n}`; if (!taken.has(s.toLowerCase())) return s }
  }
  /** The folders a folder is in, the outermost first, and then itself. */
  way(id: string): Group[] {
    const all = this.view().groups, out: Group[] = []
    for (let g = all.find((x) => x.id === id); g && !out.includes(g); g = all.find((x) => x.id === g!.inside)) out.unshift(g)
    return out
  }
  /** What a folder is called where all of them stand in one list. */
  path(id: string): string { return this.way(id).map((g) => g.name).join(' / ') }
  /** The folders in it, however deep. */
  private within(id: string): Group[] { return this.view().groups.filter((g) => g.id !== id && this.way(g.id).some((x) => x.id === id)) }
  private title(page: string): string { return named(this.nodes().get(page)?.title ?? '') }
  private change(to: View): Act { return { op: 'view', page: '', from: this.store.view(), to: kept(to) } }

  /** Every page is in it once, also one that was made since. Null while nothing has been put in folders or in an order. */
  shown(): Folders | null {
    const view = this.store.view()
    if (!view) return null
    const nodes = this.nodes(), placed = new Set<string>()
    const groups = view.groups.map((g) => ({ ...g, pages: g.pages.filter((p) => nodes.has(p) && !placed.has(p) && !!placed.add(p)) }))
    const cut = (n: TreeNode): TreeNode => ({ ...n, children: this.sorted(n.children.filter((c) => !placed.has(c.id)), view).map(cut) })
    return { groups: groups.map((g) => ({ id: g.id, name: g.name, pages: g.pages.map((p) => cut(nodes.get(p)!)), ...(groups.some((x) => x.id === g.inside) && { inside: g.inside! }) })), rest: this.sorted(this.store.tree().filter((n) => !placed.has(n.id)), view).map(cut) }
  }
  /** The ones somebody has put in an order come first, in it. The others follow as they were made. */
  private sorted(list: TreeNode[], view: View): TreeNode[] {
    const place = new Map((view.order ?? []).map((id, i) => [id, i]))
    return [...list].sort((a, b) => { const x = place.get(a.id) ?? Infinity, y = place.get(b.id) ?? Infinity; return x === y ? 0 : x - y })
  }

  /** Pages in a folder of their own do not go along when the page they are under goes. They are taken out first. */
  private apart(pages: string[]): Act[] {
    const nodes = this.nodes(), parent = new Map(this.store.all().map((p) => [p.id, p.parent]))
    const placed = new Set(this.view().groups.flatMap((g) => g.pages))
    const out: Act[] = []
    const walk = (n: TreeNode) => { for (const c of n.children) { if (placed.has(c.id) && !pages.includes(c.id)) out.push({ op: 'move', page: c.id, from: parent.get(c.id) ?? null, to: null }); else walk(c) } }
    for (const p of pages) { const n = nodes.get(p); if (n) walk(n) }
    return out
  }
  /** What puts these pages in the trash, with what is shown under them and nothing else. */
  trashing(pages: string[]): Act[] {
    const nodes = this.nodes(), under = new Set<string>()
    const walk = (n: TreeNode) => { for (const c of n.children) { under.add(c.id); walk(c) } }
    for (const p of pages) { const n = nodes.get(p); if (n) walk(n) }
    return [...this.apart(pages), ...pages.filter((p) => !under.has(p)).map((p): Act => ({ op: 'trash', page: p }))]
  }
  async trash(page: string, entry: string | null = null): Promise<string> {
    this.store.read(page)
    return this.store.act(`Put ${this.title(page)} in the trash`, page, () => this.trashing([page]), entry)
  }

  async move(page: string, to: Place, entry: string | null = null): Promise<string> {
    this.store.read(page)
    await this.byHand([page])
    return this.store.act(`Moved ${this.title(page)}`, page, () => this.moving(page, to), entry)
  }
  /** Meno does this by itself, and nobody is told. Null is in no folder. */
  quietly(page: string, folder: string | null): Promise<void> { return this.store.quietly(() => this.moving(page, { folder })) }
  private moving(page: string, to: Place): Act[] {
    if (to.folder) this.group(to.folder)
    const nodes = this.nodes(), me = nodes.get(page), parent = to.folder ? null : to.parent ?? null
    if (!me || (parent && !nodes.has(parent))) throw new MenoError('NOT_FOUND', 'That page is not here any more.')
    const inside = (n: TreeNode): boolean => n.id === parent || n.children.some(inside)
    if (parent && inside(me)) throw new MenoError('BAD_REQUEST', 'A page cannot go inside itself.')
    const view = this.view(), was = this.store.all().find((p) => p.id === page)!.parent
    const groups = view.groups.map((g) => (g.id === to.folder ? { ...g, pages: into(g.pages, page, to.before) } : { ...g, pages: g.pages.filter((p) => p !== page) }))
    let order = view.order ?? []
    if (!to.folder && to.before !== undefined) {
      // Everything it stands among gets a place, so that it stays between the two it was put between.
      const shown = this.shown() ?? { groups: [], rest: this.store.tree() }
      const find = (list: TreeNode[]): TreeNode[] | null => { for (const n of list) { if (n.id === parent) return n.children; const f = find(n.children); if (f) return f } return null }
      const list = (parent ? find([...shown.rest, ...shown.groups.flatMap((g) => g.pages)]) ?? [] : shown.rest).map((n) => n.id), beside = into(list, page, to.before)
      if (was === parent && beside.join() === list.join()) return []
      order = [...order.filter((x) => !beside.includes(x)), ...beside]
    } else order = order.filter((x) => x !== page)
    const next: View = { ...view, groups, ...(order.length ? { order } : {}) }
    if (!order.length) delete next.order
    return [...(was === parent ? [] : [{ op: 'move' as const, page, from: was, to: parent }]), ...(JSON.stringify(kept(next)) === JSON.stringify(this.store.view()) ? [] : [this.change(next)])]
  }

  /** Several pages at once, under one page or at the top, and out of any folder. */
  under(pages: string[], parent: string | null): Act[] {
    const view = this.store.view(), all = new Map(this.store.all().map((p) => [p.id, p.parent]))
    const acts = pages.flatMap((p): Act[] => { const from = all.get(p) ?? null; return from === parent ? [] : [{ op: 'move', page: p, from, to: parent }] })
    return view?.groups.some((g) => g.pages.some((p) => pages.includes(p))) ? [...acts, this.change({ ...view, groups: view.groups.map((g) => ({ ...g, pages: g.pages.filter((p) => !pages.includes(p)) })) })] : acts
  }
  /** What makes a page with this in it: in a folder, under a page, or at the top. In a folder it can stand right behind another. */
  making(id: string, title: string, text: string, { folder = null, parent = null, after = null, board = null, author = 'me' }: { folder?: string | null; parent?: string | null; after?: string | null; board?: string | null; author?: Author } = {}): Act[] {
    const made: Act = { op: 'create', page: id, title: title.slice(0, LIMITS.title), text, parent: folder ? null : parent, board, author }, view = this.view()
    if (!folder) return [made]
    this.group(folder)
    return [made, this.change({ ...view, groups: view.groups.map((g) => { if (g.id !== folder) return g; const at = after ? g.pages.indexOf(after) : -1; return { ...g, pages: at < 0 ? [...g.pages, id] : [...g.pages.slice(0, at + 1), id, ...g.pages.slice(at + 1)] } }) })]
  }
  /** The folder a page is in, also when it is in there under another page. */
  folderOf(page: string): Group | null {
    const up = new Map(this.store.all().map((p) => [p.id, p.parent])), groups = this.view().groups
    for (let p: string | null | undefined = page; p; p = up.get(p)) { const g = groups.find((x) => x.pages.includes(p!)); if (g) return g }
    return null
  }
  /** A page of their own beside a lesson. Another of that name gets a number. */
  beside(id: string, lesson: string, title: string, text: string): Act[] {
    const taken = new Set(this.store.all().map((p) => p.title.toLowerCase())), folder = this.folderOf(lesson)
    let name = title
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${title} ${n}`
    return this.making(id, name, text, folder ? { folder: folder.id, after: lesson } : { parent: this.store.all().find((p) => p.id === lesson)?.parent ?? null })
  }
  /** A new page in a folder. Taking it back puts the page in the trash. */
  async createIn(folder: string, title: string, board: string | null): Promise<string> {
    const id = newId('p'), g = this.group(folder)
    if (title.length > LIMITS.title) throw new MenoError('BAD_REQUEST', 'That title is too long.')
    await this.store.act(`Made a page in ${g.name}`, id, () => {
      this.group(folder)
      const view = this.view()
      return [{ op: 'create', page: id, title, text: '', parent: null, board }, this.change({ ...view, groups: view.groups.map((x) => (x.id === folder ? { ...x, pages: [...x.pages, id] } : x)) })]
    })
    return id
  }
  /** `take`: a page that goes in it at once. `inside`: the folder it is made in. */
  async create(name: string, take: string | null = null, entry: string | null = null, inside: string | null = null): Promise<{ id: string; action: string }> {
    if (inside) this.group(inside)
    const id = newId('f'), called = this.free(nameFor(name), inside ?? undefined)
    if (take) { this.store.read(take); await this.byHand([take]) }
    const action = await this.store.act(`Made the folder ${called}`, null, () => {
      if (inside) this.group(inside)
      const acts: Act[] = take ? this.moving(take, {}) : []
      const view = this.view(), groups = [...view.groups.map((g) => ({ ...g, pages: g.pages.filter((p) => p !== take) })), { id, name: called, pages: take ? [take] : [], ...(inside && { inside }) }]
      return [...acts.filter((a) => a.op === 'move'), this.change({ ...view, groups })]
    }, entry)
    return { id, action }
  }
  /** Empty folders, as one thing that can be taken back. A name that is there already is left as it is. Null when there was none to make. */
  async createAll(names: string[], entry: string | null = null): Promise<{ names: string[]; action: string } | null> {
    const key = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), taken = new Set(this.view().groups.map((g) => key(g.name)))
    const fresh = names.map(nameFor).filter((n) => !taken.has(key(n)) && !!taken.add(key(n))).map((name) => ({ id: newId('f'), name, pages: [] }))
    if (!fresh.length) return null
    const action = await this.store.act(fresh.length === 1 ? `Made the folder ${fresh[0]!.name}` : `Made ${fresh.length} folders`, null, () => { const view = this.view(); return [this.change({ ...view, groups: [...view.groups, ...fresh] })] }, entry)
    return { names: fresh.map((g) => g.name), action }
  }
  async rename(id: string, name: string, entry: string | null = null): Promise<string> {
    const g = this.group(id), called = this.free(nameFor(name), g.inside, id)
    return this.store.act(`Renamed the folder ${g.name} to ${called}`, null, () => (this.group(id).name === called ? [] : [this.change({ ...this.view(), groups: this.view().groups.map((x) => (x.id === id ? { ...x, name: called } : x)) })]), entry)
  }
  /** `inside`: the folder it goes in, or null for the top. Left out, it stays in the one it is in. */
  async moveFolder(id: string, before: string | null, inside?: string | null): Promise<string> {
    return this.store.act(`Moved the folder ${this.group(id).name}`, null, () => {
      const { inside: was, ...me } = this.group(id), to = inside === undefined ? was : inside ?? undefined
      if (to) { this.group(to); if (this.way(to).some((g) => g.id === id)) throw new MenoError('BAD_REQUEST', 'A folder cannot go inside itself.') }
      const view = this.view(), ids = view.groups.map((g) => g.id), next = into(ids, id, before)
      if (to === was && next.join() === ids.join()) return []
      const moved: Group = { ...me, name: to === was ? me.name : this.free(me.name, to, id), ...(to && { inside: to }) }
      return [this.change({ ...view, groups: next.map((x) => (x === id ? moved : this.group(x))) })]
    })
  }
  /** The pages and the folders in it go to the trash with it, and come back with it. */
  trashFolder(id: string, entry: string | null = null): Promise<string> { return this.trashAll(`Put the folder ${this.group(id).name} in the trash`, [], [id], entry) }
  /** Pages and folders at once, as one thing that can be taken back. */
  async trashAll(what: string, pages: string[], folders: string[], entry: string | null = null): Promise<string> {
    return this.store.act(what, pages[0] ?? null, () => {
      const view = this.view(), here = this.nodes(), at = new Date().toISOString(), all = new Set(folders.flatMap((id) => [this.group(id).id, ...this.within(id).map((g) => g.id)]))
      const off = view.groups.flatMap((g, place) => (all.has(g.id) ? [{ ...g, with: g.pages.filter((p) => here.has(p)), place, at }] : []))
      const acts = this.trashing([...new Set([...pages, ...off.flatMap((g) => g.with)])])
      return off.length ? [...acts, this.change({ ...view, groups: view.groups.filter((g) => !all.has(g.id)), gone: [...(view.gone ?? []), ...off] })] : acts
    }, entry)
  }
  /** The pages that go along with a page: what is shown under it, however deep. */
  beneath(page: string): string[] {
    const placed = new Set(this.view().groups.flatMap((g) => g.pages)), out: string[] = []
    const walk = (n: TreeNode) => { for (const c of n.children) if (!placed.has(c.id)) { out.push(c.id); walk(c) } }
    const n = this.nodes().get(page)
    if (n) walk(n)
    return out
  }
  /** Everything in a folder: the folders in it, and the pages in all of them with what stands under those. */
  holds(id: string): { folders: string[]; pages: string[] } {
    const folders = this.within(id), here = this.nodes()
    return { folders: folders.map((g) => g.id), pages: [this.group(id), ...folders].flatMap((g) => g.pages.filter((p) => here.has(p)).flatMap((p) => [p, ...this.beneath(p)])) }
  }
  /** What went to the trash with a folder: the folders in it that went at the same moment. */
  private along(id: string): Gone[] {
    const gone = this.view().gone ?? [], me = gone.find((g) => g.id === id)
    return me ? [me, ...gone.filter((g) => g.inside === id && g.at === me.at).flatMap((g) => this.along(g.id))] : []
  }
  async restoreFolder(id: string, entry: string | null = null): Promise<string> {
    const [gone] = this.along(id)
    if (!gone) throw new MenoError('NOT_FOUND', 'That folder is not in the trash.')
    return this.store.act(`Put the folder ${gone.name} back`, null, () => {
      const view = this.view(), binned = new Set(this.store.trashed().map((t) => t.id)), all = this.along(id)
      // One that was put back by itself stays where it is now. One inside another comes back inside it.
      const here = new Set(this.store.all().map((p) => p.id)), back: string[] = [], groups = [...view.groups]
      for (const g of [...all].sort((a, b) => (a.place ?? Infinity) - (b.place ?? Infinity))) {
        const pages = g.pages.filter((p) => !here.has(p)), took = g.with ?? g.pages
        // One that was in the trash before the folder stays there, and still knows its folder.
        back.push(...pages.filter((p) => took.includes(p) && binned.has(p)))
        // The folder it was in may be gone. Then it stands at the top.
        const inside = g.id !== id || view.groups.some((x) => x.id === g.inside) ? g.inside : undefined
        groups.splice(g.place ?? groups.length, 0, { id: g.id, name: g.id === id ? this.free(g.name, inside) : g.name, pages, ...(inside && { inside }) })
      }
      const next: View = { ...view, groups, gone: (view.gone ?? []).filter((g) => !all.some((x) => x.id === g.id)) }
      if (!next.gone!.length) delete next.gone
      return [...back.map((p): Act => ({ op: 'restore', page: p })), this.change(next)]
    }, entry)
  }
  trashed(): TrashItem[] {
    // What went along with a folder is behind that one.
    const gone = this.view().gone ?? [], own = gone.filter((g) => !gone.some((x) => x.id === g.inside && x.at === g.at))
    return [...this.store.trashed(), ...own.map((g) => ({ id: g.id, title: g.name, at: g.at, folder: true as const }))].sort((a, b) => b.at.localeCompare(a.at) || Number(!!b.folder) - Number(!!a.folder))
  }
}
