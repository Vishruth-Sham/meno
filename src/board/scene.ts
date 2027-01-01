/** What Meno is told about the board with an ask, and what "this" means in it. */
import type { Scene, SceneItem } from '../../shared/board/ask.ts'
import { LIVE_LIMITS, type MarkOp } from '../../shared/board/ops.ts'
import type { Board, Id, Item, Point, Rect } from '../../shared/board/types.ts'
import { env } from './actions.ts'
import { withGroups } from './commands.ts'
import { renderCrop } from './crop.ts'
import { area, boundsOf, centre, contains, hitItem, hitTest, inRect, intersects, isLoop, pad, pointsBounds, polylineHitsRect, rectDistance, simplify, toWorld, union } from './geometry.ts'
import { boxOf } from './liveOps.ts'
import { freeRegions } from './place.ts'
import { getState, viewportWorld, type EditorState } from './store.ts'

/** How long the cursor still means "this" once it has left the board. */
const RECENT_MS = 60_000
/** The part of the screen that the ask box and Meno's words cover. */
export const FOOT_PX = 200

let cursor: { client: Point; at: number } | null = null
/** Called for every move over the board, and never for one outside it. */
export const cursorAt = (client: Point, at = Date.now()): void => { cursor = { client, at } }
export const forget = (): void => { cursor = null }

export const openView = (s: EditorState = getState()): Rect => { const v = viewportWorld(s); return { ...v, h: Math.max(v.h / 3, v.h - FOOT_PX / s.camera.zoom) } }
function pointerWorld(now: number): Point | null {
  const el = typeof document === 'undefined' ? null : document.querySelector('.wb')
  if (!cursor || !el || now - cursor.at > RECENT_MS) return null
  const r = el.getBoundingClientRect()
  return toWorld(getState().camera, { x: cursor.client.x - r.left, y: cursor.client.y - r.top })
}

/** What a stroke of the asking marker is about: what it goes around, what it crosses, or what it runs under. */
export function markedBy(board: Board, points: Point[]): Id[] {
  const m = env.measurer, line = pointsBounds(points)
  const all = board.order.map((id) => ({ id, b: boundsOf(board.items[id]!, board, m) }))
  if (isLoop(points)) return all.filter(({ b }) => contains(pad(line, 6), b) || (inRect(line, centre(b)) && area(b) < area(line) * 1.5)).map((x) => x.id)
  const on = all.filter(({ id }) => { const it = board.items[id]!; return it.kind === 'text' ? polylineHitsRect(points, pad(boundsOf(it, board, m), 4)) : itemTouchesStroke(it, points, board) })
  // A line under words is about the words, also when it does not touch them.
  const flat = line.h < Math.max(24, line.w * 0.35)
  const over = flat ? all.filter(({ b }) => { const wide = Math.min(b.x + b.w, line.x + line.w) - Math.max(b.x, line.x); return wide > Math.min(b.w, line.w) * 0.5 && line.y > b.y + b.h * 0.5 && line.y - (b.y + b.h) < 28 && b.h < Math.max(160, line.w) }) : []
  const found = new Set([...on, ...over].map((x) => x.id))
  if (found.size) return [...found]
  // Inside a box, near nothing else, it is about the box.
  const c = centre(line), around = all.filter(({ id, b }) => ['rect', 'ellipse'].includes(board.items[id]!.kind) && inRect(b, c)).sort((p, q) => area(p.b) - area(q.b))[0]
  return around ? [around.id] : []
}
const itemTouchesStroke = (it: Item, points: Point[], board: Board): boolean => points.some((p) => hitItem(it, p, 6, board, env.measurer))

export type Pointed = { ids: Id[]; /** The part of the board that was marked. */ ring: Rect | null; meant: boolean }
/** What is marked with the asking marker, then the selection, then whatever the cursor is on. What they drew with a pen never points. */
export function pointedAt(s: Pick<EditorState, 'board' | 'selection' | 'selectionDeliberate' | 'camera' | 'marker'>, pointer: Point | null): Pointed {
  const { board } = s
  const strokes = s.marker.filter((m) => !m.sent)
  if (strokes.length) return { ids: withGroups(board, new Set(strokes.flatMap((m) => markedBy(board, m.points)))), ring: union(strokes.map((m) => pointsBounds(m.points))), meant: true }
  if (s.selectionDeliberate && s.selection.length) return { ids: withGroups(board, s.selection), ring: null, meant: true }
  if (!pointer) return { ids: [], ring: null, meant: false }
  const hit = hitTest(board, pointer, 8 / s.camera.zoom, env.measurer)
  // The middle of a box belongs to the box.
  const inside = hit ?? board.order.findLast((id) => { const i = board.items[id]!; return (i.kind === 'rect' || i.kind === 'ellipse') && pointer.x > i.box.x && pointer.x < i.box.x + i.box.w && pointer.y > i.box.y && pointer.y < i.box.y + i.box.h })
  return { ids: inside ? withGroups(board, [inside]) : [], ring: null, meant: false }
}

const round = (v: number) => Math.round(v)
export const roundRect = (r: Rect): Rect => ({ x: round(r.x), y: round(r.y), w: Math.max(0, round(r.w)), h: Math.max(0, round(r.h)) })

/** The items in view first, then the nearest others. */
export function describeBoard(board: Board, view: Rect): { items: SceneItem[]; omitted: number; recent: Id[]; near: Id[]; strokes: boolean } {
  const m = env.measurer
  const all = board.order.map((id) => ({ id, it: board.items[id]!, b: boundsOf(board.items[id]!, board, m) }))
  const close = pad(view, 160)
  const seen = all.filter((x) => intersects(x.b, close))
  const rest = all.filter((x) => !intersects(x.b, close)).sort((a, b) => rectDistance(a.b, view) - rectDistance(b.b, view))
  const take = [...seen, ...rest].slice(0, LIVE_LIMITS.items)
  const kept = new Set(take.map((x) => x.id))
  const end = (ep: { type: string; itemId?: Id; p?: Point }): SceneItem['from'] => (ep.type === 'point' ? [round(ep.p!.x), round(ep.p!.y)] : kept.has(ep.itemId!) ? ep.itemId! : undefined)
  const items = take.map(({ id, it, b }): SceneItem => {
    const o: SceneItem = { id, kind: it.kind, b: [round(b.x), round(b.y), Math.max(0, round(b.w)), Math.max(0, round(b.h))], by: it.createdBy === 'agent' ? 'me' : 'you' }
    if (it.kind === 'text') {
      o.text = it.source.slice(0, LIVE_LIMITS.itemText)
      const box = boxOf(board, it)
      if (box && kept.has(box)) o.in = box
    } else if (it.kind === 'arrow') {
      if (it.label) o.text = it.label.slice(0, LIVE_LIMITS.itemText)
      const from = end(it.from), to = end(it.to)
      if (from !== undefined) o.from = from
      if (to !== undefined) o.to = to
    } else if (it.kind === 'ink' && it.createdBy !== 'agent') {
      // The corners of the stroke, so that a label or an addition can sit exactly on it.
      let tol = Math.max(4, Math.max(b.w, b.h) / 14)
      let pts = simplify(it.points, tol)
      while (pts.length > 16) pts = simplify(it.points, (tol *= 1.6))
      if (pts.length > 1) o.pts = pts.flatMap((p) => [round(p.x), round(p.y)])
    }
    return o
  })
  const last = Math.max(0, ...board.order.map((id) => board.items[id]!).filter((i) => i.lastEditedBy === 'agent').map((i) => i.modifiedRev))
  const recent = all.filter((x) => x.it.lastEditedBy === 'human' && x.it.modifiedRev > last && kept.has(x.id)).sort((a, b) => b.it.modifiedRev - a.it.modifiedRev).map((x) => x.id).slice(0, 20)
  return { items, omitted: all.length - take.length, recent, near: seen.map((x) => x.id), strokes: seen.some((x) => x.it.kind === 'ink' && x.it.createdBy === 'human') }
}

/** `over`: what Meno circled and numbered here last, on the screen or not. */
export async function buildScene(over: MarkOp[] = [], now = Date.now()): Promise<Scene> {
  const s = getState()
  const { board } = s
  const view = openView(s)
  const d = describeBoard(board, view)
  const pointer = pointerWorld(now)
  const at = pointedAt(s, pointer)
  const known = new Set(d.items.map((i) => i.id))
  const marks = over.flatMap((m): MarkOp[] => (m.op === 'number' ? (known.has(m.id) ? [m] : []) : [{ ...m, ids: m.ids.filter((id) => known.has(id)) }])).filter((m) => m.op === 'number' || m.ids.length).slice(0, 60)
  const focus = union(at.ids.map((id) => boundsOf(board.items[id]!, board, env.measurer))) ?? at.ring ?? { x: view.x + view.w / 2, y: view.y + view.h / 2, w: 1, h: 1 }
  const scene: Scene = {
    board: board.id, items: d.items, omitted: d.omitted, view: roundRect(view), pointed: at.ids.filter((id) => known.has(id)).slice(0, 60), meant: at.meant, ring: at.ring && roundRect(at.ring),
    pointer: pointer && { x: round(pointer.x), y: round(pointer.y) }, recent: d.recent, ...(marks.length && { marks }), free: freeRegions(board, env.measurer, view, focus).slice(0, 6).map(roundRect), image: null,
  }
  if (d.strokes) {
    try {
      // Everything that is near, whole, so no word of it is cut in half.
      const world = roundRect(pad(union([...d.near.map((id) => boundsOf(board.items[id]!, board, env.measurer))]) ?? view, 24))
      const shot = await renderCrop(board, d.near, world, { scaleCap: 1, annotate: true })
      if (shot.bytes <= LIVE_LIMITS.pngBytes) scene.image = { world: roundRect(shot.worldBounds), width: shot.width, height: shot.height, png: shot.pngBase64 }
    } catch { /* The words and boxes still go. */ }
  }
  return scene
}
