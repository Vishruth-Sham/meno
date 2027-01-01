/** Finds room for a drawing: where Meno asked for it if that is free, otherwise the nearest place that is. */
import { boundsOf, centre, intersects, itemTouchesRect, pad, rectDistance, segmentHitsRect, union, type Measurer } from './geometry.ts'
import type { Board, Id, Point, Rect } from '../../shared/board/types.ts'

const GAP = 48, STEP = 48, MAX_STEPS = 10, CLEARANCE = 14
type Side = 'right' | 'below' | 'left' | 'above'

export type PlaceInput = {
  board: Board
  anchorId: Id
  side: Side | 'auto'
  viewport: Rect
  measurer: Measurer
  /** Extra occupied rects, e.g. a text box the user is typing into right now. */
  reserved?: Rect[]
}
export type Placement = { origin: Point; side: Side; fallback: boolean; cost: number }

function offscreenFraction(r: Rect, view: Rect): number {
  const ix = Math.max(0, Math.min(r.x + r.w, view.x + view.w) - Math.max(r.x, view.x))
  const iy = Math.max(0, Math.min(r.y + r.h, view.y + view.h) - Math.max(r.y, view.y))
  const a = r.w * r.h
  return a <= 0 ? 0 : 1 - (ix * iy) / a
}

/** Is the padded rect free of existing marks? Hollow outlines block only along their stroke. */
export function isFree(r: Rect, board: Board, m: Measurer, reserved: Rect[] = [], bounds?: Map<Id, Rect>): boolean {
  const probe = pad(r, CLEARANCE)
  for (const res of reserved) if (intersects(probe, res)) return false
  for (const id of board.order) {
    const it = board.items[id]!
    const b = bounds?.get(id) ?? boundsOf(it, board, m)
    if (!intersects(b, probe)) continue
    if (itemTouchesRect(it, probe, board, m)) return false
  }
  return true
}

/** Deterministic candidate search around the anchor, ranked by the brief's cost heuristic. */
export function findPlacement(size: { w: number; h: number }, input: PlaceInput, externalTargets: Id[] = []): Placement {
  const { board, measurer: m, viewport } = input
  const anchorItem = board.items[input.anchorId]
  const bounds = new Map<Id, Rect>()
  for (const id of board.order) bounds.set(id, boundsOf(board.items[id]!, board, m))
  const anchor = anchorItem ? bounds.get(input.anchorId)! : { x: viewport.x + viewport.w / 2, y: viewport.y + viewport.h / 2, w: 0, h: 0 }
  const all: Side[] = ['right', 'below', 'left', 'above']
  const room: Record<Side, number> = {
    right: viewport.x + viewport.w - (anchor.x + anchor.w),
    below: viewport.y + viewport.h - (anchor.y + anchor.h),
    left: anchor.x - viewport.x,
    above: anchor.y - viewport.y,
  }
  const mostVisible = [...all].sort((a, b) => room[b] - room[a])[0]!
  const preferred: Side = input.side === 'auto' ? (size.h > size.w * 1.2 && room.right > size.w ? 'right' : mostVisible === 'left' || mostVisible === 'above' ? mostVisible : 'below') : input.side
  const sides = [...new Set<Side>([preferred, mostVisible, 'below', 'right', 'left', 'above'])]
  const targets = externalTargets.flatMap((id) => (bounds.has(id) ? [{ id, r: bounds.get(id)! }] : []))

  let best: Placement | null = null
  let index = 0
  for (const side of sides) {
    for (let step = 0; step <= MAX_STEPS; step++) {
      const gap = GAP + step * STEP
      const horizontal = side === 'right' || side === 'left'
      const aligns = horizontal
        ? [anchor.y, anchor.y + anchor.h / 2 - size.h / 2, anchor.y + anchor.h - size.h]
        : [anchor.x, anchor.x + anchor.w / 2 - size.w / 2, anchor.x + anchor.w - size.w]
      for (const al of aligns) {
        index++
        const origin: Point =
          side === 'right' ? { x: anchor.x + anchor.w + gap, y: al }
          : side === 'left' ? { x: anchor.x - gap - size.w, y: al }
          : side === 'below' ? { x: al, y: anchor.y + anchor.h + gap }
          : { x: al, y: anchor.y - gap - size.h }
        const r = { x: origin.x, y: origin.y, w: size.w, h: size.h }
        if (!isFree(r, board, m, input.reserved, bounds)) continue
        // Crossings: existing marks a straight leader from the answer to each target would cut through.
        let crossings = 0
        const c = centre(r)
        for (const t of targets) {
          const tc = centre(t.r)
          for (const id of board.order) {
            if (id === t.id || id === input.anchorId) continue
            const it = board.items[id]!
            if (it.kind === 'arrow') continue
            if (segmentHitsRect(c, tc, bounds.get(id)!) && itemTouchesRect(it, pad(bounds.get(id)!, -1), board, m)) crossings++
          }
        }
        const cost = rectDistance(anchor, r) / 500 + 2 * offscreenFraction(r, viewport) + 1.5 * crossings + (side === preferred ? 0 : 0.35) + index * 1e-6
        if (!best || cost < best.cost) best = { origin, side, fallback: false, cost }
      }
    }
  }
  if (best) return best
  // Nothing local fits: go beyond the nearest outer edge of everything. Offscreen beats overlap.
  const content = union([...bounds.values(), ...(input.reserved ?? [])]) ?? anchor
  const right = { x: content.x + content.w + GAP + 8, y: anchor.y }
  const below = { x: anchor.x, y: content.y + content.h + GAP + 8 }
  const dRight = right.x - (anchor.x + anchor.w), dBelow = below.y - (anchor.y + anchor.h)
  return dRight <= dBelow ? { origin: right, side: 'right', fallback: true, cost: Infinity } : { origin: below, side: 'below', fallback: true, cost: Infinity }
}

/**
 * Empty rectangles inside `area`, nearest `focus` first: greedy largest-empty-rectangle over a
 * coarse occupancy grid. Told to the model so it can choose where its answer goes.
 */
export function freeRegions(board: Board, m: Measurer, area: Rect, focus: Rect, opts: { cell?: number; max?: number; minW?: number; minH?: number; reserved?: Rect[] } = {}): Rect[] {
  const cell = opts.cell ?? 24
  const cols = Math.max(1, Math.floor(area.w / cell)), rows = Math.max(1, Math.floor(area.h / cell))
  if (cols * rows > 40_000) return []
  const busy: boolean[] = new Array(cols * rows).fill(false)
  const blocks = [...board.order.map((id) => pad(boundsOf(board.items[id]!, board, m), CLEARANCE)), ...(opts.reserved ?? []).map((r) => pad(r, CLEARANCE))]
  for (const b of blocks) {
    const c0 = Math.max(0, Math.floor((b.x - area.x) / cell)), c1 = Math.min(cols - 1, Math.floor((b.x + b.w - area.x) / cell))
    const r0 = Math.max(0, Math.floor((b.y - area.y) / cell)), r1 = Math.min(rows - 1, Math.floor((b.y + b.h - area.y) / cell))
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) busy[r * cols + c] = true
  }
  const out: Rect[] = []
  const minW = Math.ceil((opts.minW ?? 200) / cell), minH = Math.ceil((opts.minH ?? 96) / cell)
  for (let k = 0; k < (opts.max ?? 6); k++) {
    // Largest rectangle of free cells (histogram method).
    const h = new Array(cols).fill(0)
    let best = { a: 0, c: 0, r: 0, w: 0, hh: 0 }
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) h[c] = busy[r * cols + c] ? 0 : h[c] + 1
      const stack: number[] = []
      for (let c = 0; c <= cols; c++) {
        const cur = c === cols ? 0 : h[c]
        while (stack.length && h[stack[stack.length - 1]!] >= cur) {
          const top = stack.pop()!
          const height = h[top]
          const left = stack.length ? stack[stack.length - 1]! + 1 : 0
          const width = c - left
          if (width >= minW && height >= minH && width * height > best.a) best = { a: width * height, c: left, r: r - height + 1, w: width, hh: height }
        }
        stack.push(c)
      }
    }
    if (!best.a) break
    out.push({ x: area.x + best.c * cell, y: area.y + best.r * cell, w: best.w * cell, h: best.hh * cell })
    for (let r = best.r; r < best.r + best.hh; r++) for (let c = best.c; c < best.c + best.w; c++) busy[r * cols + c] = true
  }
  return out.sort((a, b) => rectDistance(focus, a) - rectDistance(focus, b))
}

/** The model's chosen spot, kept if free, else the nearest free spot within reach. */
export function placeAt(size: { w: number; h: number }, at: Point, input: PlaceInput): Placement | null {
  const bounds = new Map<Id, Rect>()
  for (const id of input.board.order) bounds.set(id, boundsOf(input.board.items[id]!, input.board, input.measurer))
  // The model's spot must also be on screen when the answer fits on screen at all.
  const v = input.viewport
  const fitsView = size.w <= v.w - 32 && size.h <= v.h - 32
  const onScreen = (x: number, y: number) => !fitsView || (x >= v.x + 16 && y >= v.y + 16 && x + size.w <= v.x + v.w - 16 && y + size.h <= v.y + v.h - 16)
  const tryAt = (x: number, y: number) => onScreen(x, y) && isFree({ x, y, w: size.w, h: size.h }, input.board, input.measurer, input.reserved, bounds)
  if (tryAt(at.x, at.y)) return { origin: at, side: 'right', fallback: false, cost: 0 }
  for (let ring = 1; ring <= 12; ring++) {
    const d = ring * 24
    let best: Point | null = null
    for (let i = -ring; i <= ring; i++) {
      for (const [dx, dy] of [[i * 24, -d], [i * 24, d], [-d, i * 24], [d, i * 24]] as const) {
        const p = { x: at.x + dx, y: at.y + dy }
        if (tryAt(p.x, p.y) && (!best || Math.hypot(p.x - at.x, p.y - at.y) < Math.hypot(best.x - at.x, best.y - at.y))) best = p
      }
    }
    if (best) return { origin: best, side: 'right', fallback: false, cost: ring }
  }
  return null
}
