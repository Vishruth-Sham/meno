/**
 * Lays a diagram out: the operations a drawing on a board is made of, on a board that is never kept. Pure given a Measurer,
 * so the server can say what would be wrong with it before anybody sees it.
 */
import { AGENT, emptyBoard, type Board, type Rect } from '../../shared/board/types.ts'
import { readDiagram, type DiagramOp } from '../../shared/diagram.ts'
import { applyEdit, type Change } from './commands.ts'
import { arrowPoints, boundsOf, boundsOfMany, intersects, pad, pointAlong, union, type Measurer } from './geometry.ts'
import { expandGraph } from './graph.ts'
import { applyOp, type LiveCtx } from './liveOps.ts'
import { tidy } from './tidy.ts'

/** The width of the text of a page. Drawn at most this large, and never so small that its words cannot be read. */
export const PAGE = 640, LARGEST = 0.85, SMALLEST = 0.7
/** Taller than this it is no longer something beside a paragraph. */
const TALLEST = 560
/** In Chat it can be what they asked for, and then nothing would be seen of it. */
export const TALLEST_CHAT = 1200
/** Closer together than on a board, where there is room. */
const CLOSE = { minW: 72, minH: 42, padX: 16, padY: 9, nodes: 28, ranks: 46 }
export type Laid = { board: Board; box: Rect; faults: string[] }

type Graph = Extract<DiagramOp, { op: 'graph' }>
/**
 * Layers where everything leads to most of the next one, like a network of units: every layer stands in the order it was
 * named, evenly, around one middle. Null for any other graph.
 */
function layers(op: Graph, m: Measurer): DiagramOp[] | null {
  const edges = (op.edges ?? []).filter((e) => e.from !== e.to), nodes = [...new Map(op.nodes.map((n) => [n.id, n])).values()]
  if (edges.length <= nodes.length || edges.some((e) => e.label?.trim())) return null
  const rank = new Map(nodes.map((n) => [n.id, 0]))
  for (let i = 0; i <= nodes.length; i++) {
    let moved = false
    for (const e of edges) { const a = rank.get(e.from), b = rank.get(e.to); if (a === undefined || b === undefined) return null; if (b < a + 1) { rank.set(e.to, a + 1); moved = true } }
    if (!moved) break
    if (i === nodes.length) return null
  }
  // One that only leads in, such as a bias, stands right before what it leads to.
  for (const n of nodes) { const to = edges.filter((e) => e.from === n.id).map((e) => rank.get(e.to)!); if (to.length && !edges.some((e) => e.to === n.id)) rank.set(n.id, Math.min(...to) - 1) }
  if (edges.some((e) => rank.get(e.to)! !== rank.get(e.from)! + 1)) return null
  const right = op.dir === 'right', size = new Map(expandGraph({ ...op, edges: [] }, m, CLOSE).ops.flatMap((o) => (o.op === 'box' && o.id ? [[o.id, { w: o.w, h: o.h }] as const] : [])))
  const all = Array.from({ length: Math.max(...rank.values()) + 1 }, (_, r) => nodes.filter((n) => rank.get(n.id) === r))
  const long = (n: { id: string }) => (right ? size.get(n.id)!.h : size.get(n.id)!.w), deep = (n: { id: string }) => (right ? size.get(n.id)!.w : size.get(n.id)!.h)
  const spans = all.map((l) => l.reduce((t, n) => t + long(n), (l.length - 1) * GAP)), widest = Math.max(...spans)
  const apart = Math.min(150, Math.max(60, widest * 0.42)), out: DiagramOp[] = []
  let at = 0
  all.forEach((l, r) => {
    const thick = Math.max(...l.map(deep))
    let along = (widest - spans[r]!) / 2
    for (const n of l) {
      const { w, h } = size.get(n.id)!, off = at + (thick - deep(n)) / 2
      out.push({ op: 'box', id: n.id, x: right ? off : along, y: right ? along : off, w, h, text: n.text, ...(n.shape && { shape: n.shape }), ...(n.fill && { fill: n.fill }) } as DiagramOp)
      along += long(n) + GAP
    }
    at += thick + apart
  })
  return [...out, ...edges.map((e): DiagramOp => ({ op: 'arrow', from: e.from, to: e.to, ...(e.dashed && { dashed: true }) }))]
}
const GAP = 20

function lay(ops: DiagramOp[], m: Measurer, dir?: 'down' | 'right'): Laid {
  let board = emptyBoard('diagram')
  const ctx: LiveCtx = { names: new Map(), origin: null }, faults: string[] = []
  const put = (changes: Change[]) => { const r = applyEdit(board, changes, { actorId: AGENT, label: 'Meno' }); if (r) board = r.board }
  let waiting: Exclude<DiagramOp, { op: 'graph' }>[] = []
  const draw = (op: Exclude<DiagramOp, { op: 'graph' }>, last = false) => {
    let r: ReturnType<typeof applyOp>
    // A size or a place that a board does not take.
    try { r = applyOp(op, board, ctx, m); if (r.kind === 'changes') put(r.changes) } catch { faults.push(`${JSON.stringify(op).slice(0, 80)} is too large or too far away`); return }
    if (r.kind === 'changes') return
    if (r.kind === 'skip') faults.push(r.why)
    else if (last) faults.push(`an arrow goes to or from something that is not in it: ${op.op === 'arrow' ? [op.from, op.to].filter((e) => typeof e === 'string' && !ctx.names.has(e)).join(', ') : ''}`)
    else waiting.push(op)
  }
  for (const op of ops) {
    if (op.op !== 'graph') { draw(op); continue }
    const ids = new Set(op.nodes.map((n) => n.id)), lost = (op.edges ?? []).flatMap((e) => [e.from, e.to]).filter((id) => !ids.has(id))
    if (lost.length) faults.push(`an arrow goes to or from something that is not in it: ${[...new Set(lost)].join(', ')}`)
    // Under what is there already, unless it says where.
    const had = boundsOfMany(board.order, board, m), one = dir ? { ...op, dir } : op
    ctx.origin = { x: op.x ?? had?.x ?? 0, y: op.y ?? (had ? had.y + had.h + 32 : 0) }
    for (const o of layers(one, m) ?? expandGraph(one, m, CLOSE).ops) draw(o as Exclude<DiagramOp, { op: 'graph' }>)
    ctx.origin = null
  }
  const rest = waiting
  waiting = []
  for (const op of rest) draw(op, true)
  // A graph is laid out already. What was placed by eye is put straight.
  if (ops.some((o) => o.op !== 'graph')) put(tidy(board, board.order, m))
  return { board, box: pad(union([...board.order.map((id) => boundsOf(board.items[id]!, board, m)), ...labelsOf(board, m).map((l) => l.at)]) ?? { x: 0, y: 0, w: 0, h: 0 }, 2), faults }
}

/** Where everything goes. One that runs to the right and has no room for it runs down. */
export function layOut(t: string, m: Measurer, width = PAGE): Laid {
  const { ops, bad } = readDiagram(t)
  let laid = lay(ops, m)
  if (laid.box.w * SMALLEST > width && ops.length === 1 && ops[0]!.op === 'graph' && ops[0]!.dir === 'right') { const down = lay(ops, m, 'down'); if (down.box.w < laid.box.w) laid = down }
  return { ...laid, faults: [...bad, ...laid.faults] }
}

/** Where the words on each arrow go: on its line, off every box and off each other. `clear` is false when there is no such place. */
export function labelsOf(board: Board, m: Measurer): { id: string; text: string; at: Rect; clear: boolean }[] {
  const all = board.order.map((id) => board.items[id]!), taken = all.filter((i) => i.kind === 'rect' || i.kind === 'ellipse' || (i.kind === 'text' && !i.groupId)).map((i) => boundsOf(i, board, m))
  const lines = all.flatMap((i) => (i.kind === 'arrow' ? [{ i, pts: arrowPoints(i, board, m) }] : []))
  return lines.flatMap(({ i, pts }): { id: string; text: string; at: Rect; clear: boolean }[] => {
    if (!i.label) return []
    const s = m.label(i.label)
    let first: Rect | null = null
    for (const dx of [0, -0.25, 0.25, -0.42, 0.42]) for (const t of [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74]) {
      const p = pointAlong(pts, t), at = { x: p.x - s.w / 2 + dx * s.w, y: p.y - s.h / 2, w: s.w, h: s.h }
      first ??= at
      if (taken.some((b) => intersects(pad(at, 2), b))) continue
      taken.push(at)
      return [{ id: i.id, text: i.label, at, clear: true }]
    }
    taken.push(first!)
    return [{ id: i.id, text: i.label, at: first!, clear: false }]
  })
}

/** Why it could not be shown as it is meant, in words whoever drew it can act on. */
export function diagramFaults(t: string, m: Measurer, tallest = TALLEST): string[] {
  const { ops, bad } = readDiagram(t)
  if (!ops.length) return bad
  const { board, box, faults } = layOut(t, m), out = [...faults]
  const all = board.order.map((id) => board.items[id]!), own = all.filter((i) => !(i.kind === 'text' && i.groupId))
  if (own.length < 3) out.push('it holds fewer than three things, so the words alone say it')
  const solid = own.filter((i) => i.kind !== 'arrow' && i.kind !== 'ink').map((i) => ({ i, at: boundsOf(i, board, m) }))
  const holds = (a: Rect, b: Rect) => b.x >= a.x - 1 && b.y >= a.y - 1 && b.x + b.w <= a.x + a.w + 1 && b.y + b.h <= a.y + a.h + 1
  if (solid.some((a, n) => solid.slice(n + 1).some((b) => intersects(pad(a.at, -3), pad(b.at, -3)) && !(a.i.kind !== 'text' && holds(a.at, b.at)) && !(b.i.kind !== 'text' && holds(b.at, a.at))))) out.push('things in it lie on top of each other. A graph is laid out for you')
  const lost = labelsOf(board, m).filter((l) => !l.clear)
  if (lost.length) out.push(`there is no room for ${lost.map((l) => `"${l.text}"`).join(', ')} on its arrow. Use shorter words, or none there`)
  if (box.w * SMALLEST > PAGE) out.push('it is too wide for the page. Use fewer things side by side, or shorter words')
  if (box.h * Math.min(LARGEST, PAGE / box.w) > tallest) out.push('it is too tall to stand beside a paragraph. Show less of it')
  return [...new Set(out)]
}
