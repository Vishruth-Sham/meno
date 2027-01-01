/** A plot on a page: numbers in a ```plot block, drawn in the colours of the app. */
type Row = { name: string; at: [number, number][] }
export type Plot = { title: string; x: string; y: string; notes: string; points: Row[]; lines: Row[]; bars: { name: string; value: number }[] }
const some = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' ? x as Record<string, unknown> : {})
const text = (x: unknown): string => (typeof x === 'string' ? x : '')
const rows = (x: unknown): Row[] => (Array.isArray(x) ? x : []).map((r) => ({ name: text(some(r).name), at: some(r).at as Row['at'] }))
const right = (at: unknown): boolean => Array.isArray(at) && at.length <= 5000 && at.every((a) => Array.isArray(a) && a.length === 2 && a.every(Number.isFinite))
/** Null when it is not one that can be drawn. Three colours can be told apart by everybody, so there are never more than three series. */
export function plotFrom(x: unknown): Plot | null {
  const p = some(x), points = rows(p.points), lines = rows(p.lines), bars = (Array.isArray(p.bars) ? p.bars : []).map((b) => ({ name: text(some(b).name), value: some(b).value as number }))
  const all = [...points, ...lines]
  if (all.length > 3 || bars.length > 40 || !all.every((s) => right(s.at)) || !bars.every((b) => Number.isFinite(b.value))) return null
  return bars.length || all.some((s) => s.at.length) ? { title: text(p.title), x: text(p.x), y: text(p.y), notes: text(p.notes), points, lines, bars } : null
}
/** What is written between the marks of a plot. */
export function readPlot(t: string): Plot | null { try { return plotFrom(JSON.parse(t)) } catch { return null } }
export type Block = { from: number; to: number; kind: string; text: string }
/** The blocks of code and plots of a page, with what they are marked as. */
export function fences(t: string): Block[] {
  const out: Block[] = []
  let at = 0, open: { from: number; mark: string; kind: string; body: number } | null = null
  for (const l of t.split('\n')) {
    const m = /^(`{3,}|~{3,})(.*)$/.exec(l)
    if (!open && m) open = { from: at, mark: m[1]!, kind: m[2]!.trim(), body: at + l.length + 1 }
    else if (open && m && m[1]!.startsWith(open.mark) && !m[2]!.trim()) { out.push({ from: open.from, to: at + l.length, kind: open.kind, text: t.slice(open.body, Math.max(open.body, at - 1)) }); open = null }
    at += l.length + 1
  }
  return out
}

/** Round numbers that cover the whole width. */
export function ticks(low: number, high: number, about = 5): number[] {
  if (!(high > low)) { const d = Math.abs(low) || 1; low -= d / 2; high += d / 2 }
  const raw = (high - low) / about, ten = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((k) => k * ten).find((s) => s >= raw * 0.999)!
  const out: number[] = []
  for (let k = Math.floor(low / step + 1e-9); ; k++) { out.push(Number((k * step).toPrecision(12))); if (k * step >= high - step * 1e-9) return out }
}
