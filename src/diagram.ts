/** Draws a diagram of a lesson or a reply: clean shapes in the type and the colours of the app. */
import { listing, readDiagram } from '../shared/diagram.ts'
import { LARGEST, SMALLEST, labelsOf, layOut } from './board/diagram.ts'
import { arrowPoints, boundsOf, type Measurer } from './board/geometry.ts'
import { arrowHead, inkPath } from './board/svg.ts'
import { setUp } from './board/setup.ts'
import { sketchArrow, sketchEllipse, sketchPolyline, sketchRect } from './board/sketch.ts'
import { textToHtml } from './board/textHtml.ts'
import type { Point, TextItem } from '../shared/board/types.ts'

const n = (v: number) => String(Math.round(v * 10) / 10)
type Words = Pick<TextItem, 'source' | 'format' | 'fontSize' | 'width'> & { align?: 'left' | 'center' }
const words = (it: Words, at = '', by = ''): string => `<div class="dg-text${by}${it.align === 'center' ? ' center' : ''}" style="${at}font-size:${it.fontSize}px;max-width:${it.width}px">${textToHtml(it.source, it.format) || '&#8203;'}</div>`
const label = (t: string, at = '', by = ''): string => `<div class="dg-label${by}" style="${at}">${textToHtml(t, 'rich')}</div>`

let sizes = new Map<string, { w: number; h: number }>()
let bench: HTMLElement | null = null
function sizeOf(html: string): { w: number; h: number } {
  const had = sizes.get(html)
  if (had) return had
  if (!bench) { bench = document.createElement('div'); bench.className = 'dg-bench'; bench.setAttribute('aria-hidden', 'true') }
  if (!bench.isConnected) document.body.append(bench)
  bench.innerHTML = html
  const r = bench.firstElementChild!.getBoundingClientRect(), out = { w: Math.max(4, Math.ceil(r.width)), h: Math.max(4, Math.ceil(r.height)) }
  bench.textContent = ''
  sizes.set(html, out)
  return out
}
const measurer: Measurer = { text: (it) => sizeOf(words(it)), label: (t) => sizeOf(label(t)) }
const HAND = ' hand', byHand: Measurer = { text: (it) => sizeOf(words(it, '', HAND)), label: (t) => sizeOf(label(t, '', HAND)) }
/** In the narrower lines of a lesson a wide one is a little smaller sooner than cut off. */
const LEAST_HAND = 0.64

/** A line with soft corners where it bends. */
function bent(pts: Point[]): string {
  let d = `M${n(pts[0]!.x)} ${n(pts[0]!.y)}`
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1]!, b = pts[i]!, c = pts[i + 1]!, near = (p: Point) => { const l = Math.hypot(p.x - b.x, p.y - b.y) || 1, r = Math.min(12, l / 2); return `${n(b.x + ((p.x - b.x) * r) / l)} ${n(b.y + ((p.y - b.y) * r) / l)}` }
    d += `L${near(a)}Q${n(b.x)} ${n(b.y)} ${near(c)}`
  }
  const last = pts.at(-1)!
  return `${d}L${n(last.x)} ${n(last.y)}`
}

function draw(into: HTMLElement, source: string, hand: boolean, width = into.clientWidth): void {
  if (!width) return
  const m = hand ? byHand : measurer, by = hand ? HAND : '', { board, box } = layOut(source, m, hand ? (width * SMALLEST) / LEAST_HAND : width), scale = Math.max(hand ? LEAST_HAND : SMALLEST, Math.min(LARGEST, width / box.w))
  let lines = '', shapes = '', texts = ''
  for (const id of board.order) {
    const it = board.items[id]!
    if (it.kind === 'text') { const b = boundsOf(it, board, m); texts += words(it, `left:${n(b.x)}px;top:${n(b.y)}px;`, by) }
    else if (it.kind === 'arrow') {
      const pts = arrowPoints(it, board, m)
      if (hand) { lines += sketchArrow(id, pts, it.head === 'none' ? null : arrowHead(pts, 10), { stroke: 'var(--ink)', width: 1.4, dash: !!it.dash }); continue }
      lines += `<path class="dg-line${it.dash ? ' dash' : ''}" d="${bent(pts)}"/>${it.head === 'none' ? '' : `<path class="dg-line" d="${arrowHead(pts, 9)}"/>`}`
    } else if (hand) {
      const paint = { stroke: it.style.fill ? 'var(--meno)' : 'var(--ink)', width: 1.4, fill: it.style.fill ? 'var(--wash)' : 'var(--bg)' }
      if (it.kind === 'rect') shapes += sketchRect(id, it.box, paint)
      else if (it.kind === 'ellipse') shapes += sketchEllipse(id, it.box, paint)
      else lines += it.points.length > 10 ? `<path class="dg-line" style="stroke:var(--ink)" d="${inkPath(it.points)}"/>` : sketchPolyline(id, it.points, { stroke: 'var(--ink)', width: 1.4, ...(it.style.fill && { fill: 'var(--wash)' }) })
    } else {
      const cls = `dg-shape${it.style.fill ? ' fill' : ''}`
      if (it.kind === 'rect') shapes += `<rect class="${cls}" x="${n(it.box.x)}" y="${n(it.box.y)}" width="${n(it.box.w)}" height="${n(it.box.h)}" rx="8"/>`
      else if (it.kind === 'ellipse') shapes += `<ellipse class="${cls}" cx="${n(it.box.x + it.box.w / 2)}" cy="${n(it.box.y + it.box.h / 2)}" rx="${n(it.box.w / 2)}" ry="${n(it.box.h / 2)}"/>`
      else lines += `<path class="dg-line${it.style.fill ? ' fill' : ''}" d="${it.points.length > 10 ? inkPath(it.points) : bent(it.points)}"/>`
    }
  }
  for (const l of labelsOf(board, m)) texts += label(l.text, `left:${n(l.at.x)}px;top:${n(l.at.y)}px;`, by)
  const all = document.createElement('div'), w = Math.ceil(box.w * scale), h = Math.ceil(box.h * scale)
  all.className = 'dg-all'
  all.style.cssText = `width:${w}px;height:${h}px`
  all.innerHTML = `<div class="dg-world" style="transform:scale(${scale}) translate(${n(-box.x)}px,${n(-box.y)}px)"><svg width="1" height="1" aria-hidden="true">${lines}${shapes}</svg>${texts}</div>`
  into.replaceChildren(all)
}

const drawn = new Set<{ box: HTMLElement; again: () => void }>()
let listening = false
/** It is laid out for the width it stands in, and again when that changes or when the type has arrived. `then`: its height may be another now. `wide`: the width it will stand in, when that is known, so that it is there at once and nothing under it moves. `hand`: drawn by hand, as in a lesson. */
export function diagramOf(source: string, then: () => void = () => {}, wide = 0, hand = false): HTMLElement {
  if (hand) setUp()
  const box = document.createElement('div')
  box.className = 'diagram'
  box.setAttribute('role', 'img')
  box.setAttribute('aria-label', listing(source))
  let width = wide
  if (wide) draw(box, source, hand, wide)
  const again = () => { draw(box, source, hand); then() }
  const one = { box, again }
  drawn.add(one)
  new ResizeObserver(() => { if (box.clientWidth !== width) { width = box.clientWidth; again() } }).observe(box)
  if (!listening) {
    listening = true
    document.fonts.addEventListener('loadingdone', () => { sizes = new Map(); for (const d of drawn) if (d.box.isConnected) d.again(); else drawn.delete(d) })
  }
  return box
}

/** What stands under a figure of a lesson: its number, and what to see in it. */
export function captionOf(n: string, says: string[]): HTMLElement {
  const c = document.createElement('figcaption'), b = document.createElement('b')
  c.className = 'md-caption'
  b.textContent = `Figure ${n}`
  const text = document.createElement('span')
  text.innerHTML = textToHtml(says.map((t) => t.trim()).filter(Boolean).map((t) => (/[.!?…]$/.test(t) ? t : `${t}.`)).join(' '), 'rich')
  c.append(b, ' ', text)
  return c
}
export const captionIn = (source: string): string => readDiagram(source).caption ?? ''
