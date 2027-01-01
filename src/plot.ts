/** Draws a plot of a lesson in the colours of the app. */
import { ticks, type Plot } from '../shared/plot.ts'
import { setUp } from './board/setup.ts'
import { sketchBar, sketchPolyline } from './board/sketch.ts'

/** The least it is drawn for. In less room than that it is made smaller; in more it is drawn wider, and its words stay the size they are. */
const LEAST = 640, LOW = 340, TOP = 14, RIGHT = 14, BOTTOM = 48
const NS = 'http://www.w3.org/2000/svg'
const el = (name: string, at: Record<string, string | number>, text?: string): SVGElement => {
  const e = document.createElementNS(NS, name)
  for (const [k, v] of Object.entries(at)) e.setAttribute(k, String(v))
  if (text !== undefined) e.textContent = text
  return e
}
/** How wide a letter is, against one in the type of the app. */
const WIDER = 1.25
/** The same marks by hand. The clean one is only there to be measured by. */
const group = (inner: string): SVGElement => { const g = el('g', {}); g.innerHTML = inner; return g }
const straight = (hand: boolean, at: { x1: number; x2: number; y1: number; y2: number }, cls: string): SVGElement => (hand && cls === 'plot-axis' ? group(sketchPolyline(`${at.x1} ${at.y1}`, [{ x: at.x1, y: at.y1 }, { x: at.x2, y: at.y2 }], { stroke: 'var(--ink)', width: 1.4 })) : el('line', { ...at, class: cls }))
const bar = (hand: boolean, i: number, b: { x: number; y: number; w: number; h: number }): SVGElement => (hand && b.w > 3 && b.h > 3 ? group(sketchBar(`bar ${i}`, b, 'var(--s1)')) : el('rect', { x: b.x, y: b.y, width: b.w, height: b.h, rx: 2, class: 'plot-fill s1' }))
const show = (n: number): string => (n !== 0 && (Math.abs(n) >= 1e6 || Math.abs(n) < 1e-3) ? n.toExponential(1) : String(Number(n.toPrecision(6)))).replace('-', '−')
const reach = (v: number[]): [number, number] => v.reduce<[number, number]>(([a, b], x) => [Math.min(a, x), Math.max(b, x)], [Infinity, -Infinity])

function lying(p: Plot, box: HTMLElement, vt: number[], hand: boolean, W: number): HTMLElement {
  const most = 34, step = p.bars.length > 16 ? 24 : 34, thick = step - (step > 30 ? 12 : 6), high = TOP + p.bars.length * step, all = high + (p.y ? 48 : 28)
  const left = Math.min(most, Math.max(...p.bars.map((b) => b.name.length))) * 6.9 * (hand ? WIDER : 1) + 12 + (p.x ? 24 : 0), right = hand ? 56 : 44
  const x = (v: number) => left + ((v - vt[0]!) / (vt.at(-1)! - vt[0]!)) * (W - right - left)
  const svg = el('svg', { viewBox: `0 0 ${W} ${all}`, role: 'img', 'aria-label': [p.title, p.notes].filter(Boolean).join('. ') || 'Plot' })
  // As many numbers as there is room for. The one at nought is always there.
  const room = Math.max(...vt.map((t) => show(t).length)) * 7.2 * (hand ? WIDER : 1) + 10, every = Math.max(1, Math.ceil(room / Math.max(1, x(vt[1]!) - x(vt[0]!)))), nought = Math.max(0, vt.indexOf(0))
  vt.forEach((t, i) => { svg.append(el('line', { x1: x(t), x2: x(t), y1: TOP, y2: high, class: 'plot-grid' })); if ((i - nought) % every === 0) svg.append(el('text', { x: x(t), y: high + 18, 'text-anchor': 'middle' }, show(t))) })
  p.bars.forEach((b, i) => {
    const a = x(b.value), z = x(0), y = TOP + step * i + (step - thick) / 2, name = el('text', { x: left - 10, y: y + thick / 2 + 4, 'text-anchor': 'end', class: 'plot-name' }, b.name.length > most ? `${b.name.slice(0, most - 1)}…` : b.name)
    if (b.name.length > most) name.append(el('title', {}, b.name))
    svg.append(name, bar(hand, i, { x: Math.min(a, z), w: Math.max(1, Math.abs(a - z)), y, h: thick }), el('text', { x: Math.max(a, z) + 6, y: y + thick / 2 + 4, class: 'plot-value' }, show(b.value)))
  })
  svg.append(straight(hand, { x1: x(0), x2: x(0), y1: TOP, y2: high }, 'plot-axis'))
  if (p.y) svg.append(el('text', { x: (left + W - right) / 2, y: all - 8, 'text-anchor': 'middle' }, p.y))
  if (p.x) svg.append(el('text', { x: 0, y: 0, 'text-anchor': 'middle', transform: `translate(13 ${(TOP + high) / 2}) rotate(-90)` }, p.x))
  box.append(svg)
  if (p.notes && !hand) { const n = document.createElement('div'); n.className = 'plot-notes'; n.textContent = p.notes; box.append(n) }
  return box
}
/** `hand`: drawn by hand, as in a lesson, where its title and what to see in it stand under it. There it is drawn for the width it stands in, and again when that changes. `wide`: that width, when it is known. `then`: its height may be another now. */
export function plotOf(p: Plot, hand = false, wide = 0, then: () => void = () => {}): HTMLElement {
  const box = document.createElement('figure')
  box.className = hand ? 'plot hand' : 'plot'
  if (!hand) return draw(p, box, false, LEAST)
  setUp()
  let width = Math.max(LEAST, wide)
  draw(p, box, true, width)
  new ResizeObserver(() => { const now = Math.max(LEAST, box.clientWidth); if (now !== width && box.clientWidth) { width = now; box.replaceChildren(); draw(p, box, true, width); then() } }).observe(box)
  return box
}
function draw(p: Plot, box: HTMLElement, hand: boolean, W: number): HTMLElement {
  const H = Math.round(LOW + (W - LEAST) * 0.3)
  if (p.title && !hand) { const t = document.createElement('figcaption'); t.className = 'plot-title'; t.textContent = p.title; box.append(t) }
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': [p.title, p.notes].filter(Boolean).join('. ') || 'Plot' })
  const series = [...p.points.map((s) => ({ ...s, line: false })), ...p.lines.map((s) => ({ ...s, line: true }))].filter((s) => s.at.length)
  const bars = series.length ? [] : p.bars
  const ys = bars.length ? [0, ...bars.map((b) => b.value)] : series.flatMap((s) => s.at.map((a) => a[1]))
  const yt = ticks(...reach(ys)), LEFT = Math.max(...yt.map((t) => show(t).length)) * 7.5 * (hand ? WIDER : 1) + (p.y ? 38 : 16)
  const wide1 = 7.2 * (hand ? WIDER : 1)
  const fit = (a: number, b: number, from: number, to: number) => (v: number) => from + ((v - a) / (b - a)) * (to - from)
  // Names with no room under their bars stand beside them, and the bars lie down.
  if (bars.length && bars.some((b) => b.name.length > (W - RIGHT - LEFT) / bars.length / wide1)) return lying(p, box, yt, hand, W)
  const y = fit(yt[0]!, yt.at(-1)!, H - BOTTOM, TOP)
  for (const t of yt) svg.append(el('line', { x1: LEFT, x2: W - RIGHT, y1: y(t), y2: y(t), class: 'plot-grid' }), el('text', { x: LEFT - 8, y: y(t) + 4, 'text-anchor': 'end' }, show(t)))
  const spots: { x: number; y: number; says: string }[] = []
  if (bars.length) {
    const step = (W - RIGHT - LEFT) / bars.length, wide = Math.min((48 * W) / LEAST, step - 6)
    // Names that would run into each other are cut, and are whole in what is shown on hover.
    const fits = Math.max(1, Math.floor(step / wide1))
    bars.forEach((b, i) => {
      const x = LEFT + step * (i + 0.5), a = y(b.value), z = y(0)
      svg.append(bar(hand, i, { x: x - wide / 2, w: wide, y: Math.min(a, z), h: Math.max(1, Math.abs(z - a)) }), el('text', { x, y: H - BOTTOM + 18, 'text-anchor': 'middle' }, b.name.length > fits ? `${b.name.slice(0, Math.max(1, fits - 1))}…` : b.name))
      spots.push({ x, y: a, says: `${b.name}: ${show(b.value)}` })
    })
    svg.append(straight(hand, { x1: LEFT, x2: W - RIGHT, y1: y(0), y2: y(0) }, 'plot-axis'))
  } else {
    const xt = ticks(...reach(series.flatMap((s) => s.at.map((a) => a[0])))), x = fit(xt[0]!, xt.at(-1)!, LEFT, W - RIGHT)
    for (const t of xt) svg.append(el('text', { x: x(t), y: H - BOTTOM + 18, 'text-anchor': t === xt.at(-1) ? 'end' : 'middle' }, show(t)))
    svg.append(straight(hand, { x1: LEFT, x2: W - RIGHT, y1: H - BOTTOM, y2: H - BOTTOM }, 'plot-axis'))
    series.forEach((s, i) => {
      // One that is made of many points is a curve already. By hand it would only shake.
      if (s.line && hand && s.at.length <= 24) svg.append(group(sketchPolyline(`line ${i}`, s.at.map((a) => ({ x: x(a[0]), y: y(a[1]) })), { stroke: `var(--s${i + 1})`, width: 1.8, roughness: 0.7 })))
      else if (s.line) svg.append(el('path', { d: s.at.map((a, k) => `${k ? 'L' : 'M'}${x(a[0]).toFixed(1)} ${y(a[1]).toFixed(1)}`).join(''), class: `plot-line s${i + 1}` }))
      else for (const a of s.at) svg.append(el('circle', { cx: x(a[0]).toFixed(1), cy: y(a[1]).toFixed(1), r: s.at.length > 150 ? 2.5 : 4, class: `plot-fill s${i + 1}` }))
      for (const a of s.at) spots.push({ x: x(a[0]), y: y(a[1]), says: `${s.name && series.length > 1 ? `${s.name}: ` : ''}${show(a[0])}, ${show(a[1])}` })
    })
  }
  if (p.x) svg.append(el('text', { x: (LEFT + W - RIGHT) / 2, y: H - 8, 'text-anchor': 'middle' }, p.x))
  if (p.y) svg.append(el('text', { x: 0, y: 0, 'text-anchor': 'middle', transform: `translate(13 ${(TOP + H - BOTTOM) / 2}) rotate(-90)` }, p.y))
  const tip = el('text', { class: 'plot-tip', x: 0, y: 0 }, ''), dot = el('circle', { r: 6, class: 'plot-dot', cx: -20, cy: -20 })
  svg.append(dot, tip)
  svg.addEventListener('mousemove', (e) => {
    const r = svg.getBoundingClientRect(), mx = ((e.clientX - r.left) / r.width) * W, my = ((e.clientY - r.top) / r.height) * H
    let best = spots[0], far = Infinity
    for (const s of spots) { const d = (s.x - mx) ** 2 + (s.y - my) ** 2; if (d < far) { far = d; best = s } }
    if (!best) return
    tip.textContent = best.says
    for (const [k, v] of Object.entries({ x: Math.min(W - RIGHT, Math.max(LEFT, best.x)), y: best.y < 40 ? best.y + 24 : best.y - 12, 'text-anchor': best.x > W * 0.7 ? 'end' : best.x < W * 0.3 ? 'start' : 'middle' })) tip.setAttribute(k, String(v))
    dot.setAttribute('cx', String(best.x)); dot.setAttribute('cy', String(best.y))
  })
  svg.addEventListener('mouseleave', () => { tip.textContent = ''; dot.setAttribute('cx', '-20') })
  if (series.length > 1) {
    const key = document.createElement('div')
    key.className = 'plot-key'
    series.forEach((s, i) => { const k = document.createElement('span'), m = document.createElement('i'); m.className = `s${i + 1}${s.line ? ' line' : ''}`; k.append(m, s.name || `Series ${i + 1}`); key.append(k) })
    box.append(key)
  }
  box.append(svg)
  if (p.notes && !hand) { const n = document.createElement('div'); n.className = 'plot-notes'; n.textContent = p.notes; box.append(n) }
  return box
}
