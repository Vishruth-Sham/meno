/**
 * The pointer. One gesture owns it until it is released or dropped. A gesture only ever changes the preview: the board
 * itself changes once, at the end.
 */
import * as cmd from './commands.ts'
import { arrowPoints, boundsOf, dist, hitTest, intersects, normRect, pad, polylineHitsRect, projectOnPolyline, toScreen, toWorld, union, zoomAt } from './geometry.ts'
import { newId, type Board, type Endpoint, type Id, type Item, type Point, type Rect } from '../../shared/board/types.ts'
import { commit, commitEditing, env, select, startEditItem, typeAt, penStyle, undoAction } from './actions.ts'
import { marked, touched } from './reply.ts'
import { recognize } from './recognize.ts'
import { getState, setState, type Preview } from './store.ts'

type Gesture =
  | { kind: 'pending'; start: Point; startWorld: Point; hit: Id | null; shift: boolean; handle: Handle | null }
  | { kind: 'panning'; last: Point }
  | { kind: 'inking'; id: Id; points: Point[] }
  | { kind: 'asking'; points: Point[] }
  | { kind: 'erasing'; last: Point; ids: Set<Id> }
  | { kind: 'moving'; startWorld: Point; ids: Id[] }
  | { kind: 'resizing'; ids: Id[]; handle: Handle; startBox: Rect; startWorld: Point }
  | { kind: 'shaping'; id: Id; shape: 'rect' | 'ellipse'; startWorld: Point }
  | { kind: 'connecting'; id: Id; from: Endpoint; fromWorld: Point }
  | { kind: 'marquee'; startWorld: Point; base: Id[] }
  | { kind: 'pinch'; d: number; mid: Point }

export type Handle = 'nw' | 'ne' | 'sw' | 'se' | 'e' | 'from' | 'to'
export const HANDLE_PX = 7
const DRAG_PX = 3
const HIT_PX = 6
const ERASER_PX = 14
/** How far the pen goes before the next point of a stroke is kept. A stroke is stored as it was drawn, so that it does not change when the pen is lifted. */
const INK_PX = 1.5

let gesture: Gesture | null = null
let pointerId: number | null = null
/** Where the pointer was last, on the board. */
let at: { p: Point; shift: boolean } = { p: { x: 0, y: 0 }, shift: false }
let lastPen = 0
let lastClick = { t: 0, p: { x: 0, y: 0 } }
const touches = new Map<number, Point>()
let frame = 0
let queued: Preview | null | undefined

function setPreview(p: Preview | null): void {
  queued = p
  if (frame) return
  frame = requestAnimationFrame(() => {
    frame = 0
    if (queued !== undefined && gesture) setState({ preview: queued })
    queued = undefined
  })
}
function end(): void {
  gesture = null
  pointerId = null
  queued = undefined
  if (frame) cancelAnimationFrame(frame)
  frame = 0
  setState({ preview: null, gestureActive: false })
}
/** Discard the active gesture without committing anything. */
export function cancelGesture(): boolean {
  if (!gesture) return false
  end()
  return true
}
export const hasGesture = () => !!gesture

const local = (e: { clientX: number; clientY: number }, el: Element): Point => {
  const r = el.getBoundingClientRect()
  return { x: e.clientX - r.left, y: e.clientY - r.top }
}

/** Where what is selected can be taken hold of: its corners, the side of a text, the ends of an arrow. */
export function handlesFor(board: Board, selection: Id[]): { ids: Id[]; box: Rect; handles: Array<{ h: Handle; p: Point }> } | null {
  const ids = selection.filter((id) => board.items[id])
  if (!ids.length) return null
  const it = board.items[ids[0]!]!
  if (ids.length === 1 && it.kind === 'arrow') {
    const pts = arrowPoints(it, board, env.measurer)
    return { ids, box: boundsOf(it, board, env.measurer), handles: [{ h: 'from', p: pts[0]! }, { h: 'to', p: pts.at(-1)! }] }
  }
  const b = union(ids.map((id) => boundsOf(board.items[id]!, board, env.measurer)))!
  const corners: Array<{ h: Handle; p: Point }> = [{ h: 'nw', p: { x: b.x, y: b.y } }, { h: 'ne', p: { x: b.x + b.w, y: b.y } }, { h: 'sw', p: { x: b.x, y: b.y + b.h } }, { h: 'se', p: { x: b.x + b.w, y: b.y + b.h } }]
  const wide = ids.length === 1 && it.kind === 'text' && it.format !== 'math'
  return { ids, box: b, handles: wide ? [...corners, { h: 'e', p: { x: b.x + b.w, y: b.y + b.h / 2 } }] : corners }
}
/** As far as letters can go. All of it stops there, or the words would leave what they belong to. */
function legible(from: Rect, to: Rect, h: Handle, items: Item[]): Rect {
  const sizes = items.flatMap((it) => (it.kind === 'text' ? [it.fontSize] : []))
  if (!sizes.length || from.w <= 0 || from.h <= 0) return to
  const k = Math.min(to.w / from.w, to.h / from.h)
  const most = Math.min(Math.max(k, 8 / Math.min(...sizes)), 96 / Math.max(...sizes))
  if (Math.abs(most - k) < 1e-6) return to
  // The corner across from the one that is dragged stays where it is.
  const pin = { x: h.includes('w') ? from.x + from.w : from.x, y: h.includes('n') ? from.y + from.h : from.y }
  const w = from.w * most, hh = from.h * most
  return { x: to.x + to.w / 2 < pin.x ? pin.x - w : pin.x, y: to.y + to.h / 2 < pin.y ? pin.y - hh : pin.y, w, h: hh }
}
/** What a drag of a handle makes of the things it holds. */
function pulled(board: Board, g: Extract<Gesture, { kind: 'resizing' }>, world: Point, shift: boolean, tol: number): { items: Item[]; snapId: Id | null } {
  const first = board.items[g.ids[0]!]
  if (!first) return { items: [], snapId: null }
  if (first.kind === 'arrow' && (g.handle === 'from' || g.handle === 'to')) {
    const other = first[g.handle === 'from' ? 'to' : 'from']
    const snap = snapEndpoint(board, world, tol, [first.id, ...(other.type === 'point' ? [] : [other.itemId])])
    return { items: [{ ...first, [g.handle]: snap.ep }], snapId: snap.id }
  }
  const dx = world.x - g.startWorld.x, dy = world.y - g.startWorld.y
  if (g.handle === 'e') return { items: cmd.resize(board, first.id, resizeBox(g.startBox, 'e', dx, dy, false)).flatMap((c) => c.after ?? []), snapId: null }
  // Letters are never squeezed, and neither is a group.
  const whole = g.ids.length > 1 || first.kind === 'text'
  const box = resizeBox(g.startBox, g.handle, dx, dy, shift || whole)
  if (!whole) return { items: cmd.resizeAround(board, first.id, box, env.measurer), snapId: null }
  const all = g.ids.flatMap((id) => board.items[id] ?? [])
  const to = legible(g.startBox, box, g.handle, all)
  return { items: all.map((it) => cmd.stretched(it, g.startBox, to)), snapId: null }
}

/** An end of an arrow put down here: it stays with what is under it. */
function snapEndpoint(board: Board, world: Point, tol: number, not: Id[] = []): { ep: Endpoint; id: Id | null } {
  const id = hitTest(board, world, tol * 1.6, env.measurer)
  const target = id && !not.includes(id) ? board.items[id] : null
  const free = { ep: { type: 'point' as const, p: world }, id: null }
  if (!target || target.kind === 'ink' || target.kind === 'text') {
    // Inside a hollow shape is also at it, and so is on the words in it.
    for (let i = board.order.length - 1; i >= 0; i--) {
      const it = board.items[board.order[i]!]!
      if ((it.kind !== 'rect' && it.kind !== 'ellipse') || not.includes(it.id)) continue
      const b = it.box
      if (world.x > b.x && world.x < b.x + b.w && world.y > b.y && world.y < b.y + b.h) return { ep: { type: 'bound', itemId: it.id, side: 'auto' }, id: it.id }
    }
    if (target?.kind !== 'text') return free
  }
  if (target.kind === 'arrow') {
    if (target.from.type === 'onArrow' || target.to.type === 'onArrow') return free
    return { ep: { type: 'onArrow', itemId: target.id, t: projectOnPolyline(world, arrowPoints(target, board, env.measurer)).t }, id: target.id }
  }
  return { ep: { type: 'bound', itemId: target.id, side: 'auto' }, id: target.id }
}

/** The shape pen: a rough stroke becomes the shape it was meant to be. False when it is none, and then it stays as drawn. */
function commitShape(board: Board, points: Point[], zoom: number, tol: number): boolean {
  const r = recognize(points, zoom), id = newId('i')
  const add = (d: cmd.ItemDraft, label: string) => !!commit(cmd.create([d]), { label })
  switch (r.type) {
    case 'rect':
    case 'ellipse': return add({ id, kind: r.type, box: r.box, style: penStyle(true) }, 'Draw a shape')
    case 'diamond': {
      const { x, y, w, h } = r.box
      return add({ id, kind: 'ink', points: [{ x: x + w / 2, y }, { x: x + w, y: y + h / 2 }, { x: x + w / 2, y: y + h }, { x, y: y + h / 2 }, { x: x + w / 2, y }], style: penStyle() }, 'Draw a diamond')
    }
    case 'line': return add({ id, kind: 'ink', points: [r.from, r.to], style: penStyle() }, 'Draw a line')
    case 'arrow': {
      const from = snapEndpoint(board, r.from, tol), to = snapEndpoint(board, r.to, tol, from.id ? [from.id] : [])
      return add({ id, kind: 'arrow', from: from.ep, to: to.ep, bends: [], style: penStyle() }, 'Draw an arrow')
    }
    default: return false
  }
}
function shapeBox(start: Point, world: Point, square: boolean): Rect {
  const box = normRect(start, world)
  if (!square) return box
  const side = Math.max(box.w, box.h)
  return { x: world.x < start.x ? start.x - side : start.x, y: world.y < start.y ? start.y - side : start.y, w: side, h: side }
}

/** What the eraser goes over between two points. It takes whole strokes and labels, never parts of them. */
function rubbed(board: Board, a: Point, b: Point, r: number): Set<Id> {
  const hit = new Set<Id>()
  for (const id of board.order) {
    const it = board.items[id]!
    const line = it.kind === 'ink' ? it.points : it.kind === 'arrow' ? arrowPoints(it, board, env.measurer) : null
    const box = it.kind === 'text' || line ? null : (it as Extract<Item, { kind: 'rect' | 'ellipse' }>).box
    // The middle of a box is free to rub in. Its edge is what is drawn.
    const path = line ?? (box ? [{ x: box.x, y: box.y }, { x: box.x + box.w, y: box.y }, { x: box.x + box.w, y: box.y + box.h }, { x: box.x, y: box.y + box.h }, { x: box.x, y: box.y }] : null)
    if (path ? nears(path, a, b, r) : polylineHitsRect([a, b], pad(boundsOf(it, board, env.measurer), r / 3))) hit.add(id)
  }
  return hit
}
function nears(path: Point[], a: Point, b: Point, r: number): boolean {
  const steps = Math.max(1, Math.ceil(dist(a, b) / r))
  for (let i = 0; i <= steps; i++) {
    const p = { x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps }
    if (path.length === 1 ? dist(path[0]!, p) <= r : projectOnPolyline(p, path).d <= r) return true
  }
  return false
}

function resizeBox(start: Rect, h: Handle, dx: number, dy: number, keepAspect: boolean): Rect {
  let { x, y, w, h: hh } = start
  if (h === 'e') return { x, y, w: Math.max(40, w + dx), h: hh }
  if (h.includes('e')) w += dx
  if (h.includes('w')) { x += dx; w -= dx }
  if (h.includes('s')) hh += dy
  if (h.includes('n')) { y += dy; hh -= dy }
  if (keepAspect && start.w > 0 && start.h > 0) {
    const k = Math.max(Math.abs(w) / start.w, Math.abs(hh) / start.h)
    const nw = start.w * k * Math.sign(w || 1), nh = start.h * k * Math.sign(hh || 1)
    if (h.includes('w')) x = start.x + start.w - nw
    if (h.includes('n')) y = start.y + start.h - nh
    w = nw; hh = nh
  }
  // Dragging through the opposite edge flips rather than producing a negative size.
  if (w < 0) { x += w; w = -w }
  if (hh < 0) { y += hh; hh = -hh }
  return { x, y, w: Math.max(w, 4), h: Math.max(hh, 4) }
}

export function onPointerDown(e: PointerEvent, el: HTMLElement): void {
  if (e.pointerType === 'pen') lastPen = e.timeStamp
  // Palm rejection: ignore touch contacts while a pen is in use.
  if (e.pointerType === 'touch' && (e.timeStamp - lastPen < 1200 || (gesture && pointerId !== null && !touches.has(pointerId)))) return
  const p = local(e, el)
  if (e.pointerType === 'touch') {
    touches.set(e.pointerId, p)
    if (touches.size === 2) {
      // Two fingers: drop any uncommitted one-finger preview, then pinch.
      end()
      const [a, b] = [...touches.values()] as [Point, Point]
      gesture = { kind: 'pinch', d: dist(a, b), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }
      setState({ gestureActive: true })
      return
    }
  }
  if (gesture) return
  if (e.button !== 0 && e.button !== 1) return
  if (getState().editing) commitEditing()
  const s = getState()
  el.setPointerCapture?.(e.pointerId)
  pointerId = e.pointerId
  const world = toWorld(s.camera, p)
  const tol = HIT_PX / s.camera.zoom
  at = { p, shift: e.shiftKey }
  const begin = (g: Gesture) => { gesture = g; setState({ gestureActive: true }) }

  if (e.button === 1 || s.spaceHeld || (e.pointerType === 'touch' && s.tool === 'select')) return begin({ kind: 'panning', last: p })
  touched()
  switch (s.tool) {
    case 'ask':
      begin({ kind: 'asking', points: [world] })
      return setPreview({ kind: 'ask', points: [world] })
    case 'pen':
    case 'shape': {
      const id = newId('i')
      begin({ kind: 'inking', id, points: [world] })
      return setPreview({ kind: 'ink', id, points: [world] })
    }
    case 'eraser': {
      const ids = rubbed(s.board, world, world, ERASER_PX / s.camera.zoom)
      begin({ kind: 'erasing', last: world, ids })
      return setPreview({ kind: 'erase', ids: [...ids] })
    }
    case 'rect':
    case 'ellipse':
      return begin({ kind: 'shaping', id: newId('i'), shape: s.tool, startWorld: world })
    case 'arrow':
      return begin({ kind: 'connecting', id: newId('i'), from: snapEndpoint(s.board, world, tol).ep, fromWorld: world })
    case 'text': {
      pointerId = null
      // The browser would move the cursor out of the new text again.
      e.preventDefault()
      const it = s.board.items[hitTest(s.board, world, tol, env.measurer) ?? '']
      return it?.kind === 'text' ? startEditItem(it.id) : typeAt(world, s.look.fontSize * 0.68)
    }
    case 'select': {
      const hs = handlesFor(s.board, s.selection)
      const grab = (HANDLE_PX + 3) / s.camera.zoom
      // In something small, the inside is for moving it. Its handles are taken from outside.
      const b = hs?.box, small = b && Math.min(b.w, b.h) < grab * 4 && world.x > b.x && world.x < b.x + b.w && world.y > b.y && world.y < b.y + b.h
      const handle = (small && s.board.items[s.selection[0]!]?.kind !== 'arrow' ? null : hs?.handles.find((h) => Math.abs(h.p.x - world.x) <= grab && Math.abs(h.p.y - world.y) <= grab)?.h) ?? null
      const hit = handle ? null : hitTest(s.board, world, tol, env.measurer)
      return begin({ kind: 'pending', start: p, startWorld: world, hit, shift: e.shiftKey, handle })
    }
  }
}

export function onPointerMove(e: PointerEvent, el: HTMLElement): void {
  const p = local(e, el)
  if (e.pointerType === 'touch' && touches.has(e.pointerId)) touches.set(e.pointerId, p)
  if (!gesture) return
  const s = getState()
  if (gesture.kind === 'pinch') {
    if (touches.size < 2) return
    const [a, b] = [...touches.values()] as [Point, Point]
    const d = dist(a, b), mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    const cam = zoomAt(s.camera, mid, d / Math.max(gesture.d, 1))
    setState({ camera: { zoom: cam.zoom, pan: { x: cam.pan.x + mid.x - gesture.mid.x, y: cam.pan.y + mid.y - gesture.mid.y } } })
    gesture.d = d
    gesture.mid = mid
    return
  }
  if (e.pointerId !== pointerId) return
  at = { p, shift: e.shiftKey }
  const world = toWorld(s.camera, p)
  const tol = HIT_PX / s.camera.zoom
  switch (gesture.kind) {
    case 'pending': {
      if (dist(p, gesture.start) < DRAG_PX) return
      const g = gesture
      if (g.handle) {
        const hs = handlesFor(s.board, s.selection)
        if (!hs) return end()
        gesture = { kind: 'resizing', ids: hs.ids, handle: g.handle, startBox: hs.box, startWorld: g.startWorld }
      } else if (g.hit) {
        let ids = s.selection
        if (!ids.includes(g.hit)) {
          ids = g.shift ? [...ids, g.hit] : [g.hit]
          select(ids, true)
        }
        gesture = { kind: 'moving', startWorld: g.startWorld, ids: cmd.carried(s.board, ids, env.measurer) }
      } else {
        gesture = { kind: 'marquee', startWorld: g.startWorld, base: g.shift ? s.selection : [] }
      }
      return onPointerMove(e, el)
    }
    case 'panning': {
      setState({ camera: { zoom: s.camera.zoom, pan: { x: s.camera.pan.x + p.x - gesture.last.x, y: s.camera.pan.y + p.y - gesture.last.y } } })
      gesture.last = p
      return
    }
    case 'asking':
    case 'inking': {
      const events = e.getCoalescedEvents?.() ?? []
      for (const ce of events.length ? events : [e]) {
        const w = toWorld(s.camera, local(ce, el))
        const last = gesture.points[gesture.points.length - 1]!
        if (dist(w, last) * s.camera.zoom >= INK_PX) gesture.points.push(w)
      }
      return setPreview(gesture.kind === 'asking' ? { kind: 'ask', points: gesture.points } : { kind: 'ink', id: gesture.id, points: gesture.points })
    }
    case 'erasing': {
      for (const id of rubbed(s.board, gesture.last, world, ERASER_PX / s.camera.zoom)) gesture.ids.add(id)
      gesture.last = world
      return setPreview({ kind: 'erase', ids: [...gesture.ids] })
    }
    case 'moving':
      return setPreview({ kind: 'move', ids: gesture.ids, dx: world.x - gesture.startWorld.x, dy: world.y - gesture.startWorld.y })
    case 'resizing':
      return setPreview({ kind: 'change', ...pulled(s.board, gesture, world, e.shiftKey, tol) })
    case 'shaping':
      return setPreview({ kind: 'shape', id: gesture.id, shape: gesture.shape, box: shapeBox(gesture.startWorld, world, e.shiftKey) })
    case 'connecting': {
      const snap = snapEndpoint(s.board, world, tol, gesture.from.type === 'point' ? [] : [gesture.from.itemId])
      return setPreview({ kind: 'arrow', id: gesture.id, from: gesture.from, to: snap.ep, snapId: snap.id })
    }
    case 'marquee': {
      const box = normRect(gesture.startWorld, world)
      const ids = s.board.order.filter((id) => intersects(boundsOf(s.board.items[id]!, s.board, env.measurer), box))
      return setPreview({ kind: 'marquee', box, ids: cmd.withGroups(s.board, [...gesture.base, ...ids]) })
    }
  }
}

export function onPointerUp(e: PointerEvent, el: HTMLElement): void {
  if (e.pointerType === 'touch') {
    touches.delete(e.pointerId)
    if (gesture?.kind === 'pinch') {
      if (touches.size < 2) end()
      return
    }
  }
  if (!gesture || e.pointerId !== pointerId) return
  el.releasePointerCapture?.(e.pointerId)
  const g = gesture
  end()
  finish(g, { p: local(e, el), shift: e.shiftKey, time: e.timeStamp })
}
/** The page is about to go, or the window is left, with the pen still down. What it has drawn or moved so far stays. */
export function finishGesture(): boolean {
  const g = gesture
  if (!g) return false
  end()
  // It is never the second of two taps, which would take the stroke before it away.
  lastClick = { t: -9999, p: at.p }
  // Nothing has been drawn or changed by the others. Where it was only pressed is no stroke yet.
  if (g.kind === 'inking' ? g.points.length > 1 : g.kind === 'erasing' || g.kind === 'moving' || g.kind === 'resizing' || g.kind === 'shaping' || g.kind === 'connecting') finish(g, { ...at, time: -5000 })
  return true
}
/** What a gesture does to the board. */
function finish(g: Gesture, up: { p: Point; shift: boolean; time: number }): void {
  const s = getState(), { p } = up
  const world = toWorld(s.camera, p)
  const tol = HIT_PX / s.camera.zoom
  switch (g.kind) {
    case 'pending': {
      // A click. Two quick clicks in one spot are a double-click.
      const dbl = up.time - lastClick.t < 400 && dist(p, lastClick.p) < 6
      lastClick = dbl ? { t: 0, p } : { t: up.time, p }
      if (dbl) {
        const it = g.hit ? s.board.items[g.hit] : null
        if (!it) return typeAt(world)
        if (it.kind === 'text') return startEditItem(it.id)
        if (it.kind === 'arrow') return startEditItem(it.id, world)
        if (it.kind === 'rect' || it.kind === 'ellipse') return typeAt(world)
        return
      }
      if (g.handle) return
      if (!g.hit) return g.shift ? undefined : select([], false)
      if (g.shift) { const own = cmd.withGroups(s.board, [g.hit]); return select(s.selection.includes(g.hit) ? s.selection.filter((i) => !own.includes(i)) : [...s.selection, ...own], true) }
      return select(cmd.withGroups(s.board, [g.hit]), true)
    }
    case 'asking':
      return marked(g.points.length > 1 ? g.points : [g.points[0]!, g.points[0]!])
    case 'inking': {
      const tap = g.points.length < 3 && dist(p, toScreen(s.camera, g.points[0]!)) < 4
      const again = tap && up.time - lastClick.t < 400 && dist(p, lastClick.p) < 6
      lastClick = tap && !again ? { t: up.time, p } : { t: 0, p }
      if (again) {
        // Two quick taps in one place are for typing there. The dot the first one made goes.
        undoAction()
        const it = getState().board.items[hitTest(getState().board, world, tol, env.measurer) ?? '']
        return it?.kind === 'text' ? startEditItem(it.id) : typeAt(world)
      }
      if (s.tool === 'shape' && commitShape(s.board, g.points, s.camera.zoom, tol)) return
      const { id } = g, near = (v: number) => Math.round(v * 100) / 100
      const pts = g.points.map((q) => ({ x: near(q.x), y: near(q.y) }))
      commit(cmd.create([{ id, kind: 'ink', points: pts, style: penStyle() }]), { label: 'Draw' })
      return
    }
    case 'shaping': {
      const box = shapeBox(g.startWorld, world, up.shift)
      // The tool stays until something has been drawn with it.
      if (box.w < 4 / s.camera.zoom || box.h < 4 / s.camera.zoom) return
      const { id } = g
      if (commit(cmd.create([{ id, kind: g.shape, box, style: penStyle(true) }]), { label: 'Draw a shape' })) select([id], false)
      return setState({ tool: 'select' })
    }
    case 'connecting': {
      if (dist(world, g.fromWorld) * s.camera.zoom < 8) return
      const to = snapEndpoint(s.board, world, tol, g.from.type === 'point' ? [] : [g.from.itemId]).ep
      const { id } = g
      if (commit(cmd.create([{ id, kind: 'arrow', from: g.from, to, bends: [], style: penStyle() }]), { label: 'Draw an arrow' })) select([id], false)
      return setState({ tool: 'select' })
    }
    case 'erasing': {
      const ids = [...g.ids].filter((id) => s.board.items[id])
      if (ids.length) commit(cmd.remove(s.board, ids, env.measurer), { label: 'Erase' })
      return
    }
    case 'moving': {
      const dx = world.x - g.startWorld.x, dy = world.y - g.startWorld.y
      commit(cmd.move(s.board, g.ids, dx, dy), { label: 'Move' })
      return
    }
    case 'resizing': {
      commit(pulled(s.board, g, world, up.shift, tol).items.map((after) => ({ id: after.id, after, action: 'resize' as const })), { label: 'Resize' })
      return
    }
    case 'marquee': {
      const box = normRect(g.startWorld, world)
      const ids = s.board.order.filter((id) => intersects(boundsOf(s.board.items[id]!, s.board, env.measurer), box))
      return select([...new Set([...g.base, ...ids])], true)
    }
    default:
      return
  }
}

export function onPointerCancel(e: PointerEvent): void {
  touches.delete(e.pointerId)
  if (gesture && (e.pointerId === pointerId || gesture.kind === 'pinch')) end()
}

export function onWheel(e: WheelEvent, el: HTMLElement): void {
  e.preventDefault()
  const s = getState()
  const p = local(e, el)
  if (e.ctrlKey || e.metaKey) {
    const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0022))
    setState({ camera: zoomAt(s.camera, p, factor) })
  } else {
    const k = e.deltaMode === 1 ? 32 : 1
    const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX
    const dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY
    setState({ camera: { zoom: s.camera.zoom, pan: { x: s.camera.pan.x - dx * k, y: s.camera.pan.y - dy * k } } })
  }
}
