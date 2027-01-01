import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { heights, runs, type Axes, type Picture, type Spot } from '../shared/practice.ts'
import { ticks } from '../shared/plot.ts'

/** How wide something is on the screen, so that a graph is drawn in real sizes and its words stay readable. */
export function useWide(at: RefObject<HTMLElement | null>, first: number): number {
  const [wide, setWide] = useState(first)
  useEffect(() => {
    const el = at.current!, size = new ResizeObserver(([e]) => setWide(Math.floor(e!.contentRect.width) || first))
    size.observe(el)
    return () => size.disconnect()
  }, [at, first])
  return wide
}
const show = (n: number) => String(Number(n.toPrecision(10))).replace('-', '−')
type Frame = { x: (v: number) => number; y: (v: number) => number; back: (px: number) => number; left: number; right: number; top: number; low: number }
function frame(axes: Axes, [low, high]: [number, number], wide: number, tall: number, edge: { left: number; right: number; top: number; low: number }): Frame {
  const { left, right, top } = edge, r = wide - right, b = tall - edge.low
  return { x: (v) => left + ((v - axes.from) / (axes.to - axes.from)) * (r - left), y: (v) => b - ((v - low) / (high - low)) * (b - top), back: (px) => axes.from + (Math.min(r, Math.max(left, px)) - left) / (r - left) * (axes.to - axes.from), left, right: r, top, low: b }
}
const path = (r: Spot[], f: Frame) => r.map((p, i) => `${i ? 'L' : 'M'}${f.x(p[0]).toFixed(1)} ${f.y(p[1]).toFixed(1)}`).join('')
/** What is drawn, cut off at the edges of the graph. */
function Drawn({ of, axes, f, id }: { of: Picture; axes: Axes; f: Frame; id: string }) {
  return <>
    <clipPath id={id}><rect x={f.left - 4} y={f.top - 4} width={f.right - f.left + 8} height={f.low - f.top + 8} /></clipPath>
    <g clipPath={`url(#${id})`}>
      {of.dots.map((d, i) => <circle key={i} className="p" cx={f.x(d[0])} cy={f.y(d[1])} r="3.5" />)}
      {of.curves.map((c, i) => runs(c, axes).map((r, k) => <path key={`${i} ${k}`} className={`c c${i + 1}`} d={path(r, f)} />))}
    </g>
  </>
}
const Axis = ({ f }: { f: Frame }) => <path className="ax" d={`M${f.left} ${f.top}V${f.low}H${f.right}`} />

/** One of the graphs to pick from. All of them have the same axes, so that they can be compared. */
export function Small({ of, all, axes, id }: { of: Picture; all: Picture[]; axes: Axes; id: string }) {
  const at = useRef<HTMLSpanElement>(null), wide = useWide(at, 190), tall = Math.round(wide * 0.66), f = frame(axes, heights(axes, all), wide, tall, { left: 4, right: 4, top: 6, low: 5 })
  return <span className="graph" ref={at}><svg width={wide} height={tall} aria-hidden="true"><Axis f={f} /><Drawn of={of} axes={axes} f={f} id={id} /></svg></span>
}

/** One chart, on which a place along the x axis is clicked. With the keyboard the arrows move it. */
export function Chart({ of, axes, id, label, value, band, onPick }: { of: Picture; axes: Axes; id: string; label: string; value: number | null; /** What counts as right, once it is checked. */ band: Spot | null; onPick: ((v: number) => void) | null }) {
  const at = useRef<HTMLDivElement>(null), wide = useWide(at, 660), range = heights(axes, [of])
  const xs = axes.numbers ? ticks(axes.from, axes.to, wide < 420 ? 4 : 8).filter((t) => t >= axes.from && t <= axes.to) : [], ys = axes.numbers ? ticks(range[0], range[1], 4).filter((t) => t >= range[0] && t <= range[1]) : []
  const f = frame(axes, range, wide, xs.length ? 290 : 268, { left: ys.length ? 14 + Math.max(...ys.map((t) => show(t).length)) * 7.5 : 14, right: 14, top: axes.y ? 32 : 14, low: xs.length ? 46 : 32 })
  const step = (axes.to - axes.from) / 50, unit = 10 ** Math.floor(Math.log10(step / 20)), put = (v: number) => onPick?.(Math.min(axes.to, Math.max(axes.from, Number((Math.round(v / unit) * unit).toPrecision(12)))))
  const key = (e: KeyboardEvent) => {
    const now = value ?? (axes.from + axes.to) / 2, to = { ArrowRight: now + step, ArrowUp: now + step, ArrowLeft: now - step, ArrowDown: now - step, PageUp: now + 5 * step, PageDown: now - 5 * step, Home: axes.from, End: axes.to }[e.key]
    if (to === undefined || !onPick || e.metaKey || e.ctrlKey || e.altKey) return
    e.preventDefault()
    put(value === null && e.key.startsWith('Arrow') ? now : to)
  }
  // Each curve has its name at its end, and names never lie on each other.
  const names = of.curves.flatMap((c, i) => { const last = runs(c, axes).at(-1)?.at(-1); return c.name && last ? [{ name: c.name, i, y: Math.min(f.low - 8, Math.max(f.top + 12, f.y(last[1]) - 9)) }] : [] }).sort((a, b) => a.y - b.y)
  names.forEach((n, i) => { const over = names[i - 1]; if (over && n.y - over.y < 17) n.y = over.y + 17 })
  return (
    <div className="chart" ref={at}>
      <svg width={wide} height={f.low + (xs.length ? 46 : 32)} role="slider" tabIndex={onPick ? 0 : -1} aria-label={[label, axes.x && `Along the bottom: ${axes.x}`, axes.y && `Going up: ${axes.y}`].filter(Boolean).join('. ')} aria-valuemin={axes.from} aria-valuemax={axes.to} aria-valuenow={value ?? undefined} aria-valuetext={value === null ? 'nothing picked' : show(value)} aria-disabled={!onPick}
        onClick={(e) => put(f.back(e.clientX - e.currentTarget.getBoundingClientRect().left))} onKeyDown={key}>
        {band && <rect className="band" x={f.x(band[0])} y={f.top} width={f.x(band[1]) - f.x(band[0])} height={f.low - f.top} />}
        <Axis f={f} />
        <Drawn of={of} axes={axes} f={f} id={id} />
        {names.map((n) => <text key={n.i} className={`named c${n.i + 1}`} x={f.right - 4} y={n.y} textAnchor="end">{n.name}</text>)}
        {value !== null && <path className="picked" d={`M${f.x(value)} ${f.top}V${f.low}`} />}
        {xs.map((t) => <text key={t} x={f.x(t)} y={f.low + 17} textAnchor={t === axes.to ? 'end' : t === axes.from ? 'start' : 'middle'}>{show(t)}</text>)}
        {ys.map((t) => <text key={t} x={f.left - 7} y={f.y(t) + 4} textAnchor="end">{show(t)}</text>)}
        {axes.x && <text x={f.right} y={f.low + (xs.length ? 37 : 21)} textAnchor="end">{axes.x}</text>}
        {axes.y && <text x={2} y={15}>{axes.y}</text>}
      </svg>
    </div>
  )
}
