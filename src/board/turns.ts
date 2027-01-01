/**
 * What Meno is saying and drawing, for each board. A board can be left in the middle of it: the rest waits here, and is drawn when the
 * board is on the screen again.
 */
import type { BoxEvent, Step } from '../../shared/api.ts'
import type { MarkOp } from '../../shared/board/ops.ts'
import type { Id } from '../../shared/board/types.ts'
import { api } from '../api.ts'
import { passes, type Profile } from '../../shared/board/ask.ts'
import { clean } from './clean.ts'
import { Drawing, eraseMarks } from './draw.ts'
import { commit, env, undoAction, redoAction } from './actions.ts'
import { remove } from './commands.ts'
import { answered, asked, keepMarks, noteReply, remember } from './reply.ts'
import { getState, setState } from './store.ts'

type Turn = {
  drawing: Drawing | null
  /** What the ask pointed at. */
  about: Id[]
  entry: string | null
  /** What was asked, and what has been said to it so far. */
  asked: string
  parts: string[]
  /** What was looked at for it. */
  steps: Step[]
  /** What was marked for the answer. */
  marks: MarkOp[]
  /** There were marks on the board when it was asked. */
  marked: boolean
  /** Set once all of it has arrived: done when all of it is drawn. */
  ended: Promise<void> | null
}
/** What came while the board was away, in order. An ask in it begins a turn of its own. */
type Later = BoxEvent | 'over' | { asked: string }
const waiting = new Map<string, Later[]>()
const wait = (board: string, e: Later) => { const l = waiting.get(board); if (l) l.push(e); else waiting.set(board, [e]) }
type Shown = { board: string; left: Promise<void>; leave: () => void }
const turns = new Map<string, Turn>()
let shown: Shown | null = null

const turnOf = (board: string): Turn => { let t = turns.get(board); if (!t) turns.set(board, t = { drawing: null, about: [], entry: null, asked: '', parts: [], steps: [], marks: [], marked: false, ended: null }); return t }
function begin(board: string, words: string): void {
  const had = turns.get(board)
  if (had?.ended) { had.drawing?.stop(); turns.delete(board) }
  Object.assign(turnOf(board), { asked: words, marked: getState().passing.length > 0 })
  asked(words)
}
/** New boards that Meno draws on for a chat, until they are first on the screen here; those of which more is still to come; and those that another tab takes care of. */
const made = new Set<string>(), going = new Set<string>(), elsewhere = new Set<string>()
export const drawsOn = (board: string): void => { made.add(board); going.add(board) }
/** More comes for a board that has something on it already. This tab puts it there, also when it is opened only later. */
export const addsTo = (board: string): void => { void api.undrawn(board).catch(() => {}) }
/** Something is being asked here. What was said before makes room for it. */
export const asking = (board: string, words: string): void => { if (shown?.board === board && !waiting.has(board)) begin(board, words); else wait(board, { asked: words }) }
export const about = (board: string, ids: Id[]): void => { turnOf(board).about = ids }
/** When what was asked last on this board is all there, or the board has been left. */
export const settled = async (board: string): Promise<void> => { const t = turns.get(board); if (t?.ended && shown?.board === board) await Promise.race([t.ended, shown.left]) }

const tell = (t: Turn) => setState((s) => ({ reply: { entry: t.entry, asked: t.asked, parts: t.parts, steps: t.steps, drew: !!t.drawing, at: s.reply?.at ?? 0 } }))
function say(t: Turn, parts: string[]): void {
  t.parts = parts
  tell(t)
}
/** From the first mark on it is plain to see that it goes on. */
const drawing = (t: Turn, profile: Profile): Drawing => { if (!t.drawing) { t.drawing = new Drawing(profile, t.about, t.entry ?? undefined); if (t.steps.length) tell(t) } return t.drawing }
const keep = (board: string, t: Turn) => remember(board, { entry: t.entry, parts: t.parts, marks: t.marks })
async function carry(on: Shown, e: BoxEvent | 'over'): Promise<void> {
  const t = turnOf(on.board)
  if (e === 'over') {
    // It stays known until its last mark is drawn: the board may be left before that.
    t.ended ??= (async () => { await t.drawing?.end(); if (t.drawing) void api.drawn(on.board).catch(() => {}); if (turns.get(on.board) === t) { turns.delete(on.board); if (shown === on) answered() } })()
    return t.ended
  }
  if (e.type === 'entry') { t.entry = e.entry; setState((s) => ({ reply: s.reply && { ...s.reply, entry: e.entry } })) }
  else if (e.type === 'text' || e.type === 'reply') { say(t, e.parts); keep(on.board, t) }
  else if (e.type === 'steps') { t.steps = e.steps; tell(t) }
  else if (e.type === 'line') say(t, [e.text])
  else if (e.type === 'draw') {
    if (passes(e.profile) && (e.op.op === 'circle' || e.op.op === 'number')) { t.marks.push(e.op); keep(on.board, t) }
    drawing(t, e.profile).op(e.op)
  }
  else if (e.type === 'stroke') drawing(t, e.profile).stroke(e.stroke)
  else if (e.type === 'act') {
    if (e.act === 'erase') { if (!eraseMarks() && !t.marked) say(t, ['There are none.']) }
    else if (e.act === 'keep') { if (!keepMarks()) say(t, ['There are no marks to keep.']) }
    else if (e.act === 'note') { if (!noteReply()) say(t, ['There is nothing to put there.']) }
    else if (e.act === 'clean') {
      const s = getState()
      if (!clean(s.selectionDeliberate ? s.selection : null)) say(t, ['Nothing to clean.'])
    }
    else if (!(e.act === 'undo' ? undoAction() : redoAction())) say(t, [`Nothing to ${e.act}.`])
  }
}
/** Something for a board out of a reply. `over` ends the turn, and is done when all of it is on the board, or the board was left. */
export function take(board: string, e: BoxEvent | 'over'): Promise<void> {
  if (e === 'over') going.delete(board)
  if (elsewhere.has(board)) { if (e === 'over') elsewhere.delete(board); return Promise.resolve() }
  // What came before it goes first.
  if (shown?.board !== board || waiting.has(board)) {
    // Nothing waits for a turn that brought nothing.
    if (e !== 'over' || turns.has(board) || waiting.has(board)) wait(board, e)
    return Promise.resolve()
  }
  return Promise.race([carry(shown, e), shown.left])
}
/** The board is on the screen, and its file has been read. */
export function show(board: string): void {
  let leave = () => {}
  const left = new Promise<void>((r) => { leave = r })
  const on = shown = { board, left, leave }
  const t = turns.get(board)
  if (t) {
    // What it had said before the board was left is there again, for as long as the rest takes.
    setState({ reply: { entry: t.entry, asked: t.asked, parts: t.parts, steps: t.steps, drew: !!t.drawing, at: 0 } })
    t.drawing?.resume()
    if (t.ended) void t.ended.then(() => { if (shown === on) answered() })
  }
  if (t) made.delete(board)
  if (made.delete(board)) void api.undrawn(board).catch(() => null).then((got) => {
    // Another tab has put it there, or is at it.
    if (got ? 'taken' in got : marksOf().length > 0) { waiting.delete(board); if (going.has(board)) elsewhere.add(board) }
    else void catchUp(on)
  })
  else { void catchUp(on); if (!t && !waiting.has(board)) void fetchUndrawn(on) }
}
const marksOf = (): Id[] => { const { board } = getState(); return board.order.filter((id) => board.items[id]!.createdBy === 'agent') }
/** Drawn while nobody had this board here, or before a reload. It is put on it now, as soon as all of it is there. */
async function fetchUndrawn(on: Shown): Promise<void> {
  for (;;) {
    const got = await api.undrawn(on.board).catch(() => null)
    if (!got || shown !== on || turns.has(on.board) || waiting.has(on.board)) return
    if ('ops' in got && got.over) {
      // Only a part of it may have got there. All of it goes on in one piece.
      const { run } = got, part = run ? marksOf().filter((id) => getState().board.items[id]!.runId === run) : marksOf()
      if (part.length) commit(remove(getState().board, part, env.measurer), { label: 'Meno' })
      for (const op of got.ops) void take(on.board, { type: 'draw', profile: 'draw', op })
      void take(on.board, 'over')
      return
    }
    await new Promise((r) => setTimeout(r, 500))
  }
}
async function catchUp(on: Shown): Promise<void> {
  const list = waiting.get(on.board)
  if (!list) return
  while (shown === on && list.length) {
    const e = list[0]!
    if (typeof e === 'object' && 'asked' in e) {
      // The one before it is drawn to its end.
      const t = turns.get(on.board)
      if (t?.ended) await Promise.race([t.ended, on.left])
      if (shown !== on) return
      list.shift()
      begin(on.board, e.asked)
    } else { list.shift(); void carry(on, e) }
  }
  if (!list.length && waiting.get(on.board) === list) waiting.delete(on.board)
}
export function leave(board: string): void {
  if (shown?.board !== board) return
  turns.get(board)?.drawing?.pause()
  shown.leave()
  shown = null
}
