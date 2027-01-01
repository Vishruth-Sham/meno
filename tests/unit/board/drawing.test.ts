import { describe, expect, it } from 'vitest'
import type { Shape } from '../../../shared/board/base.ts'
import { parseExpr } from '../../../shared/board/mathexpr.ts'
import { drawingDrafts, smoothPath } from '../../../src/board/drawing.ts'
import { pointsBounds } from '../../../src/board/geometry.ts'

describe('plot expressions', () => {
  it('evaluates ordinary maths', () => {
    expect(parseExpr('2x^2 + 3')(2)).toBe(11)
    expect(parseExpr('sin(pi/2)')(0)).toBeCloseTo(1)
    expect(parseExpr('-x^2')(3)).toBe(-9)
    expect(parseExpr('sigmoid(0) + relu(-2)')(0)).toBe(0.5)
    expect(parseExpr('e^(x)')(1)).toBeCloseTo(Math.E)
  })
  it('refuses anything that is not maths', () => {
    for (const bad of ['alert(1)', 'x.constructor', 'process', 'x;1', '(x', 'x)', '', 'window.x']) expect(() => parseExpr(bad)).toThrow()
  })
})

describe('freeform drawings', () => {
  const shapes: Shape[] = [
      { type: 'path', points: [0, 100, 50, 0, 100, 100], smooth: true },
      { type: 'plot', x: 0, y: 200, w: 200, h: 120, fn: 'x^2', xMin: -2, xMax: 2 },
  ]
  it('turns shapes into grouped board items, shifted as asked', () => {
    const d = drawingDrafts(shapes, 1000, 500)
    expect(new Set(d.map((x) => x.groupId)).size).toBe(1)
    const kinds = d.map((x) => x.kind)
    expect(kinds).toEqual(expect.arrayContaining(['ink', 'arrow']))
    const b = pointsBounds(d.flatMap((x) => (x.kind === 'ink' ? x.points : [])))
    expect(b.x).toBeGreaterThanOrEqual(990)
    expect(b.y).toBeGreaterThanOrEqual(490)
    const curve = d.find((x) => x.kind === 'ink' && x.points.length > 10)
    expect(curve, 'the plot curve is sampled').toBeTruthy()
  })
  it('smooths a few control points into a curve through them', () => {
    const pts = smoothPath([{ x: 0, y: 0 }, { x: 50, y: 50 }, { x: 100, y: 0 }])
    expect(pts.length).toBeGreaterThan(10)
    expect(pts[0]).toEqual({ x: 0, y: 0 })
    expect(pts.at(-1)).toEqual({ x: 100, y: 0 })
  })
})

describe('straight paths', () => {
  it('pins every corner so the smoothed stroke keeps it sharp', async () => {
    const { straightPath } = await import('../../../src/board/drawing.ts')
    const tri = straightPath([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 80 }, { x: 0, y: 0 }])
    for (const c of [{ x: 100, y: 0 }, { x: 50, y: 80 }]) {
      const i = tri.findIndex((p) => p.x === c.x && p.y === c.y)
      expect(i).toBeGreaterThan(0)
      expect(Math.hypot(tri[i - 1]!.x - c.x, tri[i - 1]!.y - c.y)).toBeLessThan(2)
      expect(Math.hypot(tri[i + 1]!.x - c.x, tri[i + 1]!.y - c.y)).toBeLessThan(2)
    }
  })
})
