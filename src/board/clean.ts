/**
 * "Clean this": the same drawing, straightened. Rough boxes, ovals, lines and arrows become clean ones, rows line
 * up and loose arrows reach their boxes. It is all code, and no word or connection may change. If one would, nothing does.
 */
import { newId, type ArrowItem, type Board, type Endpoint, type Id, type Item, type Point } from '../../shared/board/types.ts'
import { commit, env, foldUndo } from './actions.ts'
import { applyEdit, create, translateItem, type Change, type ItemDraft } from './commands.ts'
import { boundsOf, contains, dist, pad, pointsBounds, polylineLength, type Measurer } from './geometry.ts'
import { recognize } from './recognize.ts'
import { getState } from './store.ts'
import { tidy } from './tidy.ts'

/** Anything smaller is most likely a letter. */
const MIN_W = 56, MIN_H = 34, MIN_LINE = 48
const HEAD = 40, NEAR = 18, REACH = 30

/** The first step: strokes become what they were meant to be. */
export function shapes(board: Board, ids: Id[]): Change[] {
  const strokes = ids.map((id) => board.items[id]).filter((i): i is Extract<Item, { kind: 'ink' }> => i?.kind === 'ink' && i.createdBy === 'human' && !i.groupId)
  const drafts: ItemDraft[] = [], gone: Id[] = [], lines: { id: Id; from: Point; to: Point; style: Item['style'] }[] = []
  for (const s of strokes) {
    const b = pointsBounds(s.points)
    if (polylineLength(s.points) < MIN_LINE) continue
    // A stroke is kept as its corners, so a straight one is two points.
    const r = s.points.length === 2 ? { type: 'line' as const, from: s.points[0]!, to: s.points[1]! } : recognize(s.points)
    if ((r.type === 'rect' || r.type === 'ellipse') && b.w >= MIN_W && b.h >= MIN_H) { drafts.push({ id: newId('i'), kind: r.type, box: r.box, style: s.style }); gone.push(s.id) }
    else if (r.type === 'line' && dist(r.from, r.to) >= MIN_LINE) lines.push({ id: s.id, from: r.from, to: r.to, style: s.style })
    else if (r.type === 'arrow' && dist(r.from, r.to) >= MIN_LINE) { drafts.push(arrow(r.from, r.to, s.style)); gone.push(s.id) }
  }
  // A line with a head at one end is an arrow drawn in two or three strokes. Letters written by the end of a line are not a head.
  const small = strokes.filter((s) => !gone.includes(s.id) && !lines.some((l) => l.id === s.id)).map((s) => ({ id: s.id, points: s.points, b: pointsBounds(s.points) })).filter((s) => Math.max(s.b.w, s.b.h) <= HEAD)
  for (const l of lines) {
    const at = (tip: Point, tail: Point) => head(tip, tail, small.filter((s) => !gone.includes(s.id)))
    const end = at(l.to, l.from), start = at(l.from, l.to)
    const heads = end.length ? end : start
    if (heads.length) { drafts.push(end.length ? arrow(l.from, l.to, l.style) : arrow(l.to, l.from, l.style)); gone.push(l.id, ...heads.map((h) => h.id)) }
    else {
      const points = level(l.from, l.to), was = strokes.find((s) => s.id === l.id)!.points
      if (was.length === 2 && points.every((p, i) => dist(p, was[i]!) < 0.01)) continue
      drafts.push({ id: newId('i'), kind: 'ink', points, style: l.style })
      gone.push(l.id)
    }
  }
  if (!drafts.length) return []
  // Arrows reach the box they stop just short of.
  const boxes = [...board.order.map((id) => board.items[id]!).filter((i) => !gone.includes(i.id)), ...drafts].filter((i): i is Extract<Item, { kind: 'rect' | 'ellipse' }> => i.kind === 'rect' || i.kind === 'ellipse')
  const reach = (e: Endpoint, not: Id | null): Endpoint => {
    if (e.type !== 'point') return e
    let best: { id: Id; d: number } | null = null
    for (const { id, box: b } of boxes) {
      if (id === not) continue
      const d = Math.hypot(Math.max(b.x - e.p.x, 0, e.p.x - b.x - b.w), Math.max(b.y - e.p.y, 0, e.p.y - b.y - b.h))
      if (d <= REACH && (!best || d < best.d)) best = { id, d }
    }
    return best ? { type: 'bound', itemId: best.id, side: 'auto' } : e
  }
  const done = drafts.map((d): ItemDraft => {
    if (d.kind !== 'arrow') return d
    const from = reach(d.from, null), to = reach(d.to, from.type === 'bound' ? from.itemId : null)
    return { ...d, from, to }
  })
  return [...gone.map((id) => ({ id, after: null, action: 'delete' as const })), ...create(done)]
}
/**
 * The strokes that make a head on this tip: two straight arms that start at it and lean back, one on each side of the line. Either one
 * stroke with its point at the tip, or two. Anything else near there is something they wrote, and stays.
 */
function head(tip: Point, tail: Point, near: { id: Id; points: Point[] }[]): { id: Id }[] {
  const back = Math.atan2(tail.y - tip.y, tail.x - tip.x)
  /** 1 or -1 for the side it leans to. 0 when it is no arm. */
  const arm = (pts: Point[]): number => {
    const a = pts[0]!, b = pts.at(-1)!, long = dist(a, b)
    if (long < 7 || polylineLength(pts) > long * 1.15 || dist(a, tip) > NEAR) return 0
    let turn = Math.atan2(b.y - a.y, b.x - a.x) - back
    while (turn > Math.PI) turn -= Math.PI * 2
    while (turn < -Math.PI) turn += Math.PI * 2
    return Math.abs(turn) > 0.17 && Math.abs(turn) < 1.35 ? Math.sign(turn) : 0
  }
  const single: { id: Id; side: number }[] = []
  for (const s of near) {
    let k = 0
    s.points.forEach((p, i) => { if (dist(p, tip) < dist(s.points[k]!, tip)) k = i })
    // The corner of a V is the point farthest from the line between its ends.
    const a = s.points[0]!, b = s.points.at(-1)!, off = (p: Point) => Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y))
    const c = s.points.reduce((best, p, i) => (off(p) > off(s.points[best]!) ? i : best), 0)
    if (c > 0 && c < s.points.length - 1) {
      const one = arm(s.points.slice(0, c + 1).reverse()), two = arm(s.points.slice(c))
      if (one && one === -two) return [{ id: s.id }]
    }
    const side = arm(k >= s.points.length / 2 ? [...s.points].reverse() : s.points)
    if (side) single.push({ id: s.id, side })
  }
  const up = single.filter((s) => s.side > 0), down = single.filter((s) => s.side < 0)
  return up.length === 1 && down.length === 1 ? [up[0]!, down[0]!] : []
}
const arrow = (from: Point, to: Point, style: Item['style']): ItemDraft => ({ id: newId('i'), kind: 'arrow', from: { type: 'point', p: from }, to: { type: 'point', p: to }, bends: [], style })
/** A line that is nearly level or upright becomes so. */
function level(a: Point, b: Point): Point[] {
  const dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y)
  if (dy < dx * 0.09) { const y = (a.y + b.y) / 2; return [{ x: a.x, y }, { x: b.x, y }] }
  if (dx < dy * 0.09) { const x = (a.x + b.x) / 2; return [{ x, y: a.y }, { x, y: b.y }] }
  return [a, b]
}

/** The second step: things line up. What stands in a box, or was written in it, moves with it. */
export function straighten(board: Board, ids: Id[], m: Measurer): Change[] {
  const labels = new Set(ids.filter((id) => { const i = board.items[id]; return i?.kind === 'text' && i.groupId }))
  const changes = tidy(board, ids.filter((id) => { const i = board.items[id]; return !!i && (i.kind === 'rect' || i.kind === 'ellipse' || i.kind === 'arrow' || labels.has(id)) }), m, true)
  const moved = new Map(changes.map((c) => [c.id, c]))
  for (const c of changes) {
    const was = board.items[c.id], now = c.after
    if (!was || !now || (was.kind !== 'rect' && was.kind !== 'ellipse') || (now.kind !== 'rect' && now.kind !== 'ellipse')) continue
    const dx = now.box.x + now.box.w / 2 - was.box.x - was.box.w / 2, dy = now.box.y + now.box.h / 2 - was.box.y - was.box.h / 2
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) continue
    for (const id of board.order) {
      const it = board.items[id]!
      if (moved.has(id) || it.kind === 'arrow' || !contains(pad(was.box, 4), boundsOf(it, board, m))) continue
      moved.set(id, { id, after: translateItem(it, dx, dy), action: 'move' })
    }
  }
  return [...moved.values()]
}

const words = (b: Board) => b.order.flatMap((id) => { const i = b.items[id]!; return i.kind === 'text' ? [i.source] : i.kind === 'arrow' && i.label ? [i.label] : [] }).sort().join('\n')
const joins = (b: Board, from: Board) => Object.values(from.items).filter((i): i is ArrowItem => i.kind === 'arrow').every((a) => {
  const now = b.items[a.id]
  return now?.kind === 'arrow' && (['from', 'to'] as const).every((k) => { const e = a[k], n = now[k]; return e.type === 'point' || (n.type === e.type && n.itemId === e.itemId) })
})
export function cleaned(board: Board, ids: Id[], m: Measurer): { first: Change[]; then: Change[] } | null {
  const meta = { actorId: 'human:local' as const, label: 'Clean' }
  const first = shapes(board, ids)
  const one = first.length ? applyEdit(board, first, meta)?.board ?? board : board
  const made = one.order.filter((id) => !board.items[id])
  const then = straighten(one, [...ids.filter((id) => one.items[id]), ...made], m)
  const two = then.length ? applyEdit(one, then, meta)?.board ?? one : one
  if (words(two) !== words(board) || !joins(two, board)) return null
  return first.length || then.length ? { first, then } : null
}
/** False when there was nothing to straighten. */
export function clean(ids: Id[] | null): boolean {
  const { board } = getState()
  const what = cleaned(board, ids?.length ? ids : board.order, env.measurer)
  if (!what) return false
  const a = what.first.length ? commit(what.first, { label: 'Clean' }) : null
  const b = what.then.length ? commit(what.then, { label: 'Clean' }) : null
  if (a && b) foldUndo(a, b)
  return true
}
