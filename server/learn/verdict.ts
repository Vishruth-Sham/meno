/** The grader marks points. Code decides what they add up to. */
import type { Exercise, Graded, Point, Verdict } from './types.ts'
import { SURE as SURELY } from '../settings.ts'

const words = (t: string): string[] => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean)
/** True when a reply is only Meno's own earlier text handed back. */
export function isEcho(reply: string, shown: string[]): boolean {
  const w = words(reply)
  if (w.length < 6) return false
  const s = ` ${shown.map((t) => words(t).join(' ')).join(' | ')} `
  let hit = 0
  for (let i = 0; i + 4 <= w.length; i++) if (s.includes(` ${w.slice(i, i + 4).join(' ')} `)) hit++
  return hit / (w.length - 3) >= 0.8
}
/** Below this a "right" needs a second opinion. */
export const SURE = SURELY.right
/** Below this a point someone made is not remembered for their next reply. */
const KEEP = SURELY.point

/** The verdict on some of an exercise's essential points: all of them for the next move, one idea's for the record. */
function judge(points: Point[], ex: Exercise, g: Graded, reply: string, shown: string[], idea: string | null, already: Set<string>): 'right' | 'partial' | 'wrong' {
  const mark = new Map(g.points.map((p) => [p.id, p]))
  const mine = (p: Point) => idea === null || p.idea === idea
  const counted = [...ex.rubric.essential, ...ex.rubric.extra].filter(mine).flatMap((p) => mark.get(p.id) ?? [])
  const wrong = ex.rubric.wrong.some((w) => w.id === g.wrong && mine(w))
  const met = points.filter((p) => mark.get(p.id)?.mark === 'met')
  // What they said in an earlier reply to this question still stands, unless they now say the opposite.
  const kept = points.filter((p) => already.has(p.id) && !met.includes(p) && mark.get(p.id)?.mark !== 'contradicted')
  const against = counted.some((p) => p.mark === 'contradicted') || wrong || !!g.false_claim.trim()
  if (!met.length) return !against && counted.some((p) => p.mark === 'met' || p.mark === 'partly') ? 'partial' : 'wrong'
  if (met.length + kept.length < points.length || against) return 'partial'
  return met.every((p) => quoted(g, p.id, reply)) && !isEcho(reply, shown) ? 'right' : 'partial'
}
/** Whether the grader's evidence for a point is really in the reply. */
const quoted = (g: Graded, id: string, reply: string): boolean => {
  const e = words(g.points.find((p) => p.id === id)?.evidence ?? '').join(' ')
  return !!e && ` ${words(reply).join(' ')} `.includes(` ${e} `)
}
/**
 * The points that count as said from now on, so they may be confirmed and are no longer held back. Only from a reply with
 * nothing against it: someone who lists every option has said the right one too, and has not chosen it.
 */
export function saidPoints(ex: Exercise, g: Graded, reply: string, shown: string[], among: string[]): string[] {
  const against = g.points.some((p) => p.mark === 'contradicted') || !!g.wrong || !!g.false_claim.trim()
  if (g.kind !== 'attempt' || against || g.confidence < KEEP || isEcho(reply, shown)) return []
  return among.filter((id) => g.points.some((p) => p.id === id && p.mark === 'met') && quoted(g, id, reply))
}
/** Whether a reply uses the very words of a point that is held back: five in a row, or all of a shorter one. Words of the question are free. */
export function repeats(reply: string, withheld: string[], question: string): boolean {
  const said = ` ${words(reply).join(' ')} `, asked = ` ${words(question).join(' ')} `
  return withheld.some((point) => {
    const w = words(point), n = Math.min(5, w.length)
    if (n < 3) return false
    for (let i = 0; i + n <= w.length; i++) { const run = ` ${w.slice(i, i + n).join(' ')} `; if (said.includes(run) && !asked.includes(run)) return true }
    return false
  })
}
export function verdictOf(ex: Exercise, g: Graded, reply: string, shown: string[], already: Set<string> = new Set()): Verdict {
  return g.kind === 'attempt' ? judge(ex.rubric.essential, ex, g, reply, shown, null, already) : g.kind === 'simpler' ? 'no_attempt' : g.kind === 'next' || g.kind === 'stop' ? 'off_topic' : g.kind === 'explain' ? 'tell_me' : g.kind
}
/** The ideas an exercise is about, in the order of its points. */
export const ideasOf = (ex: Exercise): string[] => [...new Set(ex.rubric.essential.map((p) => p.idea))]
export function byIdea(ex: Exercise, g: Graded, reply: string, shown: string[], already: Set<string> = new Set()): Map<string, 'right' | 'partial' | 'wrong'> {
  return new Map(ideasOf(ex).map((i) => [i, judge(ex.rubric.essential.filter((p) => p.idea === i), ex, g, reply, shown, i, already)]))
}
