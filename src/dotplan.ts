import type { Remembered } from '../shared/api.ts'

export type Topic = Remembered['topics'][number]
export type Group = { name: string; topics: Topic[] }
type Spot = { x: number; y: number }
type Box = { left: number; right: number; low: number }
type Placed = { dots: Map<string, Spot>; /** Where the dots of each subject are, with their names. */ boxes: Map<string, Box>; heads: (Group & Spot & { wide: number })[]; tall: number; named: boolean }

/** Up to so many topics each has its name under it. With more, names come with what is pointed at or looked for. */
const FEW = 30
const CELL = { x: 118, y: 62 }, HEAD = 30, GAP = 26
export const live = (t: Topic): number => t.lines.filter((l) => !l.until).length
/** How big a dot is says how much there is on it. */
export const size = (t: Topic): number => 9 + 2 * Math.min(5, live(t))
export const OTHER = 'Other'

/** Topics by subject. Both stand in the order they came, so that nothing moves when something is added. */
export function groups(topics: Topic[]): Group[] {
  const all = new Map<string, Topic[]>()
  for (const t of topics) { const k = t.subject ?? OTHER; all.set(k, [...(all.get(k) ?? []), t]) }
  const last = all.get(OTHER)
  all.delete(OTHER)
  return [...all, ...(last ? [[OTHER, last] as const] : [])].map(([name, own]) => ({ name, topics: own }))
}
/** Places close around a middle, the nearest first. */
function around(n: number, named: boolean, most: number, alone: boolean): Spot[] {
  if (!named) { const thin = Math.min(1, (most - 26) / (27 * Math.sqrt(n))); return Array.from({ length: n }, (_, i) => { const r = 13.5 * Math.sqrt(i + 0.5), a = i * 2.39996; return { x: r * Math.cos(a) * thin, y: (r * Math.sin(a)) / thin } }) }
  const cols = Math.max(1, Math.floor(most / CELL.x)), all: Spot[] = []
  // One subject by itself is read row by row.
  if (alone) { for (let r = 0; all.length < n; r++) { const aside = cols > 1 && r % 2 ? 1 : 0; for (let c = 0; c < cols - aside && all.length < n; c++) all.push({ x: (c + aside / 2) * CELL.x, y: r * CELL.y }) } return all }
  // Every other row stands half a place aside, unless there is no room for that.
  for (let r = -n; r <= n; r++) for (let c = -cols; c <= cols; c++) { const x = (c + (cols > 1 && r % 2 ? 0.5 : 0)) * CELL.x; if (Math.abs(x) <= ((cols - 1) / 2) * CELL.x + 1) all.push({ x, y: r * CELL.y }) }
  return all.sort((a, b) => (a.x * 0.62) ** 2 + a.y ** 2 - ((b.x * 0.62) ** 2 + b.y ** 2) || a.y - b.y || a.x - b.x).slice(0, n)
}
/** Each subject has a place of its own, and they stand beside each other in rows. */
export function place(all: Group[], wide: number): Placed {
  const named = all.reduce((n, g) => n + g.topics.length, 0) <= FEW || (all.length === 1 && wide >= 480)
  const own = all.map((g) => {
    const spots = around(g.topics.length, named, wide, all.length === 1), xs = spots.map((s) => s.x), ys = spots.map((s) => s.y), side = named ? CELL.x / 2 : 12, low = named ? 38 : 12
    const left = Math.min(...xs) - side, right = Math.max(...xs) + side, top = Math.min(...ys) - 12, head = Math.min(wide, 24 + g.name.length * 7.6)
    return { g, spots, left, top, wide: Math.max(right - left, head), in: right - left, tall: HEAD + Math.max(...ys) + low - top }
  })
  const rows: (typeof own)[] = []
  let room = -1
  for (const o of own) { if (room < o.wide + GAP) { rows.push([]); room = wide + GAP } rows.at(-1)!.push(o); room -= o.wide + GAP }
  const dots = new Map<string, Spot>(), boxes = new Map<string, Box>(), heads: Placed['heads'] = []
  let y = 0
  for (const row of rows) {
    const tall = Math.max(...row.map((o) => o.tall)), space = (wide - row.reduce((n, o) => n + o.wide, 0)) / (row.length + 1)
    let x = Math.max(0, space)
    for (const o of row) {
      const top = y + (tall - o.tall) / 2, mid = x + (o.wide - o.in) / 2
      heads.push({ ...o.g, x: x + o.wide / 2, y: top, wide: o.wide })
      boxes.set(o.g.name, { left: mid, right: mid + o.in, low: top + o.tall })
      o.spots.forEach((s, i) => dots.set(o.g.topics[i]!.id, { x: mid + s.x - o.left, y: top + HEAD + s.y - o.top }))
      x += o.wide + Math.max(0, space)
    }
    y += tall + GAP
  }
  return { dots, boxes, heads, tall: Math.max(0, y - GAP), named }
}
/** Names of what was found, as many as can stand there without lying on each other. */
export function names(found: Topic[], dots: Map<string, Spot>, wide: number): Set<string> {
  const had: { l: number; r: number; y: number }[] = [], out = new Set<string>()
  for (const t of found) {
    const s = dots.get(t.id), half = Math.min(150, 12 + t.name.length * 7) / 2
    if (!s || s.x - half < 0 || s.x + half > wide || had.some((b) => Math.abs(b.y - s.y) < 22 && b.l < s.x + half && b.r > s.x - half)) continue
    had.push({ l: s.x - half, r: s.x + half, y: s.y })
    out.add(t.id)
  }
  return out
}
