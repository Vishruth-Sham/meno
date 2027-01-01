/** What the screen and the server know of Practice. A question comes to the screen without its answer until it is checked. */
import type { GoalRow } from './api.ts'
import { formula } from './formula.ts'

export type Spot = [x: number, y: number]
/** A line in a graph: a formula of x, or points that are joined. */
export type Curve = { name: string; f: string | null; at: Spot[] | null }
export type Picture = { dots: Spot[]; curves: Curve[] }
/** What a graph is drawn on. Without `low` and `high` they come from what is drawn. */
export type Axes = { x: string; y: string; from: number; to: number; low: number | null; high: number | null; /** The values along it matter, so they are written there. */ numbers: boolean }

/** Pick a graph, click on a chart, sort into two, find the wrong line, pick a statement, or write a sentence. */
export type Ask =
  | { form: 'graphs'; axes: Axes; options: Picture[] }
  | { form: 'chart'; axes: Axes; picture: Picture }
  | { form: 'sort'; sides: [string, string]; rows: string[] }
  | { form: 'code'; lines: string[] }
  | { form: 'pick'; options: string[] }
  | { form: 'write' }
export type Form = Ask['form']
/** An option or a line by its number from 0, a place on a chart, the side of each row, or words. */
export type Answer = number | (number | null)[] | string
/** What was right: an option or a line, the stretch of a chart, or the side of each row. */
export type Key = number | Spot | number[] | null
export type OffWhy = 'misread' | 'lucky' | 'wrong'
export type Mark = {
  right: boolean
  key: Key
  why: string
  /** Of what they wrote: what it says and what is missing. Null while it is still being read. */
  points?: { text: string; met: boolean }[] | null
  /** They took it off their record. */
  off?: OffWhy
}
export type Question = { id: string; text: string; ask: Ask; answer: Answer | null; mark: Mark | null }
export type Sheet = {
  id: string; title: string; review: boolean
  /** `failed`: there is no question on it, and `note` says why. */
  state: 'making' | 'open' | 'checked' | 'failed'
  questions: Question[]
  note: string | null
  /** What they wrote is being read. */
  reading: boolean
  /** The chat it was asked for in, last. */
  chat?: string
}
export type PracticeData = { groups: { name: string; topics: { key: string; title: string }[] }[]; goals: GoalRow[]; shown: string | null }

export const answered = (ask: Ask, a: Answer | null): boolean =>
  ask.form === 'write' ? typeof a === 'string' && !!a.trim() : ask.form === 'sort' ? Array.isArray(a) && ask.rows.every((_, i) => a[i] === 0 || a[i] === 1) : typeof a === 'number'

const STEPS = 96
/** The points a curve is drawn through, in stretches: where a formula has no value there is a gap. */
export function runs(c: Curve, a: Pick<Axes, 'from' | 'to'>): Spot[][] {
  if (c.at) return [[...c.at].sort((p, q) => p[0] - q[0])]
  const f = formula(c.f ?? ''), out: Spot[][] = [[]]
  if (!f) return []
  for (let i = 0; i <= STEPS; i++) {
    const x = a.from + ((a.to - a.from) * i) / STEPS, y = f(x)
    if (Number.isFinite(y)) out.at(-1)!.push([x, y]); else if (out.at(-1)!.length) out.push([])
  }
  return out.filter((r) => r.length > 1)
}
/** How high and low a graph goes: the same for all that stand beside each other, so that they can be compared. */
export function heights(axes: Axes, pictures: Picture[]): [number, number] {
  const all = pictures.flatMap((p) => [...p.dots, ...p.curves.flatMap((c) => runs(c, axes).flat())]).map((s) => s[1])
  const low = axes.low ?? Math.min(...all), high = axes.high ?? Math.max(...all), room = (high - low || Math.abs(high) || 1) * 0.06
  return [axes.low ?? low - room, axes.high ?? high + room]
}
