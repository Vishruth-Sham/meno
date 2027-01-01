/**
 * Vector marks as SVG markup strings. The live board and the model-crop
 * renderer both use these, so geometry and styles cannot drift apart.
 * Inputs are validated numbers and colours; no user text reaches this file.
 */
import { ink, tint } from './theme.ts'
import { freehandPath, straightCorners, sketchArrow, sketchEllipse, sketchPolyline, sketchRect } from './sketch.ts'
import { arrowPoints, type Measurer } from './geometry.ts'
import type { ArrowItem, Board, Item, Point } from '../../shared/board/types.ts'

const n = (v: number) => (Math.round(v * 100) / 100).toString()

export function inkPath(pts: Point[]): string {
  const p0 = pts[0]!
  if (pts.length === 1) return `M${n(p0.x)} ${n(p0.y)}l0.01 0`
  if (pts.length === 2) return `M${n(p0.x)} ${n(p0.y)}L${n(pts[1]!.x)} ${n(pts[1]!.y)}`
  let d = `M${n(p0.x)} ${n(p0.y)}`
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i]!, b = pts[i + 1]!
    d += `Q${n(a.x)} ${n(a.y)} ${n((a.x + b.x) / 2)} ${n((a.y + b.y) / 2)}`
  }
  const last = pts[pts.length - 1]!
  return d + `L${n(last.x)} ${n(last.y)}`
}

export function arrowHead(pts: Point[], size: number): string {
  const tip = pts[pts.length - 1]!
  let prev = tip
  for (let i = pts.length - 2; i >= 0; i--) {
    prev = pts[i]!
    if (Math.hypot(tip.x - prev.x, tip.y - prev.y) > 0.5) break
  }
  const ang = Math.atan2(tip.y - prev.y, tip.x - prev.x)
  const wing = (da: number) => ({ x: tip.x - size * Math.cos(ang + da), y: tip.y - size * Math.sin(ang + da) })
  const a = wing(0.42), b = wing(-0.42)
  return `M${n(a.x)} ${n(a.y)}L${n(tip.x)} ${n(tip.y)}L${n(b.x)} ${n(b.y)}`
}

export function arrowSvg(a: ArrowItem, pts: Point[]): string {
  const sw = a.style.strokeWidth
  return sketchArrow(a.id, pts, a.head === 'none' ? null : arrowHead(pts, 7 + sw * 2.2), { stroke: ink(a.style.ink), width: sw, dash: !!a.dash })
}

export function itemSvg(it: Item, board: Board, m: Measurer): string {
  const s = it.style
    const paint = { stroke: ink(s.ink), width: s.strokeWidth, ...(s.fill ? { fill: tint(s.fill) } : {}) }
    switch (it.kind) {
      case 'rect':
        return sketchRect(it.id, it.box, paint)
      case 'ellipse':
        return sketchEllipse(it.id, it.box, paint)
      case 'ink': {
        const pts = it.points
        // The person's own pen: a marker stroke whose width follows the hand.
        if (it.createdBy === 'human' && !s.fill && pts.length > 6) {
          const d = freehandPath(pts, s.strokeWidth)
          if (d) return `<path d="${d}" fill="${ink(s.ink)}" stroke="none"/>`
        }
        // Straight-edged marks (table rules, a roof, a diamond) get the same hand as the boxes.
        const corners = it.createdBy === 'agent' || pts.length <= 6 ? straightCorners(pts) : null
        if (corners) {
          const first = corners[0]!, last = corners[corners.length - 1]!
          const closed = corners.length > 3 && Math.hypot(first.x - last.x, first.y - last.y) < 1
          return sketchPolyline(it.id, closed ? corners.slice(0, -1) : corners, { ...paint, roughness: 0.8 }, closed)
        }
        return `<path d="${inkPath(pts)}" fill="${s.fill ? tint(s.fill) : 'none'}" stroke="${ink(s.ink)}" stroke-width="${n(s.strokeWidth)}" stroke-linecap="round" stroke-linejoin="round"/>`
      }
    case 'arrow':
      return arrowSvg(it, arrowPoints(it, board, m))
    case 'text':
      return ''
  }
}
