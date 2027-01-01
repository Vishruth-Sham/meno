/** A whiteboard that is on no screen, as an ask on it needs it. Nothing can be measured here, so the size of words is a guess. */
import type { Scene, SceneItem } from '../../shared/board/ask.ts'
import { boxAround } from '../../shared/board/digest.ts'
import { LIVE_LIMITS } from '../../shared/board/ops.ts'
import type { Board, Id, Item, Rect } from '../../shared/board/types.ts'

const round = Math.round
const around = (pts: { x: number; y: number }[]): Rect => { const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y), x = Math.min(...xs), y = Math.min(...ys); return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y } }
function bounds(it: Item, board: Board, deep = 0): Rect {
  if (it.kind === 'rect' || it.kind === 'ellipse') return it.box
  if (it.kind === 'ink') return around(it.points)
  if (it.kind === 'text') {
    const lines = it.source.split('\n'), w = it.width ?? Math.max(...lines.map((l) => l.length)) * it.fontSize * 0.55, n = lines.reduce((s, l) => s + Math.max(1, Math.ceil((l.length * it.fontSize * 0.55) / Math.max(1, w) - 0.01)), 0)
    return { x: it.at.x, y: it.at.y, w, h: n * it.fontSize * 1.35 }
  }
  const end = (e: typeof it.from) => { if (e.type === 'point') return e.p; const o = 'itemId' in e ? board.items[e.itemId] : undefined; if (!o || deep > 3) return { x: 0, y: 0 }; const b = bounds(o, board, deep + 1); return { x: b.x + b.w / 2, y: b.y + b.h / 2 } }
  return around([end(it.from), end(it.to)])
}
export function roughScene(board: Board): Scene {
  const items = board.order.slice(-LIVE_LIMITS.items).map((id): SceneItem => {
    const it = board.items[id]!, b = bounds(it, board), o: SceneItem = { id, kind: it.kind, b: [round(b.x), round(b.y), Math.max(0, round(b.w)), Math.max(0, round(b.h))], by: it.createdBy === 'agent' ? 'me' : 'you' }
    if (it.kind === 'text') { o.text = it.source.slice(0, LIVE_LIMITS.itemText); const box = boxAround(board, it); if (box) o.in = box }
    if (it.kind === 'arrow') {
      const end = (e: typeof it.from): Id | [number, number] | undefined => (e.type === 'point' ? [round(e.p.x), round(e.p.y)] : 'itemId' in e ? e.itemId : undefined), from = end(it.from), to = end(it.to)
      if (it.label) o.text = it.label.slice(0, LIVE_LIMITS.itemText)
      if (from !== undefined) o.from = from
      if (to !== undefined) o.to = to
    }
    return o
  })
  const all = items.length ? around(items.flatMap((i) => [{ x: i.b[0], y: i.b[1] }, { x: i.b[0] + i.b[2], y: i.b[1] + i.b[3] }])) : { x: 0, y: 0, w: 0, h: 0 }
  const w = Math.max(1100, round(all.w)), h = Math.max(620, round(all.h))
  const free = items.length ? [{ x: round(all.x + all.w) + 60, y: round(all.y), w: 600, h }, { x: round(all.x), y: round(all.y + all.h) + 60, w, h: 400 }] : [{ x: 0, y: 0, w, h }]
  return { board: board.id, items, omitted: board.order.length - items.length, view: { x: round(all.x) - 40, y: round(all.y) - 40, w: w + 80, h: h + 80 }, pointed: [], meant: false, pointer: null, ring: null, recent: [], free, image: null }
}
