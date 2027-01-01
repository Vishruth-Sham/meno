/** Meno on the Chat page: it answers anything, and does what they ask in the notebook. */
import { numbersOf } from '../../shared/book.ts'
import { AsyncLocalStorage } from 'node:async_hooks'
import { z } from 'zod'
import type { Going } from '../../shared/api.ts'
import { partOf } from '../../shared/pageOps.ts'
import { paragraphs } from '../../shared/math.ts'
import { ModelError, type Gateway, type Tool } from '../learn/gateway.ts'
import { quoted } from '../learn/prompts.ts'
import type { Asked } from '../notes/notes.ts'
import { withDrawings } from '../boards/asks.ts'
import { Outlines } from '../outline/outlines.ts'
import { InTurn } from '../inTurn.ts'
import { beside, pdfOf, readerParts, READER, type PdfBit, type Pdfs } from '../pdf.ts'
import type { TraceCall } from '../../shared/traces.ts'
import type { Turn } from '../side.ts'
import { joined, named, type Named } from '../traces/record.ts'
import { leansOn, type Line } from '../reading/books.ts'
import { FREELY } from '../scope.ts'
import * as P from './prompts.ts'
import { readable, Steps } from './steps.ts'
import { aboutWords, changedSince, folderWords, nameOf, readIn, type FilesRead } from './files.ts'
import { newJob, outlineOf, quizOf, toolsFor, type Hands, type Job, type Kept } from './tools.ts'
import { prompt } from '../prompts.ts'
import { CHAT } from '../settings.ts'

const Message = prompt('chat/message'), Beside = prompt('chat/beside-a-lesson')

/** So much of what was said before goes along. The rest is found with a tool. */
const SAID = CHAT.messages, LONG = CHAT.message
const STOPPED = prompt('chat/what-tools-answer')('they stopped it')
const YES_MS = CHAT.yes
const words = (t: string | string[]): string => (Array.isArray(t) ? t.join('\n\n') : t)
/** What it says when the question that follows says it all. */
const ASKED = /^\W*asked\W*$/i

/** So that “bring that one in” is known to mean one of them. */
const filesOf = (bits: { kind: string }[] | undefined): FilesRead[] => (bits ?? []).filter((b): b is FilesRead => b.kind === 'files')
const readFor = (bits: { kind: string }[] | undefined, other: (b: FilesRead, file: string) => boolean, name: (b: FilesRead, file: string) => string): string => { const all = filesOf(bits).flatMap((b) => b.files.map((f) => `${quoted('file', name(b, f))}${other(b, f) ? Message('a file has changed since') : ''}`)); return all.length ? ` (read for it in their files: ${all.join(', ')})` : '' }

/** What they could press under a question, so that it is known what the words they pressed answer. */
const pressed = (bits: { kind: string }[] | undefined): string => { const b = bits?.find((x): x is { kind: 'choose'; options: string[] } => x.kind === 'choose'); return b ? ` (to press: ${b.options.join(' / ')})` : '' }

export class Chat {
  private readonly jobs = new AsyncLocalStorage<Job>()
  /** The replies that are being written, by what they answer. Somebody who opens the chat meanwhile sees them too. */
  readonly going = new Map<string, Going>()
  /** One change after another, whichever chat it is for, so that none is made on what another is about to change. */
  private readonly line = new InTurn()
  /** The tools of one reply, one after another. */
  private readonly lines = new WeakMap<Job, Promise<unknown>>()
  constructor(private readonly h: Hands, private readonly models: Gateway, private readonly tidy: (words: string, draws: boolean) => string) {
    models.tools.talk = this.toolsOf('talk')
    models.tools.you = this.toolsOf('you')
    h.recall.turned = () => { models.retool('talk', this.toolsOf('talk')) }
  }
  /** What the one who answers in a chat is told. */
  get system(): string { return this.h.recall.on ? P.RECALLING : P.CHAT }
  private toolsOf(role: 'talk' | 'you'): Tool[] {
    return toolsFor(this.h, () => this.jobs.getStore()!, role === 'talk' ? 'chat' : 'about').map((t) => ({ ...t, run: (args, not, on) => {
      const job = on as Job | undefined
      if (!job || job.t.signal.aborted) { not?.(); return Promise.resolve(STOPPED) }
      let bad = false, before = false
      const gone = () => { bad = true; not?.(); return STOPPED }
      const work = () => { before = !!job.then; return this.jobs.run(job, () => t.run(args, () => { bad = true; not?.() })) }
      const p = (this.lines.get(job) ?? Promise.resolve()).then(() => (FREELY.has(t.name) ? work() : this.line.run(work, job.t.signal, gone)))
        .then((got) => { if (!bad && job.then && !before) job.held(t.name); else if (!bad || !job.t.signal.aborted) job.ended(t.name, bad ? 'failed' : 'done'); return got })
      this.lines.set(job, p.catch(() => {}))
      return p
    } }))
  }

  /** What it is told, in pieces with their names. Joined they are the text that it gets. */
  private async packet(t: Asked, kept: Kept, first: string, /** Only this piece is wanted. */ only?: string): Promise<Named> {
    const { store, files, notes } = this.h
    const all = files.turns(t.page).filter((u) => !u.removed), here = all.findIndex((u) => u.entry === t.entry)
    const said = all.slice(0, here < 0 ? undefined : here), last = said.slice(-SAID), other = only && only !== 'history' ? () => false : await changedSince(this.h.folder, this.h.theirs, last.flatMap((u) => filesOf(u.bits)))
    return named([
      ['now', Message('now', { now: new Date(files.now()).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) })],
      ['about_you', notes.card()],
      // Pressed in the plan, or said on the page about them, it is about just that. In a chat all of it is looked up when it is asked for.
      ['about_you_all', first || !store.isChat(t.page) ? this.h.you.words() : ''],
      // Only Chat can look in it.
      ['files', store.isChat(t.page) ? `${aboutWords(this.h.theirs)}\n\n${folderWords(this.h.folder)}` : ''],
      [`history: ${last.length} message${last.length === 1 ? '' : 's'}`, last.length ? Message('so far', { began: said.length > last.length ? `${Message('it began earlier')}\n` : '', said: last.flatMap((u) => { const w = words(notes.told(u)), cut = w.length > LONG ? `${w.slice(0, LONG)} …` : w; return !w.trim() ? [] : [u.by === 'me' ? quoted('person', cut) : `Meno: ${cut}${pressed(u.bits)}${readFor(u.bits, other, (b, f) => nameOf(b, f, this.h.theirs))}`] }).join('\n') }) : ''],
      ['lesson', this.lesson(t)],
      ['beside', this.beside(t)],
      ['pdf', this.pdf(t)],
      ['marked', t.picked ? Message('they have marked', { words: quoted('page', t.picked.slice(0, CHAT.marked)) }) : ''],
      ['earlier', (!only || only === 'earlier') && !first && !said.length && store.isChat(t.page) ? await this.h.recall.pointer(t.text, t.page) : ''],
      ['pictures', store.isChat(t.page) && notes.pictures() !== 'off' ? P.MAY_DRAW : ''],
      ['kept', kept ? P.KEPT[kept] : ''],
      [first ? 'request' : 'user_message', first || Message('they say now', { words: quoted('person', t.text.slice(0, CHAT.typed)) })],
    ])
  }
  /** For a trace: a text that was not written down there, read again where it came from. Null when it is not there any more, undefined when there is no one place for it. */
  async again(call: TraceCall, key: string, what: { name: string; given: Record<string, unknown> | null }): Promise<string | null | undefined> {
    const { store, files, notes } = this.h, { page, entry, role } = call
    if (!page || !entry || !['talk', 'you', 'reader'].includes(role)) return undefined
    if (!store.has(page)) return null
    const all = files.turns(page).filter((u) => !u.removed), mine = all.find((u) => u.by === 'me' && u.entry === entry), name = what.name.split(':')[0]!
    const t: Asked = { entry, page, thread: '', text: files.wordsOf(entry) ?? '', signal: new AbortController().signal, emit: () => {} }
    if (key.startsWith('o')) { const tool = toolsFor(this.h, () => ({ ...newJob(t), looking: true }), role === 'you' ? 'about' : 'chat').find((x) => x.name === what.name && x.apart); if (!tool || !what.given) return undefined; let gone = false; const got = await tool.run(what.given, () => { gone = true }); return gone ? null : got }
    // The same tool can be used more than once for one reply.
    if (key.startsWith('i')) { const tools = call.spans.filter((s) => s.kind === 'tool' && s.name === what.name), got = store.db.all<{ given: string }>('select given from tool_call where entry = ? and tool = ? order by rowid', entry, what.name)[tools.findIndex((s) => key === `i${s.n}`)]; return got && JSON.stringify(JSON.parse(got.given), null, 2) }
    if (key.startsWith('g')) return key === `g${call.spans.findLast((s) => s.kind === 'gen')?.n}` ? all.filter((u) => u.by === 'meno' && u.entry === entry).flatMap((u) => u.text).join('\n\n') || null : undefined
    if (!key.startsWith('p')) return undefined
    const bit = mine && pdfOf(mine), parts = role === 'reader' ? (bit ? this.reading(page, mine, bit, all).parts : null) : await this.packet(t, null, '', name)
    if (name === 'about_you') return notes.card() || null
    return parts?.list.find(([n]) => n.split(':')[0] === name)?.[1] ?? null
  }
  /** What the one who explains a highlight is told. */
  private reading(page: string, mine: Turn, bit: PdfBit, all: Turn[]) {
    const { notes, books } = this.h
    const before = all.slice(0, all.indexOf(mine)).slice(-6).map((u) => `${u.by === 'me' ? 'They' : 'Meno'}: ${notes.told(u).join('\n').slice(0, 800)}`).join('\n')
    const had = books.forHighlight(page, mine.id, bit)
    return { ...had, parts: readerParts(bit, this.pdfs.of(page), notes.card(), before, had.told.text) }
  }

  /** The lesson that this chat is beside, with the page of it that they are on. */
  private lesson(t: Asked): string {
    const { store, notes, boards } = this.h, id = store.lessonOf(t.page)
    if (!id) return ''
    const whole = store.asText(id), { text, titles, n } = partOf(whole, t.section), numbers = numbersOf(whole, n), all = withDrawings(text, boards)
    const pages = titles.map((x, i) => `${i + 1}. ${quoted('title', x)}${i === n && t.section !== undefined ? ` ${Beside('they are on this one')}` : ''}`).join('\n')
    return `${P.BESIDE_LESSON}\n${Beside('the lesson', {
      lesson: `${id} ${quoted('title', notes.title(id) || 'Untitled')}`, pages: titles.length ? `\n${Beside('its pages', { rows: pages })}` : '', which: t.section === undefined && titles.length ? Beside('its first page') : Beside('the page they are on'),
      text: quoted('page', all.slice(0, CHAT.lesson) || '(nothing on it yet)'), more: all.length > CHAT.lesson ? `\n${Message('it goes on')}` : '', numbers: numbers ? `\n${Beside('its numbers', { rows: quoted('numbers', numbers) })}` : '',
    })}`
  }
  /** The pages of PDFs that chats are about. */
  get pdfs(): Pdfs { return this.h.pdfs }
  /** The notes that went along with a question, by the number they had there. */
  private readonly noted = new WeakMap<Asked, Line[]>()
  private leant(all: Line[] | undefined, text: string): { kind: 'used'; notes: string[] }[] { const ids = leansOn(text).notes.flatMap((n) => all?.[n - 1]?.id ?? []); return ids.length ? [{ kind: 'used', notes: ids }] : [] }
  private pdf(t: Asked): string {
    const u = this.h.files.turns(t.page).findLast((x) => !x.removed && pdfOf(x)), bit = u && pdfOf(u)
    if (!bit) return ''
    const told = this.h.books.forQuestion(t.page, bit, t.text)
    this.noted.set(t, told.lines)
    return [told.text, beside(bit, this.pdfs.of(t.page), !!this.pdfs.from, this.h.files.now() - Date.parse(u.at) < 3600_000)].filter(Boolean).join('\n\n')
  }
  /** They highlighted something in a PDF. It is answered straight away, by somebody who has nothing to look up or do, so that the first words come soon. */
  async highlighted(t: Asked, /** They want a new answer, and not the one of before. */ anew = false): Promise<void> {
    const { files, books } = this.h, began = performance.now(), all = files.turns(t.page).filter((u) => !u.removed), mine = all.find((u) => u.entry === t.entry), bit = mine && pdfOf(mine)
    if (!bit) return
    const going: Going = { entry: t.entry, thread: t.thread, writing: true, parts: [], steps: [] }, read = (all: string) => paragraphs(this.tidy(leansOn(all).text, false))
    const { told, before: earlier, again, parts: pieces } = this.reading(t.page, mine, bit, all)
    // The very same words were explained before, so that is there at once.
    if (again && !anew) {
      await files.say(t.page, t.thread, { text: again.parts, entry: t.entry, move: 'talk', exercise: null, bits: [{ kind: 'saved', note: again.line }, ...again.bits] }, null)
      t.emit({ type: 'reply', parts: again.parts })
      return
    }
    const was = earlier && books.earlier(earlier)
    if (was) t.emit({ type: 'before', chat: was.chat, at: was.at, line: was.line })
    this.going.set(t.entry, going)
    t.emit({ type: 'writing' })
    try {
      let parts: string[], used: { kind: 'used'; notes: string[] }[] = []
      try {
        const all = await this.models.run({ role: 'reader', system: READER, text: joined(pieces), parts: pieces, from: began, signal: t.signal, fresh: true,
          onText: (soFar) => { if (t.signal.aborted) return; const now = read(readable(soFar, true)); if (now.join() !== going.parts.join()) { going.parts = now; t.emit({ type: 'text', parts: now }) } } })
        parts = read(all)
        used = this.leant(told.lines, all)
      } catch (e) {
        // What they had read when it broke off stays.
        if (!(e instanceof ModelError) || !going.parts.length) throw e
        parts = [...going.parts, t.signal.aborted ? 'Stopped.' : 'It broke off here.']
      }
      if (!parts.length) throw new ModelError('failed')
      const bits = [...(earlier ? [{ kind: 'before', note: earlier }] : []), ...used]
      await files.say(t.page, t.thread, { text: parts, entry: t.entry, move: 'talk', exercise: null, ...(bits.length && { bits }) }, null)
      t.emit({ type: 'reply', parts })
    } finally { this.going.delete(t.entry) }
  }
  /** What was made in this chat, and what is open beside it. */
  private beside(t: Asked): string {
    const { store, files, notes, boards, practice, outlines } = this.h
    if (!store.isChat(t.page)) return ''
    const row = (id: string) => `${id} ${quoted('title', notes.title(id) || 'Untitled')}${store.boardOf(id) ? ' (whiteboard)' : ''}`
    const made = [...new Set(files.turns(t.page).flatMap((u) => (u.entry && !u.removed ? store.madeFor(u.entry) : [])))].slice(-12), at = t.beside && t.beside !== store.lessonOf(t.page) && store.has(t.beside) ? t.beside : null, quiz = quizOf(this.h, t), plan = outlineOf(this.h, t), board = at && store.boardOf(at)
    const { scene } = t, picked = scene?.meant ? scene.pointed : [], held = board ? boards.digest(board) : at ? withDrawings(store.asText(at), boards).replace(/<!-- \/?meno:.*?-->/g, '') : ''
    return [
      made.length ? Message('made in this chat', { pages: made.map((id) => `- ${row(id)}`).join('\n') }) : '',
      at ? `${Message('open beside this chat', { page: row(at), text: quoted(board ? 'board' : 'page', held.slice(0, CHAT.page) || '(nothing on it yet)'), more: held.length > CHAT.page ? `\n${Message('it goes on')}` : '' })}${picked.length ? `\n${Message('marked on the board', { things: picked.join(', ') })}` : ''}` : '',
      !quiz ? '' : t.beside === `sheet:${quiz}` ? Message('quiz beside this chat', { title: quoted('title', practice.titleOf(quiz) ?? ''), text: quoted('quiz', practice.inWords(quiz).slice(0, CHAT.quiz)) })
        : Message('quiz that is closed', { title: quoted('title', practice.titleOf(quiz) ?? ''), state: practice.brief(quiz) }),
      !plan ? '' : t.beside === `outline:${plan}` ? Message('outline beside this chat', { text: quoted('outline', outlines.inWords(plan).slice(0, CHAT.outline)) })
        : Message('outline that is closed', { title: quoted('title', outlines.titleOf(plan) ?? ''), state: outlines.brief(plan) }),
    ].filter(Boolean).join('\n\n')
  }
  private there(place: string): boolean { const o = Outlines.idOf(place); return o ? this.h.outlines.has(o) : this.h.store.has(place) }
  /** `kept`: what becomes of the words besides the reply. `first`: something other than words is what is answered. */
  async answer(asked: Asked, kept: Kept = null, first = ''): Promise<void> {
    const { memory } = this.h.notes
    // What follows on the reply is seen after a reload as well.
    const t: Asked = { ...asked, emit: (e) => { const g = this.going.get(asked.entry); if (g && (e.type === 'text' || e.type === 'reply')) { g.parts = e.parts; if (e.type === 'reply') g.steps = e.steps ?? [] } if (g && e.type === 'steps') g.steps = e.steps; asked.emit(e) } }
    const job = newJob(t, kept), began = performance.now()
    // What they said about themselves is kept beside the reply, and neither waits for the other.
    memory.begun(t.entry)
    if (kept === 'about_me') await memory.keep(t.entry)
    try { await this.reply(t, job, await this.packet(t, kept, first), began) } finally { memory.replied(t.entry) }
  }
  private async reply(t: Asked, job: Job, packet: Named, began: number): Promise<void> {
    t.emit({ type: 'writing' })
    const going: Going = { entry: t.entry, thread: t.thread, writing: true, parts: [], steps: [] }
    this.going.set(t.entry, going)
    try {
      const steps = await this.write(t, job, packet, going, began)
      if (job.then) return await this.follow(t, job.then, steps, going)
    } finally { this.going.delete(t.entry) }
    if (job.search) t.emit({ type: 'search', words: job.search })
    else if (job.open && this.there(job.open)) t.emit({ type: 'open', page: job.open, ...(job.fresh && { made: true as const }) })
  }
  /** What the reply leads to, which can take a while. All that time it is seen to go on, and stopping it is seen too. */
  private async follow(t: Asked, then: () => Promise<void>, steps: Steps, going: Going): Promise<void> {
    // What was said or done before it is on the page by then, so that nothing goes away and comes back.
    if (this.h.files.turns(t.page).some((u) => u.by === 'meno' && u.entry === t.entry)) { this.h.store.tabs.all({ type: 'talk', page: t.page }); await new Promise((r) => setTimeout(r, 120)) }
    going.steps = steps.held()
    t.emit({ type: 'text', parts: [] })
    t.emit({ type: 'steps', steps: going.steps })
    const said = () => this.h.files.turns(t.page).filter((u) => u.by === 'meno' && u.entry === t.entry).length, was = said()
    try {
      await then()
      const used = this.h.recall.usedFor(t.entry)
      if (used) await this.h.files.changeTurn(t.page, (u) => u.entry === t.entry, (u) => ({ ...u, steps: [...(u.steps ?? []), { text: `Used your notes on ${used}`, state: 'done', at: 0 }] }))
    } catch (e) {
      if (!(e instanceof ModelError) || !t.signal.aborted) throw e
      if (said() > was) return
      // Whole sentences of what they had read stay, and otherwise that it was stopped.
      const read = going.parts.map((p) => /^[\s\S]*[.!?…]["”’)]*(?=\s|$)/.exec(p)?.[0] ?? '').filter(Boolean), parts = [...read, 'Stopped.'], did = read.length ? steps.list('stopped') : []
      await this.h.files.say(t.page, t.thread, { text: parts, entry: t.entry, move: 'talk', exercise: null, ...(did.length && { steps: did }) }, null)
      t.emit({ type: 'reply', parts, steps: did })
    }
  }
  private async write(t: Asked, job: Job, packet: Named, going: Going, began: number): Promise<Steps> {
    const { files, notes, store } = this.h
    const steps = new Steps({ page: (x) => { const id = store.has(x) ? x : notes.pageFor(x); return id && !store.isChat(id) ? notes.title(id) || 'Untitled' : null }, subject: (x) => store.view()?.groups.find((g) => g.id === x)?.name ?? null, chat: (x) => (store.isChat(x) ? notes.plainTitle(x) : null), folder: () => this.h.folder.chosen()?.name ?? null, about: (x) => (x === undefined ? this.h.theirs.count() > 0 : this.h.theirs.byName(x.replace(/^Files about them\//, ''))?.name ?? null) })
    job.ended = (tool, state) => steps.ended(tool, state)
    job.held = (tool) => steps.hold(tool)
    job.had = (tool, what) => steps.had(tool, what)
    const role = store.isChat(t.page) ? 'talk' : 'you'
    let text = '', failed: unknown = null, soFar = ''
    // After the last thing that is done there is often nothing left to say, and what comes then says the reply again.
    let ends = Infinity
    job.said = () => { if (soFar.trim()) ends = soFar.length }
    const wordsIn = (t: string) => t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
    const after = (all: string) => { const had = new Set(wordsIn(all.slice(0, ends))); return paragraphs(all.slice(ends)).filter((p) => { const w = wordsIn(p); return w.filter((x) => !had.has(x)).length > w.length * 0.25 }) }
    const noted = this.noted.get(t), bare = (all: string) => (noted?.length ? leansOn(all).text : all)
    const read = (whole: string) => { const all = bare(whole); return paragraphs(this.tidy(ends < all.length ? [all.slice(0, ends), ...after(all)].join('\n\n') : all, job.draws)).filter((p) => !ASKED.test(p)) }
    const show = (all: string) => { const parts = read(all); if (parts.length && !job.then && parts.join('\n') !== going.parts.join('\n')) { going.parts = parts; t.emit({ type: 'text', parts }) } }
    try {
      text = await this.models.run({ role, system: role === 'talk' ? this.system : P.ABOUT, text: joined(packet), parts: packet, from: began, signal: t.signal, fresh: true, mayBeEmpty: true, on: job,
        onText: (all) => { if (t.signal.aborted) return; soFar = all; show(readable(all)) },
        onDid: (d) => { if (t.signal.aborted) return; if (d.name) { show(soFar); if (d.name !== 'remember') ends = Infinity } steps.take(d, going.parts.length); going.steps = steps.list(); t.emit({ type: 'steps', steps: going.steps }) } })
    } catch (e) { failed = e }
    // A tool that was under way when it ended is done first, so that what is said about it is true.
    await this.lines.get(job)
    // What was read before something else took over stays as well.
    const parts = job.then ? (job.alone ? [] : [...going.parts]) : read(text)
    // What was done is said, also when the one who did it did not get that far.
    if (!parts.length && job.did.length && (failed || !job.then)) parts.push(job.did.join(' '))
    // What they had read when they stopped it stays.
    if (t.signal.aborted && !job.then) parts.unshift(...going.parts)
    const did = steps.list(t.signal.aborted ? 'stopped' : 'failed', job.bits.some((b) => b.kind === 'acted'))
    // What was read or done until then is seen, and so is that they stopped it.
    if (t.signal.aborted && (parts.length || did.length)) parts.push('Stopped.')
    const bits = [...job.bits, ...(job.plan && this.h.study.of(job.plan).shown() ? [{ kind: 'plan' as const, goal: job.plan }] : []), ...(job.open && !failed && this.there(job.open) ? [{ kind: 'page' as const, page: job.open }] : [])]
    if (failed && !(parts.length || job.asks.length || job.choose || bits.length)) throw failed
    const [doing, ...more] = job.asks, ask = doing ? notes.describe(doing, more) : null, choose = ask ? null : job.choose
    if (ask) parts.push(...ask)
    if (choose && !parts.some((p) => p.includes(choose.question))) parts.push(choose.question)
    const press = ask ? ['Yes', 'No'] : choose?.options
    if (!parts.length && !bits.length && !job.then && !job.open && !job.search) throw new ModelError('failed')
    if (parts.length || bits.length) {
      // What an answer rests on stands under it.
      const under = [...bits, ...(press ? [{ kind: 'choose' as const, options: press }] : []), ...readIn(job.read), ...(failed || t.signal.aborted ? [] : this.leant(noted, text))]
      await files.say(t.page, t.thread, { text: parts, entry: t.entry, move: 'talk', exercise: null, ...(under.length && { bits: under }), ...(did.length && { steps: did }) }, null)
      if (ask) await notes.pend(t, 'do', { doing, more }, YES_MS)
      t.emit({ type: 'reply', parts, steps: did })
    }
    // Nothing follows on a reply that broke off.
    if (failed) { job.then = null; job.open = null; job.search = null }
    return steps
  }
  /** The chat gets a name once there is something in it to name. Until then it goes by how it began. */
  async name(page: string): Promise<void> {
    const { files, notes, store } = this.h
    if (!store.isChat(page) || notes.plainTitle(page)) return
    const said = files.turns(page).filter((u) => !u.removed)
    if (!said.some((u) => u.by === 'meno')) return
    const u = said.find((x) => x.by === 'me'), first = (words(u?.text ?? '') || (u && pdfOf(u)?.name) || '').replace(/\s+/g, ' ').trim()
    let name = ''
    try { name = (await this.models.json({ role: 'namer', system: P.NAMER, text: P.namerMsg(said.slice(0, 4).map((u) => `${u.by === 'me' ? 'Person' : 'Meno'}: ${words(notes.told(u)).slice(0, 800)}`).join('\n')) }, z.object({ name: z.string() }))).name.replace(/\s+/g, ' ').replace(/^["“'#\s]+|["”'.\s]+$/g, '').slice(0, 60) } catch (e) { if (!(e instanceof ModelError)) throw e }
    await store.nameChat(page, name || (first.length > 40 ? `${first.slice(0, 40).replace(/\s\S*$/, '')}…` : first) || 'Chat')
    store.tabs.all({ type: 'chats' })
  }
}
