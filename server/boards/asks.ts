/**
 * An ask typed or said on a whiteboard. Code settles what kind it is and what it may change. The model draws, and every
 * operation it writes is checked before it is sent. Words go under the board and into the conversation, never onto the board.
 */
import { joined } from '../traces/record.ts'
import { spoken } from '../../shared/diagram.ts'
import { z } from 'zod'
import type { BoxEvent } from '../../shared/api.ts'
import { isMark, passes, permits, type Profile, type Scene } from '../../shared/board/ask.ts'
import { OpParser, type LiveOp, type MarkOp } from '../../shared/board/ops.ts'
import { paragraphs } from '../../shared/math.ts'
import type { Files } from '../learn/files.ts'
import type { Turn as Side } from '../side.ts'
import { ModelError, type Gateway } from '../learn/gateway.ts'
import type { Store } from '../store.ts'
import type { Boards } from './files.ts'
import type { Looks } from './looks.ts'
import * as P from './prompts.ts'
import { CHAT, SURE, WHITEBOARD } from '../settings.ts'

const Sorted = z.object({ as: z.enum(['answer', 'draw', 'trace', 'edit', 'holes', 'notes', 'clean', 'erase', 'keep', 'pin', 'undo', 'redo', 'other']), wonders: z.boolean().nullish(), about: z.string().nullish(), confidence: z.number().nullish() })
const Hole = z.object({ ask: z.string().min(1).max(600), ids: z.array(z.string()).max(12).default([]) })
const Found = z.object({ holes: z.array(Hole).max(WHITEBOARD.holes) })
const Settled = z.object({ wants: z.enum(['reply', 'next', 'stop', 'else']).nullish(), say: z.string().max(1200).nullish(), done: z.boolean().nullish() }).refine((r) => (r.wants ?? 'reply') !== 'reply' || !!r.say?.trim())
/** What the browser does by itself, with no model. */
const ACTS = { clean: 'clean', erase: 'erase', keep: 'keep', pin: 'note', undo: 'undo', redo: 'redo' } as const
type Hole = z.infer<typeof Hole>
type Holes = { at: number; now: Hole; left: Hole[]; talk: string[]; tries: number }

/** A talk nobody has answered for this long is over. */
const HOLES_MS = WHITEBOARD.over
/** How much of the page around a drawing goes with an ask, on each side of it. */
const AROUND = WHITEBOARD.around
const ABOUT = SURE.about
/** In a talk with a persona they may speak for minutes at a time. */
const TYPED = CHAT.typed

/** What was looked at for a reply, which is kept with it. */
export type Looked = Pick<Side, 'steps' | 'bits'>
export type Persona = { text: string; before: string | null; minutes: number }
export type BoardTurn = { entry: string; page: string; thread: string; text: string; signal: AbortSignal; emit: (e: BoxEvent) => void; before: string | null; /** Whether files of theirs may be read for it. */ files: boolean; /** Who answers here, when that is not Meno, and what was said with it. */ persona?: Persona | undefined; /** Where its words go, when that is not a reply of their own. */ told?: (parts: string[], looked: Looked) => Promise<void> }
export type Hooks = {
  /** An answer has just handed over this idea. */
  told: (t: BoardTurn, idea: string) => Promise<unknown>
  /** Make a page of notes from a board. Null while this copy of Meno cannot. */
  notes: ((from: { page: string; title: string; digest: string; talk: string; signal: AbortSignal; entry: string }) => Promise<string>) | null
}

export class BoardAsks {
  private readonly holes = new Map<string, Holes>()
  constructor(private readonly store: Store, private readonly files: Files, private readonly models: Gateway, private readonly boards: Boards, private readonly hooks: Hooks, private readonly now: () => number, private readonly them: { card(teaching?: boolean): string; pictures(): 'off' | 'on' | null }, private readonly looks: Looks) {}

  warm(persona: string | null): void { this.models.warm(persona === null ? { board: P.BOARD, sorter: P.SORT } : { board: P.boardAs(persona), sorter: P.SORT_AS }, persona !== null) }

  /** True when it has been dealt with here. False when it is for the teacher, who gets the board to read. `question`: one that waits for their answer. */
  async take(t: BoardTurn, scene: Scene, question: string | null): Promise<boolean> {
    if (t.persona) this.holes.delete(scene.board)
    const open = this.open(scene.board)
    // While a hole is open, what they type is about it, unless whoever reads it says that it is not.
    if (open && (await this.reply(t, scene, open))) return true
    let s: z.infer<typeof Sorted>
    const ideas = this.files.ideas.map((i) => ({ id: i.id, statement: i.statement }))
    try { s = await this.models.json({ role: 'sorter', system: t.persona ? P.SORT_AS : P.SORT, text: P.sortMsg(t.text.slice(0, 4000), this.read(scene), ideas, t.before, question), signal: t.signal }, Sorted) } catch (e) {
      // Without a sorter, whatever was typed at a board with something on it is about that, unless a question waits.
      if (!(e instanceof ModelError) || e.why === 'cancelled' || (!question && e.why !== 'timeout' && e.why !== 'failed')) throw e
      s = { as: t.persona || (scene.items.length && !question) ? 'answer' : 'other' }
    }
    // Whoever they talk with there looks for the weak spots in its own way.
    if (t.persona && s.as === 'holes') s.as = 'answer'
    if (s.as === 'other') { this.holes.delete(scene.board); return false }
    await this.took(t, s.as)
    // None of these ends the holes.
    if (s.as in ACTS) { t.emit({ type: 'act', act: ACTS[s.as as keyof typeof ACTS] }); return true }
    this.holes.delete(scene.board)
    if (s.as === 'notes') { await this.toNotes(t, scene); return true }
    if (s.as === 'holes') { await this.poke(t, scene); return true }
    // Someone who wants no pictures gets one only where they ask for it, and a question is answered in words.
    const as = s.as === 'draw' && s.wonders && this.them.pictures() === 'off' ? 'answer' : (s.as as Profile)
    const about = !t.persona && (s.confidence ?? 1) >= ABOUT && ideas.some((i) => i.id === s.about) ? s.about! : null
    await this.turn(t, scene, as, about)
    return true
  }
  /** Whatever it was, the persona has something to say to it. */
  speak(t: BoardTurn, scene: Scene): Promise<void> { return this.turn(t, scene, 'answer', null) }
  /** What is on the board, in words, for a model that does not draw. */
  read(scene: Scene): string {
    try { return this.boards.digest(scene.board) || scene.items.flatMap((i) => (i.text ? [i.text] : [])).join(', ') } catch { return '' }
  }
  private took(t: BoardTurn, what: string): Promise<void> { return this.files.took(t.entry, { takenAs: what === 'hole' ? 'answer' : what === 'answer' ? 'question' : 'drawing_ask', by: 'model', rule: what }) }
  /** `marks` helped this answer. They are kept with it, and not on the board. */
  private async say(t: BoardTurn, text: string, move: string, board = '', marks: MarkOp[] = [], looked: Looked = {}): Promise<void> {
    const parts = paragraphs(text)
    if (!parts.length && !marks.length) return
    if (t.told) return t.told(parts, looked)
    await this.files.say(t.page, t.thread, { text: parts, entry: t.entry, move, exercise: null, ...(marks.length && { marks: { board, ops: marks } }), ...looked }, null)
    if (parts.length) t.emit({ type: 'reply', parts })
  }

  /** The words of the page on both sides of a drawing in it. A page that is a whiteboard has none. */
  private around(page: string, board: string): string {
    const { text } = this.store.read(page)
    const at = text.indexOf(`](board:${board})`)
    return at < 0 ? '' : `${text.slice(Math.max(0, at - AROUND), at)}[the drawing]${text.slice(at).replace(/^[^\n]*/, '').slice(0, AROUND)}`.trim()
  }

  private async turn(t: BoardTurn, scene: Scene, mode: Profile, about: string | null): Promise<void> {
    // A persona may be one that draws by itself. Whether it is, it says. It still changes nothing of theirs.
    const profile = t.persona && mode === 'answer' ? 'draw' : mode
    const mine = new Map(scene.items.map((i) => [i.id, i.by === 'me']))
    const pointed = new Set(scene.meant ? scene.pointed : [])
    let marks = 0, words = ''
    const passing: MarkOp[] = []
    const known = { get marks() { return marks }, mine: (id: string) => mine.get(id) ?? null, pointed }
    const parser = new OpParser((op: LiveOp) => {
      if (op.op === 'say') { words = words ? `${words}\n\n${op.text}` : op.text; t.emit({ type: 'text', parts: paragraphs(words) }); return }
      if (!permits(profile, op, known)) return
      if (isMark(op)) marks++
      // What it has just drawn is its own to change.
      if ('id' in op && op.id && isMark(op) && op.op !== 'number') mine.set(op.id, true)
      if (op.op === 'graph') for (const n of op.nodes) mine.set(n.id, true)
      if (passes(profile) && (op.op === 'circle' || op.op === 'number')) passing.push(op)
      t.emit({ type: 'draw', profile, op })
    })
    let from = 0, last = 0
    const began = performance.now(), parts = P.boardParts(mode, t.text.slice(0, t.persona ? TYPED : 4000), scene, this.around(t.page, scene.board), t.persona ? t.persona.before : t.before, this.them.card(!t.persona), await this.looks.words(t), t.persona && P.timeText(t.persona.minutes)), look = this.looks.begin(t)
    t.emit({ type: 'writing' })
    try {
      await this.models.run({
        role: 'board', system: t.persona ? P.boardAs(t.persona.text) : P.BOARD, persona: !!t.persona, text: joined(parts), parts, from: began, signal: t.signal, fresh: true, on: look.on, onDid: look.did, ...(scene.image && { image: scene.image.png }),
        onText: (all) => {
          if (t.signal.aborted) return
          parser.push(all.slice(from))
          from = all.length
          const soon = parser.saying()
          if (soon) { t.emit({ type: 'text', parts: paragraphs(words ? `${words}\n\n${soon}` : soon) }); return }
          const p = profile === 'draw' ? parser.partial() : null
          if (p && performance.now() - last > 40) { last = performance.now(); t.emit({ type: 'stroke', profile, stroke: p }) }
        },
      })
      parser.end()
      look.over('failed')
    } catch (e) {
      look.over(t.signal.aborted ? 'stopped' : 'failed')
      // What it said before it was stopped stays said. With only a look at their files to show, it says that it was stopped.
      if (t.signal.aborted && !words && !t.told && look.kept().steps) { words = 'Stopped.'; t.emit({ type: 'text', parts: [words] }) }
      if (words || passing.length) await this.say(t, words, 'board', scene.board, passing, look.kept())
      throw e
    }
    if (about && words) await this.hooks.told(t, about)
    if (words || passing.length) await this.say(t, words, 'board', scene.board, passing, look.kept())
    else if (!marks && !parser.count) throw new ModelError('failed')
  }

  /** They want something drawn on the board they are looking at. */
  drawOn(t: BoardTurn, scene: Scene): Promise<void> { return this.turn(t, scene, 'draw', null) }
  /** Draw on a new board, which has just been put in a page. */
  draw(t: BoardTurn, board: string): Promise<void> {
    const view = { x: 0, y: 0, w: 1100, h: 620 }
    return this.turn(t, { board, items: [], omitted: 0, view, pointed: [], meant: false, pointer: null, ring: null, recent: [], free: [view], image: null }, 'draw', null)
  }

  // ---------------------------------------------------------------- poke holes

  private open(board: string): Holes | null {
    const h = this.holes.get(board)
    if (h && this.now() - h.at > HOLES_MS) { this.holes.delete(board); return null }
    return h ?? null
  }
  private image(scene: Scene) { return scene.image ? { image: scene.image.png } : {} }
  /** The whole list is asked for once. The holes come out one at a time. */
  private async poke(t: BoardTurn, scene: Scene): Promise<void> {
    if (!scene.items.length) return this.say(t, 'There is nothing on the board yet.', 'line')
    t.emit({ type: 'writing' })
    const { holes } = await this.models.json({ role: 'holes', system: P.HOLES, text: P.findMsg(scene, this.around(t.page, scene.board), this.them.card()), signal: t.signal, ...this.image(scene) }, Found)
    const [now, ...left] = holes
    if (!now) return this.say(t, 'I can’t find one.', 'hole')
    this.holes.set(scene.board, { at: this.now(), now, left, talk: [], tries: 0 })
    await this.say(t, `One hole. ${now.ask}`, 'hole', scene.board, this.ring(t, scene, now))
  }
  private ring(t: BoardTurn, scene: Scene, h: Hole): MarkOp[] {
    const ids = h.ids.filter((id) => scene.items.some((i) => i.id === id))
    if (!ids.length) return []
    const op: MarkOp = { op: 'circle', ids }
    t.emit({ type: 'draw', profile: 'holes', op })
    return [op]
  }
  /** False when it has nothing to do with the hole. */
  private async reply(t: BoardTurn, scene: Scene, h: Holes): Promise<boolean> {
    t.emit({ type: 'writing' })
    const r = await this.models.json({ role: 'holes', system: P.HOLES, text: P.replyMsg(scene, h.now.ask, h.talk, t.text.slice(0, 4000), this.them.card()), signal: t.signal, ...this.image(scene) }, Settled), wants = r.wants ?? 'reply'
    if (wants === 'else') return false
    await this.took(t, 'hole')
    if (wants === 'stop') { this.holes.delete(scene.board); return true }
    const out = wants === 'reply' ? r.say! : ''
    if (wants === 'reply' && !r.done && h.tries < 1) {
      this.holes.set(scene.board, { ...h, at: this.now(), tries: h.tries + 1, talk: [...h.talk, `Learner: ${t.text.slice(0, 1000)}`, `Meno: ${out}`] })
      await this.say(t, out, 'hole')
      return true
    }
    const [now, ...left] = h.left
    if (!now) { this.holes.delete(scene.board); await this.say(t, [out, 'That is all I can find.'].filter(Boolean).join('\n\n'), 'hole'); return true }
    this.holes.set(scene.board, { at: this.now(), now, left, talk: [], tries: 0 })
    await this.say(t, [out, now.ask].filter(Boolean).join('\n\n'), 'hole', scene.board, this.ring(t, scene, now))
    return true
  }
  /** The hole that is still open, for whoever writes the notes. */
  openHole(board: string): string | null { return this.open(board)?.now.ask ?? null }

  private async toNotes(t: BoardTurn, scene: Scene): Promise<void> {
    if (!this.hooks.notes) { t.emit({ type: 'line', text: 'Meno can’t do that yet.' }); return }
    const talk = t.persona?.before ?? this.files.turns(t.page).filter((u) => !u.removed && u.entry !== t.entry).slice(-20).map((u) => `${u.by === 'me' ? 'Learner' : 'Meno'}: ${Array.isArray(u.text) ? u.text.join('\n') : u.text}`).join('\n')
    // Asked in a chat, the notes are of the whiteboard and not of the chat.
    const home = this.store.isChat(t.page) ? this.store.pageIds().find((p) => this.store.boardOf(p) === scene.board) ?? t.page : t.page
    const page = await this.hooks.notes({ page: home, title: this.store.read(home).title, digest: this.read(scene), talk, signal: t.signal, entry: t.entry })
    t.emit({ type: 'open', page, made: true })
  }
}

/** The drawings in a page's text, in words, for a model that reads the page. */
export const withDrawings = (text: string, boards: Boards): string =>
  spoken(text).replace(/^!\[([^\]]*)\]\(board:(b_\w+)\)(?:\{[^}\n]*\})?$/gm, (whole, label: string, id: string) => {
    try { const d = boards.digest(id); return d ? `[A drawing${label ? ` called "${label}"` : ''}:\n${d}\n]` : `[An empty drawing]` } catch { return whole }
  })
