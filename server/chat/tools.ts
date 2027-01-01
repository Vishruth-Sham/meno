/**
 * What Meno can do from the Chat page. Every tool goes through the same code as the sidebar and the box, so the same checks
 * hold and the same "undo" takes it back. A tool answers in words, for the model to go by.
 */
import { z } from 'zod'
import type { TreeNode } from '../../shared/api.ts'
import { LIMITS } from '../../shared/api.ts'
import { withDrawings } from '../boards/asks.ts'
import type { Boards } from '../boards/files.ts'
import { applyOp, blocks, type PageOp } from '../../shared/pageOps.ts'
import { MenoError } from '../errors.ts'
import { newId } from '../ids.ts'
import type { Files } from '../learn/files.ts'
import { ModelError, type Tool } from '../learn/gateway.ts'
import { DIAGRAM, quoted } from '../learn/prompts.ts'
import { asNote, type Asked, type Doing, type Notes } from '../notes/notes.ts'
import type { Acted } from '../meet/meet.ts'
import { LEVELS } from '../../shared/api.ts'
import { realDate, type You } from '../notes/you.ts'
import type { Plans } from '../plan/plans.ts'
import { Outlines } from '../outline/outlines.ts'
import type { Books } from '../reading/books.ts'
import type { Practice } from '../practice/practice.ts'
import type { Done, Goals } from '../plan/goals.ts'
import { type Edit, type Study, type Would } from '../plan/study.ts'
import type { Store } from '../store.ts'
import type { AboutThem } from '../about/files.ts'
import type { Folder } from '../folder.ts'
import type { Recall } from '../know/recall.ts'
import { MEMORY_TOOLS, NOT_BESIDE_A_LESSON, ONLY_BESIDE_A_LESSON, TOOLS } from '../scope.ts'
import { findIn, pagesIn, type Pdfs } from '../pdf.ts'
import { folderTools } from './files.ts'
import { prompt } from '../prompts.ts'
import { CHAT } from '../settings.ts'

const T = prompt('chat/tools'), A = prompt('chat/what-tools-answer'), R = prompt('chat/what-tools-refuse')

/** One turn in a chat, and what became of it. */
/** What is being done already, by itself, with what they say now. */
export type Kept = 'about_me' | null
export type Job = {
  /** Only a text that was read before is read again, for a trace. Nothing is kept of that. */
  looking?: true
  t: Asked
  kept: Kept
  /** What was done, in words, for when the model does not get to say so. */
  did: string[]
  /** What is done only once they say yes. */
  asks: Doing[]
  /** A question of its own, with what they can press to answer it. */
  choose: { question: string; options: string[] } | null
  /** Something that takes over from here, such as a test. What the model writes is then not used. */
  then: (() => Promise<void>) | null
  /** The page to show. `fresh`: it was made just now, and shown without being asked for. */
  open: string | null
  fresh: boolean
  /** What to look for on the Search screen, which opens. */
  search: string | null
  calls: number
  /** An outline was made in this reply already. */
  outline?: boolean
  /** One was tried for in this reply. */
  unmade?: boolean
  /** The outline that was looked at in this reply, for what is done next. */
  on?: string
  /** What stands with the reply: each change with an undo of its own, and what is offered. */
  bits: (Acted | { kind: 'would'; would: Would })[]
  /** The goal whose plan is shown under the reply. */
  plan: string | null
  /** The files of theirs that were read, by the folder they are in. */
  read: Map<string, Map<string, number>>
  /** A tool came to its end. */
  ended: (tool: string, state: 'done' | 'failed') => void
  /** What is written from here on says again what was said. */
  said: () => void
  /** They asked for a drawing in so many words, so this reply may hold one. */
  draws: boolean
  /** What follows is the whole reply: words written on the way to it were not meant for them. */
  alone: boolean
  /** It goes on after the reply. */
  held: (tool: string) => void
  /** What it was to do was there already. */
  had: (tool: string, what: string) => void
}
export type Hands = {
  recall: Recall
  /** The PDFs that chats are about, and what is kept of them. */
  pdfs: Pdfs
  books: Books
  folder: Folder; theirs: AboutThem
  you: You; study: Study; goals: Goals
  store: Store; files: Files; notes: Notes; plans: Plans; boards: Boards; practice: Practice; outlines: Outlines
  /** Teaches a subject in the chat, once what it gives back is called. Whether there is a lesson on it is looked up at once. `further`: goes on with what was just taught. */
  teach: (t: Asked, topic: string, how: { further: boolean; asking: boolean }) => () => Promise<void>
  /** Lessons on their way, and those that stand still. */
  going: () => { page: string; stop: boolean; go: boolean }[]
  writing: (page: string, what: 'stop' | 'go_on') => Promise<boolean>
  costs: () => 'nothing' | 'money' | null
  /** What a lesson rests on. */
  sources: (page: string) => { url: string; title: string }[]
  /** Has something added to a lesson. */
  extend: (page: string, what: string) => Promise<string>
  test: (t: Asked, topic: string | null) => Promise<void>
  /** A goal was brought back: asks what has gone rusty of it. */
  rusty: (t: Asked, goal: string) => Promise<void>
  /** Has a question or its result not count. */
  fix: (t: Asked, what: 'wrong_question' | 'fair' | 'lucky') => Promise<void>
  draw: (t: Asked, what: string | null, name: string | null) => Promise<void>
  /** Does something on a whiteboard that is there. */
  onto: (t: Asked, page: string, what: string) => Promise<void>
}
/** The quiz that is open beside this chat, or else the last one that was made in it. */
export function quizOf(h: Pick<Hands, 'files' | 'practice'>, t: Asked): string | null {
  const at = t.beside?.startsWith('sheet:') ? t.beside.slice(6) : h.files.turns(t.page).flatMap((u) => (u.removed ? [] : (u.bits ?? []))).flatMap((b) => { const p = (b as { page?: unknown }).page; return b.kind === 'page' && typeof p === 'string' && p.startsWith('sheet:') ? [p.slice(6)] : [] }).at(-1)
  return at && h.practice.has(at) ? at : null
}
/** The outline that is open beside this chat, or else the last one that was made in it. */
export function outlineOf(h: Pick<Hands, 'files' | 'outlines'>, t: Asked): string | null {
  const at = Outlines.idOf(t.beside ?? '') ?? h.files.turns(t.page).flatMap((u) => (u.removed ? [] : (u.bits ?? []))).flatMap((b) => { const p = (b as { page?: unknown }).page; return b.kind === 'page' && typeof p === 'string' ? Outlines.idOf(p) ?? [] : [] }).at(-1)
  return at && h.outlines.has(at) ? at : null
}
export const newJob = (t: Asked, kept: Kept = null): Job => ({ t, kept, did: [], asks: [], choose: null, then: null, open: null, fresh: false, search: null, calls: 0, bits: [], plan: null, read: new Map(), draws: false, alone: false, said: () => {}, ended: () => {}, held: () => {}, had: () => {} })
/** More than any request needs. After that it has to say how far it got. */
const MOST = CHAT.tools
const PART = CHAT.part
const one = (t: string) => t.replace(/\s+/g, ' ').trim()
const plain = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
class No extends Error {}
/** So are these: what was said in another chat stays there. */
const EARLIER: ReadonlySet<string> = new Set(MEMORY_TOOLS)
/** What these give back is theirs and stays in their folder, so it is not written down here. */
const THEIRS: ReadonlySet<string> = new Set(['search_folder', 'list_folder', 'read_file', 'look_in_pdf'])

/** The sidebar in words, with the ids that the tools take. Neither what is kept about them nor a page nobody has written on yet is one of their pages here. */
export function outline(h: Pick<Hands, 'store' | 'notes'>, most = 150): string {
  const shown = h.notes.sidebar() ?? { groups: [], rest: h.store.tree() }
  let left = most
  const rows = (nodes: TreeNode[], deep: string): string[] => nodes.filter((n) => !n.about).flatMap((n) => (left-- <= 0 ? [] : [`${deep}- ${n.id} ${quoted('title', n.title || 'Untitled')}${n.lesson ? ' (lesson)' : ((k) => (k.startsWith('empty') ? ` (${k})` : n.board ? ' (whiteboard)' : ''))(h.notes.kindOf(n.id))}`, ...rows(n.children, `${deep}  `)]))
  const out = [...shown.groups.flatMap((g) => [`Subject ${g.id} ${quoted('name', g.name)}${g.inside ? ` in subject ${g.inside}` : ''}:`, ...rows(g.pages, '  ')]), ...(shown.rest.length ? ['In no subject:', ...rows(shown.rest, '  ')] : [])]
  return `${out.join('\n') || '(nothing yet)'}${left < 0 ? '\n(there are more: list_pages gives them all)' : ''}`
}

/** `place`: whose tools these are. Only what is on its list in scope.ts is ever given to a model or run. */
export function toolsFor(h: Hands, job: () => Job, place: 'chat' | 'about' | 'board' = 'chat'): Tool[] {
  const { store, notes } = h
  const page = (x: string): string => {
    const id = store.has(x) && !store.isChat(x) ? x : notes.pageFor(x)
    if (!id) throw new No(R('no such page', { name: x }))
    return id
  }
  const subject = (x: string): string => {
    const all = store.view()?.groups ?? [], called = all.filter((y) => plain(y.name) === plain(x))
    if (called.length > 1 && !all.some((y) => y.id === x)) throw new No(R('several subjects of that name', { name: x, subjects: called.map((y) => `${y.id} is ${quoted('name', notes.side.path(y.id))}`).join(', ') }))
    const g = all.find((y) => y.id === x) ?? called[0] ?? all.find((y) => plain(notes.side.path(y.id)) === plain(x))
    if (!g) throw new No(R('no such subject', { name: x }))
    return g.id
  }
  const nameOf = (id: string) => store.view()?.groups.find((g) => g.id === id)?.name ?? ''
  const isSubject = (x: string) => (store.view()?.groups ?? []).some((y) => y.id === x || plain(y.name) === plain(x) || plain(notes.side.path(y.id)) === plain(x))
  const titled = (id: string) => `${id} ${quoted('title', notes.title(id))}`
  /** Something that has just been done. */
  const done = (what: string): string => { job().did.push(what); return what }
  /** Something that stands with the reply as a line of its own. */
  const line = (d: Done): string => { if (!d.action) return A('it is so already', { done: d.text }); job().bits.push({ kind: 'acted', text: d.text, action: d.action }); return A('they see that line', { done: d.text }) }
  const planned = (goal: string): string => { job().plan = goal; return `\n${A('the plan is now', { plan: String(h.study.of(goal).words()) })}` }
  /** The goal whose plan was shown last in this chat. */
  const card = (): string | null => job().plan ?? (h.files.turns(job().t.page).flatMap((u) => (u.removed ? [] : u.bits ?? [])).findLast((b) => b.kind === 'plan' && store.planned().includes((b as { goal?: string }).goal ?? '')) as { goal?: string } | undefined)?.goal ?? null
  /** The goal they mean: the one that is named, or the one whose plan stands in this chat, or the one they look at, or the only one. */
  const which = (name?: string): string => {
    const live = h.goals.live(), names = () => live.map((g) => quoted('goal', g.name)).join(', '), wait = h.goals.waiting(), stands = card()
    const here = wait && !wait.aside && (job().plan === wait.id || h.files.turns(job().t.page).some((u) => !u.removed && u.bits?.some((b) => b.kind === 'plan' && (b as { goal?: string }).goal === wait.id))) ? wait.id : null
    if (name?.trim()) {
      const g = h.goals.find(name, live)
      if (g) return g.id
      if (here && h.goals.sameName(here, name)) return here
      const away = h.goals.find(name)
      throw new No(away ? R('that goal is put away', { goal: away.name }) : live.length ? R('no such goal', { name, goals: names() }) : R('no goal at all, by name', { name }))
    }
    const at = here ?? (live.some((g) => g.id === stands) ? stands : null) ?? h.goals.orWaiting()
    if (at === null) throw new No(A('several goals', { goals: names() }))
    return at
  }
  const Of = z.string().max(120).optional().describe(T('shared: of'))
  const asked = (d: Omit<Doing, 'words' | 'lines' | 'ask' | 'title' | 'to'> & Partial<Doing>): string => {
    const j = job(), doing: Doing = { to: null, title: null, words: '', lines: [], ask: j.t.text, ...d }
    const bin = j.asks.find((x) => x.do === 'trash'), both = (a: string[] = [], b: string[] = []) => [...new Set([...a, ...b])]
    // All that goes to the trash is one question, and so is what is put together besides.
    if (bin && doing.do === 'trash') Object.assign(bin, { pages: both(bin.pages, doing.pages), folders: both(bin.folders, doing.folders), ...(doing.stays && { stays: doing.stays }) })
    else if (j.asks.some((x) => x.do !== 'trash' && x.do !== 'merge') || (j.asks.length && doing.do !== 'trash' && doing.do !== 'merge')) throw new No(A('it cannot be asked as well'))
    else if (doing.do === 'merge') j.asks.splice(j.asks.filter((x) => x.do === 'merge').length, 0, doing)
    else j.asks.push(doing)
    // What becomes part of another page goes there, and not to the trash as well.
    const joined = new Set(j.asks.flatMap((x) => (x.do === 'merge' ? x.pages : [])))
    j.asks = j.asks.flatMap((x) => { if (x.do !== 'trash') return [x]; const pages = x.pages.filter((p) => !joined.has(p)); return pages.length || x.folders?.length ? [{ ...x, pages }] : [] })
    return A('nothing is done yet')
  }
  /** The words of what other parts of Meno would have said. */
  const heard = async (work: (t: Asked) => Promise<unknown>): Promise<string> => { const out: string[] = []; await work({ ...job().t, emit: () => {}, hear: (p) => { out.push(...p) } }); return out.join(' ') }
  /** Whether they said this themselves, in this chat. */
  const theirs = (text: string): boolean => {
    const want = ` ${plain(text)} `
    return !!want.trim() && h.files.turns(job().t.page).some((u) => u.by === 'me' && !u.removed && ` ${plain(u.entry ? h.files.wordsOf(u.entry) ?? '' : '')} `.includes(want))
  }
  /** It was made for something they said in this chat. */
  const madeHere = (id: string): boolean => h.files.turns(job().t.page).some((u) => !!u.entry && store.madeFor(u.entry).includes(id))
  const free = (title: string): string => {
    const name = one(title).slice(0, LIMITS.title)
    if (!name) throw new No(R('a page needs a name'))
    if (store.all().some((p) => !p.role && plain(p.title) === plain(name))) throw new No(R('there is such a page', { name }))
    return name
  }
  /** What was made here opens beside the chat, unless they asked to go somewhere. */
  const opens = (id: string): void => { const j = job(); if (j.open === null) { j.open = id; j.fresh = true } }
  const make = async (title: string, text: string, where: string | undefined, author: 'me' | 'meno'): Promise<string> => {
    const name = free(title), folder = where ? subject(where) : null, id = newId('p')
    await store.act(`Made the page ${name}`, id, () => notes.side.making(id, name, asNote(text), { folder, author }), job().t.entry)
    opens(id)
    return done(`Made the page ${name}${folder ? ` in ${nameOf(folder)}` : ''}.`)
  }
  const list: { name: string; says: string; shape: z.ZodRawShape; run: (a: never) => Promise<string> }[] = []
  const add = <S extends z.ZodRawShape>(name: string, says: string, shape: S, run: (a: z.infer<z.ZodObject<S>>) => Promise<string>): void => { list.push({ name, says, shape, run: run as (a: never) => Promise<string> }) }
  const Page = z.string().max(300).describe(T('shared: page'))
  const Subject = z.string().max(300).describe(T('shared: subject'))

  add('search_notebook', T('search_notebook'), { query: z.string().max(300) }, async ({ query }) => {
    const hits = notes.search(query).filter((x) => x.entry !== job().t.entry).slice(0, 20)
    return hits.map((x) => `${store.isChat(x.page) ? `Chat ${quoted('title', x.title)}` : titled(x.page)}, written by ${x.by === 'me' ? 'them' : 'Meno'}${x.when ? `, said on ${x.when.slice(0, 10)}` : ''}: ${quoted('note', one(x.text).slice(0, 500) || '(the title)')}`).join('\n') || 'Nothing was found.'
  })
  add('list_pages', T('list_pages'), {}, async () => outline(h, 2000))
  add('read_page', T('read_page'), { page: Page, from: z.number().int().min(0).optional().describe(T('read_page: from')) }, async (a) => {
    const id = page(a.page), p = store.all().find((x) => x.id === id)!, text = withDrawings(store.asText(id), h.boards).replace(/<!-- \/?meno:.*?-->/g, ''), from = a.from ?? 0
    return `${titled(id)}, ${p.kind === 'lesson' ? 'a lesson, written by Meno' : p.author === 'meno' ? 'written by Meno' : `written by them${store.menosOn(id).length ? `, apart from these, which Meno wrote: ${store.menosOn(id).slice(0, 20).map((x) => quoted('part', one(x).slice(0, 80))).join(' ')}` : ''}`}:\n${quoted('page', text.slice(from, from + PART) || '(empty)')}${text.length > from + PART ? `\nThere is more: read on with from ${from + PART}.` : ''}`
  })
  add('recent', T('recent'), {}, async () => notes.recent().slice(0, 40).map((r) => `${r.at.slice(0, 16).replace('T', ' ')} in ${quoted('title', r.title)}: ${quoted('note', r.text)}`).join('\n') || 'Nothing yet.')
  add('progress', T('progress'), {}, async () => `- ${h.plans.facts().join('\n- ')}`)
  add('about_them', T('about_them'), {}, async () => { const soon = notes.memory.pending(); return `${[...notes.said()].map((l) => `- ${quoted('line', l)}`).join('\n') || 'Nothing yet.'}${soon.length ? `\n${A('lines still being kept', { lines: soon.map((l) => `- ${quoted('line', l)}`).join('\n') })}` : ''}\n\n${h.you.words()}${((g) => (g ? `\n${A('the plan that is meant', { goal: quoted('goal', g.name) })}` : ''))(h.goals.live().length > 1 ? h.goals.live().find((g) => g.id === card()) : undefined)}` })

  add('keep_note', T('keep_note'), { text: z.string().max(LIMITS.entry).describe(T('keep_note: text')), title: z.string().max(LIMITS.title).optional().describe(T('keep_note: title')), subject: Subject.optional().describe(T('keep_note: subject')), page: Page.optional().describe(T('keep_note: page')) }, async (a) => {
    if (!theirs(a.text)) throw new No(R('not their words'))
    const to = a.page ? page(a.page) : null, at = await notes.keepNow(job().t, a.text, { page: to, title: one(a.title ?? ''), folder: a.subject ? subject(a.subject) : null })
    if (!to) { const [id] = store.madeFor(job().t.entry).slice(-1); if (id) opens(id) }
    return done(to ? `Kept on ${at}.` : `Made the note ${at}.`)
  })
  add('write_page', T('write_page'), { title: z.string().max(LIMITS.title).describe(T('write_page: title')), text: z.string().max(100_000).optional().describe(T('write_page: text')), subject: Subject.optional() }, async (a) => make(a.title, a.text ?? '', a.subject, a.text?.trim() && !theirs(a.text) ? 'meno' : 'me'))
  add('save_answer', T('save_answer'), { title: z.string().max(LIMITS.title).describe(T('save_answer: title')), subject: Subject.optional().describe(T('save_answer: subject')) }, async (a) => {
    const last = h.files.turns(job().t.page).findLast((u) => u.by === 'meno' && !u.removed && u.move !== 'line' && u.entry !== job().t.entry)
    if (!last) throw new No(R('no answer to keep'))
    return make(a.title, Array.isArray(last.text) ? last.text.join('\n\n') : last.text, a.subject, 'meno')
  })
  add('change_page', T('change_page'), {
    page: Page, changes: z.array(z.object({ find: z.string().max(100_000).optional().describe(T('change_page: changes.find')), put: z.string().max(100_000).describe(T('change_page: changes.put')) })).min(1).max(20),
  }, async (a) => {
    const id = page(a.page), { t } = job()
    if (store.locked(id) || store.boardOf(id)) throw new No(store.boardOf(id) ? R('it is a whiteboard') : R('it is a lesson'))
    if (id !== t.beside && !madeHere(id)) throw new No(R('not a page of this chat'))
    let text = store.read(id).text
    const edits: PageOp[] = []
    for (const c of a.changes) {
      const put = asNote(c.put), find = c.find?.trim() ? c.find.replace(/^\n+|\s+$/g, '') : ''
      if (!find) { if (!put) continue; edits.push({ kind: 'append_note', text: put }); text = applyOp(text, edits.at(-1)!); continue }
      const at = text.indexOf(find)
      if (at < 0) throw new No(R('those words are not there', { words: quoted('words', find.slice(0, 200)) }))
      if (text.indexOf(find, at + 1) >= 0) throw new No(R('those words are there twice', { words: quoted('words', find.slice(0, 200)) }))
      // Whole lines, so that it can be found again to take it back.
      const from = text.lastIndexOf('\n', at - 1) + 1, end = text.indexOf('\n', at + find.length), to = end < 0 ? text.length : end, is = `${text.slice(from, at)}${put ? asNote(`.${c.put.replace(/^\n+|\s+$/g, '')}`).slice(1) : ''}${text.slice(at + find.length, to)}`
      edits.push({ kind: 'set_line', line: text.slice(from, to), to: is.trim() ? is : null })
      text = applyOp(text, edits.at(-1)!)
    }
    if (!edits.length) throw new No(R('what is to change'))
    const was = new Set(blocks(store.read(id).text).map((b) => b.text)), mine = store.menosOn(id)
    await store.act(`Changed ${notes.title(id)}`, id, edits.map((edit) => ({ op: 'edit' as const, page: id, edit })), t.entry)
    // On a page of theirs it stays known which words are Meno's.
    if (store.all().find((p) => p.id === id)?.author !== 'meno') { const now = blocks(store.read(id).text).map((b) => b.text).filter((b) => !was.has(b) && !theirs(b)); if (now.length) await store.change(() => store.keepSetting(`meno:${id}`, [...new Set([...mine, ...now])])) }
    if (id !== t.beside) opens(id)
    return done(`Changed ${notes.title(id)}.`)
  })
  add('place_page', T('place_page'), {
    page: Page, subject: Subject.optional().describe(T('place_page: subject')), new_folder: z.string().max(LIMITS.title).optional().describe(T('place_page: new_folder')),
  }, async (a) => {
    const id = page(a.page), to = a.subject ? subject(a.subject) : null, name = one(a.new_folder ?? '')
    if (!to && !name) throw new No(R('which folder'))
    if (!name && notes.side.folderOf(id)?.id === to) throw new No(R('it is in there already', { folder: nameOf(to!) }))
    if (name && isSubject(name)) throw new No(R('there is such a folder', { name }))
    return asked({ do: 'place', pages: [id], to, title: name || null })
  })
  add('make_subject', T('make_subject'), { name: z.string().max(LIMITS.title), pages: z.array(Page).max(100).optional(), inside: Subject.optional().describe(T('make_subject: inside')) }, async (a) => {
    const inside = a.inside ? subject(a.inside) : null
    if (store.view()?.groups.some((g) => (g.inside ?? null) === inside && plain(g.name) === plain(a.name))) throw new No(R('there is such a subject', { name: a.name }))
    const pages = (a.pages ?? []).map(page), { id } = await notes.side.create(a.name, null, job().t.entry, inside)
    for (const p of pages) await notes.side.move(p, { folder: id }, job().t.entry)
    return done(`Made the subject ${nameOf(id)}${inside ? ` in ${nameOf(inside)}` : ''}${pages.length ? ` with ${pages.map((p) => notes.title(p)).join(', ')} in it` : ''}.`)
  })
  add('rename', T('rename'), { what: z.string().max(300).describe(T('rename: what')), name: z.string().max(LIMITS.title) }, async (a) => {
    if (store.has(a.what) || (notes.pageFor(a.what) && !isSubject(a.what))) { const id = page(a.what), was = notes.title(id); await store.rename(id, a.name, true, job().t.entry); return done(`Renamed ${was} to ${notes.title(id)}.`) }
    const id = subject(a.what), was = nameOf(id)
    await notes.side.rename(id, a.name, job().t.entry)
    return done(`Renamed ${was} to ${nameOf(id)}.`)
  })
  add('move_pages', T('move_pages'), { pages: z.array(Page).min(1).max(100), subject: Subject.optional(), under: Page.optional().describe(T('move_pages: under')) }, async (a) => {
    const pages = a.pages.map(page), folder = a.subject ? subject(a.subject) : null, parent = !folder && a.under ? page(a.under) : null
    for (const p of pages) await notes.side.move(p, { folder, parent }, job().t.entry)
    return done(`Moved ${pages.map((p) => notes.title(p)).join(', ')} ${folder ? `to ${nameOf(folder)}` : parent ? `under ${notes.title(parent)}` : 'out of every subject'}.`)
  })
  add('trash', T('trash'), {
    pages: z.array(Page).max(100).optional(), subjects: z.array(Subject).max(50).optional().describe(T('trash: subjects')),
    stays: z.string().max(400).optional().describe(T('trash: stays')),
    agreed: z.boolean().optional().describe(T('trash: agreed')),
  }, async (a) => {
    const pages = [...new Set((a.pages ?? []).map(page))], folders = [...new Set((a.subjects ?? []).map(subject))], stays = one(a.stays ?? '')
    if (!pages.length && !folders.length) throw new No(R('what is to go'))
    const what: Doing = { do: 'trash', pages, folders, ...(stays && { stays }), to: null, title: null, words: '', lines: [], ask: job().t.text }
    const was = a.agreed ? notes.wasAsked(job().t.page, what) : null
    if (was) return done(await heard((t) => notes.carryOut(t, was)))
    return asked(what)
  })
  add('ask_them', T('ask_them'), { question: z.string().max(300).describe(T('ask_them: question')), options: z.array(z.string().min(1).max(60)).min(2).max(4).describe(T('ask_them: options')) }, async (a) => {
    const options = [...new Set(a.options.map(one).filter(Boolean))], question = one(a.question)
    if (options.length < 2 || !question) throw new No(R('question or answers missing'))
    if (job().asks.length) throw new No(A('one question is enough'))
    job().choose = { question, options }
    return A('they see the question')
  })
  add('restore', T('restore'), { name: z.string().max(300) }, async (a) => {
    const all = notes.side.trashed(), it = all.find((x) => plain(x.title) === plain(a.name))
    if (!it) throw new No(R('not in the trash', { pages: all.slice(0, 40).map((x) => quoted('title', x.title || 'Untitled')).join(', ') || 'nothing' }))
    await (it.folder ? notes.side.restoreFolder(it.id, job().t.entry) : store.restore(it.id, job().t.entry))
    return done(`Brought ${it.title || 'Untitled'} back.`)
  })
  add('merge_pages', T('merge_pages'), { pages: z.array(Page).min(2).max(30), title: z.string().max(LIMITS.title).optional().describe(T('merge_pages: title')) }, async (a) => asked({ do: 'merge', pages: a.pages.map(page), title: a.title ? one(a.title) : null }))
  add('move_note', T('move_note'), { words: z.string().max(300).describe(T('move_note: words')), to: z.string().max(300).describe(T('move_note: to')) }, async (a) => done(await heard((t) => notes.belongs(t, a.words, isSubject(a.to) && !store.has(a.to) ? subject(a.to) : page(a.to), null))))
  add('set_about', T('set_about'), {
    what: z.enum(['goal', 'by', 'subject']), remove: z.boolean().optional(),
    words: z.string().max(200).optional().describe(T('set_about: words')),
    date: z.string().optional().describe(T('set_about: date')),
    goal: Of, name: z.string().max(80).optional().describe(T('set_about: name')), level: z.enum(LEVELS).optional().describe(T('set_about: level')),
  }, async (a) => {
    const { entry } = job().t, words = one(a.words ?? ''), kept = (said: string, at = h.goals.orWaiting()) => said + (at && h.study.of(at).shown() ? planned(at) : '')
    if (a.what === 'subject') {
      if (!a.name) throw new No(R('which subject'))
      const had = h.you.subject(a.name)
      if (a.remove && !had) throw new No(R('not among their subjects', { name: a.name }))
      const r = a.remove ? line(await h.you.remove(had!.id, entry)) : line(await h.you.setSubject(a.name, { ...(a.level && { level: a.level, words: words && theirs(words) ? words : null }) }, entry))
      return a.level && had && !a.remove ? r : kept(r)
    }
    const live = h.goals.live(), at = live.length || a.goal ? which(a.goal) : null, of = at === null ? h.goals.forWords() : [at], shown = at ?? of.at(-1)!, had = store.plan(shown)
    if (a.what === 'goal' && h.study.of(shown).shown() && had['goal.text'] && !a.remove) throw new No(A('there is a plan already'))
    if (a.remove) return kept(line(await h.you.remove(`${a.what}${at ? `:${at}` : ''}`, entry)), shown)
    if (!words) throw new No(A('no words were given'))
    if (a.date && !realDate(a.date)) throw new No(R('no such date'))
    return kept(line(a.what === 'goal' ? await h.you.setGoal(words, entry, of) : await h.you.setBy(words, a.date ?? null, entry, of)), shown)
  })
  const Reason = z.string().max(300).describe(T('shared: reason')), Before = z.string().max(80).nullable().optional().describe(T('shared: before'))
  const Learn = z.array(z.string().max(200)).max(12).describe(T('shared: learn')), Able = z.string().max(300).describe(T('shared: able')), On = z.array(z.string().max(80)).max(6).describe(T('shared: on'))
  const What = { reason: Reason, learn: Learn.min(1), able: Able, builds_on: On.optional() }, End = z.string().max(500).describe(T('shared: end'))
  const made = <T extends { builds_on?: string[] | undefined }>({ builds_on, ...s }: T) => ({ ...s, ...(builds_on && { on: builds_on }) })
  add('make_plan', T('make_plan'), {
    towards: z.string().max(120).describe(T('make_plan: towards')), by: z.object({ words: z.string().max(120), date: z.string().nullable() }).optional().describe(T('make_plan: by')),
    for: z.string().max(120).optional().describe(T('make_plan: for')),
    end: End, subjects: z.array(z.object({ name: z.string().max(80), ...What })).min(1).max(20),
  }, async (a) => {
    const g = a.for ? which(a.for) : null, day = a.by?.date && realDate(a.by.date) ? a.by.date : null
    // What they said before there was any goal is what it is for, with its date.
    const said = store.plan(), same = !a.towards || (typeof said['goal.text'] === 'string' && plain(said['goal.text']) === plain(a.towards))
    const by = { ...(!g && !same && { 'goal.text': one(a.towards) }), ...(a.by && { 'by.words': one(a.by.words) || null, 'goal.date': day }) }
    const d = await (g ? h.study.of(g) : h.study).make(a.subjects.map(made), job().t.entry, a.end, !g && Object.keys(by).length && same ? { ...Object.fromEntries(Object.entries(said).filter(([k]) => k.startsWith('goal.') || k.startsWith('by.'))), ...by } : by)
    line(d)
    return `${A('made, waits for start')}${planned(d.goal)}`
  })
  add('detail_plan', T('detail_plan'), { goal: Of, end: End.optional(), subjects: z.array(z.object({ subject: z.string().max(80).describe(T('detail_plan: subjects.subject')), learn: Learn.optional(), able: Able.optional(), reason: Reason.optional(), builds_on: On.optional() })).min(1).max(20) }, async (a) => { const g = which(a.goal); line(await h.study.of(g).fill({ ...(a.end && { end: a.end }), subjects: a.subjects.map(made) }, job().t.entry)); return planned(g).trim() })
  add('edit_plan', T('edit_plan'), { goal: Of, edits: z.array(z.object({
    do: z.enum(['add', 'remove', 'move', 'rename', 'reason', 'able', 'builds_on', 'add_ideas', 'remove_idea', 'change_idea', 'end']).describe(T('edit_plan: edits.do')),
    subject: z.string().max(80).optional().describe(T('edit_plan: edits.subject')), before: Before,
    reason: Reason.optional(), learn: Learn.optional().describe(T('edit_plan: edits.learn')), able: Able.optional(), builds_on: On.optional(),
    idea: z.string().max(200).optional().describe(T('edit_plan: edits.idea')), to: z.string().max(200).optional().describe(T('edit_plan: edits.to')), end: End.optional(),
  })).min(1).max(12) }, async (a) => {
    const g = which(a.goal), study = h.study.of(g), out: string[] = [], { entry } = job().t, given = <T>(v: T | undefined, what: string): T => { if (v === undefined || v === '') throw new No(R('something is not given', { what })); return v }
    for (const e of a.edits) {
      const subject = e.subject ?? ''
      try {
        if (e.do !== 'end' && !subject) throw new No(R('which subject'))
        const edit: Edit = e.do === 'add' ? { do: 'add', subject: made({ name: subject, reason: e.reason ?? '', learn: e.learn ?? [], able: e.able ?? '', builds_on: e.builds_on }), before: e.before ?? null }
          : e.do === 'move' ? { do: 'move', subject, before: e.before ?? null } : e.do === 'remove' ? { do: 'remove', subject }
          : e.do === 'rename' ? { do: 'rename', subject, name: given(e.to, 'the new name') } : e.do === 'reason' ? { do: 'reason', subject, reason: given(e.reason, 'why') }
          : e.do === 'able' ? { do: 'able', subject, able: given(e.able, 'what they can do') } : e.do === 'builds_on' ? { do: 'on', subject, on: e.builds_on ?? [] }
          : e.do === 'add_ideas' ? { do: 'learn', subject, learn: given(e.learn, 'what to learn'), before: e.idea ?? null } : e.do === 'remove_idea' ? { do: 'unlearn', subject, idea: given(e.idea, 'which idea') }
          : e.do === 'change_idea' ? { do: 'relearn', subject, idea: given(e.idea, 'which idea'), to: given(e.to, 'the new words') } : { do: 'end', end: given(e.end, 'where it ends') }
        out.push(line(await study.edit(edit, entry)))
      } catch (x) { if (!(x instanceof No) && !(x instanceof MenoError)) throw x; out.push(`Not done: ${x.message}`) }
    }
    if (out.every((x) => x.startsWith('Not done: '))) throw new No(out.join('\n'))
    return out.join('\n') + (study.shown() ? planned(g) : '')
  })
  add('suggest_change', T('suggest_change'), {
    of: Of, goal: z.string().max(120).describe(T('suggest_change: goal')), by: z.object({ words: z.string().max(120), date: z.string().nullable() }).optional().describe(T('suggest_change: by')),
    end: End.optional(), add: z.array(z.object({ name: z.string().max(80), ...What, before: Before })).max(12).optional(), move_up: z.array(z.object({ name: z.string().max(80), before: z.string().max(80).nullable().optional().describe(T('suggest_change: move_up.before')), reason: Reason })).max(12).optional(), take_off: z.array(z.string().max(80)).max(20).optional(),
  }, async (a) => {
    const study = h.study.of(which(a.of))
    if (!study.shown()) throw new No(R('no plan to change'))
    const would = study.would({ goal: a.goal, by: a.by ? { words: a.by.words, date: a.by.date && realDate(a.by.date) ? a.by.date : null } : null, ...(a.end && { end: a.end }), add: (a.add ?? []).map((x) => ({ ...made(x), before: x.before ?? null })), up: (a.move_up ?? []).map((x) => ({ ...x, before: x.before ?? null })), off: a.take_off ?? [] })
    job().bits = [...job().bits.filter((b) => b.kind !== 'would'), { kind: 'would', would }]
    return A('they see the change as a card', { changes: [...would.add.map((x) => `add ${x.name}`), ...would.up.map((x) => `move up ${x.name}`), ...would.off.map((x) => `take off ${x}`)].join(', ') || 'only the goal' })
  })
  add('show_plan', T('show_plan'), { goal: Of }, async (a) => { const g = which(a.goal), d = await h.study.of(g).back(job().t.entry); if (d) line(d); if (!h.study.of(g).shown()) throw new No(R('no plan yet')); return planned(g) })
  add('change_goal', T('change_goal'), { do: z.enum(['show', 'show_all', 'put_away', 'bring_back', 'rename', 'delete']), goal: z.string().max(120).optional().describe(T('change_goal: goal')), name: z.string().max(120).optional().describe(T('change_goal: name')) }, async (a) => {
    const { entry } = job().t
    if (a.do === 'show_all') { await h.goals.show(null); return done('The Map shows everything.') }
    const g = a.goal?.trim() ? h.goals.find(a.goal) : h.goals.all().find((x) => x.id === which())
    if (!g) throw new No(a.goal ? R('no such goal', { name: a.goal, goals: h.goals.all().map((x) => quoted('goal', x.name)).join(', ') || 'none' }) : R('no goal yet'))
    if (a.do === 'show') { if (g.away) throw new No(R('it has to come back first', { goal: g.name })); await h.goals.show(g.id); return done(`The Map shows ${g.name}.`) }
    if (a.do === 'put_away') return line(await h.goals.putAway(g.id, entry))
    if (a.do === 'delete') return line(await h.goals.remove(g.id, entry))
    if (a.do === 'rename') { if (!a.name?.trim()) throw new No(R('no new name')); return line(await h.goals.rename(g.id, a.name, entry)) }
    const said = line(await h.goals.bringBack(g.id, entry))
    await h.goals.show(g.id)
    if (!h.plans.rusty(g.id, job().t.page)) return `${said} Nothing in it has gone rusty.`
    const { t } = job()
    job().then = () => h.rusty(t, g.id)
    return A('a recheck follows')
  })
  add('change_plan', T('change_plan'), { goal: Of, line: z.string().max(1000).describe(T('change_plan: line')) }, async (a) => {
    const at = h.goals.live().length ? which(a.goal) : h.goals.here()
    let took = false
    const said = await heard(async (t) => { took = await h.plans.take({ ...t, text: a.line }, at) })
    if (!took) throw new No(R('not read as a change'))
    return done(said)
  })
  add('remember', T('remember'), { line: z.string().max(500).describe(T('remember: line')) }, async (a) => {
    if (job().kept !== 'about_me') await notes.memory.keep(job().t.entry, one(a.line))
    job().said()
    return A('it is kept by itself')
  })
  add('forget', T('forget'), { lines: z.array(z.string().max(500)).min(1).max(50).describe(T('forget: lines')) }, async (a) => done(await heard((t) => notes.forget(t, a.lines.map(one)))))
  add('teach', T('teach'), { topic: z.string().max(200).describe(T('teach: topic')), further: z.boolean().optional().describe(T('teach: further')), asking: z.boolean().optional().describe(T('teach: asking')) }, async (a) => { const { t } = job(); job().alone = !!a.further; job().then = h.teach(t, one(a.topic), { further: !!a.further, asking: !!a.asking }); return A('teaching begins') })
  /** The outline they talk about here. */
  const plan = (): string => { const id = job().on ?? outlineOf(h, job().t); if (!id) throw new No(R('no outline here')); return id }
  add('make_outline', T('make_outline'), {
    what: z.string().min(1).max(4000).describe(T('make_outline: what')),
    count: z.number().int().min(1).max(60).optional().describe(T('make_outline: count')),
    subject: Subject.optional().describe(T('make_outline: subject')),
  }, async (a) => {
    const j = job()
    if (!h.costs()) throw new No(R('no lessons on this mac'))
    if (j.outline) throw new No(A('an outline was made already'))
    const folder = a.subject ? subject(a.subject) : null
    j.outline = true
    const id = await h.outlines.make({ chat: j.t.page, entry: j.t.entry, signal: j.t.signal }, { what: a.what.trim(), count: a.count ?? null, folder }).catch((e: unknown) => {
      j.outline = false
      const again = j.unmade
      j.unmade = true
      if (!(e instanceof ModelError) || j.t.signal.aborted) throw e
      console.error('outline:', e.why, e.message)
      throw new No(e.why === 'limit' ? R('the outline failed: limit', { next: A('no outline: say so') }) : R('the outline failed', { next: again ? A('no outline: say so') : A('no outline: once more') }))
    })
    j.on = id
    opens(`outline:${id}`)
    if (h.outlines.view(id).chat !== j.t.page) return A('they have that lesson', { outline: quoted('outline', h.outlines.inWords(id)) })
    done(`The outline ${h.outlines.titleOf(id)} is beside this chat.`)
    return A('the outline is there', { outline: quoted('outline', h.outlines.inWords(id)) })
  })
  add('change_outline', T('change_outline'), {
    change: z.string().max(3000).optional().describe(T('change_outline: change')),
    take_back: z.boolean().optional().describe(T('change_outline: take_back')),
  }, async (a) => {
    const id = plan()
    if (!a.take_back && !a.change?.trim()) throw new No(R('what is to be different'))
    const did = a.take_back ? await h.outlines.back(id) : await h.outlines.change(id, a.change!.trim(), job().t.signal)
    if (job().t.beside !== `outline:${id}`) opens(`outline:${id}`)
    done('The outline is changed.')
    return `${did}\n${A('the outline is changed')}`
  })
  add('read_outline', T('read_outline'), { lesson: Page.optional().describe(T('read_outline: lesson')), show: z.boolean().optional().describe(T('read_outline: show')) }, async (a) => {
    if (a.lesson) job().on = await h.outlines.of(page(a.lesson))
    const id = plan()
    if (a.show) { opens(`outline:${id}`); job().fresh = false }
    return quoted('outline', h.outlines.inWords(id))
  })
  add('write_outline', T('write_outline'), {}, async () => {
    const id = plan()
    if (h.costs() === 'money') throw new No(A('writing costs money'))
    const n = await h.outlines.write(id)
    if (!n) throw new No(R('all written already'))
    if (job().t.beside !== `outline:${id}`) opens(`outline:${id}`)
    return done(n === 1 ? 'The lesson is being written.' : `${n} lessons are being written, one after another.`)
  })
  add('lesson_writing', T('lesson_writing'), {
    do: z.enum(['stop', 'go_on']),
    pages: z.array(Page).max(20).optional().describe(T('lesson_writing: pages')),
  }, async (a) => {
    if (a.do === 'go_on' && h.costs() === 'money') throw new No(A('going on costs money'))
    const all = h.going(), stop = a.do === 'stop', can = all.filter((x) => (stop ? x.stop : x.go)).map((x) => x.page)
    const may = can
    // Without names, only what this chat is about goes on. Others may have been stopped long ago, and being older they would even be written first.
    const plan = !stop && !a.pages?.length ? job().on ?? outlineOf(h, job().t) : null, mine = plan ? h.outlines.lessonsOf(plan) : null, rest = mine ? can.filter((id) => !mine.has(id)).map((id) => notes.title(id)) : []
    const left = rest.length ? ` ${A('others stand still', { lessons: rest.join(', ') })}` : ''
    const want = a.pages?.length ? [...new Set(a.pages.map(page))] : mine ? can.filter((id) => mine.has(id)) : can, now = want.filter((id) => may.includes(id)), out: string[] = []
    // The last one first, so that none begins because the one before it was stopped.
    for (const id of stop ? now.toReversed() : now) if (await h.writing(id, a.do)) out.unshift(notes.title(id))
    const not = want.filter((id) => !may.includes(id)).map((id) => notes.title(id))
    if (!out.length) throw new No(stop ? R('nothing to stop') : mine ? `${R('no lesson of this chat stands still')}${left}` : R('no lesson stands still'))
    return done(`${stop ? 'Stopped' : 'Being written'}: ${out.join(', ')}.${not.length ? ` Not ${stop ? 'being written' : 'stopped'}: ${not.join(', ')}.` : ''}${left}`)
  })
  add('start_test', T('start_test'), { topic: z.string().max(200).optional().describe(T('start_test: topic')) }, async (a) => { const { t } = job(); const on = store.lessonOf(t.page); job().then = () => h.test(t, a.topic ?? (on && (store.read(on).title || null))); return A('the test opens') })
  add('quiz_answer', T('quiz_answer'), { question: z.number().int().min(1).describe(T('quiz_answer: question')) }, async (a) => {
    const id = quizOf(h, job().t)
    if (!id) throw new No(R('no quiz here'))
    return h.practice.give(id, a.question)
  })
  add('read_quiz', T('read_quiz'), {}, async () => {
    const id = quizOf(h, job().t)
    if (!id) throw new No(R('no quiz here'))
    return quoted('quiz', h.practice.inWords(id))
  })
  add('quiz_result', T('quiz_result'), { question: z.number().int().min(1).describe(T('quiz_result: question')), why: z.enum(['question_is_wrong', 'misread', 'lucky', 'count_it']).describe(T('quiz_result: why')) }, async (a) => {
    const id = quizOf(h, job().t)
    if (!id) throw new No(R('no quiz here'))
    return done(await h.practice.offNumber(id, a.question, ({ question_is_wrong: 'wrong', misread: 'misread', lucky: 'lucky', count_it: null } as const)[a.why], job().t.entry))
  })
  add('fix_result', T('fix_result'), { what: z.enum(['wrong_question', 'fair', 'lucky']) }, async (a) => { const { t } = job(); job().then = () => h.fix(t, a.what); return A('the result is changed') })
  add('draw', T('draw'), { what: z.string().max(1000).optional().describe(T('draw: what')), name: z.string().max(200).optional().describe(T('draw: name')), board: z.boolean().optional().describe(T('draw: board')) }, async (a) => {
    const { t } = job()
    // Somebody who wants no pictures gets the one they ask for, but is not taken anywhere for it.
    if (a.what?.trim() && !a.board && notes.pictures() === 'off') { job().draws = true; return A('a drawing without a whiteboard', { diagram: DIAGRAM }) }
    job().then = () => h.draw(t, a.what?.trim() || null, one(a.name ?? '') || null); return A('the whiteboard opens') })
  add('on_board', T('on_board'), { what: z.string().max(2000).describe(T('on_board: what')), board: Page.optional().describe(T('on_board: board')) }, async (a) => {
    const { t } = job(), id = a.board ? page(a.board) : t.beside && store.boardOf(t.beside) ? t.beside : h.files.turns(t.page).filter((u) => u.entry).flatMap((u) => store.madeFor(u.entry!)).findLast((p) => store.boardOf(p))
    if (!id) throw new No(R('no whiteboard yet'))
    if (!store.boardOf(id)) throw new No(R('not a whiteboard'))
    if (!one(a.what)) throw new No(R('what to do on it'))
    job().then = () => h.onto(t, id, a.what.trim()); return A('the whiteboard is changed') })
  add('open_search', T('open_search'), { words: z.string().max(200).describe(T('open_search: words')) }, async (a) => { const words = one(a.words); if (!words) throw new No(R('what to search for')); job().search = words; return A('the search opens') })
  add('open_page', T('open_page'), { page: Page }, async (a) => { const id = page(a.page); job().open = id; job().fresh = false; return `${notes.title(id)} opens after your reply.` })
  add('undo', T('undo'), { outside: z.boolean().optional().describe(T('undo: outside')) }, async ({ outside }) => {
    const mine = new Set(h.files.turns(job().t.page).flatMap((u) => u.entry ?? []))
    const r = outside ? await store.undo() : await store.undoLast((e) => mine.has(e))
    if ('nothing' in r) throw new No(outside ? R('nothing outside to take back') : R('nothing to take back'))
    if (r.failed.length) throw new No(r.failed.join(' '))
    return done(`Taken back: ${r.what}.`)
  })

  add('lesson_sources', T('lesson_sources'), {}, async () => {
    const all = h.sources(store.lessonOf(job().t.page)!)
    if (all.length) job().t.emit({ type: 'sources' })
    return all.map((s) => `- [${one(s.title) || s.url}](${s.url})`).join('\n') || 'There are none: it was written from what Meno knows.'
  })
  add('extend_lesson', T('extend_lesson'), { what: z.string().max(200).describe(T('extend_lesson: what')) }, async (a) => {
    if (h.costs() === 'money') throw new No(A('adding costs money'))
    const made = await h.extend(store.lessonOf(job().t.page)!, one(a.what))
    if (made !== 'started') throw new No(made === 'busy' ? R('still being worked on') : R('nothing can be added'))
    return done('It is being written into the lesson.')
  })
  add('look_in_pdf', T('look_in_pdf'), { query: z.string().max(300).optional().describe(T('look_in_pdf: query')), from: z.number().int().min(1).optional().describe(T('look_in_pdf: from')), to: z.number().int().min(1).optional().describe(T('look_in_pdf: to')) }, async (a) => {
    const at = store.pdfOf(job().t.page)
    if (!at) throw new No(R('no pdf here'))
    if (!a.from && !a.query?.trim()) throw new No(R('what to look for'))
    const whole = await h.pdfs.whole(at)
    return a.from ? pagesIn(whole, a.from, a.to ?? a.from) : findIn(whole, a.query!)
  })
  folderTools(add, h.folder, h.theirs, store, () => { const j = job(); return { signal: j.t.signal, entry: j.t.entry, read: j.read, did: done, had: (what) => { j.had('bring_in', what) } } }, (x) => { const id = subject(x); return { name: nameOf(id), put: async (pages) => { for (const p of pages) await notes.side.move(p, { folder: id }, job().t.entry) } } })

  // Only while they let Meno use earlier chats. Without that, all of it is as if there were nothing of the kind.
  if (place === 'chat' && h.recall.on) for (const t of h.recall.tools(() => job().t.entry)) { const i = list.findIndex((x) => x.name === t.name), it = { ...t, run: async (a: never) => { let bad = false; const got = await t.run(a, () => { bad = true }); if (bad) throw new No(got); return got } }; if (i < 0) list.push(it); else list[i] = it }
  return list.filter((x) => TOOLS[place].has(x.name) || (place === 'chat' && h.recall.on && EARLIER.has(x.name))).map(({ name, says, shape, run }) => ({
    name, says, shape, apart: THEIRS.has(name) || EARLIER.has(name) || (name === 'search_notebook' && h.recall.on),
    run: async (args, not) => {
      const j = job(), at = new Date().toISOString(), before = store.doneFor(j.t.entry).length
      let got: string
      if (j.t.signal.aborted) { not?.(); return A('they stopped it') }
      const beside = place === 'chat' && store.lessonOf(j.t.page) !== null
      if (beside ? NOT_BESIDE_A_LESSON.has(name) : ONLY_BESIDE_A_LESSON.has(name)) { not?.(); return beside ? A('not beside a lesson') : R('no lesson beside') }
      if (++j.calls > MOST) { not?.(); return A('enough for one reply') }
      try { got = await run(args as never) } catch (e) {
        if (!(e instanceof No) && !(e instanceof MenoError)) { if (!(e instanceof Error) || e.name !== 'Error') console.error('tool:', name, (e as Error).stack) }
        not?.()
        got = e instanceof No || e instanceof MenoError ? e.message : R('it did not work')
      }
      if (j.looking) return got
      const acts = store.doneFor(j.t.entry)
      await store.change((db) => db.run('insert into tool_call(id, entry, tool, given, got, action, at) values (?, ?, ?, ?, ?, ?, ?)', newId('c'), j.t.entry, name, JSON.stringify(args), THEIRS.has(name) ? '(from their folder)' : EARLIER.has(name) || (name === 'search_notebook' && h.recall.on) ? '(from earlier chats)' : got.slice(0, 2000), acts.length > before ? acts[0]!.id : null, at))
      return got
    },
  }))
}
