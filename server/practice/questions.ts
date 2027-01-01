/** A question as a model writes it, read strictly, and what code does with it: held against a second answer, and marked. */
import { z } from 'zod'
import { answered, heights, runs, type Answer, type Ask, type Axes, type Key, type Mark, type Picture, type Spot } from '../../shared/practice.ts'

/** `points`: what a written answer has to say. */
export type Asked = { part: number; text: string; ask: Ask; key: Key; points: string[]; why: string }

const line = (most: number) => z.string().transform((t) => t.replace(/\s+/g, ' ').trim()).pipe(z.string().min(1).max(most))
const num = z.number().refine(Number.isFinite), spot = z.tuple([num, num])
const Curve = z.object({ name: z.string().max(60).nullish().transform((n) => n?.trim() ?? ''), f: z.string().max(300).nullish().transform((f) => f ?? null), at: z.array(spot).min(2).max(200).nullish().transform((a) => a ?? null) }).refine((c) => c.f !== null || c.at !== null)
const Picture = z.object({ dots: z.array(spot).max(80).nullish().transform((d) => d ?? []), curves: z.array(Curve).max(3).nullish().transform((c) => c ?? []) }).refine((p) => p.dots.length || p.curves.length)
const Scale = z.object({ x: z.string().max(60).default(''), y: z.string().max(60).default(''), from: num, to: num, low: num.nullish().transform((n) => n ?? null), high: num.nullish().transform((n) => n ?? null), numbers: z.boolean().nullish().transform((n) => !!n) })
const base = { part: z.number().int().min(1), ask: line(700), why: line(900) }
const Raw = z.discriminatedUnion('form', [
  z.object({ form: z.literal('graphs'), ...base, ...Scale.shape, options: z.array(Picture).length(3), ok: z.number().int().min(1).max(3) }),
  z.object({ form: z.literal('chart'), ...base, ...Scale.shape, dots: z.unknown().optional(), curves: z.unknown().optional(), band: spot }),
  z.object({ form: z.literal('sort'), ...base, sides: z.tuple([line(24), line(24)]), rows: z.array(z.object({ text: line(160), side: z.union([z.literal(1), z.literal(2)]) })).min(3).max(6) }),
  z.object({ form: z.literal('code'), ...base, lines: z.array(z.string().max(120).transform((l) => l.replace(/\t/g, '    ').trimEnd())).min(3).max(12), ok: z.number().int().min(1) }),
  z.object({ form: z.literal('pick'), ...base, options: z.array(line(260)).min(3).max(4), ok: z.number().int().min(1) }),
  z.object({ form: z.literal('write'), ...base, points: z.array(line(300)).min(1).max(3) }),
])

/** In another order, so that the right one is not where models like to put it. */
function mixed<T>(all: T[], ok: number, random: () => number): { all: T[]; ok: number } {
  const to = all.map((x, i) => ({ x, i }))
  for (let i = to.length - 1; i > 0; i--) { const k = Math.floor(random() * (i + 1)); [to[i], to[k]] = [to[k]!, to[i]!] }
  return { all: to.map((t) => t.x), ok: to.findIndex((t) => t.i === ok) }
}
const drawable = (axes: Axes, pictures: Picture[]): boolean => {
  if (!(axes.to > axes.from) || (axes.low !== null && axes.high !== null && !(axes.high > axes.low))) return false
  if (!pictures.every((p) => p.curves.every((c) => runs(c, axes).reduce((n, r) => n + r.length, 0) >= (c.at ? 2 : 60)))) return false
  const [low, high] = heights(axes, pictures)
  return Number.isFinite(low) && Number.isFinite(high) && high > low
}
/** Null when it is not a question that can be asked. */
export function readQuestion(raw: unknown, random: () => number = Math.random): Asked | null {
  const r = Raw.safeParse(raw).data
  if (!r) return null
  const out = (ask: Ask, key: Key, points: string[] = []): Asked => ({ part: r.part, text: r.ask, ask, key, points, why: r.why })
  switch (r.form) {
    case 'graphs': {
      const axes = Scale.parse(r), m = mixed(r.options, r.ok - 1, random)
      return drawable(axes, r.options) && new Set(r.options.map((o) => JSON.stringify(o))).size === 3 ? out({ form: 'graphs', axes, options: m.all }, m.ok) : null
    }
    case 'chart': {
      const axes = Scale.parse(r), picture = Picture.safeParse(r).data, [a, b] = r.band, wide = (b - a) / (axes.to - axes.from)
      return picture && drawable(axes, [picture]) && a >= axes.from && b <= axes.to && wide >= 0.02 && wide <= 0.4 ? out({ form: 'chart', axes, picture }, [a, b]) : null
    }
    case 'sort': return new Set(r.rows.map((x) => x.side)).size === 2 && r.sides[0] !== r.sides[1] ? out({ form: 'sort', sides: r.sides, rows: r.rows.map((x) => x.text) }, r.rows.map((x) => x.side - 1)) : null
    case 'code': return r.ok <= r.lines.length && r.lines[r.ok - 1]!.trim() ? out({ form: 'code', lines: r.lines }, r.ok - 1) : null
    case 'pick': {
      if (r.ok > r.options.length || new Set(r.options.map((o) => o.toLowerCase())).size < r.options.length) return null
      const m = mixed(r.options, r.ok - 1, random)
      return out({ form: 'pick', options: m.all }, m.ok)
    }
    case 'write': return out({ form: 'write' }, null, r.points)
  }
}

/** What the second model is given: all but what counts as right. */
export function blind(q: Asked): object {
  const { ask } = q, pic = (p: Picture) => ({ ...(p.dots.length && { dots: p.dots }), ...(p.curves.length && { curves: p.curves.map((c) => ({ ...(c.name && { name: c.name }), ...(c.f !== null ? { f: c.f } : { at: c.at }) })) }) })
  const more = ask.form === 'graphs' ? { ...axesOf(ask.axes), graphs: ask.options.map(pic) } : ask.form === 'chart' ? { ...axesOf(ask.axes), ...pic(ask.picture) }
    : ask.form === 'sort' ? { sides: ask.sides, rows: ask.rows } : ask.form === 'code' ? { lines: ask.lines } : ask.form === 'pick' ? { statements: ask.options } : { points: q.points }
  return { form: ask.form, ask: q.text, ...more }
}
const axesOf = ({ low, high, numbers: _, ...a }: Axes) => ({ ...a, ...(low !== null && { low }), ...(high !== null && { high }) })
export const Checked = z.object({ answers: z.array(z.object({ n: z.number().int(), answer: z.unknown(), fit: z.boolean() })) })
/** Whether the second answer is the same as the first. */
export function agrees(q: Asked, a: { answer?: unknown; fit: boolean } | undefined): boolean {
  if (!a?.fit) return false
  if (q.ask.form === 'write') return true
  if (q.ask.form === 'sort') return Array.isArray(a.answer) && Array.isArray(q.key) && a.answer.length === q.key.length && q.key.every((k, i) => (a.answer as unknown[])[i] === k + 1)
  const n = Number(a.answer)
  if (q.ask.form === 'chart') { const [from, to] = q.key as Spot, slack = (q.ask.axes.to - q.ask.axes.from) * 0.05; return a.answer !== null && n >= from - slack && n <= to + slack }
  return n === (q.key as number) + 1
}

/** An answer, or what is right, in words. Options, graphs and lines count from 1, as they do for the one who made them. */
export function told(ask: Ask, a: Answer | Key): string {
  if (a === null || a === '') return '(nothing yet)'
  switch (ask.form) {
    case 'write': return JSON.stringify(a)
    case 'sort': return ask.rows.map((r, i) => `${JSON.stringify(r)}: ${ask.sides[(a as (number | null)[])[i] ?? -1] ?? '(nothing yet)'}`).join('; ')
    case 'chart': return Array.isArray(a) ? `anywhere from ${a[0]} to ${a[1]} along ${ask.axes.x || 'x'}` : `at ${Math.round((a as number) * 100) / 100} along ${ask.axes.x || 'x'}`
    case 'graphs': return `graph ${(a as number) + 1}`
    case 'code': return `line ${(a as number) + 1}: ${ask.lines[a as number] ?? ''}`
    case 'pick': return `${(a as number) + 1}: ${ask.options[a as number] ?? ''}`
  }
}
/** Everything but words is marked here. `some`: part of it was right, which is still a miss. Null for what somebody has to read. */
export function markOf(q: Pick<Asked, 'ask' | 'key' | 'why'>, a: Answer | null): (Mark & { some: boolean }) | null {
  const { ask, key, why } = q
  if (ask.form === 'write') return null
  const done = answered(ask, a)
  if (ask.form === 'sort') { const hit = (key as number[]).filter((k, i) => (a as (number | null)[] | null)?.[i] === k).length; return { right: done && hit === ask.rows.length, some: hit > 0, key, why } }
  // A click a hair beside the stretch is not a different idea.
  const near = ask.form === 'chart' ? (ask.axes.to - ask.axes.from) * 0.01 : 0
  const right = done && (ask.form === 'chart' ? (a as number) >= (key as Spot)[0] - near && (a as number) <= (key as Spot)[1] + near : a === key)
  return { right, some: false, key, why }
}
/** Whether this can be an answer to it, before it is kept. */
export function fits(ask: Ask, a: Answer | null): boolean {
  if (a === null) return true
  if (ask.form === 'write') return typeof a === 'string' && a.length <= 4000
  if (ask.form === 'sort') return Array.isArray(a) && a.length <= ask.rows.length && a.every((s) => s === null || s === 0 || s === 1)
  if (typeof a !== 'number') return false
  return ask.form === 'chart' ? a >= ask.axes.from && a <= ask.axes.to : Number.isInteger(a) && a >= 0 && a < (ask.form === 'code' ? ask.lines : ask.options).length
}
