/**
 * Strokes and function plots from the model, turned into ordinary board items.
 */
import { parseExpr } from '../../shared/board/mathexpr.ts'
import type { Shape } from '../../shared/board/base.ts'
import { AGENT_INK, type ItemDraft } from './commands.ts'
import { newId, type Endpoint, type Id, type Point } from '../../shared/board/types.ts'

/** Meno has one colour, whatever a model asks for. */
export const FILL = '#E6EEF9'
const QUIET = AGENT_INK

const style = (width: number | undefined, fill?: boolean) => ({ ink: AGENT_INK, strokeWidth: width ?? 1.8, ...(fill ? { fill: FILL } : {}) })

/** Catmull-Rom through the given points, sampled, so a few control points read as a curve. */
export function smoothPath(pts: Point[], closed = false, samples = 8): Point[] {
  if (pts.length < 3) return pts
  const P = closed ? [pts[pts.length - 1]!, ...pts, pts[0]!, pts[1]!] : [pts[0]!, ...pts, pts[pts.length - 1]!]
  const out: Point[] = []
  for (let i = 1; i < P.length - 2; i++) {
    const p0 = P[i - 1]!, p1 = P[i]!, p2 = P[i + 1]!, p3 = P[i + 2]!
    for (let k = 0; k < samples; k++) {
      const t = k / samples, t2 = t * t, t3 = t2 * t
      out.push({
        x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      })
    }
  }
  out.push(closed ? pts[0]! : pts[pts.length - 1]!)
  return out
}

/**
 * Board ink renders as a smoothed stroke, which turns a triangle into a blob. Pinning each corner
 * with points just beside it keeps straight edges straight and corners crisp.
 */
export function straightPath(pts: Point[]): Point[] {
  if (pts.length < 3) return pts
  const out: Point[] = []
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!, b = pts[i + 1]!
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    const u = len > 0 ? Math.min(0.5, 1.5 / len) : 0
    out.push(a, { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }, { x: b.x - (b.x - a.x) * u, y: b.y - (b.y - a.y) * u })
  }
  out.push(pts[pts.length - 1]!)
  return out
}

const nice = (v: number) => (Math.abs(v) >= 100 || Number.isInteger(v) ? String(Math.round(v)) : String(Math.round(v * 100) / 100))

/** Axes, ticks, labels and the sampled curve of y = f(x) inside box (x, y, w, h). */
function plotDrafts(sh: Extract<Shape, { type: 'plot' }>, groupId: Id): ItemDraft[] {
  const f = parseExpr(sh.fn)
  const N = 240
  const xs = Array.from({ length: N + 1 }, (_, i) => sh.xMin + ((sh.xMax - sh.xMin) * i) / N)
  const ys = xs.map((x) => f(x))
  const finite = ys.filter((v) => Number.isFinite(v))
  let yMin = sh.yMin ?? Math.min(...finite)
  let yMax = sh.yMax ?? Math.max(...finite)
  if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) { yMin = -1; yMax = 1 }
  if (yMax - yMin < 1e-9) { yMin -= 1; yMax += 1 }
  const pad = sh.yMin === undefined || sh.yMax === undefined ? (yMax - yMin) * 0.08 : 0
  yMin -= pad; yMax += pad
  const X = (x: number) => sh.x + ((x - sh.xMin) / (sh.xMax - sh.xMin)) * sh.w
  const Y = (y: number) => sh.y + sh.h - ((y - yMin) / (yMax - yMin)) * sh.h
  const out: ItemDraft[] = []
  const axisStyle = { ink: QUIET, strokeWidth: 1.2 }
  // Axes through zero when zero is in range, else along the box edge.
  const ax = Y(yMin <= 0 && yMax >= 0 ? 0 : yMin)
  const ay = X(sh.xMin <= 0 && sh.xMax >= 0 ? 0 : sh.xMin)
  const pt = (p: Point): Endpoint => ({ type: 'point', p })
  out.push({ id: newId('i'), kind: 'arrow', from: pt({ x: sh.x, y: ax }), to: pt({ x: sh.x + sh.w + 12, y: ax }), bends: [], style: axisStyle, groupId })
  out.push({ id: newId('i'), kind: 'arrow', from: pt({ x: ay, y: sh.y + sh.h }), to: pt({ x: ay, y: sh.y - 12 }), bends: [], style: axisStyle, groupId })
  const label = (x: number, y: number, s: string, fontSize = 12) =>
    out.push({ id: newId('i'), kind: 'text', at: { x, y }, width: 160, source: s, format: 'rich', fontSize, style: { ink: QUIET, strokeWidth: 1 }, groupId })
  label(sh.x - 4, ax + 4, nice(sh.xMin))
  label(sh.x + sh.w - 18, ax + 4, nice(sh.xMax))
  label(ay + 6, sh.y - 4, nice(yMax))
  if (yMin < 0) label(ay + 6, sh.y + sh.h - 16, nice(yMin))
  if (sh.xLabel) label(sh.x + sh.w + 16, ax - 10, sh.xLabel, 14)
  if (sh.yLabel) label(ay + 8, sh.y - 30, sh.yLabel, 14)
  // The curve, split wherever it leaves the range or is undefined.
  let run: Point[] = []
  const flush = () => {
    if (run.length > 1) out.push({ id: newId('i'), kind: 'ink', points: run, style: style(2.2), groupId })
    run = []
  }
  xs.forEach((x, i) => {
    const y = ys[i]!
    if (!Number.isFinite(y) || y < yMin || y > yMax) return flush()
    run.push({ x: Math.round(X(x) * 10) / 10, y: Math.round(Y(y) * 10) / 10 })
  })
  flush()
  return out
}

/** All drafts for a drawing, in the drawing's own coordinates shifted by (dx, dy). */
export function drawingDrafts(shapes: Shape[], dx = 0, dy = 0): ItemDraft[] {
  const groupId = newId('g')
  const out: ItemDraft[] = []
  for (const sh of shapes) {
    switch (sh.type) {
      case 'path': {
        const pts: Point[] = []
        for (let i = 0; i + 1 < sh.points.length; i += 2) pts.push({ x: sh.points[i]!, y: sh.points[i + 1]! })
        let line = sh.smooth ? smoothPath(pts, !!sh.closed) : pts
        if (sh.closed && !sh.smooth) line = [...line, line[0]!]
        const stroke = sh.smooth ? line : straightPath(line)
        if (sh.dashed) {
          // Dashes as separate short strokes: ink has no dash style.
          for (let i = 1; i < line.length; i++) {
            const a = line[i - 1]!, b = line[i]!, len = Math.hypot(b.x - a.x, b.y - a.y)
            for (let t = 0; t < len; t += 14) {
              const u0 = t / len, u1 = Math.min(1, (t + 8) / len)
              out.push({ id: newId('i'), kind: 'ink', points: [{ x: a.x + (b.x - a.x) * u0, y: a.y + (b.y - a.y) * u0 }, { x: a.x + (b.x - a.x) * u1, y: a.y + (b.y - a.y) * u1 }], style: style(sh.width), groupId })
            }
          }
        } else out.push({ id: newId('i'), kind: 'ink', points: stroke, style: style(sh.width, sh.closed ? sh.fill : undefined), groupId })
        break
      }
      case 'plot':
        out.push(...plotDrafts(sh, groupId))
        break
    }
  }
  return dx || dy ? out.map((o) => shiftDraft(o, dx, dy)) : out
}

export function shiftDraft(o: ItemDraft, dx: number, dy: number): ItemDraft {
  const mv = (p: Point) => ({ x: p.x + dx, y: p.y + dy })
  const ep = (e: Endpoint): Endpoint => (e.type === 'point' ? { type: 'point', p: mv(e.p) } : e)
  switch (o.kind) {
    case 'ink': return { ...o, points: o.points.map(mv) }
    case 'rect':
    case 'ellipse': return { ...o, box: { ...o.box, x: o.box.x + dx, y: o.box.y + dy } }
    case 'text': return { ...o, at: mv(o.at) }
    case 'arrow': return { ...o, from: ep(o.from), to: ep(o.to), bends: o.bends.map(mv) }
  }
}

