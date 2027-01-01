/** What is on the screen only while a reply is: Meno's words above the box, the marks that go with them, and the asking marker. */
import type { MarkOp } from '../../shared/board/ops.ts'
import type { Id, Point } from '../../shared/board/types.ts'
import { commit, env, fitIds, redoAction, undoAction } from './actions.ts'
import { AGENT_INK, create, type ItemDraft } from './commands.ts'
import { boundsOfMany, contains } from './geometry.ts'
import { draftsOf, drawnFor } from './marks.ts'
import { findPlacement } from './place.ts'
import { openView } from './scene.ts'
import { getState, setState } from './store.ts'
import { AGENT, newId } from '../../shared/board/types.ts'

/** A reply that came while they were drawing is not swept away by the stroke they were about to make. */
const GRACE_MS = 1500
/** A marker that nothing is asked about goes after this long. */
export const MARKER_MS = 60_000

/** What was said last on each board, for "keep that" and "put that on the board". */
export type Last = { entry: string | null; parts: string[]; marks: MarkOp[] }
const last = new Map<Id, Last>()
/** The marks that came last, also when they were for an earlier reply: "step 3" is about them. */
const seen = new Map<Id, MarkOp[]>()
export const remember = (board: Id, l: Last): void => { last.set(board, l); if (l.marks.length) seen.set(board, l.marks) }
export const marksOn = (board: Id): MarkOp[] => seen.get(board) ?? []
/** Only what is known from the file, so it never takes the place of something newer. */
export const recallLast = (board: Id, l: Last, marks: MarkOp[]): void => { if (!last.has(board)) last.set(board, l); if (!seen.has(board)) seen.set(board, marks) }

export const answering = (): boolean => getState().reply?.at === 0
const present = () => { const { reply, passing, lit, marker } = getState(); return !!reply || !!lit || passing.length > 0 || marker.some((m) => m.sent) }
/** The reply goes, and what came with it. False when there was none, or when it is still being written. */
export function leaveReply(): boolean {
  if (!present() || answering()) return false
  setState((s) => ({ reply: null, passing: [], lit: null, marker: s.marker.filter((m) => !m.sent) }))
  return true
}
/** They have gone back to the board. */
export function touched(now = Date.now()): void {
  const { reply } = getState()
  if (!reply || now - reply.at > GRACE_MS) leaveReply()
}
/** Something is being asked: whatever was there makes room, and the marker goes with it. */
export const asked = (words: string): void => setState((s) => ({ reply: { entry: null, asked: words, parts: [], steps: [], drew: false, at: 0 }, passing: [], lit: null, marker: s.marker.filter((m) => !m.sent).map((m) => ({ ...m, sent: true })) }))
/** All of it is there. With nothing said and nothing marked, nothing stays. */
export function answered(now = Date.now()): void {
  const { reply, passing } = getState()
  if (!reply) return
  if (reply.parts.length || reply.steps.length || passing.length) setState({ reply: { ...reply, at: now } })
  else setState((s) => ({ reply: null, marker: s.marker.filter((m) => !m.sent) }))
}

/** One step back or forward. Marks that are only passing are the last thing that came, so they go first. */
export function step(way: 'undo' | 'redo'): boolean {
  // A marker that nothing has been asked about yet came last of all.
  if (way === 'undo' && getState().marker.some((m) => !m.sent)) { const { marker } = getState(); const i = marker.findLastIndex((m) => !m.sent); setState({ marker: marker.filter((_, k) => k !== i) }); return true }
  const had = getState().passing.length > 0 && !answering()
  leaveReply()
  return (way === 'undo' && had) || (way === 'undo' ? undoAction() : redoAction()) !== null
}

export const marked = (points: Point[]): void => setState((s) => ({ marker: [...s.marker, { points, sent: false }] }))
export function dropMarker(): boolean {
  if (!getState().marker.some((m) => !m.sent)) return false
  setState((s) => ({ marker: s.marker.filter((m) => m.sent) }))
  return true
}

/** A reply was clicked in the history. What Meno drew for it lights up, and the marks it came with are there again. */
export function light(l: Last & { entry: string }): void {
  if (answering()) return
  const { board, lit } = getState()
  leaveReply()
  if (lit === l.entry) return
  remember(board.id, l)
  // Once they are kept they are on the board, and are lit up there.
  const ids = drawnFor(board, l.entry)
  setState({ lit: l.entry, passing: ids.length ? [] : l.marks })
  const about = [...ids, ...l.marks.flatMap((m) => (m.op === 'circle' ? m.ids : [m.id])).filter((id) => board.items[id])]
  const b = boundsOfMany(about, board, env.measurer)
  if (b && !contains(openView(), b)) fitIds(about)
}

const put = (drafts: ItemDraft[], entry: string | null, label: string) => !!commit(create(drafts), { actorId: AGENT, label, ...(entry && { runId: entry }) })
/** "Keep that": the marks become part of the board. */
export function keepMarks(): boolean {
  const { board } = getState(), l = last.get(board.id)
  if (!l?.marks.length || drawnFor(board, l.entry).length) return false
  const drafts = draftsOf(board, l.marks).flat()
  return drafts.length > 0 && put(drafts, l.entry, 'Keep Meno’s marks')
}
/** "Put that on the board": what Meno said, as a note in its colour. */
export function noteReply(): boolean {
  const { board } = getState(), l = last.get(board.id)
  const source = l?.parts.join('\n\n').slice(0, 4000)
  if (!source) return false
  const note = { id: newId('i'), kind: 'text' as const, at: { x: 0, y: 0 }, source, format: 'rich' as const, fontSize: 18, width: Math.round(Math.min(720, Math.max(340, Math.sqrt(source.length) * 22))), style: { ink: AGENT_INK, strokeWidth: 1 } }
  const size = env.measurer.text(note)
  const { origin } = findPlacement(size, { board, anchorId: '', side: 'auto', viewport: openView(), measurer: env.measurer })
  if (!put([{ ...note, at: { x: Math.round(origin.x), y: Math.round(origin.y) } }], null, 'Put a reply on the board')) return false
  if (!contains(openView(), { ...origin, ...size })) fitIds([note.id])
  return true
}
