/**
 * One turn with Meno: the entry is saved, then graded, then recorded, and only then answered.
 * Code decides what is right and what may be said next. Models read replies and word the moves.
 */
import { workOn, type Traces } from '../traces/traces.ts'
import { z } from 'zod'
import type { Bit, BoxEvent, ChatRow, Going, Step, Talk, TreeNode, UndoReply } from '../../shared/api.ts'
import { partOf } from '../../shared/pageOps.ts'
import { inFormula, paragraphs } from '../../shared/math.ts'
import { FIRST } from '../db.ts'
import { MenoError } from '../errors.ts'
import { AboutThem, openOnMac } from '../about/files.ts'
import { bareName, Folder } from '../folder.ts'
import type { Embedder } from '../know/embed.ts'
import { Lines } from '../know/lines.ts'
import { Books } from '../reading/books.ts'
import { Recall } from '../know/recall.ts'
import { newId } from '../ids.ts'
import { DOES, ELSEWHERE, may, type Can, type Does, type Place } from '../scope.ts'
import { copyIn } from '../import.ts'
import { moveWords } from '../lessons/words.ts'
import type { Store } from '../store.ts'
import { BoardAsks, withDrawings, type BoardTurn, type Hooks, type Looked } from '../boards/asks.ts'
import { Looks } from '../boards/looks.ts'
import { Personas, type On } from '../boards/personas.ts'
import { sessionText, type Line } from '../boards/prompts.ts'
import { Boards } from '../boards/files.ts'
import { roughScene } from '../boards/rough.ts'
import type { Scene } from '../../shared/board/ask.ts'
import { emptyBoard } from '../../shared/board/types.ts'
import { bare } from '../search.ts'
import { looksLikeProfile } from '../notes/about.ts'
import { jotted } from '../notes/asks.ts'
import { Notes, PASTED, type Asked, type Shelf } from '../notes/notes.ts'
import { Plans } from '../plan/plans.ts'
import { InTurn } from '../inTurn.ts'
import { Outlines } from '../outline/outlines.ts'
import { Practice } from '../practice/practice.ts'
import { Chat } from '../chat/chat.ts'
import type { Hands } from '../chat/tools.ts'
import { readable } from '../chat/steps.ts'
import { ABOUT as ABOUT_THEM, GO_ON } from '../chat/prompts.ts'
import { filesBit, type FilesRead } from '../chat/files.ts'
import { Meet } from '../meet/meet.ts'
import { MEET } from '../meet/prompts.ts'
import { You } from '../notes/you.ts'
import { Goals, type Done } from '../plan/goals.ts'
import { Study, wouldBit, type Would } from '../plan/study.ts'
import { pdfOf, Pdfs, READER, type Near, type PdfBit } from '../pdf.ts'
import { Files, type Aside, type NewEvent, type Via } from './files.ts'
import { ModelError, type Gateway, type Role } from './gateway.ts'
import { undrawn } from '../lessons/show.ts'
import { TALLEST_CHAT } from '../../src/board/diagram.ts'
import { castFor, Lessons, topicKey, type Maker } from '../lessons/jobs.ts'
import * as P from './prompts.ts'
import { dayWords, deriveRecord, handedLately, resultWords, sessionOn, standing } from './record.ts'
import { HOLDS, after, easy, isHint, nextMove, open } from './steps.ts'
import { Exercise, Graded, teaches, type IdeaEvent, type Mode, type Move, type State, type StepEvent, type Verdict } from './types.ts'
import { SURE, byIdea, ideasOf, repeats, saidPoints, verdictOf } from './verdict.ts'
import { prompt } from '../prompts.ts'
import { CALLS, SURE as SURELY, TEACHER, WHITEBOARD, WRITERS, WRITER } from '../settings.ts'
import { Picks } from '../picks.ts'

/** Sometimes it says that they want to stop where it says what kind of line it is. */
const Route = z.preprocess((x) => (typeof x !== 'object' || x === null || !('intent' in x) ? x : x.intent === 'stop' ? { ...x, intent: 'chat', stop: true } : x.intent === 'command' && 'do' in x && (x.do === 'teach' || x.do === 'lesson') ? { ...x, intent: x.do, do: null } : x), z.object({ intent: z.enum(['answer', 'question', 'teach', 'lesson', 'assertion', 'command', 'goal', 'chat', 'about_me', 'profile_import', 'note']), do: z.enum([...(Object.keys(DOES) as [Does, ...Does[]]), 'other']).nullish().catch('other'), page: z.boolean().nullish(), tell: z.boolean().nullish(), follows: z.boolean().nullish(), lookup: z.boolean().nullish(), own: z.boolean().nullish(), notes: z.boolean().nullish(), me: z.boolean().nullish(), topic: z.string().nullish(), stop: z.boolean().nullish(), about: z.string().nullish(), confidence: z.number().nullish() }))
type Route = z.infer<typeof Route>
const Leak = z.object({ answer: z.string().nullish(), gives: z.boolean() })
const Made = z.object({ essential: z.array(z.string()).min(1).max(3), wrong: z.array(z.string()).default([]), askBack: z.string(), hints: z.array(z.string()).min(1), answer: z.string() })
const Head = z.object({ label: z.string(), statement: z.string(), lead: z.string().default('') })
const Link = Made.extend({ prompt: z.string(), extra: z.array(z.string()).default([]) })

/** As much of a question as has been written in a line that is still on its way. */
export function promptSoFar(row: string): string {
  const [, said, end] = /^\s*\{\s*"prompt"\s*:\s*"((?:[^"\\]|\\(?:u[\da-fA-F]{4}|[^u]))*)("?)/.exec(row) ?? []
  if (!said) return ''
  try { const t = JSON.parse(`"${said}"`) as string; return end ? t : readable(t).trimEnd() } catch { return '' }
}

/** So long, and for so many things said, what was done in a chat has a button that takes it back. */
const UNDO_MS = CALLS.undo, UNDOABLE = 10
/** A held reply has this long from the moment it was sent. After that the prepared words are shown. */
const HELD_MS = TEACHER.held
/** A second try has to fit in what is left of it. */
const AGAIN_MS = 4500, ONCE_MS = 3000
/** Below this, what a line is about is a guess, and nothing goes in the record on a guess. */
const ABOUT = SURELY.about
const Message = prompt('teacher/message'), Board = prompt('whiteboard/whiteboard')
const dashed = (a: string[]) => `- ${a.join('\n- ')}`
const THOUGHT = Message('a thought of theirs')
/** What explained a subject, so that “go on” on a page goes on with that. */
const TAUGHT = 'taught'
/** Writes something and tells how far it is. */
type Writing = (signal: AbortSignal, onText: (soFar: string) => void) => Promise<string>
const FRESH_MS = 12 * 3600_000
/** What is for the app to do, also where a persona answers. All else that can be wanted is part of the conversation with it. */
const APP: ReadonlySet<string> = new Set<Does>(['organise', 'undo', 'plan', 'search', 'about_page'])
/** How long a chat beside a lesson goes on once it was closed. After that they are mostly on to something else in it. */
const READING_MS = 3600_000
const EXPLAINS: ReadonlySet<string> = new Set(['confirm', 'ladder_tell', 'tell', 'direct', 'restart'])
const CASE = 'Here is a case you have not seen.'
const NEW_CASE = 'Here is a new case on the same idea.'
const AGAIN = 'You have had this one before.'
/** So many steps are prepared at once for a subject taught in the conversation, and so many for a question. */
const STEPS = TEACHER.steps, LINKS = TEACHER.links
const MORE = 'That was the last step I had ready. Say “go on” and we take it further.'
/** A reply that holds something back has a line for the teacher alone. It is taken out wherever it turns up. */
/** A reply without the diagrams that could not be shown as they were meant, or that nobody wants. */
const drawable = (t: string, wanted: boolean, tallest?: number): string => (t.includes('```diagram') ? t.replace(/^```diagram[ \t]*\n([\s\S]*?)\n?^```[ \t]*$/gm, (all, x: string) => (wanted && !undrawn(x, tallest).length ? all : '')) : t)
const unmarked = (t: string): string => t.replace(/^[^\w\n]*EXPECT\b.*$/gm, '')
/** A reply that holds something back never holds a diagram. */
const spoken = (t: string): string => drawable(unmarked(t), false).trim()
/** A reply without its praise. The words in a diagram are left as they are, or it would come apart. */
const unpraised = (t: string): string => t.split(/(^```diagram[ \t]*\n[\s\S]*?^```[ \t]*$)/m).map((x, i) => (i % 2 ? x : x.split(/(?<=[.!?]["”’')]*)(?=\s)/).filter((s) => !P.PRAISE.test(s)).join(''))).join('')
/** Give up waiting, but let the work finish. */
const within = <T>(p: Promise<T>, ms: number): Promise<T> => {
  let timer: NodeJS.Timeout | undefined
  return Promise.race([p, new Promise<never>((_, no) => { timer = setTimeout(() => no(new ModelError('timeout')), Math.max(0, ms)) })]).finally(() => clearTimeout(timer))
}
const textOf = (t: string | string[]): string => (Array.isArray(t) ? t.join('\n') : t)
/** Where the last whole sentence ends. One never ends inside a formula. */
export function wholeSentences(t: string): number {
  let end = 0
  for (const m of t.matchAll(/[.!?…]["”’')\]]*(?=\s)|\n+/g)) if (!inFormula(t.slice(0, m.index + m[0].length))) end = m.index + m[0].length
  return end
}

type Turn = { entry: string; page: string; thread: string; text: string; signal: AbortSignal; emit: (e: BoxEvent) => void; start: number
  /** The question that was on the screen when this was sent. */
  seen: string | null
  /** What code knows about this line, for whoever words the reply. */
  note?: string
  /** The whiteboard they are looking at, in words. */
  drawing?: string
  /** The whiteboard itself. */
  scene?: Scene
  /** Who answers on it, when that is not Meno. */
  persona?: BoardTurn['persona']
  /** What they have marked on the page. */
  picked?: string
  /** In a chat: the whiteboard from it that fills the screen, or the page that is open beside it. */
  over?: string; beside?: string
  /** In a chat beside a lesson: the page of it that is in view. */
  section?: string }
type Reply = { parts: string[] }
/** A hint written while the answer was still being graded. It is used if the grading ends in that same move. */
type Early = { move: Move; words: Promise<string>; checked: Promise<string | null>; stop: () => void }
/** The one who answers here has no files. The one who draws on the same board does. */
const ON_BOARD = Message('on a whiteboard')

/** How a page begins, for its card. */
const begins = (text: string): string => bare(text.slice(0, 1200)).replace(/^#{1,6}[ \t]+|^[ \t]*[-*>][ \t]+|\*\*|`+/gm, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim().slice(0, 220)

export class Tutor {
  /**
   * Whether a lesson puts questions of its own under its page. It does not: a lesson is there to be read, and questions are asked in
   * Practice. What older lessons have stays kept, and so does what was answered. On only for the tests of the marking, which teaching in a chat shares.
   */
  asksInLessons = false
  readonly files: Files
  private readonly queues = new Map<string, Promise<unknown>>()
  private readonly running = new Map<string, AbortController>()
  /** Work nobody waits for. */
  private readonly behind = new Set<Promise<void>>()

  readonly boards: Boards
  readonly personas: Personas
  /** What is asked on a whiteboard. */
  readonly onBoard: BoardAsks
  /** Null when this copy of Meno cannot make lessons. */
  readonly lessons: Lessons | null
  readonly notes: Notes
  readonly plans: Plans
  readonly talker: Chat
  readonly study: Study
  readonly goals: Goals
  readonly you: You
  readonly meet: Meet
  /** Files of theirs that Chat may read. */
  readonly folder: Folder
  /** Files about them, which Meno keeps a copy of. */
  readonly theirs: AboutThem
  readonly practice: Practice
  readonly outlines: Outlines
  /** What came out of their chats, and the use that is made of it when they allow that. */
  readonly jots: Lines
  readonly recall: Recall
  /** What is kept of the PDFs they ask about. */
  readonly books: Books

  constructor(private readonly store: Store, private readonly models: Gateway, private readonly now: () => number = Date.now, private readonly maker: Maker | null = null, home?: string, /** Opens a file on this Mac. */ private readonly show: (args: string[]) => Promise<void> = openOnMac, /** For the search by meaning. */ model: Embedder | null = null) {
    this.folder = new Folder(store, home)
    this.files = new Files(store, now)
    this.notes = new Notes(store, this.files, models, now, undefined, async (text, page) => {
      const { intent } = await this.read(text, page, null, null, undefined, true)
      return intent === 'teach' || intent === 'lesson' ? 'command' : intent
    })
    this.theirs = new AboutThem(store, this.notes, models, now, show)
    this.goals = new Goals(store)
    this.study = new Study(store, now, this.goals, () => [...this.notes.claims().filter((c) => c.knows).map((c) => c.subject), ...this.plans.proved()])
    this.plans = new Plans(store, this.files, models, this.notes, this.study, this.goals, now)
    this.practice = new Practice(store, this.files, models, this.plans, () => this.notes.pictures() !== 'off', now, (e) => this.away(e, 'What you did is kept.'))
    this.jots = new Lines(store, this.files, models, this.notes, now, () => this.plans.topics(), (chat) => [...this.running.keys()].some((e) => this.files.entries.get(e)?.ctx.page === chat))
    this.books = new Books(store, this.files, this.notes, this.pdfs, now)
    this.jots.books = this.books
    this.recall = new Recall(store, this.files, this.notes, this.jots, model, (topic) => this.plans.facts().filter((f) => f.toLowerCase().startsWith(topic.toLowerCase())))
    this.practice.notes = (topic) => this.recall.block(topic, false)
    this.plans.practised = () => this.practice.topics()
    this.you = new You(store, this.notes, this.study, this.goals, (line) => this.plans.readDate(line), (l) => this.theirs.of(l))
    this.meet = new Meet(store, this.files, models, this.notes, this.you, now)
    this.boards = new Boards(store)
    this.personas = new Personas(store, now)
    const hooks: Hooks = {
      told: async (t, idea) => { if (deriveRecord(this.files.events).get(idea)?.status !== 'shown') await this.files.record(this.toldLine({ ...t, start: 0, seen: null }, idea, 'direct', null)) },
      notes: (b) => this.notes.notesFrom(b),
    }
    this.lessons = maker && new Lessons(store, this.files, maker, now, (page) => this.ready(page), () => this.notes.pictures(), (topic) => this.whoFor(topic), (page, asked, text) => this.lessonWent(page, asked, text))
    this.picks = new Picks(store, models, () => (maker ? castFor(maker.settings()) : WRITERS[WRITER]), async () => this.lessons?.turned())
    if (this.lessons) this.lessons.cast = (own) => this.picks.cast(own)
    if (this.lessons) this.lessons.whenBack = (e, again) => { if (e.why === 'login') models.signedOut(); models.later(e, again) }
    this.outlines = new Outlines({
      store, models, lessons: () => this.lessons ?? null, costs: () => this.costs(), who: (topic) => this.whoFor(topic), said: (chat) => this.saidIn(chat),
      had: () => store.all().filter((p) => teaches(this.files.lesson(p.id))).map((p) => ({ id: p.id, name: p.title, folder: this.notes.side.folderOf(p.id)?.name ?? null })),
      shelve: (pages, topics, folder, field) => { const p = this.shelveAll(pages, topics, folder, field); this.later(() => p); return p },
    })
    if (this.lessons) this.lessons.setOf = (page) => this.outlines.setOf(page)
    this.recall.forget = async () => { await this.lessons?.withoutPast() }
    // One that went to the trash with their words still in it.
    store.onBack = (page) => { this.later(() => this.withoutQuestions(page)); this.notes.fresh.back(page); if (store.locked(page) && !this.lessons?.working(page)) this.later(async () => { await moveWords(store, this.files, this.notes, page) }) }
    const turn = (t: Asked): Turn => ({ ...t, start: performance.now(), seen: null })
    const hands: Hands = {
      recall: this.recall, pdfs: this.pdfs, books: this.books,
      folder: this.folder, theirs: this.theirs, store, files: this.files, notes: this.notes, plans: this.plans, you: this.you, study: this.study, goals: this.goals, boards: this.boards, practice: this.practice, outlines: this.outlines, costs: () => this.costs(), going: () => this.lessons?.going() ?? [], writing: async (page, what) => (await (what === 'stop' ? this.lessons?.halt(page) : this.lessons?.goOn(page))) ?? false,
      teach: (t, topic, { further, asking }) => {
        const taught = further ? this.taught(t.page) : null
        if (taught) return () => this.course(turn(t), '', taught)
        // In the middle of it nobody is sent away to a lesson.
        const at = further ? Promise.resolve(null) : this.lessonOn(turn(t), topic); at.catch(() => {})
        const begun = asking ? undefined : this.ahead(turn(t), at.then((page) => (page ? null : this.explaining(turn(t), topic))))
        if (further) return () => (asking ? this.course(turn(t), topic, null) : this.explain(turn(t), topic, false, begun))
        return () => this.teach(turn(t), topic, this.session(t.page), false, at, asking, begun)
      },
      // On a sheet of its own, and not between the lines of a chat.
      test: async (t, topic) => this.tellThem(turn(t), [await this.practice.called(t, topic ?? '')]),
      rusty: (t, goal) => this.rusty(turn(t), goal),
      fix: (t, what) => this.fix(turn(t), what, this.session(t.page)),
      sources: (page) => { const p = this.lessons?.proofs(page); return p ? p.sources : [] },
      extend: async (page, what) => (!this.lessons || !this.maker!.ready(this.maker!.settings().route) ? 'none' : this.lessons.patch(page, what)),
      draw: (t, what, name) => this.drawNew(turn(t), what, name),
      onto: (t, page, what) => this.drawOnto(turn(t), page, what),
    }
    this.onBoard = new BoardAsks(store, this.files, models, this.boards, hooks, now, this.notes, new Looks(hands, models))
    this.talker = new Chat(hands, models, (x, draws) => unpraised(drawable(x, draws || this.notes.pictures() !== 'off', TALLEST_CHAT)))
    this.notes.onBoard = (board, page, entry) => this.boards.merge(board, page, entry)
  }
  readonly pdfs = new Pdfs()
  /** The models they picked. */
  readonly picks: Picks
  /** Set once Meno is on its way out. */
  private closing = false
  /** The calls to the models are recorded from now on. With the flag off only what was kept before is looked after. */
  trace(traces: Traces | null): void {
    if (!traces) return
    const { store, files, models, notes } = this
    this.traces = traces
    if (traces.on) { models.traces = traces; if (this.lessons) this.lessons.traces = traces }
    store.traced = traces.on
    store.onGone = (what) => traces.forget(what)
    traces.tabs = store.tabs
    traces.knows = {
      theirs: (text) => notes.lines().flatMap((l) => (l.read?.from?.startsWith('file:') && l.words.length > 5 && text.includes(l.words) ? [l.words] : [])),
      there: ({ entry, page }) => !page || (store.has(page) && !(entry && files.turns(page).some((u) => u.entry === entry && u.removed))),
      mixed: (page) => store.pdfOf(page) !== null || !!store.db.get("select 1 from tool_call c join entry e on e.id = c.entry where e.page = ? and c.got in ('(from their folder)', '(from earlier chats)') limit 1", page),
      again: (call, key, what) => this.talker.again(call, key, what),
      names: ({ entry, page, job }) => {
        const at = page && store.has(page) ? notes.title(page) || (store.isChat(page) ? 'New chat' : 'Untitled') : '', j = job ? this.lessons?.jobAt(job) : null
        return { name: j ? j.topic : (entry && files.entries.get(entry)?.text?.replace(/\s+/g, ' ').trim().slice(0, 160)) || at || '', where: at, chat: !!page && store.isChat(page), ...(j && { progress: { done: j.done, of: j.of } }) }
      },
    }
  }
  traces: Traces | null = null
  async close(): Promise<void> {
    this.closing = true
    for (const c of this.running.values()) c.abort()
    // What was being answered in a chat says so there before the notebook is closed.
    if (this.running.size) await Promise.race([Promise.all(this.queues.values()), new Promise((r) => { setTimeout(r, 1500).unref() })])
    this.meet.close()
    await this.jots.close()
    await this.books.close()
    await this.recall.close()
    await this.practice.close()
    this.models.close()
    await this.theirs.close()
    await this.notes.close()
    await this.lessons?.close()
    this.traces?.close()
  }
  /** When everything that was started is done. For tests. */
  async idle(): Promise<void> { while (this.behind.size) await Promise.all(this.behind); await this.theirs.idle(); await this.notes.idle(); await this.practice.idle(); await this.jots.idle(); await this.books.idle(); await this.recall.idle(); await this.outlines.idle() }
  warm(page: string): void {
    if (this.meet.active(page)) { this.models.warm({ meet: MEET }); return }
    if (this.isAbout(page)) { this.models.warm({ you: ABOUT_THEM }); return }
    // What is asked on a lesson is answered in the chat beside it.
    if (this.store.isChat(page) || this.store.locked(page)) { this.models.warm({ router: P.ROUTER, talk: this.talker.system, explain: P.EXPLAIN }); return }
    const board = this.store.boardOf(page)
    const persona = board ? this.personas.on(board) : null
    if (board) this.onBoard.warm(persona?.text ?? null)
    if (persona) { this.models.warm({ router: P.ROUTER }); return }
    this.models.warm({ router: P.ROUTER, teacher: P.TEACHER, ...(this.session(page) && { grader: P.GRADER, guard: P.GUARD, draft: P.TEACHER, watch: P.WATCH }) })
  }

  // ---------------------------------------------------------------- what the screen asks for

  /** Takes back the last thing Meno did on this page or for something said on it. What they did by hand, or what was done elsewhere, stays. */
  undoHere(page: string, way: 'undo' | 'redo' = 'undo'): Promise<UndoReply> {
    const mine = new Set(this.files.turns(page).flatMap((u) => u.entry ?? [])), of = (entry: string | null, at: string | null) => entry !== null && (mine.has(entry) || at === page)
    return way === 'undo' ? this.store.undoLast(of) : this.store.redo((a) => of(a.entry, a.page))
  }
  /** A copy of one file in their folder becomes a page. */
  async bringFile(at: string): Promise<{ page: string; action: string }> {
    const f = await this.folder.read(at).catch((e: unknown) => { throw e instanceof MenoError && e.code === 'NOT_FOUND' ? new MenoError('NOT_FOUND', `“${bareName(at)}” cannot be read in your folder any more.`) : e }), { pages: [p], action } = await copyIn(this.store, [f])
    return { page: p!.id, action }
  }

  /** Something was typed in the box. One at a time for each page. */
  box(page: string, text: string, emit: (e: BoxEvent) => void, scene: Scene | null = null, via: Via = 'typed', section: string | null = null, { marked = '', unseen = false, beside, over }: { marked?: string | undefined; /** Nothing Meno said is in sight, so this answers nothing it has asked. */ unseen?: boolean | undefined; /** The page beside the chat. */ beside?: string | undefined; /** The whiteboard from this chat that fills the screen. */ over?: string | undefined } = {}): Promise<void> {
    const chat = this.store.isChat(page), persona = scene && this.personas.on(scene.board), near = chat && beside && (beside.startsWith('sheet:') ? this.practice.has(beside.slice(6)) : Outlines.idOf(beside) ? this.outlines.has(Outlines.idOf(beside)!) : this.store.has(beside) && !this.store.isChat(beside)) ? beside : undefined, full = chat && over && scene && this.store.boardOf(over) === scene.board ? over : undefined
    /** Beside its chat, a board with a persona is talked with as on the board itself. */
    const besides = chat && !full && near && persona && this.store.boardOf(near) === scene.board ? near : undefined
    const meet = this.meet.active(page), paste = meet ? this.meet.pastes(page, text) : looksLikeProfile(text)
    return this.turn(page, text, via, emit, async (t, s) => {
      // They left it a moment ago, in another window say, and go on with it here. So it goes on.
      if (this.meet.left(page)) await this.meet.back(page)
      if (this.meet.active(page)) return this.meet.take(t, paste)
      if (marked.trim()) t.picked = marked.trim()
      if (near) t.beside = near
      if (full) t.over = full
      if (chat && section !== null) t.section = section
      if (await this.notes.answers(t, unseen)) { await this.files.took(t.entry, { takenAs: 'command', by: 'rule', rule: 'answers a question' }); return }
      if (paste) { await this.files.took(t.entry, { takenAs: 'profile_import', by: 'rule', rule: 'said or guess' }); return this.notes.profile(t) }
      // Written while Meno was still busy: the question it was about is no longer the open one, so it must not be graded as an answer to the new one.
      const late = !!s && (unseen || s.now !== t.seen)
      const live = !!s && !late && this.isRecent(s)
      // The one thing that goes by how it is typed. Everything else is read by a model for what they mean by it.
      const jot = jotted(text)
      if (jot && this.allowed(t, 'notes')) { await this.files.took(t.entry, { takenAs: 'command', by: 'rule', rule: 'note' }); return this.notes.jot(t, jot) }
      // Beside its chat, a whiteboard is one more thing the one who answers there can see and draw on.
      if (scene && chat && !full && !besides) { if (near) t.scene = scene }
      else if (scene) {
        t.scene = scene
        if (persona) { t.persona = this.withPersona(t, persona, scene.board); await this.files.took(t.entry, { persona: true }) }
        if (besides) {
          const at = { ...t, over: besides }
          if (await this.onBoard.take(this.atBoard(at), scene, null)) return this.overSaid(t, besides)
          if (!(await this.forApp(t))) { await this.files.took(t.entry, { takenAs: 'question', by: 'model', rule: 'persona' }); await this.onBoard.speak(this.atBoard(at), scene); return this.overSaid(t, besides) }
          // The one who answers in the chat has the tools for that.
          delete t.persona
          await this.files.took(t.entry, { persona: false })
          return this.inChat(t, s, late)
        }
        if (await this.onBoard.take(this.atBoard(t), scene, live && !persona ? this.files.exercise(page, s.now)?.prompt ?? null : null)) return full ? this.overSaid(t, full) : undefined
        t.drawing = this.onBoard.read(scene)
      }
      // What is typed there is about them, and somebody answers it.
      if (this.isAbout(page)) { await this.files.took(t.entry, { takenAs: 'question', by: 'rule', rule: 'about them', own: true }); return this.talker.answer(t) }
      // Whoever marks the answer says so when it is none, and then it is read as anything else is.
      if (live && !t.persona) { await this.files.took(t.entry, { takenAs: 'answer', by: 'rule', rule: 'open question' }); return this.answer(t, s) }
      if (chat && !full) return this.inChat(t, s, late)
      await this.byModel(t, s, late)
      if (full) await this.overSaid(t, full)
    }, () => { if (this.store.isChat(page)) return this.store.side(page).threads[0]?.id ?? null; const asked = unseen ? null : this.notes.waiting(page); if (asked) return asked; const s = unseen ? null : this.session(page); return s && this.isRecent(s) ? s.thread : this.talking(page) }, { on: scene && { board: scene.board, selection: scene.meant ? scene.pointed : [] }, apart: paste ? PASTED : null, section: chat ? null : section, unseen })
  }
  /** Where this was typed, which decides what may be done with it. A drawing that is open on a lesson does not make it less of a lesson. */
  private place(t: Pick<Turn, 'page' | 'scene' | 'over'>): Place {
    if (t.over) return 'board'
    const { store } = this, l = this.files.lesson(t.page)
    return store.isChat(t.page) ? 'chat' : this.isAbout(t.page) ? 'about' : store.withRole('week') === t.page ? 'map' : store.locked(t.page) || teaches(l) || l.made ? 'lesson' : t.scene || store.boardOf(t.page) ? 'board' : 'page'
  }
  /** Chat itself picks from its own list of tools. What code does there without one is open to it. */
  private allowed(t: Turn, what: Can): boolean { const at = this.place(t); return at === 'chat' || may(at, what) }
  private async elsewhere(t: Turn, what: Can): Promise<void> {
    await this.files.took(t.entry, { takenAs: 'command', by: 'model', rule: `not here: ${what}` })
    return this.tellThem(t, [ELSEWHERE[what] ?? ELSEWHERE.organise!])
  }
  private atBoard(t: Turn): BoardTurn { return { ...t, before: [this.lessonBeside(t), this.before(t)].filter(Boolean).join('\n\n') || null, files: this.allowed(t, 'files') } }
  /** Who answers on this board, with all that was said with it there. */
  private withPersona(t: Turn, p: On, board: string): NonNullable<Turn['persona']> {
    const all = this.files.turns(t.page).filter((u) => { const e = u.entry ? this.files.entries.get(u.entry) : undefined; return !u.removed && u.at >= p.since && !!e?.persona && e.ctx.board === board })
    const says = (u: (typeof all)[number]): Line[] => {
      const whole = u.by === 'me' && u.textRef && u.pasted === undefined ? this.files.wordsOf(u.entry!) : null, words = textOf(this.notes.told(whole === null ? u : { ...u, text: whole })).trim()
      return words ? [{ me: u.by === 'me', at: Date.parse(u.at), words }] : []
    }
    // A reply stands right after what it answers, also when more was typed in the meantime.
    const mine = all.filter((u) => u.by === 'me' && u.entry !== t.entry), lines = mine.flatMap((u) => [u, ...all.filter((x) => x.by === 'meno' && x.move !== 'line' && x.entry === u.entry)]).flatMap(says)
    // A long break is no part of the time.
    let on = 0
    const timed = lines.map((l, i) => { const gap = i ? l.at - lines[i - 1]!.at : 0; if (gap > 0 && gap < WHITEBOARD.over) on += gap; return { ...l, at: on } }), since = lines.length ? this.now() - lines.at(-1)!.at : 0
    return { text: p.text, before: sessionText(timed, WHITEBOARD.session), minutes: Math.floor((on + (since < WHITEBOARD.over ? since : 0)) / 60_000) }
  }
  /** Said on a board with a persona: whether it is the app that has to do it. When that cannot be told, the persona answers. */
  private async forApp(t: Turn): Promise<boolean> {
    try { return this.appDoes(await this.read(t.text, t.page, null, this.before(t), t.signal)) } catch (e) { if (e instanceof ModelError && (e.why === 'timeout' || e.why === 'failed')) return false; throw e }
  }
  /** “Let’s start” or “a hint, please” is said to the persona. */
  private appDoes(r: Route): boolean { return (r.confidence ?? 1) >= ABOUT && (r.intent === 'lesson' || (r.intent === 'command' && (!r.do || !(r.do in DOES) || APP.has(r.do)))) }
  /** In a chat beside a lesson: the page of it that they are on, which “this” and “the solution” are about. */
  private lessonBeside(t: Turn): string {
    const id = this.store.isChat(t.page) ? this.store.lessonOf(t.page) : null
    return id ? Board('the lesson they are reading', { text: partOf(withDrawings(this.store.asText(id), this.boards), t.section).text.slice(0, WHITEBOARD.lesson) }) : ''
  }
  private isAbout(page: string): boolean { return this.store.withRole('about') === page }
  /** Begin to get to know them, or do it again. */
  startMeet(bring: boolean): Promise<string> { return this.meet.begin(bring) }
  /** They left it without saving. What was being read or answered there stops. */
  leaveMeet(page: string): Promise<boolean> {
    if (this.meet.active(page)) for (const [entry, c] of this.running) if (this.files.entries.get(entry)?.ctx?.page === page) c.abort()
    return this.meet.leave(page)
  }
  /** A button in that conversation. */
  pressMeet(page: string, what: 'enough' | 'more' | 'save' | 'bring', emit: (e: BoxEvent) => void): Promise<void> {
    if (!this.meet.active(page)) throw new MenoError('CONFLICT', 'That is finished already.')
    return this.turn(page, what, 'button', emit, (t) => this.meet.press(t, what), () => this.store.side(page).threads[0]?.id ?? null)
  }
  /** Start under a plan. It runs from now on. What is learned first, and when, is up to them. */
  startPlan(page: string, emit: (e: BoxEvent) => void): Promise<void> {
    const none = (): never => { throw new MenoError('CONFLICT', 'There is no plan to start.') }
    if (!this.store.isChat(page)) throw new MenoError('BAD_REQUEST', 'A plan is started in a chat.')
    return this.turn(page, 'Start the plan', 'button', emit, async (t) => {
      const study = this.study.of(this.planIn(page) ?? none()), { text, action } = await study.start(t.entry)
      // The new one is what the Map shows now.
      await this.goals.show(study.goal)
      await this.files.say(page, t.thread, { text: [], entry: t.entry, move: 'line', exercise: null, bits: [{ kind: 'acted', text, action, open: 'map' }] }, null)
      this.changed(page)
    }, () => this.store.side(page).threads[0]?.id ?? null)
  }
  /** The goal whose plan the newest card in this chat shows. */
  private planIn(page: string): string | null { const b = this.files.turns(page).flatMap((u) => (u.removed ? [] : u.bits ?? [])).findLast((x) => x.kind === 'plan') as { goal?: string } | undefined; return b?.goal && this.store.planned().includes(b.goal) ? b.goal : null }
  /** What was picked in the list at the top of the Map. `rusty`: there is something in it to be asked again. */
  async pressGoal(b: { do: 'show'; id: string | null } | { do: 'rename'; id: string; name: string } | { do: 'away' | 'back' | 'delete'; id: string }): Promise<(Done & { rusty?: boolean }) | null> {
    if (b.do === 'show') { await this.goals.show(b.id); return null }
    if (b.do === 'rename') return this.goals.rename(b.id, b.name, null)
    if (b.do === 'away') return this.goals.putAway(b.id, null)
    if (b.do === 'delete') return this.goals.remove(b.id, null)
    const done = await this.goals.bringBack(b.id, null)
    await this.goals.show(b.id)
    return { ...done, rusty: !!this.plans.rusty(b.id, '') }
  }
  /** A goal was brought back, so what has gone rusty of it is asked first. */
  checkGoal(page: string, goal: string, emit: (e: BoxEvent) => void): Promise<void> {
    if (!this.store.isChat(page)) throw new MenoError('BAD_REQUEST', 'That is asked in a chat.')
    const g = this.goals.live().find((x) => x.id === goal)
    if (!g) throw new MenoError('NOT_FOUND', 'That goal is not here any more.')
    return this.turn(page, `Check what has gone rusty in ${g.name}`, 'button', emit, async (t) => {
      await this.store.nameChat(page, `Back to ${g.name}`.slice(0, 60))
      this.store.tabs.all({ type: 'chats' })
      await this.rusty(t, goal)
    }, () => null)
  }
  private async rusty(t: Turn, goal: string): Promise<void> {
    const it = this.plans.rusty(goal, t.page)
    if (it) return this.put(t, it.ask, [it.why])
    const sheet = this.plans.sheetFor(null, goal)
    return this.tellThem(t, [sheet ? await this.practice.called(t, sheet) : 'Nothing in it has gone rusty.'])
  }
  /** The chat in which a subject of the plan is learned. It is the same one each time. */
  async learnIn(name: string): Promise<{ id: string; had: boolean }> {
    const row = [this.goals.shown(), ...this.goals.live()].flatMap((g) => (g ? this.study.of(g.id).find(name) ?? [] : []))[0] ?? this.study.find(name)
    if (!row) throw new MenoError('NOT_FOUND', 'That is not in the plan any more.')
    const key = `learn:${row.id}`, was = this.store.setting<string>(key)
    if (was && this.store.isChat(was) && this.files.turns(was).length) return { id: was, had: true }
    const id = await this.chatNow(true)
    await this.store.change(() => this.store.keepSetting(key, id))
    return { id, had: false }
  }
  /** Meno begins with it there. */
  learn(page: string, name: string, emit: (e: BoxEvent) => void): Promise<void> {
    if (!this.store.isChat(page)) throw new MenoError('BAD_REQUEST', 'That is learned in a chat.')
    return this.turn(page, `Go on with ${name}`, 'button', emit, async (t) => {
      // It is called what it is about, so that it is found again.
      if (!this.notes.plainTitle(page)) { await this.store.nameChat(page, name); this.store.tabs.all({ type: 'chats' }) }
      await this.talker.answer(t, null, GO_ON(name))
    }, () => null)
  }
  /** A button on the plan, or on what another goal would change. It is done where it stands. */
  async pressPlan(page: string | null, what: { do: 'aside' } | { do: 'remove'; row: string; idea?: string | undefined } | { do: 'apply'; turn: string } | { do: 'not'; turn: string }): Promise<{ text: string; action: string } | null> {
    if (what.do === 'apply' || what.do === 'not') {
      if (!page) throw new MenoError('BAD_REQUEST', 'Say where.')
      const { turn } = this.find(page, what.turn), would = (turn.bits as { kind: string; would?: Would }[] | undefined)?.find((b) => b.kind === 'would')?.would
      if (!would) throw new MenoError('CONFLICT', 'That is not on offer any more.')
      const of = would.of ?? this.goals.need(this.study.goal)
      if (what.do === 'apply' && !this.study.of(of).shown()) throw new MenoError('CONFLICT', 'That goal is not here any more.')
      const done = what.do === 'apply' ? await this.study.of(of).apply(would, turn.entry ?? null) : null
      await this.files.changeTurn(page, (u) => u.id === turn.id, (u) => ({ ...u, bits: (u.bits ?? []).flatMap((b) => (b.kind !== 'would' ? [b] : done ? [{ kind: 'acted', ...done }, { kind: 'plan', goal: of }] : [])) }))
      this.changed(page)
      return done
    }
    const goal = what.do === 'remove' ? this.goals.withRow(what.row) : (page && this.planIn(page)) || this.goals.need(this.study.goal)
    if (goal === undefined) throw new MenoError('NOT_FOUND', 'That is not in the plan any more.')
    const study = this.study.of(goal), done = what.do === 'aside' ? await study.aside(null) : await study.edit(what.idea ? { do: 'unlearn', subject: what.row, idea: what.idea } : { do: 'remove', subject: what.row }, null)
    if (page && !this.isAbout(page)) {
      await this.files.changeTurn(page, (u) => !!u.bits?.some((b) => b.kind === 'plan' && this.goalOf(b) === goal), (u) => { const bits = (u.bits ?? []).filter((b) => b.kind !== 'plan'); return { ...u, bits: [...bits, { kind: 'acted', ...done }, { kind: 'plan', goal }] } })
      this.changed(page)
    }
    return done
  }
  /** The chat that is going on, or a new one when it has been a while. */
  async chatNow(fresh = false, lesson: string | null = null): Promise<string> {
    if (lesson && !this.store.locked(lesson)) throw new MenoError('NOT_FOUND', 'That lesson is not here any more.')
    // One that was begun beside a lesson is not the one that goes on elsewhere, also when that lesson is gone.
    const last = this.store.chats().find((c) => this.store.besideOf(c.id) === lesson && !this.store.pdfOf(c.id))
    if (!fresh && last && this.now() - Date.parse(last.at) < (lesson ? READING_MS : FRESH_MS) && !this.meet.active(last.id)) return last.id
    await this.meet.settle()
    const id = await this.store.newChat(lesson)
    // One that was begun to get to know them, and in which nothing was said.
    if (this.meet.active(id)) await this.leaveMeet(id)
    this.jots.left(id)
    return id
  }
  /** Something was highlighted in a PDF in Preview. Within the hour the same PDF goes on in the same chat. */
  async highlighted(what: { quote: string; name: string; path: string; page: number | null; near: Near; /** Answered before, and they want to hear it anew. */ again?: boolean | undefined }, emit: (e: BoxEvent) => void): Promise<void> {
    const { near, again, ...bit } = what, last = this.store.chats().find((c) => this.store.pdfOf(c.id) === bit.path)
    // What they asked next can take a while, with the web and all. This does not wait for it, so it gets a chat of its own.
    const busy = last && this.goingOn(last.id).some((g) => !this.files.turns(last.id).some((u) => u.entry === g.entry && pdfOf(u)))
    const chat = last && !busy && this.now() - Date.parse(last.at) < READING_MS ? last.id : await this.store.newPdfChat(bit.path)
    this.jots.left(chat)
    emit({ type: 'chat', page: chat })
    this.pdfs.put(chat, near)
    return this.turn(chat, '', 'typed', emit, async (t) => {
      await this.files.took(t.entry, { takenAs: 'question', by: 'rule', rule: 'highlighted in a PDF' })
      await this.talker.highlighted(t, again)
      this.later(() => this.talker.name(chat))
    }, () => this.store.side(chat).threads[0]?.id ?? null, { bits: [{ kind: 'pdf', ...bit }] })
  }
  /** The pages came after the question had gone, because macOS was still asking whether the folder may be read. */
  async pagesOf(chat: string, entry: string, page: number | null, near: Near): Promise<void> {
    const last = this.files.turns(chat).findLast((u) => pdfOf(u)), mine = last?.entry === entry
    if (!this.store.pdfOf(chat)) throw new MenoError('NOT_FOUND', 'That chat is not here any more.')
    if (mine) this.pdfs.put(chat, near)
    if (page) { await this.store.changeSide(chat, (s) => ({ ...s, threads: s.threads.map((t) => ({ ...t, turns: t.turns.map((u) => (u.entry === entry && pdfOf(u) ? { ...u, bits: u.bits!.map((b) => (b.kind === 'pdf' ? { ...b, page } : b)) } : u)) })) })); this.changed(chat) }
  }
  /** Shows the PDF in Preview again. */
  async openPdf(chat: string, turn: string): Promise<void> {
    const bit = pdfOf(this.find(chat, turn).turn)
    if (!bit) throw new MenoError('BAD_REQUEST', 'There is no PDF with that.')
    await this.show(['-a', 'Preview', bit.path]).catch(() => { throw new MenoError('NOT_FOUND', `“${bit.name}” is not where it was any more. It was moved, renamed or deleted.`) })
  }
  /** Every chat, with the PDF it is about while there are notes on those. */
  chats(): ChatRow[] { const names = this.books.names(); return this.store.chats().map((c) => { const pdf = names.get(c.id); return pdf ? { ...c, pdf } : c }) }
  /** Shows the place a note is about in Preview, by having Preview look for words that stand only there. */
  async openNote(id: string): Promise<void> {
    const { path, name, words } = await this.books.spot(id)
    await this.show(['pdf', path, words]).catch(() => { throw new MenoError('NOT_FOUND', `“${name}” is not where it was any more. It was moved, renamed or deleted.`) })
  }
  /** Soon something will be highlighted, so whoever answers that is made ready. */
  warmPdf(): void { this.models.warm({ reader: READER, talk: this.talker.system, router: P.ROUTER }) }
  /** Something said in a chat. It is answered, or done. Nothing said here becomes a note unless they ask for one. */
  private async inChat(t: Turn, s: State | null, late: boolean): Promise<void> {
    const live = !!s && !late && this.isRecent(s)
    const reply = async (kept: 'about_me' | null = null) => {
      // One left open since long ago gives way, so that an answer given here cannot be handed back to it as their own.
      if (s && !late && !live) await this.files.record({ type: 'closed', session: s.id })
      await this.talker.answer(t, kept)
      this.later(() => this.talker.name(t.page))
    }
    const talk = async (as: string, by: 'rule' | 'model' | 'default', more: Record<string, unknown> = {}) => {
      await this.files.took(t.entry, { takenAs: as, by, ...more })
      await reply()
    }
    const before = this.before(t)
    // Beside a PDF nobody waits until it is known what kind of line it is. What it tells about them is looked for meanwhile.
    if (this.store.pdfOf(t.page) && !s) {
      this.later(async () => { const r = await this.read(t.text, t.page, null, before); if ((r.confidence ?? 1) >= SURELY.wants && (r.intent === 'about_me' || r.me)) await this.notes.memory.keep(t.entry) })
      return talk('question', 'rule', { rule: 'beside a PDF' })
    }
    let r: Route
    try { r = await this.read(t.text, t.page, s && !late ? this.files.exercise(t.page, s.now)?.prompt ?? null : null, before, t.signal) } catch (e) {
      if (!(e instanceof ModelError) || e.why === 'cancelled') throw e
      // Silence would look broken, so whatever could not be read is answered.
      if (e.why === 'timeout' || e.why === 'failed') { await this.notes.memory.keep(t.entry); return talk('question', 'default') }
      // Read again later for what it tells about them, and for nothing else.
      await this.notes.keep(t.entry, 'read')
      throw e
    }
    const sure = (r.confidence ?? 1) >= SURELY.wants, more = { confidence: r.confidence ?? null }
    if (r.intent === 'answer' && s && !late) { await this.files.took(t.entry, { takenAs: 'answer', by: 'model', ...more }); return this.answer(t, { ...s, thread: t.thread }) }
    if (r.intent === 'profile_import') { await this.files.took(t.entry, { takenAs: r.intent, by: 'model', ...more }); return this.notes.profile(t) }
    // To be taught, to have a lesson, a plan or anything else done is for the one who answers, who knows what was said and has the tools.
    // What it tells about them is kept first, so that it is safe whatever becomes of the reply.
    if (sure && (r.intent === 'about_me' || r.me)) {
      await this.files.took(t.entry, { takenAs: r.intent, by: 'model', ...more, waits: 'about_me' })
      return reply('about_me')
    }
    return talk(r.intent === 'answer' || r.intent === 'teach' || r.intent === 'lesson' ? 'question' : r.intent, 'model', more)
  }
  private later(work: () => Promise<void>): void {
    const p: Promise<void> = work().catch((e: unknown) => { if (!(e instanceof ModelError)) console.error('later:', (e as Error).message) }).finally(() => { this.behind.delete(p) })
    this.behind.add(p)
  }
  private costs(): 'nothing' | 'money' | null {
    if (!this.lessons) return null
    const { route } = this.maker!.settings()
    return !this.maker!.ready(route) ? null : route === 'api' ? 'money' : 'nothing'
  }
  /** Has a lesson written and stays where it was asked for. Says what became of it. */
  /** Who a lesson is for. */
  private async whoFor(topic: string): Promise<{ who: string; past: string }> { return { who: [this.you.words(), this.notes.card()].filter(Boolean).join('\n\n').slice(0, 6000), past: await this.recall.block(topic) } }
  /** Lessons that were begun together go to one place. The next ones go beside the first, also when that folder was only just made. */
  private async shelveAll(pages: string[], topics: string, folder: string | null, field: string): Promise<void> {
    let to: Shelf | null = await this.notes.shelfFor(topics, folder, field)
    for (const p of pages) { const at = await this.notes.shelve(p, to, null); if (at && at.name === (to?.name ?? at.name)) to = at }
  }
  /** What was said in the chat until then. */
  private saidIn(page: string): string {
    return this.files.turns(page).filter((u) => !u.removed).slice(-12).flatMap((u) => { const w = this.notes.told(u).join('\n\n').trim(); return w ? [`${u.by === 'me' ? 'They' : 'Meno'}: ${w.slice(0, 1500)}`] : [] }).join('\n').slice(-8000)
  }
  /** A drawing that has no page to stand on gets a whiteboard of its own, beside the lesson when it is about one. */
  private async drawNew(t: Turn, what: string | null, name: string | null = null): Promise<void> {
    const lesson = this.store.locked(t.page) ? t.page : null, page = newId('p'), board = newId('b')
    // A name is a few words. Without one, it is how what they said begins, up to the end of a word.
    const short = (x: string) => (x.length > 40 ? x.slice(0, 41).replace(/\s+\S*$/, '').replace(/[\s,;:.]+$/, '').slice(0, 40) : x)
    const of = short((name ?? what ?? '').replace(/^.*?\b(?:draw|sketch)(?: me)?(?: (?:a|an|the))?\s+/i, '').replace(/\s+/g, ' ').replace(/[?.!]+$/, '').trim())
    const base = lesson ? `${this.notes.title(lesson)} drawing` : of ? `${of.charAt(0).toUpperCase()}${of.slice(1)}` : 'Whiteboard'
    const taken = new Set(this.store.all().map((p) => p.title.toLowerCase()))
    let title = base
    for (let n = 2; taken.has(title.toLowerCase()); n++) title = `${base} ${n}`
    await this.store.act(`Made the whiteboard ${title}`, page, () => this.notes.side.making(page, title, '', { folder: (lesson && this.notes.side.folderOf(lesson)?.id) || null, after: lesson, board }), t.entry)
    if (!this.store.isChat(t.page)) { t.emit({ type: 'drawing', page, board }); if (what) await this.onBoard.draw(this.atBoard(t), board); return }
    // A chat is left for the whiteboard, so what was made stands in it from the start, and leads there. What is said about it joins it.
    const turn = await this.files.say(t.page, t.thread, { text: what ? [] : ['Here is your whiteboard, ready to draw on.'], entry: t.entry, move: 'line', exercise: null }, null)
    const add = (parts: string[], looked: Looked = {}) => this.files.changeTurn(t.page, (u) => u.id === turn, (u) => ({ ...u, text: [...(Array.isArray(u.text) ? u.text : [u.text]), ...parts], ...looked }))
    this.changed(t.page)
    const drawn = what ? this.boards.begins(board) : null
    t.emit({ type: 'drawing', page, board })
    if (!what || !drawn) return
    const drawing: Step = { text: 'Drawing on your whiteboard', state: 'on', at: 0 }
    t.emit({ type: 'steps', steps: [drawing] })
    let said = false, seen: Step[] = []
    const read = (): Looked => (seen.length ? { steps: seen } : {})
    try {
      await this.onBoard.draw({ ...this.atBoard(t), ...(this.store.lessonOf(t.page) && { text: what }), emit: (e) => { if (e.type === 'draw') drawn(e.op); if (e.type === 'steps') seen = e.steps; t.emit(e.type === 'steps' ? { ...e, steps: e.steps.some((s) => s.state === 'on') ? e.steps : [...e.steps, drawing] } : e) }, told: async (parts, looked) => { said = true; await add(parts, looked) } }, board)
      if (!said) await add(['The drawing is on your whiteboard.'], read())
    } catch (e) {
      if (e instanceof ModelError && !said) await add([this.closing ? 'Meno was closed before the drawing was finished. Ask for it again.' : t.signal.aborted ? 'The drawing was stopped.' : 'The drawing could not be finished.'], read())
      throw e
    } finally { t.emit({ type: 'steps', steps: seen }); await this.boards.came(board) }
  }
  /** On the whiteboard itself a drawing is the answer. In its chat something stands under what they asked all the same. */
  private async overSaid(t: Turn, page: string): Promise<void> {
    if (this.files.turns(t.page).some((u) => u.by === 'meno' && u.entry === t.entry)) return
    await this.files.say(t.page, t.thread, { text: [`Done, on ${this.notes.title(page)}.`], entry: t.entry, move: 'line', exercise: null }, null)
    this.changed(t.page)
  }
  /** Something is done on a whiteboard for a chat. What is open beside the chat is seen as it stands, and another one as it was saved. */
  private readonly drawings = new Map<string, InTurn>()
  /** Two chats may want something on the same whiteboard. The second one then sees what the first one drew. */
  private async drawOnto(t: Turn, page: string, what: string): Promise<void> {
    const board = this.store.boardOf(page)
    if (!board) return
    const line = this.drawings.get(board) ?? new InTurn()
    this.drawings.set(board, line)
    return line.run(() => this.drawNow(t, page, board, what), t.signal, () => { throw new ModelError('cancelled') })
  }
  private async drawNow(t: Turn, page: string, board: string, what: string): Promise<void> {
    const open = t.scene?.board === board ? t.scene : null, held = open ? null : this.boards.read(board)?.board
    const scene = open ?? roughScene(held ?? { ...emptyBoard(), id: board })
    // One that nobody looks at any more still gets what was drawn for it.
    const more = scene.items.length > 0, drawn = open ? null : this.boards.begins(board, more ? t.entry : undefined)
    if (!open) t.emit({ type: 'drawing', page, board, ...(more && { more }) })
    const said = () => this.files.turns(t.page).some((u) => u.by === 'meno' && u.entry === t.entry && u.text.length > 0)
    const was = said(), on: BoardTurn = { ...this.atBoard(t), text: what, emit: (e: BoxEvent) => { if (e.type === 'draw') drawn?.(e.op); t.emit(e) } }
    try { if (!(await this.onBoard.take(on, scene, null))) await this.onBoard.drawOn(on, scene) } finally { if (drawn) await this.boards.came(board) }
    if (was || !said()) await this.tellThem(t, [`Done, on ${this.notes.title(page)}.`])
  }
  /** Which pages were made in a chat, so that they lead back to it. */
  madeIn(nodes: TreeNode[]): TreeNode[] {
    const makers = this.store.makers(), ahead = this.outlines.ahead()
    const chat = (page: string): string | undefined => { const e = makers.get(page), on = e && this.files.entries.get(e)?.ctx.page; return on && this.store.has(on) && this.store.isChat(on) ? on : undefined }
    const all = (n: TreeNode[]): TreeNode[] => n.map((x) => { const c = x.lesson || x.about ? undefined : chat(x.id); return { ...x, ...(c && { chat: c }), ...(ahead.has(x.id) && { ahead: true as const }), children: all(x.children) } })
    return all(nodes)
  }
  /** Something to be drawn, or an empty board to draw on, from where no board is open. */
  private async drawing(t: Turn, asks: boolean): Promise<void> {
    if (t.scene && asks) return this.onBoard.drawOn(this.atBoard(t), t.scene)
    // Nothing is put on a lesson, a chat is no page, and a whiteboard has its drawing already.
    if (this.store.locked(t.page) || this.store.isChat(t.page) || this.store.boardOf(t.page)) return this.drawNew(t, asks ? t.text : null)
    const board = newId('b')
    await this.store.act('Added a drawing', t.page, [{ op: 'edit', page: t.page, edit: { kind: 'append_note', text: `![](board:${board})` } }], t.entry)
    t.emit({ type: 'drawing', page: t.page, board })
    if (asks) await this.onBoard.draw(this.atBoard(t), board)
  }
  /** The button under Meno's newest reply. */
  waitWhat(page: string, turn: string, emit: (e: BoxEvent) => void): Promise<void> {
    const { thread, turn: u } = this.find(page, turn)
    if (u.by !== 'meno' || u.removed) throw new MenoError('BAD_REQUEST', 'That reply is not here any more.')
    return this.turn(page, 'Wait, what?', 'button', emit, (t) => this.smaller(t, turn), () => thread)
  }
  cancel(entry: string): void { this.running.get(entry)?.abort() }
  /** The × on a reply. It never changes the record. If the reply asked the open question, the session is over. */
  async remove(page: string, turn: string): Promise<void> {
    const { thread, turn: u } = this.find(page, turn)
    if (u.by !== 'meno') throw new MenoError('BAD_REQUEST', 'Only a reply from Meno can be removed.')
    const s = this.session(page)
    // A hint names the question it is about. The reply that put the question on the page has no graded step, or one about another question.
    const asks = this.files.turns(page).filter((x) => x.by === 'meno' && !x.removed && x.asks && x.asks === s?.now && (!x.event || x.exercise !== x.asks))
    if (s && asks.length === 1 && asks[0]!.id === turn) await this.files.record({ type: 'closed', session: s.id })
    await this.store.changeSide(page, (x) => ({ ...x, threads: x.threads.map((t) => (t.id === thread ? { ...t, turns: t.turns.map((y) => (y.id === turn ? { ...y, removed: true } : y)) } : t)) }))
    this.changed(page)
  }
  private find(page: string, turn: string) {
    for (const t of this.store.side(page).threads) { const u = t.turns.find((x) => x.id === turn); if (u) return { thread: t.id, turn: u } }
    throw new MenoError('NOT_FOUND', 'That reply is not here any more.')
  }

  /** The newest reply that can be put another way. A hint only can while its question is open. */
  private waitable(page: string): string | null {
    const u = this.files.turns(page).findLast((x) => x.by === 'meno' && !x.removed && x.move !== 'line')
    if (!u) return null
    return EXPLAINS.has(u.move ?? '') || (u.asks && u.asks === this.session(page)?.now) ? u.id : null
  }
  /** In a chat: where a thought went, and whether what was done can be taken back. */
  private became(u: { by: 'me' | 'meno'; entry?: string }): { kept?: string | null; undo?: 'can' | 'done' } {
    const e = u.entry ? this.files.entries.get(u.entry) : undefined
    if (!e) return {}
    const answered = this.files.turns(e.ctx.page).some((x) => x.by === 'meno' && x.entry === e.id)
    if (u.by === 'me') return (e.waits && e.waits !== 'read' && !(e.waits === 'about_me' && answered)) || (e.filed && !(answered && e.told)) || (e.takenAs === 'about_me' && !answered) ? { kept: this.notes.keptOn(e) } : {}
    // What has an undo of its own needs no other.
    const own = new Set(this.files.turns(e.ctx.page).filter((x) => x.entry === e.id).flatMap((x) => (x.bits ?? []).flatMap((b) => (typeof b.action === 'string' ? [b.action] : []))))
    const did = this.store.didFor(e.id, own)
    // What was done long before is part of how things are by now. It can still be taken back by saying so.
    if (did === 'can' && this.past(e)) return {}
    return did ? { undo: did } : {}
  }
  /** So much was said in that chat since, or so long ago, that a stray press on Undo would only surprise them. */
  private past(e: { id: string; at: string; ctx: { page: string } }): boolean {
    const mine = this.files.turns(e.ctx.page).filter((x) => x.by === 'me' && !x.removed), at = mine.findIndex((x) => x.entry === e.id)
    return this.now() - Date.parse(e.at) > UNDO_MS || (at >= 0 && mine.length - at > UNDOABLE)
  }
  /** The pages that were made for a line, under the last reply to it, and where that led them. */
  private made(on: string, u: ReturnType<Files['turns']>[number], all: ReturnType<Files['turns']>): Bit[] {
    // What came later by itself, such as how a lesson went, only leads to its page.
    if (u.by === 'meno' && !u.entry) return (u.bits ?? []).flatMap((b): Bit[] => { const title = b.kind === 'page' ? this.placeName(String(b.page)) : null; return title === null ? [] : [{ kind: 'page', page: String(b.page), title }] })
    if (u.by !== 'meno' || !u.entry || all.findLast((x) => !x.removed && x.by === 'meno' && x.entry === u.entry)?.id !== u.id) return []
    const made = this.store.madeFor(u.entry).slice(0, 8), cards = made.length < 3
    return [
      ...[...new Set([...made, ...(u.bits ?? []).flatMap((b) => (b.kind === 'page' ? [String(b.page)] : []))])].flatMap((page): Bit[] => {
        const title = this.placeName(page)
        if (title === null) return []
        // One that was asked for again has its card where it came up last, and a line where it was before.
        if (/^(?:sheet|outline):/.test(page) && this.store.isChat(on) && all.findLast((x) => !x.removed && x.bits?.some((b) => b.kind === 'page' && b.page === page))?.id === u.id) return [{ kind: 'page', page, title, made: true, ...(page.startsWith('sheet:') ? { quiz: this.practice.brief(page.slice(6)) } : { outline: this.outlines.brief(Outlines.idOf(page)!) }) }]
        // A few that were made are cards. Many of them, or a place it only led to, are a line each.
        if (!cards || !made.includes(page) || this.store.locked(page)) return [{ kind: 'page', page, title }]
        const board = this.store.boardOf(page)
        return [{ kind: 'page', page, title, made: true, ...(board ? { board } : { begins: begins(this.store.read(page).text) }) }]
      }),
      ...this.store.binnedFor(u.entry).slice(0, 8).map((p): Bit => ({ kind: 'page', page: p.page, title: p.title || 'Untitled', gone: true })),
    ]
  }
  /** Whose plan a card shows. One from before there were several is about the first. */
  private goalOf(b: { kind: string; goal?: string }): string | null { return b.goal ?? (this.store.planned().includes(FIRST) ? FIRST : this.study.goal) }
  /** What stands with a reply, as it is now. */
  private bits(page: string, all: ReturnType<Files['turns']>): Map<string, Bit[]> {
    const last = (fits: (b: { kind: string }) => boolean) => all.findLast((u) => !u.removed && u.bits?.some(fits))?.id, set = last((b) => b.kind === 'set'), would = last((b) => b.kind === 'would'), about = this.isAbout(page)
    // The plan of a goal stands once, with the newest reply about it.
    const planOf = (u: (typeof all)[number], b: { kind: string }): Bit[] => { const goal = this.goalOf(b), now = about || goal === null || last((x) => x.kind === 'plan' && this.goalOf(x) === goal) !== u.id ? null : this.study.of(goal).shown(); return now ? [{ kind: 'plan', plan: now }] : [] }
    const wouldOf = (b: { would: Would }): Bit[] => { const of = b.would.of ?? this.study.goal; return of !== null && this.study.of(of).shown() ? [wouldBit(b.would)] : [] }
    // What can be pressed is there until something is said.
    const at = all.findLastIndex((u) => !u.removed && u.by === 'me'), open = all.findLast((u, i) => i > at && !u.removed && u.bits?.some((b) => b.kind === 'choose'))?.id
    const out = new Map<string, Bit[]>()
    const old = (u: (typeof all)[number]) => { const e = u.entry ? this.files.entries.get(u.entry) : undefined; return !!e && this.past(e) }
    for (const u of all) { const made = this.made(page, u, all); if (u.bits?.length || made.length) out.set(u.id, [...this.meet.bits(page, u, u.id === set).map((b) => (b.kind === 'did' && b.undo && old(u) ? { ...b, undo: null } : b)), ...made, ...(u.bits ?? []).flatMap((b): Bit[] => (b.kind === 'plan' ? planOf(u, b) : b.kind === 'files' ? [filesBit(b as unknown as FilesRead, this.folder.chosen()?.path, this.theirs)].flatMap((x): Bit[] => { if (x.kind !== 'files') return [x]; const files = x.files.filter((f) => !made.some((m) => m.kind === 'page' && m.title === f.name)); return files.length ? [{ ...x, files }] : [] }) : b.kind === 'pdf' ? [b as unknown as PdfBit] : b.kind === 'used' || b.kind === 'before' || b.kind === 'saved' ? this.fromBook(b) : b.kind === 'would' && u.id === would ? wouldOf(b as unknown as { would: Would }) : b.kind === 'choose' && u.id === open ? [{ kind: 'choose', options: b.options as string[] }] : []))]) }
    return out
  }
  /** What stands with a reply from the notes on a PDF, as they are now. */
  private fromBook(b: { kind: string; notes?: unknown; note?: unknown }): Bit[] {
    if (b.kind === 'used') { const notes = this.books.used(b.notes as string[]); return notes.length ? [{ kind: 'used', notes }] : [] }
    const was = this.books.earlier(String(b.note))
    return was ? [{ kind: 'before', chat: was.chat, at: was.at, line: was.line, ...(b.kind === 'saved' && { saved: true as const }) }] : []
  }
  /** What is shown under a page. */
  talk(page: string): Talk {
    const { threads } = this.store.side(page), s = this.session(page)
    const known = deriveRecord(this.files.events)
    const lesson = this.files.lesson(page)
    const all = threads.flatMap((t) => t.turns)
    // A reply belongs where it was asked for. One that answers nothing they typed stays with what was said before it.
    const placed = (turns: typeof all) => { let last: string | null = null; return new Map(turns.map((u) => { const mine = u.entry ? turns.find((x) => x.by === 'me' && x.entry === u.entry) : undefined; last = u.by === 'me' ? u.section ?? null : mine ? mine.section ?? null : last; return [u.id, last] })) }
    const traced = this.traces?.on ? this.traces.having(all.flatMap((u) => (u.by === 'meno' && u.entry && !u.removed ? [u.entry] : []))) : null
    const talks = this.store.isChat(page) || this.isAbout(page), bits = talks ? this.bits(page, this.files.turns(page)) : new Map<string, Bit[]>(), meet = this.meet.talk(page)
    const spot = (entry?: string) => all.findLast((u) => u.entry === entry && !u.removed)?.id ?? null
    return {
      threads: threads.map((t) => ({ t, at: placed(t.turns) })).map(({ t, at }) => ({ id: t.id, turns: t.turns.filter((u) => !u.removed).map((u) => ({ id: u.id, section: at.get(u.id) ?? null, by: u.by, entry: u.entry ?? null, text: pdfOf(u) ? this.notes.shown(u).filter(Boolean) : this.withoutNext(page, u, this.notes.shown(u)), ...(talks && this.became(u)), ...(bits.get(u.id)?.length && { bits: bits.get(u.id)! }), ...(u.steps?.length && { steps: u.steps }), ...(u.by === 'meno' && u.entry && traced?.has(u.entry) && { traced: true as const }), ...(typeof u.pasted === 'number' && { pasted: u.pasted }), marks: u.marks ?? null })) })).filter((t) => t.turns.length),
      waitable: meet ? null : this.waitable(page),
      tested: lesson.ideas.flatMap((id) => { const i = this.files.ideas.find((x) => x.id === id); const k = known.get(id); return i && k?.newest ? [{ idea: id, label: i.label, result: resultWords({ ...k, newest: k.newest }, this.now()), turn: spot(k.newest.entry) }] : [] }),
      open: !!s,
      making: this.lessons?.making(page) ?? null, outline: lesson.made && this.outlines.can(page),
      sees: this.notes.sees(page),
      ...(meet && { meet }),
      ...(this.store.isChat(page) && { going: this.goingOn(page) }),
    }
  }

  /** At launch: whatever was recorded but never reached the page is put there now, from the prepared words. */
  async settle(): Promise<void> {
    await this.notes.settle()
    for (const p of this.store.all()) await this.withoutQuestions(p.id)
    this.theirs.settle()
    await this.meet.settle()
    await this.jots.settle()
    this.books.settle()
    this.recall.soon(5000)
    for (const e of standing(this.files.events)) {
      if (e.type !== 'step' || e.move === 'reroute' || e.next.mode === 'mock' || !this.store.has(e.page)) continue
      if (this.store.side(e.page).threads.some((t) => t.turns.some((u) => u.event === e.id))) continue
      const last = sessionOn(e.page, this.files.events, this.now())
      await this.write(e, this.prepared(e), last)
    }
    // Whiteboards made from a chat, back when nothing was said about it there.
    for (const a of this.store.did(/^Made the whiteboard /)) {
      const e = a.entry && this.files.entries.get(a.entry), on = e ? e.ctx.page : null
      if (!e || !on || !a.page || !this.store.has(a.page) || !this.store.has(on) || !this.store.isChat(on)) continue
      const mine = this.files.turns(on), asked = mine.find((u) => u.by === 'me' && u.entry === e.id)
      if (!asked || mine.some((u) => u.by === 'meno' && u.entry === e.id)) continue
      await this.files.say(on, asked.thread, { text: ['Here is your whiteboard.'], entry: e.id, move: 'line', exercise: null }, null, asked.at)
    }
    // A question that is open but was never shown would have the next line typed graded against it.
    for (const page of new Set(this.files.events.flatMap((e) => ('next' in e && this.store.has(e.next.page) ? [e.next.page] : [])))) {
      const s = this.session(page)
      if (!s || this.files.turns(page).some((u) => u.asks === s.now)) continue
      const ex = this.files.exercise(page, s.now)
      const from = this.files.events.findLast((e) => e.type === 'session' && e.next.id === s.id)
      if (ex && from?.type === 'session') await this.files.say(page, s.thread, { text: [ex.prompt], entry: from.entry, move: 'open', exercise: ex.id, asks: ex.id }, s.id)
      else await this.files.record({ type: 'closed', session: s.id })
    }
  }

  // ---------------------------------------------------------------- one entry

  private session(page: string): State | null {
    const s = sessionOn(page, this.files.events, this.now())
    return s && (s.mode === 'lesson' || s.mode === 'retest') && this.readOnly(page) ? null : s
  }
  /** On the page of a lesson nothing is asked unless they want to be taught there. */
  private readOnly(page: string): boolean { if (this.asksInLessons) return false; const l = this.files.lesson(page); return l.made || teaches(l) }
  /** The lesson's own questions that they never tried. Asking for one in other words is not trying it. */
  private untried(page: string): (id: string | null | undefined) => boolean {
    const { exercises } = this.files.lesson(page), tried = new Set(standing(this.files.events).flatMap((e) => (e.type === 'step' && e.page === page && e.verdict !== 'aside' && e.move !== 'smaller' ? [e.exercise, ...e.skipped] : [])))
    return (id) => !!id && (!!exercises[id] || id.includes('/')) && !tried.has(id)
  }
  /** Lessons used to put a question under their page by themselves. One that nobody asked for or tried is taken off the page, as the × does. What was said about any other stays. */
  private async withoutQuestions(page: string): Promise<void> {
    if (!this.store.has(page) || !this.readOnly(page)) return
    const untried = this.untried(page), all = this.files.turns(page), asked = new Set(all.flatMap((u) => (u.by === 'me' && u.entry ? [u.entry] : [])))
    const reworded = new Set(this.files.events.flatMap((e) => (e.type === 'step' && e.page === page && e.move === 'smaller' ? [e.id] : [])))
    const theirs = (u: { entry?: string | null | undefined }) => !!u.entry && asked.has(u.entry)
    const mine = new Set(all.filter((u) => u.by === 'meno' && !u.event && theirs(u)).map((u) => u.asks))
    const off = new Set(all.filter((u) => u.by === 'meno' && !u.removed && untried(u.asks) && (u.event ? reworded.has(u.event) && !mine.has(u.asks) : !theirs(u))).map((u) => u.id))
    if (!off.size) return
    await this.store.changeSide(page, (x) => ({ ...x, threads: x.threads.map((t) => ({ ...t, turns: t.turns.map((u) => (off.has(u.id) ? { ...u, removed: true } : u)) })) }))
    this.changed(page)
  }
  /** A reply to an answer used to end in the lesson's next question. It is not shown there any more. */
  private withoutNext(page: string, u: { event?: string | null | undefined; asks?: string | null | undefined }, text: string[]): string[] {
    if (!u.event || !u.asks || !this.readOnly(page) || !this.untried(page)(u.asks)) return text
    const next = this.files.exercise(page, u.asks)?.prompt
    return text.length > 1 && text.at(-1) === next ? text.slice(0, text.length > 2 && [CASE, NEW_CASE].includes(text.at(-2)!) ? -2 : -1) : text
  }
  private isRecent(s: State): boolean {
    const asked = this.files.turns(s.page).findLast((u) => u.by === 'meno' && u.thread === s.thread)
    return !!asked && this.now() - Date.parse(asked.at) < FRESH_MS
  }
  /** What is still being answered in a chat, for somebody who has just opened it. */
  private goingOn(page: string): Going[] {
    const { threads } = this.store.side(page)
    return threads.flatMap((t) => t.turns.flatMap((u) => (u.by === 'me' && u.entry && !u.removed && this.running.has(u.entry) ? [this.talker.going.get(u.entry) ?? { entry: u.entry, thread: t.id, writing: false, parts: [], steps: [] }] : [])))
  }
  /** The conversation that is going on. What is typed next belongs to it, so that Meno knows what "it" and "that" are. */
  private talking(page: string): string | null {
    const last = this.files.turns(page).findLast((u) => !u.removed && (u.by === 'meno' || (u.entry && this.running.has(u.entry))))
    return last && this.now() - Date.parse(last.at) < FRESH_MS ? last.thread : null
  }
  /** What was said in this conversation before this line. Null when Meno has not said anything in it. */
  private before(t: Turn): string | null {
    // In the order of the page: a reply stands right after what it answers, also when more was typed in the meantime.
    const all = (this.files.thread(t.page, t.thread)?.turns ?? []).filter((u) => !u.removed)
    const here = all.findIndex((u) => u.entry === t.entry)
    const talk = all.slice(0, here < 0 ? undefined : here)
    if (!talk.some((u) => u.by === 'meno' && u.move !== 'line')) return null
    return talk.slice(-4).map((u) => `${u.by === 'me' ? 'Learner' : 'Meno'}: ${textOf(this.notes.told(u)).slice(0, 700)}`).join('\n')
  }
  private changed(page: string): void { this.store.tabs.all({ type: 'talk', page }) }

  /** Pages on which the first question of some steps can be read while they are still being written, by what it answers. */
  private readonly reading = new Map<string, string>()
  private turn(page: string, text: string, via: Via, emit: (e: BoxEvent) => void, work: (t: Turn, before: State | null) => Promise<void>, into: () => string | null, aside: Aside = {}): Promise<void> {
    if (!this.store.has(page)) throw new MenoError('NOT_FOUND', 'That page is not here any more.')
    const stop = new AbortController()
    const seen = this.files.turns(page).findLast((u) => u.by === 'meno' && u.asks !== undefined)?.asks ?? null, reading = this.reading.get(page)
    // Kept and shown at once, also while Meno is still busy with the last one.
    const kept = this.files.entry(page, into(), text, via, aside).then((k) => {
      this.running.set(k.entry, stop)
      emit({ type: 'entry', entry: k.entry, thread: k.thread, turn: via === 'button' ? null : k.turn })
      this.changed(page)
      return k
    })
    kept.catch(() => {})
    const chat = this.store.isChat(page), opened: string[] = [], tell = emit
    if (chat) emit = (e) => { if (e.type === 'open') opened.push(e.page); tell(e) }
    const run = async () => {
      const { entry, thread } = await kept
      const answered = () => this.files.turns(page).some((u) => u.by === 'meno' && u.entry === entry)
      try {
        if (!stop.signal.aborted) await workOn(this.models.traces, { entry, page }, () => work({ entry, page, thread, text, signal: stop.signal, emit, start: performance.now(), seen: (reading && this.files.turns(page).findLast((u) => u.by === 'meno' && u.entry === reading && u.asks)?.asks) || seen }, this.session(page)))
      } catch (e) {
        if (!(e instanceof ModelError)) throw e
        const cut = e.why === 'cancelled' || stop.signal.aborted
        // In a chat it stands under what they said, so that they find it there also when they were somewhere else.
        const parts = !chat || this.meet.active(page) || !this.store.has(page) || answered() ? null : !cut ? [this.away(e)] : this.closing ? ['Meno was closed before it could answer. Send it again.'] : null
        if (parts) await this.files.say(page, thread, { text: parts, entry, move: 'line', exercise: null }, null)
        if (parts && !cut) emit({ type: 'reply', parts })
        if (!cut && (!parts || e.why === 'offline')) emit({ type: 'line', text: this.away(e), ...(e.why === 'offline' && { offline: true as const }) })
      } finally {
        if (chat && opened.length && this.store.has(page)) await this.leads(page, thread, entry, opened)
        this.running.delete(entry)
        this.changed(page)
        if (chat) { this.jots.heard(page); this.books.heard(page) }
        this.recall.soon()
      }
    }
    const p = (this.queues.get(page) ?? Promise.resolve()).then(run)
    this.queues.set(page, p.catch(() => {}))
    return p
  }
  /** A reply that took them somewhere keeps the way there, for when they are back. */
  private async leads(page: string, thread: string, entry: string, to: string[]): Promise<void> {
    const mine = this.files.turns(page).findLast((u) => u.by === 'meno' && u.entry === entry)
    const bits = [...new Set(to)].filter((x) => x !== page && !mine?.bits?.some((b) => b.kind === 'page' && b.page === x)).map((x) => ({ kind: 'page' as const, page: x }))
    if (!bits.length) return
    if (mine) await this.files.changeTurn(page, (u) => u.id === mine.id, (u) => ({ ...u, bits: [...(u.bits ?? []), ...bits] }))
    else await this.files.say(page, thread, { text: [], entry, move: 'line', exercise: null, bits }, null)
  }
  /** The name of what a reply led to, as it is called now. Null when it is gone. */
  private placeName(to: string): string | null {
    if (to === 'practice') return 'Practice'
    if (to.startsWith('sheet:')) return this.practice.titleOf(to.slice(6))
    if (to.startsWith('outline:')) return this.outlines.titleOf(Outlines.idOf(to) ?? '')
    return this.store.has(to) ? this.notes.title(to) || 'Untitled' : null
  }
  /** Why there is no answer, in a sentence. */
  private away(e: ModelError, kept = 'Your notes still save.'): string {
    const until = e.until ? ` until ${new Date(e.until).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' })}` : ' for now'
    if (e.why === 'limit') return `Meno is unavailable${until}. Your Claude login is at its limit.`
    if (e.why === 'offline') return `Offline. ${kept}`
    if (e.why === 'login') return 'Claude is not signed in on this Mac.'
    return 'Meno could not answer. What you wrote is kept.'
  }

  /** Read again as if no question were open. The question itself stays open, and what it is about stays held back. */
  private again(t: Turn, s: State | null): Promise<void> {
    return this.store.isChat(t.page) && !t.over ? this.inChat(t, s, true) : this.byModel(t, s, true)
  }
  private read(text: string, page: string, asked: string | null, before: string | null, signal?: AbortSignal, behind = false): Promise<Route> {
    return this.models.json({ role: 'router', behind, system: P.ROUTER, text: P.routerMsg(text.slice(0, 4000), this.store.has(page) ? this.store.read(page).title : '', this.store.has(page) && this.store.isChat(page) ? [] : this.files.ideas, asked, before), signal }, Route)
  }
  private async byModel(t: Turn, s: State | null, again = false): Promise<void> {
    const before = this.before(t)
    let r: Route
    try {
      const asked = s && !again ? this.files.exercise(t.page, s.now)?.prompt ?? null : null
      r = await this.read(t.text, t.page, asked, before, t.signal)
    } catch (e) {
      // Saved and shown already. Silence would look broken, so it is answered as the next thing said.
      if (e instanceof ModelError && (e.why === 'timeout' || e.why === 'failed')) { await this.files.took(t.entry, { takenAs: 'question', by: 'default' }); if (t.persona) return this.onBoard.speak(this.atBoard(t), t.scene!); return this.question(t, s, null, false, true) }
      if (e instanceof ModelError && e.why !== 'cancelled') await this.notes.keep(t.entry, 'read')
      throw e
    }
    // On a board with a persona, Meno itself only does what is asked of the app. To all else the persona has something to say.
    if (t.persona) {
      const app = this.appDoes(r)
      if (app && r.intent === 'lesson') return this.elsewhere(t, 'lesson')
      if (app && (APP.has(r.do ?? 'other') ? await this.does(t, null, r) : await this.organise(t, (r.confidence ?? 1) < SURELY.wants))) return
      await this.files.took(t.entry, { takenAs: 'question', by: 'model', rule: 'persona' })
      return this.onBoard.speak(this.atBoard(t), t.scene!)
    }
    if (await this.wanted(t, s, r)) return
    if (r.intent === 'command' && (r.confidence ?? 1) >= ABOUT && (await this.does(t, s, r))) return
    const about = (r.confidence ?? 1) < ABOUT ? null : this.files.ideas.find((i) => i.id === r.about)?.id ?? null
    const unsure = (r.intent === 'note' || r.intent === 'assertion') && (r.confidence ?? 1) < SURELY.wants
    const follows = !!before && (!!r.follows || unsure) && !(r.intent === 'answer' && s && !again) && r.intent !== 'command' && r.intent !== 'goal' && r.intent !== 'profile_import'
    // One that was not sure enough to act on is answered.
    const intent = follows || r.intent === 'teach' || r.intent === 'lesson' ? 'question' : r.intent === 'answer' && (!s || again) ? 'note' : r.intent
    // While something is being explained, what they say to it goes on with that, whether they ask, or say that they know a part.
    if (follows && !s && !r.own && r.intent !== 'chat' && this.allowed(t, 'teach') && this.teachingIn(t.page)) {
      await this.files.took(t.entry, { takenAs: 'question', by: 'model', confidence: r.confidence ?? null })
      if (r.me || r.intent === 'about_me') await this.notes.memory.keep(t.entry)
      return this.explain(t, '')
    }
    // What is to be kept says so in the same line, so that it is kept also when Meno is stopped right here.
    await this.files.took(t.entry, { takenAs: intent, by: 'model', confidence: r.confidence ?? null, ...(intent === 'about_me' && { waits: 'about_me' }) })
    if (intent === 'answer') return this.answer(t, { ...s!, thread: t.thread })
    // A question can tell something about them too.
    if (r.me && r.intent !== 'about_me' && (intent === 'question' || intent === 'chat') && (r.confidence ?? 1) >= SURELY.wants) await this.notes.memory.keep(t.entry)
    // Said about themselves in the middle of a conversation, it is kept as well as answered.
    if (r.intent === 'about_me' && !unsure && (r.confidence ?? 1) >= SURELY.wants) { await this.notes.keep(t.entry, 'about_me'); if (!follows) return }
    else if (intent === 'about_me') return this.notes.keep(t.entry, 'about_me')
    if (intent === 'question') {
      if (r.own && r.notes) return this.notes.quote(t)
      if (r.own) return this.question(t, s, null, true, true, this.ownThings(t.page))
      // What is about the page they are on, or about words they marked there, is answered from it. Only the one who answers has it in full.
      return this.question(t, s, about, !!r.lookup || !!r.tell || !!t.picked || (!!r.page && !this.store.isChat(t.page)) || (r.confidence ?? 1) < ABOUT, follows)
    }
    if (intent === 'assertion' && about && (await this.assertion(t, about))) return
    if ((intent === 'assertion' || intent === 'note') && r.me && !unsure) await this.notes.memory.keep(t.entry)
    // Nothing they say becomes a note unless they ask for one. It is replied to, and stays here.
    if (intent === 'assertion' || intent === 'note') return this.question(t, s, null, true, true, THOUGHT)
    if (intent === 'profile_import') return this.notes.profile(t)
    // One the reader was not sure of is looked at once more, and asked about before it is done.
    if (intent === 'command' && (await this.organise(t, (r.confidence ?? 1) < SURELY.wants))) return
    if (intent === 'goal' && this.allowed(t, 'plan') && (await this.plans.take(t))) return
    // What they work towards is something about them, and is kept like the rest of it. Asked for something, they get an answer.
    if (intent === 'goal' && !r.tell && (r.confidence ?? 1) >= SURELY.wants && this.allowed(t, 'you')) return this.notes.keep(t.entry, 'about_me')
    if (intent === 'chat') return this.chat(t, s)
    if (intent === 'goal') return this.question(t, s, null, true, true, Message('they said what they work towards'))
    if (intent === 'command') return this.question(t, s, null, true, true, Message('nothing was done'))
  }
  /** Moving, renaming and the like, as far as it goes from here. */
  private organise(t: Turn, unsure: boolean): Promise<boolean> {
    return this.notes.order(t, unsure, (d) => {
      if (d.do === 'forget') return this.allowed(t, 'you')
      if (d.do === 'belongs') return this.allowed(t, 'notes')
      if (this.allowed(t, 'organise')) return true
      const one = d.do === 'merge' ? d.pages.length === 2 && d.pages.includes(t.over ?? t.page) : (d.do === 'rename' || d.do === 'move' || d.do === 'trash') && d.pages.length === 1 && d.pages[0] === (t.over ?? t.page)
      return one && this.allowed(t, 'this_page')
    }, () => this.elsewhere(t, 'organise'))
  }
  /** Does what the line was read as asking for, when this place may. False when it is none of these. */
  private async does(t: Turn, s: State | null, r: Route): Promise<boolean> {
    const what = r.do ?? 'other'
    if (what === 'other') return false
    const need = DOES[what], topic = r.topic?.trim().replace(/\s+/g, ' ').slice(0, 200) ?? ''
    if (need && !this.allowed(t, need)) { await this.elsewhere(t, need); return true }
    // What takes something off the record or changes a lesson is not done on a guess.
    if (['approve', 'wrong_question', 'fair', 'lucky', 'was_note', 'plan', 'undo'].includes(what) && (r.confidence ?? 1) < SURELY.wants) return false
    if (what === 'organise') { await this.files.took(t.entry, { takenAs: 'command', by: 'model', rule: what, confidence: r.confidence ?? null }); return this.organise(t, (r.confidence ?? 1) < SURELY.wants) }
    await this.files.took(t.entry, { takenAs: what === 'draw' || what === 'blank' ? 'drawing_ask' : 'command', by: 'model', rule: what, confidence: r.confidence ?? null })
    if (r.me && !t.persona && (r.confidence ?? 1) >= SURELY.wants) await this.notes.memory.keep(t.entry)
    const line = (text: string) => { t.emit({ type: 'line', text }) }, last = this.files.turns(t.page).findLast((u) => u.by === 'meno' && !u.removed), taught = s ? null : this.taught(t.page)
    // What was just explained goes on the way it began.
    if ((what === 'next' || what === 'more' || what === 'simpler') && !s && this.teachingIn(t.page)) { await this.explain(t, ''); return true }
    switch (what) {
      case 'test': await this.test(t, topic); break
      // The steps that were ready are done, and they want to go further into it.
      case 'next': case 'more':
        if (taught) await this.course(t, '', taught)
        else if (what === 'more' && !s && (last?.move === 'direct' || last?.move === 'chat') && this.before(t)) await this.direct(t, null, null)
        else if (what === 'more' && !s && this.readOnly(t.page)) await this.direct(t, null, null)
        else await this.goOn(t, s)
        break
      case 'start': await this.start(t, s, topic); break
      case 'simpler': { const u = this.waitable(t.page); if (!u) return false; await this.smaller(t, u); break }
      case 'was_note': await this.retake(t); break
      case 'wrong_question': case 'fair': case 'lucky': await this.fix(t, what, s); break
      case 'draw': case 'blank': await this.drawing(t, what === 'draw'); break
      case 'sources': if (this.files.lesson(t.page).made) t.emit({ type: 'sources' }); else line('There are no sources for this page.'); break
      case 'approve': line((await this.lessons?.approve(t.page)) ? 'Approved.' : 'There is no lesson here to approve.'); break
      case 'anyway': if (!(await this.lessons?.anyway(t.page))) line('There is no lesson here that was given up.'); break
      case 'add': {
        const made = !this.lessons || !this.maker!.ready(this.maker!.settings().route) ? 'none' : await this.lessons.patch(t.page, topic || undefined)
        if (made !== 'started') line(made === 'busy' ? 'This lesson is still being worked on.' : 'There is no lesson here to add to.')
        break
      }
      case 'undo': {
        const r = await this.undoHere(t.page)
        await this.tellThem(t, ['nothing' in r ? 'Nothing to undo.' : r.failed.length ? r.failed.join(' ') : `Taken back: ${r.what}.`])
        this.store.tabs.all({ type: 'tree' })
        break
      }
      case 'plan': if (!(await this.plans.take(t))) await this.tellThem(t, ['I could not tell what to change in your plan.']); break
      case 'search': if (!topic) return false; t.emit({ type: 'search', words: topic }); break
      case 'ask_another': await this.notes.askAnother(t); break
      case 'about_page': t.emit({ type: 'open', page: await this.notes.aboutPage() }); break
    }
    return true
  }
  /** A test on what they name, or on what is most worth checking. */
  private async test(t: Turn, topic: string): Promise<void> {
    if (this.readOnly(t.page)) return this.tellThem(t, [await this.practice.called(t, topic || this.store.read(t.page).title)])
    if (!topic) return this.testMe(t)
    const about = this.plans.named(topic)
    const ask = about?.idea && this.plans.testFor(about.idea, about.topic, t.page)
    if (ask) return this.put(t, ask, [])
    if (about) return this.testMe(t, about.topic)
    return this.tellThem(t, [`I have no test questions on ${topic} yet, because there is no lesson on it. Say “teach me” and we go through it here.`])
  }
  /** Something about a question or its result that is not to count. */
  private fix(t: Turn, what: 'wrong_question' | 'fair' | 'lucky', s: State | null): Promise<void> { return what === 'wrong_question' ? this.dispute(t, s) : this.plans.takeOff(t, what === 'fair' ? 'miss' : 'pass') }

  // ---------------------------------------------------------------- teaching in the conversation

  /** Read as asking to be taught, to have a lesson written, or to stop. False when it is something else, or too unsure to act on. */
  private async wanted(t: Turn, s: State | null, r: Route): Promise<boolean> {
    if ((r.confidence ?? 1) < ABOUT) return false
    const took = async (rule: string) => {
      await this.files.took(t.entry, { takenAs: 'command', by: 'model', rule, confidence: r.confidence ?? null })
      // "I'm a nurse, teach me p-values" tells something about them too.
      if (r.me && (r.confidence ?? 1) >= SURELY.wants) await this.notes.memory.keep(t.entry)
    }
    const topic = r.topic?.trim().replace(/\s+/g, ' ').slice(0, 200) ?? ''
    if (r.stop && s?.mode === 'teach') {
      await took('stop')
      await this.stopHere(t, s)
      return true
    }
    if (r.stop && s?.now && this.isRecent(s)) {
      await took('stop')
      await this.tellThem(t, ['We stop here. The question waits until you are back.'])
      return true
    }
    if (r.intent === 'teach' && this.allowed(t, 'teach')) { await took('teach'); await this.teach(t, r.page ? '' : topic, s, !!r.page); return true }
    // A lesson is only made in Chat, by the one who has the tool for it.
    if (r.intent === 'lesson') { await this.elsewhere(t, 'lesson'); return true }
    return false
  }
  /** They have had enough of being asked: the steps end, and it is explained from there. Beside a lesson the one who answers there does it, in short. */
  private async toldNow(t: Turn, s: State): Promise<void> {
    await this.files.record({ type: 'closed', session: s.id })
    return this.store.lessonOf(t.page) ? this.talker.answer(t) : this.explain(t, s.opened ?? '')
  }
  private async stopHere(t: Turn, s: State): Promise<void> {
    await this.files.record({ type: 'closed', session: s.id })
    await this.tellThem(t, ['We stop here.'])
  }
  /** They want to be taught a subject. A lesson that is there is used. Otherwise it is taught right here, and nothing is written. `here`: they mean the page they are on. */
  private async teach(t: Turn, topic: string, s: State | null, here = false, at?: Promise<string | null>, asking = false, begun?: Writing): Promise<void> {
    const go = (t: Turn, topic: string, here = false) => (asking ? this.course(t, topic, null, here) : this.explain(t, topic, here))
    if (topic) {
      const page = await (at ?? this.lessonOn(t, topic))
      // Asked for beside that very lesson, it is taught there, from what the lesson says.
      if (page && page === this.store.lessonOf(t.page)) return go({ ...t, picked: t.picked ?? partOf(this.store.read(page).text, t.section).text.slice(0, 6000) }, topic)
      if (page === t.page) return this.readOnly(page) ? go(t, '', true) : this.start(t, s)
      if (page) {
        // A chat is left for the lesson's page, so it says where they went.
        if (this.store.isChat(t.page)) await this.tellThem(t, [`There is a lesson on that, called ${this.notes.title(page)}.`])
        return this.opened(t, page)
      }
    }
    return asking ? go(t, topic, here) : this.explain(t, topic, here, begun)
  }
  /** The page of a lesson that teaches this, whatever it is called there. One that is still being written does not teach yet. */
  private async lessonOn(t: Turn, topic: string): Promise<string | null> {
    const all = this.store.all().filter((p) => teaches(this.files.lesson(p.id)))
    const same = all.find((p) => [p.title, this.files.lesson(p.id).topic].some((x) => topicKey(x) === topicKey(topic)))
    if (same || !all.length) return same?.id ?? null
    try {
      const { lesson } = await this.models.json({ role: 'match', system: P.MATCH, text: P.matchMsg(topic, all.map((p) => ({ title: p.title, ideas: this.files.ideas.filter((i) => i.home === p.id).map((i) => i.label) }))), signal: t.signal }, z.object({ lesson: z.number().nullable() }))
      return all[(lesson ?? 0) - 1]?.id ?? null
    } catch (e) { if (e instanceof ModelError && (e.why === 'timeout' || e.why === 'failed')) return null; throw e }
  }
  /** “Teach me this” is about what they marked, what was said, or the page they are on. `named`: they said on what. `points`: they mean the page. */
  private inFront(t: Turn, named: boolean, points: boolean): string {
    const page = this.store.read(t.page), before = this.before(t)
    return points && !t.picked && !this.store.isChat(t.page) ? [page.title, withDrawings(page.text, this.boards)].filter((x) => x.trim()).join('\n\n') : named ? t.picked ?? '' : t.picked ?? (before ? '' : [page.title, t.drawing ?? withDrawings(page.text, this.boards)].filter((x) => x.trim()).join('\n\n'))
  }
  /** What is given to the one who explains a subject to this person. Null when nothing says which. */
  private async explaining(t: Turn, topic: string, points = false): Promise<string | null> {
    const seen = this.inFront(t, !!topic, points), all = (this.files.thread(t.page, t.thread)?.turns ?? []).filter((u) => !u.removed), here = all.findIndex((u) => u.entry === t.entry)
    const said = all.slice(0, here < 0 ? undefined : here).slice(-16).map((u) => { const w = textOf(this.notes.told(u)).slice(0, 3000); return u.by === 'me' ? P.quoted('learner', w) : `Meno: ${w}` })
    if (!topic && !said.length && !seen.trim()) return null
    return P.explainMsg(topic, t.text.slice(0, 4000), { who: [this.you.words(), this.notes.card(), await this.recall.give(topic, t.entry)].filter(Boolean), before: said.join('\n'), page: seen.slice(0, 12_000) || null, small: t.drawing !== undefined, more: this.notes.pictures() !== 'off' && t.drawing === undefined ? P.MAY_DRAW : '' })
  }
  /** Begins to write it while the one in the chat is still ending its turn. What is written by then is there at once. */
  private ahead(t: Turn, text: Promise<string | null>): Writing {
    let all = '', hear: ((soFar: string) => void) | null = null
    const done = text.then((x) => (x === null ? '' : this.models.run({ role: 'explain', system: P.EXPLAIN, text: x, signal: t.signal, onText: (s) => { all = s; hear?.(s) } })))
    done.catch(() => {})
    return (_, onText) => { hear = onText; if (all) onText(all); return done }
  }
  /** Explains a subject for this person, from where they stand, and goes on with it. Nothing in it is asked, so nothing is recorded as known. */
  private async explain(t: Turn, topic: string, points = false, begun?: Writing): Promise<void> {
    const text = begun ? '' : await this.explaining(t, topic, points)
    if (text === null) return this.tellThem(t, ['What would you like to learn?'])
    // What they say next is about this, and no answer to a step from before.
    const s = this.session(t.page)
    if (s?.now && (s.mode === 'teach' || s.mode === 'adhoc')) await this.files.record({ type: 'closed', session: s.id })
    const parts = await this.streamed(t, text, [], null, '', undefined, begun ?? ((signal, onText) => this.models.run({ role: 'explain', system: P.EXPLAIN, text, signal, onText })))
    if (!parts.length) throw new ModelError('failed')
    await this.files.say(t.page, t.thread, { text: parts, entry: t.entry, move: TAUGHT, exercise: null }, null)
    t.emit({ type: 'reply', parts })
  }
  /** Prepares a few steps on a subject and puts the first. `further`: they have been through the ones before. */
  private async course(t: Turn, topic: string, further: State | null, points = false): Promise<void> {
    const before = this.before(t), seen = this.inFront(t, !!topic || !!further, points)
    if (!topic && !further && !before && !seen.trim()) return this.tellThem(t, ['What would you like to learn?'])
    // Every step on it so far, however often they went on.
    const { adhoc } = this.files.lesson(t.page), sessions = further ? new Set(this.files.events.flatMap((e) => (e.type === 'session' && e.next.page === t.page && e.next.mode === 'teach' && e.next.opened === further.opened ? [e.next.id] : []))) : []
    const had = [...sessions].flatMap((id) => (adhoc[id] ?? []).map((x) => x.prompt)).slice(-20)
    const text = P.courseMsg(topic || (further?.opened ?? ''), t.text.slice(0, 4000), { card: [this.notes.card(), await this.recall.give(topic || (further?.opened ?? ''), t.entry)].filter(Boolean).join('\n\n'), before, page: seen.slice(0, 6000) || null, had })
    return this.adhoc(t, null, { text, opened: further?.opened ?? (topic ? `Teach me ${topic}` : t.text) })
  }
  /** Whether a subject is being explained here: one of the last replies did, with a few other things answered since at most. */
  private teachingIn(page: string): boolean { return this.files.turns(page).filter((u) => u.by === 'meno' && !u.removed && u.move !== 'line').slice(-6).some((u) => u.move === TAUGHT) }
  /** What was taught here last, when all of its steps are done and nothing was said since. */
  private taught(page: string): State | null {
    const last = this.files.turns(page).findLast((u) => u.by === 'meno' && !u.removed)
    const step = last?.event ? this.files.events.find((e): e is StepEvent => e.type === 'step' && e.id === last.event) : undefined
    return step?.next.mode === 'teach' && !step.next.now ? step.next : null
  }
  // ---------------------------------------------------------------- lessons

  /** A lesson takes longer than the reply that began it. What became of it is said at the end of that chat, with the way to its page. */
  private async lessonWent(page: string, asked: string, text: string): Promise<void> {
    const chat = this.files.entries.get(asked)?.ctx.page, last = chat && this.store.has(chat) ? this.files.turns(chat).at(-1) : undefined
    if (!chat || !last || !this.store.isChat(chat) || !this.store.has(page)) return
    await this.files.say(chat, last.thread, { text: [`About the lesson ${this.notes.title(page)}: ${text.replace(/^It /, 'it ')}`], move: 'line', exercise: null, bits: [{ kind: 'page', page }] }, null)
    this.changed(chat)
  }
  /** The first question of a lesson Meno made comes with the line that leads into it. */
  private opens(page: string, ask: Exercise): string[] { const l = this.files.lesson(page); return l.made && l.opening && l.chain[0] === ask.id ? [l.opening, ask.prompt] : [ask.prompt] }
  /** A lesson has just been finished: its first question stands ready under it, like that of every lesson. */
  private async ready(page: string): Promise<void> {
    if (this.readOnly(page) || this.session(page) || this.files.asked(page).size) return
    const t: Turn = { entry: newId('e'), page, thread: newId('t'), text: this.files.lesson(page).topic, signal: new AbortController().signal, emit: () => {}, start: performance.now(), seen: null }
    const first = this.lessonFrom(t), ask = this.files.exercise(page, first?.now ?? null)
    if (first && ask) await this.begin(t, first, this.opens(page, ask))
    this.changed(page)
  }
  /** "That question is wrong": it no longer counts, and is not asked again. What was recorded with it stays. */
  private async dispute(t: Turn, s: State | null): Promise<void> {
    const about = s?.now ?? this.files.turns(t.page).findLast((u) => u.by === 'meno' && !u.removed && u.exercise)?.exercise ?? null
    if (!about || !(await this.lessons?.dispute(...(about.includes('/') ? about.split('/') as [string, string] : [t.page, about] as const), t.text.slice(0, 500)))) { t.emit({ type: 'line', text: 'There is no question of a lesson here.' }); return }
    const out = 'Taken out. It does not count any more.'
    const ex = this.files.exercise(t.page, about)
    const next = s && ex ? this.advance(s, ex, []) : null, ask = this.files.exercise(t.page, next?.now ?? null)
    if (next && ask) return this.begin(t, { ...next, thread: t.thread }, [out, ask.prompt])
    if (s) await this.files.record({ type: 'closed', session: s.id })
    return this.tellThem(t, [out])
  }
  /** Which idea a line is about. */
  private async about(t: Turn): Promise<{ idea: string | null; lookup: boolean; follows: boolean }> {
    const before = this.before(t)
    const r = await this.models.json({ role: 'router', system: P.ROUTER, text: P.routerMsg(t.text.slice(0, 4000), this.store.read(t.page).title, this.files.ideas, null, before), signal: t.signal }, Route)
    return { idea: (r.confidence ?? 1) < ABOUT ? null : this.files.ideas.find((i) => i.id === r.about)?.id ?? null, lookup: !!r.lookup, follows: !!before && !!r.follows }
  }

  /** The question policy (5): what is known or only needs looking up is answered. The rest is worked out together. */
  private async question(t: Turn, s: State | null, idea: string | null, lookup: boolean, follows = false, more = ''): Promise<void> {
    const note = [more, this.place(t) === 'board' && ON_BOARD].filter(Boolean).join(' ')
    const known = idea ? deriveRecord(this.files.events).get(idea) : undefined
    const lesson = this.files.lesson(t.page)
    const start = lesson.chain.findIndex((id) => idea && lesson.exercises[id]!.disputed === null && ideasOf(lesson.exercises[id]!).includes(idea))
    // Anything asked while a question is open is answered with that question still guarded.
    if (s && this.isRecent(s) && !this.loose(s)) return this.aside({ ...t, note }, s, idea)
    // One left open since long ago gives way, so that a full answer cannot be handed back to it as their own.
    if (s) await this.files.record({ type: 'closed', session: s.id })
    // The next thing in a conversation is answered as one, unless it opens a part of the lesson nobody has been into.
    const talk = follows && !(idea && !known && teaches(lesson) && start >= 0)
    if (lookup || talk || known?.status === 'shown' || this.readOnly(t.page)) return this.direct(t, idea, known?.status === 'shown' ? Message('shown before', { when: dayWords(known.lastPass!.at, this.now()) }) : null, note)
    if (idea && teaches(lesson) && start >= 0) {
      const state = open(this.fresh(t, 'lesson', lesson.version, lesson.chain.slice(start + 1)), lesson.chain[start]!)
      return this.begin(t, state, [start ? '' : lesson.opening, lesson.exercises[lesson.chain[start]!]!.prompt].filter(Boolean))
    }
    return this.adhoc(t, idea)
  }
  /** What can be said about their record and this page. Other pages are not looked through. */
  private ownThings(page: string): string {
    const rows = this.talk(page).tested.map((x) => `${x.label}: ${x.result}`)
    return Message('about their progress', { tested: rows.length ? rows.join('; ') : 'nothing has been tested here yet', facts: `- ${this.plans.facts().join('\n- ')}` })
  }
  /** A short casual line gets a short casual reply. With a question of the lesson open, it leads back to that. */
  private async chat(t: Turn, s: State | null): Promise<void> {
    if (s && this.isRecent(s) && !this.loose(s)) return this.aside({ ...t, note: Message('a casual line') }, s, null)
    return this.direct(t, null, null, '', 'chat')
  }
  /** Something said by code alone, in the conversation, where it is seen. */
  private async tellThem(t: Turn, parts: string[]): Promise<void> {
    await this.files.say(t.page, t.thread, { text: parts, entry: t.entry, move: 'line', exercise: null }, null)
    t.emit({ type: 'reply', parts })
  }
  /** A question Meno made up on the way. Unlike one of a lesson, it gives way as soon as something else is asked. */
  private loose(s: State): boolean { return s.mode === 'adhoc' && !s.returnTo }
  private fresh(t: Turn, mode: Mode, version: number, chain: string[]): State {
    return { id: newId('s'), page: t.page, thread: t.thread, mode, version, opened: t.text, chain, now: null, returnTo: null, hints: 0, noAttempts: 0, asked: false, asides: 0, gaveUp: 0, restarts: 0, casesAdded: false }
  }
  private async begin(t: Turn, s: State, parts: string[], move = 'open'): Promise<void> {
    await this.files.record({ type: 'session', next: s, entry: t.entry })
    await this.files.say(t.page, t.thread, { text: parts, entry: t.entry, move, exercise: s.now, asks: s.now }, s.id)
    t.emit({ type: 'reply', parts })
  }

  // ---------------------------------------------------------------- an answer to an open question

  private async answer(t: Turn, s: State): Promise<void> {
    const rest = this.rests.get(s.id)
    const asked = this.files.exercise(t.page, s.now)
    if (!asked) { await this.files.record({ type: 'closed', session: s.id }); return this.again(t, null) }
    let ex = asked
    const shown = this.files.turns(t.page).filter((u) => u.by === 'meno' && u.thread === s.thread).map((u) => textOf(u.text))
    const steps = standing(this.files.events).filter((e): e is StepEvent => e.type === 'step' && e.exercise === ex.id && e.next.id === s.id)
    const already = new Set(steps.flatMap((e) => e.met))
    const test = ex.kind !== 'question'
    // "Wait, what?" is not a try at it. It does mean that they had it put more simply.
    const first = !steps.some((e) => e.verdict !== null && e.verdict !== 'aside' && e.verdict !== 'off_topic')
    const eased = steps.some((e) => e.move === 'smaller')
    const early = this.early(t, s, ex, already)
    let g: Graded
    {
      try { g = await this.grade(t, s, ex, shown.at(-1) ?? ex.prompt, already, shown) } catch (e) {
        early?.stop()
        if (!(e instanceof ModelError) || e.why === 'cancelled') throw e
        // Nobody can read it now, so only the shortest wordings are known. They give what stands ready in the lesson.
        const said = t.text.trim().toLowerCase().replace(/[.!?]+$/, ''), kind = said === 'hint' ? 'hint' : said === 'just tell me' ? 'tell_me' : said === 'next' ? 'next' : null
        if (!kind) { if (e.why !== 'limit') throw e; return this.withoutGrader(t, ex, e) }
        g = Graded.parse({ kind })
      }
    }
    // A first nudge needs nothing of the steps after it.
    if (rest && (['attempt', 'tell_me', 'next'].includes(g.kind) || s.hints || s.noAttempts || this.loose(s))) {
      await rest()
      s = { ...s, chain: this.session(t.page)?.chain ?? s.chain }
      ex = this.files.exercise(t.page, s.now) ?? ex
    }
    const instead = g.kind === 'next' ? () => this.goOn(t, s) : g.kind === 'stop' && s.mode === 'teach' ? () => this.stopHere(t, s) : g.kind === 'explain' && s.mode === 'teach' ? () => this.toldNow(t, s) : g.kind === 'simpler' ? ((u) => u && (() => this.smaller(t, u)))(this.waitable(t.page)) : null
    if (instead) { early?.stop(); await this.files.took(t.entry, { takenAs: 'command', by: 'model', rule: g.kind, confidence: g.confidence }); return instead() }
    const verdict: Verdict = verdictOf(ex, g, t.text, shown, already)
    const ruled = nextMove({ ...s, verdict, assertive: !!g?.assertive, first, test })
    // One made up on the way is worth one nudge. After that they get the answer to what they asked.
    const move: Move = this.loose(s) && (ruled === 'ladder_tell' || ((HOLDS.has(ruled) && ruled !== 'aside') && (s.hints > 0 || s.noAttempts > 0 || s.asked))) ? 'tell' : ruled
    // Not about the question at all: read it again as if none were open. The question stays.
    const fits = verdict === 'wrong' && early?.move === move
    if (!fits) early?.stop()
    if (this.loose(s) && (move === 'aside' || move === 'reroute')) {
      await this.files.record({ type: 'closed', session: s.id })
      return move === 'aside' ? this.direct(t, null, null) : this.again(t, null)
    }
    if (move === 'reroute') return this.again(t, s)
    const drop = isHint(move) && (verdict === 'wrong' || verdict === 'partial') && !first ? this.below(s, ex) : null
    if (drop) {
      early?.stop()
      const lines = this.lines(t, s, ex, { g, verdict, move, first, eased, test, shown, already, skipped: [] })
      const [saved] = await this.files.record({ type: 'step', page: t.page, thread: s.thread, entry: t.entry, exercise: ex.id, verdict, move: 'drop', misconception: g?.misconception ?? '', met: [], skipped: [], next: { ...open(s, drop.ask), returnTo: ex.id } }, ...lines, ...drop.recheck.map((idea) => ({ type: 'recheck' as const, idea, reason: 'something built on it was missed twice', entry: t.entry })))
      return this.reply(t, saved as StepEvent, ex, [])
    }

    const said = (id: string, points: Exercise['rubric']['essential']) => points.map((p) => `${id}${p.id}`)
    const met = g ? saidPoints(ex, g, t.text, shown, said('', ex.rubric.essential)) : []
    const skipped = move === 'confirm' ? s.chain.filter((id) => { const of = said(`${id}:`, this.files.exercise(t.page, id)!.rubric.essential); return saidPoints(ex, g!, t.text, shown, of).length === of.length }) : []
    const lines = this.lines(t, s, ex, { g, verdict, move, first, eased, test, shown, already, skipped })
    const stepped = after(s, move, verdict)
    // A small chain made for one question is over once that question is answered. A lesson goes on.
    const next = move === 'tell' && !s.returnTo && s.mode === 'adhoc' ? { ...stepped, now: null } : move === 'confirm' || move === 'ladder_tell' || move === 'tell' ? this.advance({ ...stepped, chain: stepped.chain.filter((id) => !skipped.includes(id)) }, ex, lines) : stepped
    const step: NewEvent = { type: 'step', page: t.page, thread: s.thread, entry: t.entry, exercise: ex.id, verdict, move, misconception: g?.misconception ?? '', met, skipped, next }
    const own = this.files.lesson(t.page).adhocIdeas[s.id]
    if (own && lines.length && ideasOf(ex).includes(own.id)) await this.files.addIdeas(own)
    const [saved] = await this.files.record(step, ...lines)
    // From here on the answer has been graded, whatever happens next.
    await this.reply(t, saved as StepEvent, ex, [...already, ...met], fits ? early : null)
  }

  /** Missed twice in a test: the least secure thing it builds on is asked first. Once in a session. */
  private below(s: State, ex: Exercise): { ask: string; recheck: string[] } | null {
    if (s.mode !== 'retest' || s.returnTo || this.files.events.some((e) => e.type === 'step' && e.move === 'drop' && e.next.id === s.id)) return null
    const idea = ideasOf(ex)[0]!, known = deriveRecord(this.files.events)
    const home = ex.id.includes('/') ? ex.id.split('/')[0]! : s.page, own = this.files.lesson(home).ideas
    const said = this.files.ideas.find((i) => i.id === idea)?.prereqs ?? []
    // Where a lesson does not say what an idea builds on, that is what it taught before it.
    const under = said.length ? said : own.slice(0, Math.max(0, own.indexOf(idea)))
    const order = ['tried', 'slipped', 'told', 'led', 'none', 'shown'], at = (i: string) => order.indexOf(known.get(i)?.status ?? 'none')
    for (const i of [...under].sort((a, b) => at(a) - at(b))) {
      const page = own.includes(i) ? home : this.store.all().find((p) => this.files.lesson(p.id).ideas.includes(i))?.id
      const ask = page && this.plans.testFor(i, page, s.page, ex.id)
      if (ask) return { ask, recheck: (said.length ? said : [i]).filter((k) => known.get(k)?.status === 'shown') }
    }
    return null
  }

  /** The small model marks the points. A "right" it is not sure of is marked again by the larger one. */
  private async grade(t: Turn, s: State, ex: Exercise, before: string, already: Set<string>, shown: string[]): Promise<Graded> {
    const call = (role: Role) => this.models.json({ role, system: P.GRADER, text: P.graderMsg(ex, this.files.laterPoints(s), before, t.text.slice(0, 8000)), signal: t.signal }, Graded)
    const g = await call('grader')
    if (verdictOf(ex, g, t.text, shown, already) !== 'right' || g.confidence >= SURE) return g
    const doubt = (x: Graded): Graded => ({ ...x, points: x.points.map((p) => (p.mark === 'met' ? { ...p, mark: 'partly' as const } : p)) })
    const second = await call('second').catch((e: unknown) => { if (e instanceof ModelError && e.why !== 'cancelled') return null; throw e })
    if (!second) return doubt(g)
    return second.confidence >= SURE || verdictOf(ex, second, t.text, shown, already) !== 'right' ? second : doubt(second)
  }

  /** What goes in the record for this reply (the last column of the table in 6.4). */
  private lines(t: Turn, s: State, ex: Exercise, x: { g: Graded | null; verdict: Verdict; move: Move; first: boolean; eased: boolean; test: boolean; shown: string[]; already: Set<string>; skipped: string[] }): NewEvent[] {
    const { events } = this.files
    const line = (idea: string, label: IdeaEvent['label'], of: Exercise, more: Partial<IdeaEvent> = {}): NewEvent => {
      const test = x.test && x.first && of === ex
      const cold = test && label === 'right' && s.hints === 0 && !x.eased && !handedLately(events, idea, this.now())
      return { idea, where: s.mode, exercise: of.id, checked: of.checked, test, page: t.page, thread: s.thread, session: s.id, entry: t.entry, label, hints: s.hints, cold, said: t.text.slice(0, 300), ...(x.g && { grader: { model: this.models.model('grader'), prompt: P.VERSION, confidence: x.g.confidence } }), ...more }
    }
    if (x.move === 'tell' || x.move === 'ladder_tell') return ideasOf(ex).map((i) => line(i, 'told', ex))
    if (x.verdict === 'right') {
      return [...ideasOf(ex).map((i) => line(i, 'right', ex)), ...x.skipped.flatMap((id) => { const of = this.files.exercise(t.page, id)!; return ideasOf(of).map((i) => line(i, 'right', of, { hints: Math.max(1, s.hints) })) })]
    }
    if (x.verdict === 'no_attempt' || x.verdict === 'hint') return x.test && x.first ? ideasOf(ex).map((i) => line(i, 'no_attempt', ex)) : []
    if (x.verdict !== 'wrong' && x.verdict !== 'partial') return []
    return [...byIdea(ex, x.g!, t.text, x.shown, x.already)].map(([i, v]) => line(i, v, ex, v === 'right' ? {} : { slip: x.g!.misconception || undefined }))
  }

  /** What is asked after an exercise is done: the one that was left, the next in the chain, or a new case to test it cold. */
  private advance(s: State, done: Exercise, lines: NewEvent[]): State {
    if (s.returnTo) return { ...open(s, s.returnTo), returnTo: null }
    const chain = s.chain.filter((id) => { const x = this.files.exercise(s.page, id); return !!x && !x.gives })
    if (chain.length) return { ...open(s, chain[0]!), chain: chain.slice(1) }
    if (s.mode === 'lesson' && !s.casesAdded) {
      const known = deriveRecord([...this.files.events, ...lines.map((l, i) => ({ ...l, id: `next${i}`, at: '' }) as unknown as IdeaEvent)])
      const lesson = this.files.lesson(s.page)
      const cases = this.leastSecure(lesson.ideas.filter((i) => known.get(i)?.status !== 'shown'), known).flatMap((i) => this.unseen(s.page, i, done.id) ?? [])
      const [now, ...rest] = easy(s) ? cases.slice(0, 1) : cases
      if (now) return { ...open(s, now), chain: rest, casesAdded: true }
    }
    return open(s, null)
  }
  private leastSecure(ideas: string[], known: ReturnType<typeof deriveRecord>): string[] {
    const order = ['slipped', 'told', 'tried', 'led', 'none', 'shown']
    const at = (i: string) => order.indexOf(known.get(i)?.status ?? 'none')
    return [...ideas].sort((a, b) => at(a) - at(b))
  }
  private unseen(page: string, idea: string, not = ''): string | null {
    const lesson = this.files.lesson(page)
    const asked = this.files.asked(page)
    return (lesson.cases[idea] ?? []).find((id) => id !== not && !asked.has(id) && !!lesson.exercises[id] && (lesson.exercises[id].checked || (lesson.status !== 'ready' && teaches(lesson) && lesson.exercises[id].disputed === null))) ?? null
  }

  /** The words for a step that is already in the record. If the models fail or run late, the prepared ones are used. */
  private async reply(t: Turn, step: StepEvent, ex: Exercise, met: string[], early: Early | null = null, idea?: string | null): Promise<void> {
    let r = this.prepared(step)
    const about = step.move !== 'aside' ? null : idea === undefined ? this.about(t).then((x) => x.idea) : Promise.resolve(idea)
    about?.catch(() => {})
    if (step.move !== 'aside_fixed' && step.move !== 'drop') {
      try {
        const kept = r.parts
        const parts = await (HOLDS.has(step.move) ? this.held(t, step, ex, met, early) : this.explained(t, step, ex))
        r = { parts: parts ? this.withNext(step, parts) : kept }
        if (about && parts) await this.toldAside(t, step, ex, await about.catch(() => undefined))
      } catch (e) { if (!(e instanceof ModelError)) throw e }
    }
    await this.write(step, r, this.session(step.page))
    t.emit({ type: 'reply', parts: r.parts })
  }
  /** A side question about another idea was answered, so that idea counts as told. When it is not known which, all of this page's others do. */
  private async toldAside(t: Turn, step: StepEvent, ex: Exercise, idea: string | null | undefined): Promise<void> {
    const known = deriveRecord(this.files.events)
    const others = (idea === undefined ? this.files.lesson(t.page).ideas : idea ? [idea] : []).filter((i) => !ideasOf(ex).includes(i) && known.get(i)?.status !== 'shown')
    if (others.length) await this.files.record(...others.map((i) => this.toldLine(t, i, step.next.mode, step.next.id)))
  }
  private toldLine(t: Turn, idea: string, where: IdeaEvent['where'], session: string | null): NewEvent {
    return { idea, where, exercise: null, checked: false, test: false, page: t.page, thread: t.thread, session, entry: t.entry, label: 'told', hints: 0, cold: false }
  }
  private async write(step: StepEvent, r: Reply, s: State | null): Promise<void> {
    const kind = this.files.exercise(step.page, step.exercise)
    await this.files.say(step.page, step.thread, { text: r.parts, entry: step.entry, move: step.move, exercise: step.exercise, event: step.id, asks: s?.now ?? step.next.now, card: kind ? this.card(kind) : null, offered: [] }, step.next.id)
  }
  /** After an explanation comes the next question, in the words it was prepared in. */
  private withNext(step: StepEvent, parts: string[]): string[] {
    // The steps that were ready are done. There is always more to a subject.
    if (step.next.mode === 'teach' && !step.next.now && !HOLDS.has(step.move)) return [...parts, MORE]
    if (HOLDS.has(step.move) || !step.next.now || step.next.now === step.exercise) return parts
    const next = this.files.exercise(step.page, step.next.now)
    if (!next) return parts
    if (step.move === 'drop') return [...parts, next.prompt]
    // One they had left for a step down.
    const back = this.files.events.some((e) => e.type === 'step' && e.next.id === step.next.id && e.exercise === next.id)
    return [...parts, ...(back ? ['Back to the one from before.'] : next.kind === 'case' ? [NEW_CASE] : []), next.prompt]
  }
  private prepared(step: StepEvent): Reply {
    const ex = this.files.exercise(step.page, step.exercise)
    if (!ex) return { parts: ['Meno could not finish this answer.'] }
    const hint = (n: 1 | 2) => (ex.proofed ? this.hint(ex, n) : P.PLAIN[`hint_${n}`])
    const ask = ex.proofed ? ex.askBack : null
    const words: Record<Move, string[]> = {
      tell: this.answersFor(step, ex), ladder_tell: [ex.answer], confirm: ["That's right.", ex.answer], restart: [ex.answer], smaller: [ask ?? P.PLAIN.smaller], ask_back: [ask ?? P.PLAIN.ask_back],
      ask_reason: ['What makes you think so?'], hint_1: [hint(1)], hint_2: [hint(2)], aside: ['Let’s finish this one first.', ex.prompt], aside_fixed: ['Let’s finish this one first.', ex.prompt], reroute: [], unread: [], next: [], debrief: [], drop: ['Let’s go one step down first.'],
    }
    return { parts: this.withNext(step, words[step.move]) }
  }
  private hint(ex: Exercise, n: number): string { return ex.hints[Math.min(n, ex.hints.length) - 1]! }
  /** "Just tell me" answers what was first asked: this exercise and the ones after it on the same idea. */
  private answersFor(step: StepEvent, ex: Exercise): string[] {
    if (step.next.now) return [ex.answer]
    const mine = ideasOf(ex)
    return [ex, ...(ex.kind === 'question' ? step.next.chain.flatMap((id) => this.files.exercise(step.page, id) ?? []) : [])].filter((x) => ideasOf(x).some((i) => mine.includes(i))).map((x) => x.answer)
  }

  // ---------------------------------------------------------------- wording a move

  private card(ex: Exercise): { shown: string[]; slips: string[] } {
    const known = deriveRecord(this.files.events)
    return {
      shown: this.files.ideas.filter((i) => known.get(i.id)?.status === 'shown' && !ideasOf(ex).includes(i.id)).slice(0, 5).map((i) => i.statement),
      slips: ideasOf(ex).flatMap((i) => known.get(i)?.slips.slice(0, 2).map((s) => s.text) ?? []),
    }
  }
  private packet(t: Turn, move: keyof typeof P.MOVES, o: { ex?: Exercise; withheld?: string[]; met?: string[]; facts?: string[]; more?: string[] } = {}): string {
    const all = this.files.thread(t.page, t.thread)?.turns ?? []
    const here = all.findIndex((u) => u.entry === t.entry)
    const said = all.slice(0, here < 0 ? undefined : here).filter((u) => !u.removed)
    // How it began is kept, and what is left out is said, so that nobody takes the middle for the start.
    const cut = said.length > 20
    const talk = (cut ? [...said.slice(0, 2), null, ...said.slice(-16)] : said).map((u) => (!u ? Message('some is left out') : (u.by === 'me' ? P.quoted('learner', textOf(u.text)) : `Meno: ${textOf(u.text)}`)))
    const card = o.ex && this.card(o.ex)
    return [
      this.notes.card(),
      card?.shown.length ? Message('they have shown they know', { points: dashed(card.shown) }) : '',
      talk.length ? Message('so far', { said: talk.join('\n') }) : '',
      o.ex ? Message('question being worked on', { question: o.ex.prompt }) : '',
      P.quoted('learner', t.text.slice(0, TEACHER.typed)),
      t.picked ? Message('they have marked', { words: P.quoted('page', t.picked.slice(0, TEACHER.marked)) }) : '',
      ...(o.more ?? []),
      o.met?.length ? Message('already said', { points: dashed(o.met) }) : '',
      o.facts?.length ? Message('facts', { points: dashed(o.facts) }) : '',
      o.withheld?.length ? Message('withheld', { points: dashed(o.withheld) }) : '',
      Message('move', { move: P.MOVES[move] }),
      P.DRAWS.has(move) && this.notes.pictures() !== 'off' ? P.MAY_DRAW : '',
    ].filter(Boolean).join('\n\n')
  }
  /** What a held reply gives away, or null. */
  private async leaks(t: Turn, ex: Exercise, withheld: string[], reply: string, ms?: number): Promise<string | null> {
    if (!withheld.length) return null
    if (repeats(reply, withheld, ex.prompt)) return Message('why not: it says it')
    const v = await this.models.json({ role: 'guard', system: P.GUARD, text: P.guardMsg(ex.prompt, withheld, t.text.slice(0, 2000), reply), signal: t.signal, ms }, Leak)
    return v.gives ? Message('why not: it leads there', { answer: v.answer ?? '' }) : null
  }
  /** Whether an explanation already says what a later question is about. */
  private async tells(t: Turn, later: string[], text: string): Promise<boolean> {
    return (await this.models.json({ role: 'watch', system: P.WATCH, text: P.watchMsg(later, text), signal: t.signal }, Leak)).gives
  }

  private early(t: Turn, s: State, ex: Exercise, already: Set<string>): Early | null {
    const move = nextMove({ ...s, verdict: 'wrong', assertive: false, first: false, test: false })
    if (!isHint(move)) return null
    let wanted = true
    const { text, withheld } = this.holding(t, { move, verdict: 'wrong', misconception: '', next: s }, ex, [...already])
    const words = this.models.run({ role: 'draft', system: P.TEACHER, signal: t.signal, text }).then(spoken)
    const checked = words.then((x) => (!wanted ? null : P.PRAISE.test(x) ? Message('why not: it praises') : this.leaks(t, ex, withheld, x)))
    words.catch(() => {})
    checked.catch(() => {})
    // One that is not needed is left to finish. Ending it would end its process too, and the next hint would wait for a new one.
    return { move, words, checked, stop: () => { wanted = false } }
  }
  /** What the teacher is told when a reply has to hold back. */
  private holding(t: Turn, step: Pick<StepEvent, 'move' | 'verdict' | 'misconception' | 'next'>, ex: Exercise, met: string[]): { text: string; withheld: string[] } {
    const points = ex.rubric.essential
    const withheld = [...points.filter((p) => !met.includes(p.id)), ...this.files.laterPoints(step.next)].map((p) => p.text)
    const text = this.packet(t, step.move as 'hint_1', {
      ex, withheld, met: points.filter((p) => met.includes(p.id)).map((p) => p.text),
      more: [t.note ?? '', step.verdict === 'wrong' ? Message('the answer does not hold') : step.verdict === 'partial' ? Message('part of it holds') : '', step.misconception && Message('what they seem to think', { misconception: step.misconception }), isHint(step.move) ? Message('draft hint', { hint: this.hint(ex, step.move === 'hint_1' ? 1 : 2) }) : '', easy(step.next) ? Message('one smaller step') : ''].filter(Boolean),
    })
    return { text, withheld }
  }

  /** A short reply that gives nothing away. Checked whole, and written once more if it does. Null: the prepared one is to be used. */
  private async held(t: Turn, step: StepEvent, ex: Exercise, met: string[], early: Early | null): Promise<string[] | null> {
    const left = () => HELD_MS - (performance.now() - t.start)
    t.emit({ type: 'writing' })
    const { text, withheld } = this.holding(t, step, ex, met)
    let wrote = '', why: string | null = null
    for (let i = 0; i < 2; i++) {
      if (left() < (i ? AGAIN_MS : ONCE_MS)) break
      if (early && !i) {
        try {
          wrote = await within(early.words, left())
          why = await within(early.checked, left())
          if (!why) return paragraphs(wrote)
        } catch (e) { if (!(e instanceof ModelError) || t.signal.aborted) throw e; early = null; i-- }
        continue
      }
      // It has seconds, so it is always the quick one, whatever they picked for Chat.
      wrote = spoken(await this.models.run({ role: 'draft', system: P.TEACHER, signal: t.signal, ms: left(), text: i ? `${text}\n\n${Message('write it once more', { wrote, why: String(why) })}` : text }))
      if (left() < 300) break
      why = P.PRAISE.test(wrote) ? Message('why not: it praises') : await this.leaks(t, ex, withheld, wrote, left())
      if (!why) return paragraphs(wrote)
    }
    return null
  }

  /** An explanation, shown as it is written. Each sentence is first checked against the questions still to come. */
  private async explained(t: Turn, step: StepEvent, ex: Exercise): Promise<string[]> {
    const later = step.move === 'tell' && !step.next.now ? [] : this.files.laterPoints(step.next).map((p) => p.text).concat(this.nextPoints(step))
    const hints = step.next.hints
    const facts = step.verdict === 'right' && ex.kind === 'case' && !hints ? [Message('a new case')] : []
    const answers = this.answersFor(step, ex)
    const text = this.packet(t, step.move as 'confirm', { ex, facts, withheld: later, more: [step.move === 'tell' && !step.next.now && step.next.mode !== 'teach' ? Message('what they first asked', { opened: String(step.next.opened), answer: answers.join(' ') }) : Message('the answer', { answer: ex.answer })] })
    return this.streamed(t, text, later, step.move === 'tell' ? answers.join('\n') : ex.answer, step.move === 'confirm' ? "That's right." : '')
  }
  /** The points of a chain question that is asked right after this explanation. A test's points are what was just explained. */
  private nextPoints(step: StepEvent): string[] {
    const next = this.files.exercise(step.page, step.next.now)
    return next?.kind === 'question' && next.id !== step.exercise ? next.rubric.essential.map((p) => p.text) : []
  }
  private async streamed(t: Turn, text: string, later: string[], instead: string | null, opening = '', before?: () => Promise<unknown>, write: Writing = (signal, onText) => this.models.run({ role: 'teacher', system: P.TEACHER, text, signal, onText })): Promise<string[]> {
    // The prepared answer stands in the place of one that breaks off. After what was written of it, the same thing would be said twice.
    const prepared = () => [...paragraphs(opening), ...paragraphs(instead ?? '')]
    let all = '', done = false, shown = '', from = 0
    let wake: () => void = () => {}
    const stop = new AbortController()
    const signal = AbortSignal.any([t.signal, stop.signal])
    t.emit({ type: 'writing' })
    const writing = write(signal, (s) => { all = unmarked(s); wake() }).then((whole) => {
      const w = unmarked(whole)
      // It was started over on the way, so what was shown of it is not how it begins.
      if (!w.startsWith(all.slice(0, from))) { shown = ''; from = 0 }
      all = w
    }).finally(() => { done = true; wake() })
    writing.catch(() => {})
    try {
      for (;;) {
        const over = done
        const to = over ? all.length : wholeSentences(all)
        if (to > from) {
          const piece = all.slice(from, to)
          from = to
          const kept = unpraised(drawable(piece, this.notes.pictures() !== 'off'))
          if (later.length && (await this.tells(t, later, shown + kept))) { stop.abort(); return prepared() }
          shown += kept
          if (!shown.trim()) continue
          if (before) { await before(); before = undefined }
          t.emit({ type: 'text', parts: paragraphs(shown) })
        } else if (over) break
        else await new Promise<void>((r) => { wake = r; if (done || wholeSentences(all) > from) r() })
      }
      await writing
      return paragraphs(shown)
    } catch (e) {
      stop.abort()
      if (t.signal.aborted || !instead) throw e
      return prepared()
    }
  }

  // ---------------------------------------------------------------- the other ways in

  private async aside(t: Turn, s: State, idea: string | null): Promise<void> {
    const ex = this.files.exercise(t.page, s.now)!
    const move = 'aside'
    const met = standing(this.files.events).flatMap((e) => (e.type === 'step' && e.exercise === ex.id && e.next.id === s.id ? e.met : []))
    const [saved] = await this.files.record({ type: 'step', page: t.page, thread: t.thread, entry: t.entry, exercise: ex.id, verdict: 'aside', move, misconception: '', met: [], skipped: [], next: after(s, move, 'aside') })
    await this.reply(t, saved as StepEvent, ex, met, null, idea)
  }

  /** A straight answer. It counts as told when it hands over an idea that has not been shown. */
  private async direct(t: Turn, idea: string | null, fact: string | null, note = '', move: 'direct' | 'chat' = 'direct'): Promise<void> {
    const text = this.packet(t, move, { facts: fact ? [fact] : [], more: [note, t.drawing ? Message('length above a whiteboard', { text: P.quoted('board', t.drawing.slice(0, TEACHER.board)) }) : '', move === 'direct' ? this.pageOf(t) : ''].filter(Boolean) })
    // Before the first word is shown, so that stopping it halfway does not leave the answer read and not recorded.
    const told = idea && deriveRecord(this.files.events).get(idea)?.status !== 'shown' ? () => this.files.record(this.toldLine(t, idea, 'direct', null)) : undefined
    const parts = await this.streamed(t, text, [], null, '', told)
    if (!parts.length) throw new ModelError('failed')
    await this.files.say(t.page, t.thread, { text: parts, entry: t.entry, move: 'direct', exercise: null }, null)
    t.emit({ type: 'reply', parts })
  }

  /** The page under the box, for whoever answers. One without a word on it is said to be empty, or it would be taken for one that could not be read. */
  private pageOf(t: Turn): string {
    if (this.store.isChat(t.page) || this.store.withRole('week') === t.page) return ''
    const { title, text } = this.store.read(t.page), all = withDrawings(text, this.boards), name = P.quoted('title', title.replace(/\s+/g, ' ').trim() || '(untitled)')
    if (!all.trim()) return t.drawing ? '' : Message('an empty page', { name })
    return Message('the page they are on', { name, text: P.quoted('page', all.slice(0, TEACHER.page)), more: all.length > TEACHER.page ? `\n${Message('the page goes on')}` : '' })
  }

  /** A claim typed with no question open. Only a known wrong answer gets a reply, and nothing is recorded yet. */
  private async assertion(t: Turn, idea: string): Promise<boolean> {
    const lesson = this.files.lesson(t.page)
    const id = lesson.chain.find((x) => ideasOf(lesson.exercises[x]!).includes(idea))
    if (!id || !teaches(lesson) || this.readOnly(t.page) || this.session(t.page)) return false
    const ex = lesson.exercises[id]!
    const g = await this.models.json({ role: 'grader', system: P.GRADER, text: P.graderMsg(ex, [], '(nothing)', t.text), signal: t.signal }, Graded)
    if (!ex.rubric.wrong.some((w) => w.id === g.wrong)) return false
    const s: State = { ...open(this.fresh(t, 'lesson', lesson.version, lesson.chain.slice(lesson.chain.indexOf(id) + 1)), id), asked: true }
    await this.begin(t, s, ['Before I respond, what makes that feel right?'], 'ask_reason')
    return true
  }

  /** "Test me": the idea most worth checking, of the topic they name, of this page's lesson, or else of everything. */
  private async testMe(t: Turn, topic: string | null = null): Promise<void> {
    if (this.readOnly(t.page)) return this.test(t, '')
    const here = teaches(this.files.lesson(t.page)) ? t.page : null
    const pick = this.plans.pick(t.page, topic ?? here)
    if (pick) return this.put(t, pick.ask, (topic ?? here) ? [] : [pick.why])
    const sheet = this.plans.sheetFor(topic ?? here)
    if (sheet && !here) return this.tellThem(t, [await this.practice.called(t, sheet)])
    if (topic && topic !== here) return this.tellThem(t, ['Nothing there needs a test now.'])
    if (!here && this.plans.around().topics.some((x) => x.ideas.length)) return this.tellThem(t, ['Nothing needs a test now.'])
    return this.leftOver(t, this.session(t.page))
  }
  /** One question as a test of its own. */
  private async put(t: Turn, id: string, lead: string[]): Promise<void> {
    const [from, own] = id.includes('/') ? id.split('/') as [string, string] : [t.page, id]
    const had = this.files.lastAsked(from).has(own)
    await this.begin(t, { ...open(this.fresh(t, 'retest', this.files.lesson(from).version, []), id), casesAdded: true }, [[...lead, had ? AGAIN : CASE].join(' '), this.files.exercise(t.page, id)!.prompt])
  }

  /** "Next question". One that was left without an answer comes back after the others, so the lesson never runs out unanswered. */
  private async goOn(t: Turn, s: State | null): Promise<void> {
    // Sent while Meno was still busy: the next question has just arrived, and nobody has seen it yet.
    if (s?.now && s.now !== t.seen) return
    if (!s && this.readOnly(t.page)) return this.test(t, '')
    const ex = s && this.files.exercise(t.page, s.now)
    const next = ex ? this.advance(s, ex, []) : this.lessonFrom(t)
    const now = this.files.exercise(t.page, next?.now ?? null)
    if (next && now) return this.begin(t, { ...next, thread: t.thread }, [...(now.kind === 'case' ? [CASE] : []), now.prompt])
    if (s?.mode === 'teach' && ex) return this.tellThem(t, ['This is the last one left.', ex.prompt])
    // On a page of notes there is a next question only while they are being tested there.
    const last = this.files.events.findLast((e) => e.type === 'session' && e.next.page === t.page)
    if (teaches(this.files.lesson(t.page)) || (last?.type === 'session' && last.next.mode !== 'adhoc' && last.next.mode !== 'teach') || this.store.withRole('week') === t.page || this.store.isChat(t.page)) return this.testMe(t)
    return this.leftOver(t, s)
  }
  /** "Start", or "ready". A question that is open is asked again, and not passed over. */
  private async start(t: Turn, s: State | null, topic = ''): Promise<void> {
    const named = topic ? await this.lessonOn(t, topic) : null
    if (named && named !== t.page) return this.opened(t, named)
    if (s?.now && s.now !== t.seen) return
    const lesson = this.files.lesson(t.page)
    const ex = s && !this.loose(s) ? this.files.exercise(t.page, s.now) : null
    if (ex) return this.tellThem(t, [ex.prompt])
    const making = lesson.made && !teaches(lesson) ? this.lessons?.making(t.page) : null
    if (making) return this.tellThem(t, [making.of ? 'This lesson is still being made.' : making.step])
    if (!teaches(lesson)) {
      const [one, more] = this.store.all().filter((p) => teaches(this.files.lesson(p.id)))
      if (topic || !one) return this.tellThem(t, [topic ? `There is no lesson on ${topic}. Say “teach me ${topic}” and we go through it here.` : 'There is no lesson here to start.'])
      return more ? this.tellThem(t, ['Which lesson? Open it from the sidebar, or say its name.']) : this.opened(t, one.id)
    }
    if (this.readOnly(t.page)) return this.tellThem(t, ['The lesson is on this page. Ask me about anything in it, or say “test me” and I open questions on it in Practice.'])
    if (s) await this.files.record({ type: 'closed', session: s.id })
    return this.goOn(t, null)
  }
  /** Its first question stands ready under the text. One already begun is opened as it was left. */
  private async opened(t: Turn, page: string): Promise<void> {
    if (!this.readOnly(page) && teaches(this.files.lesson(page)) && (page !== t.page || !this.session(page))) {
      const there: Turn = { ...t, page, thread: page === t.page ? t.thread : newId('t'), emit: page === t.page ? t.emit : () => {} }
      const first = this.session(page) ? null : this.lessonFrom(there)
      const ask = this.files.exercise(page, first?.now ?? null)
      if (first && ask) { await this.begin(there, first, this.opens(page, ask)); this.changed(page) }
    }
    t.emit({ type: 'open', page })
  }
  /** The lesson's own questions that were never put to them. */
  private lessonFrom(t: Turn): State | null {
    const lesson = this.files.lesson(t.page)
    const asked = this.files.asked(t.page)
    const [now, ...rest] = teaches(lesson) ? lesson.chain.filter((id) => !asked.has(id)) : []
    return now ? open(this.fresh(t, 'lesson', lesson.version, rest), now) : null
  }
  /** Every question has been asked. The ones passed over come round again, the longest ago first. */
  private async leftOver(t: Turn, s: State | null): Promise<void> {
    const lesson = this.files.lesson(t.page)
    const steps = standing(this.files.events).filter((e): e is StepEvent => e.type === 'step' && e.page === t.page)
    const done = new Set(steps.flatMap((e) => (e.move === 'confirm' || e.move === 'tell' || e.move === 'ladder_tell' ? [e.exercise, ...e.skipped] : [])))
    const last = new Map(this.files.turns(t.page).flatMap((u, i) => (u.asks ? [[u.asks, i] as const] : [])))
    const [id] = [...last.keys()].filter((x) => lesson.exercises[x] && !done.has(x) && x !== s?.now).sort((a, b) => last.get(a)! - last.get(b)!)
    if (id) {
      const ex = lesson.exercises[id]!
      const test = ex.kind !== 'question'
      // Whoever had a hint on it before has had one now too, so a right answer does not count as found alone.
      const helped = steps.some((e) => e.exercise === id)
      return this.begin(t, { ...open(this.fresh(t, test ? 'retest' : 'lesson', lesson.version, []), id), hints: Number(helped), casesAdded: true }, ['You skipped this one earlier.', ex.prompt])
    }
    const current = s && !this.loose(s) ? this.files.exercise(t.page, s.now) : null
    if (current) return this.tellThem(t, ['This is the last one left.', current.prompt])
    if (s) await this.files.record({ type: 'closed', session: s.id })
    if (!teaches(lesson)) return this.tellThem(t, ['There are no questions on this page.'])
    const shown = this.leastSecure(lesson.ideas, deriveRecord(this.files.events)).every((i) => deriveRecord(this.files.events).get(i)?.status === 'shown')
    return this.tellThem(t, [shown ? 'You have shown everything on this page.' : 'You have been through every question on this page.'])
  }

  /** "That was a note": the reading is taken back, and what it wrote in the record with it. */
  private async retake(t: Turn): Promise<void> {
    const mine = this.files.turns(t.page).filter((u) => u.by === 'me' && u.entry && u.entry !== t.entry && !this.files.events.some((e) => e.type === 'void' && e.entry === u.entry)).reverse()
    const replied = (entry: string) => this.files.turns(t.page).some((u) => u.by === 'meno' && u.entry === entry)
    // The newest one that something was made of. A line that was only kept is a note already.
    const entry = (mine.find((u) => replied(u.entry!) || this.files.events.some((e) => 'entry' in e && e.entry === u.entry)) ?? mine[0])?.entry
    if (!entry) return
    await this.files.took(entry, { retaken: 'note' })
    // If it opened the conversation, that is over. Otherwise the question on the screen is still the open one.
    const s = this.session(t.page)
    const opened = s && this.files.events.find((e) => e.type === 'session' && e.next.id === s.id)
    await this.files.record({ type: 'void', entry, reason: 'that was a note' }, ...(s && opened?.type === 'session' && opened.entry === entry ? [{ type: 'closed' as const, session: s.id }] : []))
    const where = await this.notes.retaken(entry)
    const above = this.files.turns(t.page).some((u) => u.by === 'meno' && u.entry === entry && !u.removed)
    const parts = [`Got it. It is a note now${where ? `, ${where}` : ''}${above ? ', and you can remove my reply above' : ''}.`]
    await this.files.say(t.page, t.thread, { text: parts, entry: t.entry, move: 'line', exercise: null }, null)
    t.emit({ type: 'reply', parts })
  }

  /** "Wait, what?" An explanation starts again in smaller steps and ends in a small question, which it does not in a lesson. A question is asked more simply. */
  private async smaller(t: Turn, turn: string): Promise<void> {
    const { turn: u, thread } = this.find(t.page, turn)
    const s = this.session(t.page)
    const explains = EXPLAINS.has(u.move ?? '')
    const about = this.files.exercise(t.page, (explains ? u.exercise : (s?.now ?? u.exercise)) ?? null)
    await this.files.record({ type: 'wait_what', page: t.page, exercise: about?.id ?? null, lesson: this.files.lesson(t.page).version })
    if (!explains) {
      if (!s || !about) return
      const [saved] = await this.files.record({ type: 'step', page: t.page, thread: s.thread, entry: t.entry, exercise: about.id, verdict: null, move: 'smaller', misconception: '', met: [], skipped: [], next: after(s, 'smaller', null) })
      return this.reply(t, saved as StepEvent, about, [])
    }
    const state = s ?? this.fresh({ ...t, thread, text: textOf(u.text).slice(0, 200) }, 'adhoc', 0, [])
    const later = s ? [...this.files.laterPoints(s), ...(this.files.exercise(t.page, s.now)?.kind === 'question' ? this.files.exercise(t.page, s.now)!.rubric.essential : [])].map((p) => p.text) : []
    const quiet = !s && this.readOnly(t.page)
    const packet = this.packet(t, quiet ? 'again' : 'restart', { ex: about ?? undefined, withheld: later, more: [Message('they did not follow', { words: P.quoted('page', textOf(u.text)) })] })
    // Written whole: the question at the end only counts if its marking came with it.
    t.emit({ type: 'writing' })
    const whole = await this.models.run({ role: 'teacher', system: P.TEACHER, text: packet, signal: t.signal }).catch((e: unknown) => { if (e instanceof ModelError && e.why !== 'cancelled' && about) return ''; throw e })
    const [words = '', raw = ''] = spoken(whole).split(/\n\s*={3,}\s*\n/)
    const parts = paragraphs(words).filter((p) => !P.PRAISE.test(p))
    const made = quiet ? undefined : (() => { try { return Made.safeParse(JSON.parse(/\{[\s\S]*\}/.exec(raw)?.[0] ?? '')).data } catch { return undefined } })()
    const bad = !parts.length || (later.length > 0 && (await this.tells(t, later, parts.join('\n')).catch((e: unknown) => { if (e instanceof ModelError && e.why !== 'cancelled') return true; throw e })))
    if (bad || !made) {
      const said = bad ? [about?.answer ?? textOf(u.text)] : parts
      const ask = s && this.files.exercise(t.page, s.now)
      const out = [...said, ...(ask ? [ask.prompt] : [])]
      await this.files.say(t.page, thread, { text: out, entry: t.entry, move: 'restart', exercise: about?.id ?? null, asks: s?.now ?? null }, s?.id ?? null)
      t.emit({ type: 'reply', parts: out })
      return
    }
    const idea = about ? ideasOf(about)[0]! : null
    const ex = this.exerciseFrom({ ...made, prompt: parts.at(-1)!, extra: [] }, idea ?? newId('k'))
    await this.files.putLesson(t.page, (l) => ({ ...l, adhoc: { ...l.adhoc, [state.id]: [...(l.adhoc[state.id] ?? []), ex] } }))
    await this.files.record({ type: 'session', entry: t.entry, next: { ...open(after(state, 'restart', null), ex.id), thread, returnTo: s?.now ?? null } })
    await this.files.say(t.page, thread, { text: parts, entry: t.entry, move: 'restart', exercise: ex.id, asks: ex.id }, state.id)
    t.emit({ type: 'reply', parts })
    this.proof(t.page, [ex])
  }
  private exerciseFrom(l: z.infer<typeof Link>, idea: string): Exercise {
    const points = (kind: string, a: string[]) => a.map((text, i) => ({ id: `${kind}${i + 1}`, idea, text }))
    return Exercise.parse({ id: newId('x'), kind: 'question', checked: false, proofed: false, prompt: l.prompt, rubric: { essential: points('e', l.essential), extra: points('x', l.extra), wrong: points('w', l.wrong) }, askBack: l.askBack, hints: l.hints, answer: l.answer })
  }

  /** A question no lesson covers: a small chain is written on the spot. Its first question shows as soon as it exists. */
  private async adhoc(t: Turn, about: string | null, course: { text: string; opened: string } | null = null): Promise<void> {
    const s: State = { ...this.fresh(t, course ? 'teach' : 'adhoc', 0, []), ...(course && { opened: course.opened }) }
    const idea = about ?? newId('k')
    let head: z.infer<typeof Head> | null = null
    const made: Exercise[] = []
    let read = 0
    let begun: Promise<void> | null = null, seen = ''
    const over = () => { if (this.reading.get(t.page) === t.entry) this.reading.delete(t.page) }
    const lines = (text: string, all: boolean) => {
      const rows = text.split('\n')
      for (; read < rows.length - Number(!all); read++) {
        let j: unknown
        try { j = JSON.parse(rows[read]!) } catch { continue }
        if (!head) { head = Head.safeParse(j).data ?? null; if (head) continue }
        const link = Link.safeParse(j).data
        if (link && made.length < (course ? STEPS : LINKS)) made.push(this.exerciseFrom(link, idea))
      }
      if (made.length && !begun) {
        const first = made[0]!
        begun = this.files.putLesson(t.page, (l) => ({ ...l, adhoc: { ...l.adhoc, [s.id]: [first] } })).then(() => this.begin(t, open(s, first.id), [head?.lead ?? '', first.prompt].filter(Boolean)))
        begun.catch(() => {})
      }
      // The first question is read while the rest of its line, which they do not see, is still being written.
      if (!all && !begun && head && !t.signal.aborted) {
        const parts = [head.lead ?? '', promptSoFar(rows.at(-1)!)].filter(Boolean)
        if (parts.length && parts.join('\n') !== seen) { seen = parts.join('\n'); if (parts.at(-1) !== head.lead) this.reading.set(t.page, t.entry); t.emit({ type: 'text', parts }) }
      }
    }
    let first: () => void = () => {}
    const started = new Promise<void>((r) => { first = r })
    t.emit({ type: 'writing' })
    const writing = (async () => {
      lines(await this.models.run({ ...(course ? { role: 'course', system: P.COURSE, text: course.text } : { role: 'chain', system: P.CHAIN, text: [P.quoted('learner', t.text.slice(0, TEACHER.typed)), this.pageOf(t)].filter(Boolean).join('\n\n') }), signal: t.signal, onText: (x) => { lines(x, false); if (begun) first() } }), true)
    })()
    writing.then(first, first)
    await started
    if (!begun) { over(); await writing; return this.direct(t, about, null) }
    try { await begun } finally { over() }
    // What they say now is taken at once. The rest is written behind it, and an answer waits for that, because what comes next is in it.
    let put: Promise<void> | null = null
    const rest = () => (put ??= writing.catch((e: unknown) => { if (!(e instanceof ModelError)) throw e }).then(() => this.settled(t, s, about, head, made, idea)))
    this.rests.set(s.id, rest)
    const behind = writing.catch(() => {}).then(() => { const p = (this.queues.get(t.page) ?? Promise.resolve()).then(rest); this.queues.set(t.page, p.catch(() => {})); return p }).catch((e: unknown) => console.error('steps:', (e as Error).message)).finally(() => { this.rests.delete(s.id); this.behind.delete(behind) })
    this.behind.add(behind)
  }
  /** The steps after the first, by the session they belong to, while they are being written. */
  private readonly rests = new Map<string, () => Promise<void>>()
  private async settled(t: Turn, s: State, about: string | null, head: unknown, made: Exercise[], id: string): Promise<void> {
    let idea = id
    if (!this.store.has(t.page)) return
    // The same idea under another name must not become two.
    const candidate = head as z.infer<typeof Head> | null
    if (!about && candidate && this.files.ideas.length) {
      const same = await this.models.json({ role: 'identity', system: P.IDENTITY, text: P.identityMsg(candidate.statement, this.files.ideas) }, z.object({ same: z.string().nullable() })).then((r) => this.files.ideas.find((i) => i.id === r.same)?.id, () => undefined)
      if (same) { for (const p of made.flatMap((x) => [...x.rubric.essential, ...x.rubric.extra, ...x.rubric.wrong])) p.idea = same; idea = same }
    }
    const own = candidate && !this.files.ideas.some((i) => i.id === idea) ? { id: idea, label: candidate.label, statement: candidate.statement, home: null, prereqs: [], createdBy: 'adhoc', createdAt: new Date(this.now()).toISOString() } : null
    await this.files.putLesson(t.page, (l) => ({ ...l, adhoc: { ...l.adhoc, [s.id]: made }, ...(own && { adhocIdeas: { ...l.adhocIdeas, [s.id]: own } }) }))
    const now = this.session(t.page)
    if (now?.id === s.id) await this.files.record({ type: 'session', entry: t.entry, next: { ...now, chain: made.slice(1).map((x) => x.id) } })
    this.proof(t.page, made)
  }
  /** Nobody checked these when they were written. Until this is done, or if it fails, only the plain lines stand in for them. */
  private proof(page: string, made: Exercise[]): void {
    const work = (async () => {
      for (const x of made) {
        const points = x.rubric.essential.map((p) => p.text)
        const lines = [x.prompt, x.askBack, ...x.hints]
        const r = await this.models.json({ role: 'proof', system: P.PROOF, text: P.proofMsg(points, lines) }, z.object({ gives: z.array(z.number()) }))
        const bad = (n: number) => r.gives.includes(n + 1) || (n > 0 && repeats(lines[n]!, points, x.prompt))
        const fine = x.hints.filter((_, i) => !bad(i + 2))
        const done: Exercise = { ...x, proofed: true, gives: bad(0), askBack: bad(1) ? P.PLAIN.ask_back : x.askBack, hints: [fine[0] ?? P.PLAIN.hint_1, fine[1] ?? P.PLAIN.hint_2] }
        await this.files.putLesson(page, (l) => ({ ...l, adhoc: Object.fromEntries(Object.entries(l.adhoc).map(([k, a]) => [k, a.map((y) => (y.id === x.id ? done : y))])) }))
      }
    })().catch(() => {}).finally(() => { this.behind.delete(work) })
    this.behind.add(work)
  }

  /** The login is at its limit, so nothing can read an answer. The lesson's own hints and answer still work. */
  private withoutGrader(t: Turn, ex: Exercise, e: ModelError): void {
    const test = ex.kind !== 'question'
    const until = e.until ? `until ${new Date(e.until).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' })}` : 'for now'
    t.emit({ type: 'line', text: test ? `Meno can’t test you ${until}. Your Claude login is at its limit.` : `Meno can’t read answers ${until}. The hints and the answer are still here: type “hint” or “just tell me”.` })
  }
}
