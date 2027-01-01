/**
 * Every change to the open board goes through `commit`, whoever makes it, so it is stamped, can be undone and is saved.
 */
import { HUMAN, newId, type Board, type Id, type Item, type Point, type Rect, type Style } from '../../shared/board/types.ts'
import * as cmd from './commands.ts'
import { boundsOfMany, fitRect, pointsBounds, zoomAt, type Camera, type Measurer } from './geometry.ts'
import { record, redo, undo } from './history.ts'
import { centredLabel } from './liveOps.ts'
import { domMeasurer } from './measure.ts'
import { getState, setState, viewportWorld, type Editing, type Look, type Tool } from './store.ts'

export const env: { measurer: Measurer } = { measurer: domMeasurer }
/** Set by whoever keeps the open board. `stop` ends what Meno is drawing. */
export const hooks: { changed: (b: Board) => void; stop: () => void } = { changed: () => {}, stop: () => {} }

export function commit(changes: cmd.Change[], meta: Partial<cmd.EditMeta> & { label: string }): cmd.Tx | null {
  const s = getState()
  let res: ReturnType<typeof cmd.applyEdit>
  try { res = cmd.applyEdit(s.board, changes, { actorId: HUMAN, ...meta }) } catch { return null }
  if (!res) return null
  setState({ board: res.board, history: record(s.history, res.tx) })
  hooks.changed(res.board)
  return res.tx
}

/** Make two commits one step to undo, as long as nothing came in between. Returns the step that stands for both. */
export function foldUndo(prev: cmd.Tx | null, tx: cmd.Tx): cmd.Tx {
  const { undo: list } = getState().history
  const n = list.length
  if (!prev || list[n - 1]?.id !== tx.id || list[n - 2]?.id !== prev.id) return tx
  const one: cmd.Tx = { ...prev, patches: [...prev.patches, ...tx.patches], orderBefore: prev.orderBefore ?? tx.orderBefore, orderAfter: tx.orderAfter ?? prev.orderAfter, lastAppliedAfter: tx.lastAppliedAfter, bytes: prev.bytes + tx.bytes }
  setState({ history: { undo: [...list.slice(0, n - 2), one], redo: [] } })
  return one
}

function replay(step: typeof undo): string | null {
  const s = getState()
  if (s.editing || s.gestureActive) return null
  hooks.stop()
  try {
    const r = step(getState().board, getState().history)
    if (!r) return null
    setState((x) => ({ history: r.history, board: r.board, selection: x.selection.filter((id) => r.board.items[id]) }))
    hooks.changed(r.board)
    return r.tx.label
  } catch { return null }
}
/** What was taken back, or null when there was nothing. */
export const undoAction = (): string | null => replay(undo)
export const redoAction = (): string | null => replay(redo)

/** The style of what they draw next. */
export const penStyle = (fills = false): Style => { const { ink, strokeWidth, fill } = getState().look; return { ink, strokeWidth, ...(fills && fill ? { fill } : {}) } }
/** For what is selected, and for what is drawn from now on. */
export function setLook(look: Partial<Look>): void {
  const s = getState()
  // Words that are being typed change under the cursor.
  setState({ look: { ...s.look, ...look }, ...(s.editing?.kind === 'text' && look.fontSize && { editing: { ...s.editing, fontSize: look.fontSize } }) })
  const ids = new Set(s.editing ? (s.editing.kind === 'text' && !s.editing.isNew ? [s.editing.id] : []) : cmd.withGroups(s.board, s.selection))
  const changes = [...ids].flatMap((id): cmd.Change[] => {
    const it = s.board.items[id]
    if (!it) return []
    const style = { ...it.style }
    if (look.ink) style.ink = look.ink
    if (look.strokeWidth && it.kind !== 'text') style.strokeWidth = look.strokeWidth
    if (look.fill !== undefined && (it.kind === 'rect' || it.kind === 'ellipse')) { if (look.fill) style.fill = look.fill; else delete style.fill }
    const next = { ...it, style }
    if (next.kind === 'text' && look.fontSize) next.fontSize = look.fontSize
    return JSON.stringify(next) === JSON.stringify(it) ? [] : [{ id, after: next, action: 'restyle' }]
  })
  if (changes.length) commit(changes, { label: 'Style' })
}

export function select(ids: Id[], deliberate: boolean): void {
  // A group is always picked whole, so that what is outlined is what is changed.
  const s = getState()
  setState({ selection: cmd.withGroups(s.board, ids), selectionDeliberate: deliberate && ids.length > 0 })
}
export function setTool(tool: Tool): void {
  if (getState().editing) commitEditing()
  setState({ tool, preview: null, ...(tool === 'select' ? {} : { selection: [], selectionDeliberate: false }) })
}

export function deleteSelection(): void {
  const s = getState()
  const ids = cmd.withWords(s.board, s.selection, env.measurer)
  if (!ids.length) return
  if (commit(cmd.remove(s.board, ids, env.measurer), { label: 'Delete' })) select([], false)
}
export function duplicateSelection(): void {
  const s = getState()
  if (!s.selection.length) return
  const { changes, newIds } = cmd.duplicate(s.board, cmd.withWords(s.board, s.selection, env.measurer), env.measurer)
  if (commit(changes, { label: 'Duplicate' })) select(newIds, false)
}
/** What was copied, as it was then. It can be pasted on another board too. */
let copied: { board: Board; ids: Id[]; times: number } | null = null
export function copySelection(): boolean {
  const s = getState()
  if (!s.selection.length) return false
  copied = { board: s.board, ids: cmd.withWords(s.board, s.selection, env.measurer), times: 0 }
  return true
}
/** Something may have been copied elsewhere since, and what is pasted is the newest. */
export function forgetCopied(): void { copied = null }
export function pasteCopied(): boolean {
  if (!copied) return false
  const s = getState(), { changes, newIds } = cmd.duplicate(copied.board, copied.ids, env.measurer, 16 * ++copied.times), mine = new Set([...newIds, ...s.board.order])
  const all = changes.map((c) => (c.after?.relatesTo ? { ...c, after: { ...c.after, relatesTo: c.after.relatesTo.filter((r) => mine.has(r)) } } : c))
  // Out of sight they land in the middle of what is seen.
  const b = boundsOfMany(newIds, { ...s.board, order: newIds, items: Object.fromEntries(all.map((c) => [c.id, c.after!])) }, env.measurer), v = viewportWorld(s)
  const off = b && (b.x + b.w < v.x || b.x > v.x + v.w || b.y + b.h < v.y || b.y > v.y + v.h) ? { x: v.x + v.w / 2 - b.x - b.w / 2, y: v.y + v.h / 2 - b.y - b.h / 2 } : null
  if (commit(off ? all.map((c) => ({ ...c, after: cmd.translateItem(c.after!, off.x, off.y) })) : all, { label: 'Paste' })) select(newIds, false)
  return true
}
export function groupSelection(): void {
  const s = getState()
  commit(cmd.group(s.board, cmd.withGroups(s.board, s.selection)), { label: 'Group' })
}
export function ungroupSelection(): void {
  const s = getState()
  commit(cmd.ungroup(s.board, s.selection), { label: 'Ungroup' })
}
export function nudge(dx: number, dy: number): void {
  const s = getState()
  const ids = cmd.carried(s.board, s.selection, env.measurer)
  commit(cmd.move(s.board, ids, dx, dy), { label: 'Move' })
}
export function selectAll(): void {
  select([...getState().board.order], true)
}

// ---- text editing ------------------------------------------------------------
let draftValue = ''
export const setDraft = (v: string) => { draftValue = v }
export const getDraft = () => draftValue
export const DEFAULT_TEXT_WIDTH = 380

export function startTextAt(p: Point): void {
  if (getState().editing) commitEditing()
  draftValue = ''
  const s = getState()
  const editing: Editing = { id: newId('i'), isNew: true, kind: 'text', at: p, width: DEFAULT_TEXT_WIDTH, fontSize: getState().look.fontSize, original: '' }
  setState({ editing, selection: [], selectionDeliberate: false, tool: s.tool === 'text' ? 'select' : s.tool })
}
/** The box they point in, also one drawn with the pen, when it holds nothing but its own words. One around other things is a frame. */
function boxAt(board: Board, p: Point): { id: Id; box: Rect; words: Id | null } | null {
  const holds = (b: Rect, q: Point) => q.x >= b.x && q.x <= b.x + b.w && q.y >= b.y && q.y <= b.y + b.h
  for (const id of [...board.order].reverse()) {
    const it = board.items[id]!, box = cmd.roomIn(it)
    if (!box || !holds(box, p)) continue
    const words = cmd.wordsOf(board, id, env.measurer)
    return board.order.some((o) => { const x = board.items[o]!, b = o === id || o === words || x.kind === 'arrow' ? null : boundsOfMany([o], board, env.measurer); return !!b && holds(box, { x: b.x + b.w / 2, y: b.y + b.h / 2 }) }) ? null : { id, box, words }
  }
  return null
}
/** Words typed in a box stand in the middle of it. */
export function typeAt(p: Point, down = 0): void {
  if (getState().editing) commitEditing()
  const s = getState(), at = boxAt(s.board, p)
  if (!at) return startTextAt({ x: p.x, y: p.y - down })
  if (at.words) return startEditItem(at.words)
  draftValue = ''
  const { draft } = centredLabel(at.box, ' ', s.look.ink, 'g', env.measurer, s.look.fontSize)
  setState({ editing: { id: newId('i'), isNew: true, kind: 'text', at: draft.at, width: draft.width, fontSize: draft.fontSize, original: '', box: at.id }, selection: [], selectionDeliberate: false, tool: s.tool === 'text' ? 'select' : s.tool })
}
/** The words of a box as they are now, in the middle of it. It grows downwards when they need more room, unless it is drawn with the pen. */
function labelled(board: Board, id: Id, words: string, is: { id: Id; fontSize: number; style: Style }): cmd.Change[] {
  const it = board.items[id], box = it?.kind === 'rect' || it?.kind === 'ellipse' ? it.box : it?.kind === 'ink' ? pointsBounds(it.points) : null
  if (!it || !box) return []
  const { draft: { groupId: _none, ...draft }, height } = centredLabel(box, words, is.style.ink, 'g', env.measurer, is.fontSize), old = board.items[is.id]
  const at = it.kind === 'ink' ? { x: draft.at.x, y: draft.at.y - (height - box.h) / 2 } : draft.at
  return [
    ...(it.kind !== 'ink' && height > box.h + 0.5 ? [{ id, after: { ...it, box: { ...box, h: height } } as Item, action: 'resize' as const }] : []),
    ...(old?.kind === 'text' ? [{ id: is.id, after: { ...old, source: words, at, width: draft.width, align: 'center' as const }, action: 'editContent' as const }] : cmd.create([{ ...draft, at, id: is.id, style: is.style }])),
  ]
}
export function startEditItem(id: Id, at?: Point): void {
  if (getState().editing) commitEditing()
  const s = getState()
  const it = s.board.items[id]
  if (!it) return
  if (it.kind === 'text') {
    const box = it.align === 'center' && s.board.order.find((o) => cmd.wordsOf(s.board, o, env.measurer) === id)
    draftValue = it.source
    setState({ editing: { id, isNew: false, kind: 'text', at: it.at, width: it.width, fontSize: it.fontSize, original: it.source, ...(box && { box }) }, selection: [], selectionDeliberate: false })
  } else if (it.kind === 'arrow' && at) {
    draftValue = it.label ?? ''
    setState({ editing: { id, isNew: false, kind: 'label', at: { x: at.x - 70, y: at.y - 12 }, width: 180, fontSize: 14, original: it.label ?? '' }, selection: [], selectionDeliberate: false })
  }
}
/** Commit the active editor. Returns the text item id that now holds the words, if any. */
export function commitEditing(): Id | null {
  const s = getState()
  const e = s.editing
  if (!e) return null
  const value = draftValue.replace(/\s+$/, '')
  setState({ editing: null })
  if (e.kind === 'label') {
    commit(cmd.setArrowLabel(s.board, e.id, value.replace(/\n/g, ' ').slice(0, 120)), { label: 'Edit label' })
    return null
  }
  if (e.isNew) {
    if (!value.trim()) return null // an empty new text leaves no trace and no history entry
    const own = e.box ? labelled(s.board, e.box, value.slice(0, 8000), { id: e.id, fontSize: e.fontSize, style: penStyle() }) : []
    const tx = commit(own.length ? own : cmd.create([{ id: e.id, kind: 'text', at: e.at, width: e.width, source: value.slice(0, 8000), format: 'rich', fontSize: e.fontSize, style: penStyle() }]), { label: 'Add text' })
    return tx ? e.id : null
  }
  if (!s.board.items[e.id]) return null
  if (!value.trim()) {
    commit(cmd.remove(s.board, [e.id], env.measurer), { label: 'Delete text' })
    return null
  }
  if (value !== e.original) {
    const own = e.box ? labelled(s.board, e.box, value.slice(0, 8000), { id: e.id, fontSize: e.fontSize, style: s.board.items[e.id]!.style }) : []
    commit(own.length ? own : cmd.setText(s.board, e.id, value.slice(0, 8000)), { label: 'Edit text' })
  }
  return e.id
}
/** World rect the active editor currently occupies, so placement can avoid typing-in-progress. */
export let editingRect: () => { x: number; y: number; w: number; h: number } | null = () => null
export const setEditingRectProvider = (fn: typeof editingRect) => { editingRect = fn }

// ---- camera ------------------------------------------------------------------
export function zoomBy(factor: number, at?: Point): void {
  const s = getState()
  setState({ camera: zoomAt(s.camera, at ?? { x: s.viewport.w / 2, y: s.viewport.h / 2 }, factor) })
}
export function fitAll(): void {
  const s = getState()
  const b = boundsOfMany(s.board.order, s.board, env.measurer)
  if (!b) { setState({ camera: { pan: { x: 0, y: 0 }, zoom: 1 } }); return }
  setState({ camera: fitClear(b) })
}
/** In the middle of what the tools above and the ask box below leave free. */
export function fitClear(b: Rect, most?: number): Camera {
  const { viewport } = getState(), top = 64
  const c = fitRect(b, { w: viewport.w, h: Math.max(200, viewport.h - top - 100) }, 48, most)
  return { ...c, pan: { x: c.pan.x, y: c.pan.y + top } }
}
export function fitSelection(): void { if (getState().selection.length) fitIds(getState().selection); else fitAll() }
export function fitIds(ids: Id[], maxZoom = 1.25): void {
  const s = getState()
  const b = boundsOfMany(ids, s.board, env.measurer)
  if (b) setState({ camera: fitClear(b, Math.max(maxZoom, Math.min(s.camera.zoom, 1.5))) })
}
