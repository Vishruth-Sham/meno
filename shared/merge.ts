/** Bring two edited copies of a page together. Where both changed the same lines, both versions are kept. */
import { diff3MergeRegions, diffIndices } from 'node-diff3'
import type { Change } from './pageOps.ts'

export function merge3(mine: string, base: string, theirs: string): string {
  if (mine === theirs || theirs === base) return mine
  if (mine === base) return theirs
  const out: string[] = []
  for (const r of diff3MergeRegions(mine.split('\n'), base.split('\n'), theirs.split('\n'))) {
    if (r.stable) out.push(...r.bufferContent)
    else out.push(...both(r.aContent, r.oContent, r.bContent))
  }
  return out.join('\n')
}

/**
 * Two versions of the same few lines, and what they were before. Walking in from both ends, a line only one side touched
 * is taken from that side, and of a line that is still being typed the longer version wins. What is left is kept twice.
 */
function both(mine: string[], base: string[], theirs: string[]): string[] {
  const a = [...mine], o = [...base], b = [...theirs]
  const one = (x: string, was: string, y: string): string | null => (x === y || y === was || x.startsWith(y) ? x : x === was || y.startsWith(x) ? y : null)
  const top: string[] = [], end: string[] = []
  while (a.length && o.length && b.length) {
    const l = one(a[0]!, o[0]!, b[0]!)
    if (l === null) break
    top.push(l)
    for (const v of [a, o, b]) v.shift()
  }
  while (a.length && o.length && b.length) {
    const l = one(a.at(-1)!, o.at(-1)!, b.at(-1)!)
    if (l === null) break
    end.unshift(l)
    for (const v of [a, o, b]) v.pop()
  }
  while (a.length && b.length && a[0] === b[0]) { top.push(a.shift()!); b.shift() }
  while (a.length && b.length && a.at(-1) === b.at(-1)) { end.unshift(a.pop()!); b.pop() }
  return [...top, ...a, ...b, ...end]
}

/** The changes that turn one text into the other, one for each place that differs, so a cursor between them stays put. */
export function diffChanges(from: string, to: string): Change[] {
  const lines = (s: string) => s.match(/[^\n]*\n|[^\n]+$/g) ?? []
  const a = lines(from), b = lines(to)
  const starts = [0]
  for (const l of a) starts.push(starts.at(-1)! + l.length)
  return diffIndices(a, b).flatMap(({ buffer1: [i, n], buffer2: [j, m] }) => {
    const c = diffChange(from.slice(starts[i], starts[i + n]), b.slice(j, j + m).join(''))
    return c ? [{ from: c.from + starts[i]!, to: c.to + starts[i]!, insert: c.insert }] : []
  })
}

/** The smallest single replacement that turns one text into the other. */
export function diffChange(from: string, to: string): Change | null {
  if (from === to) return null
  let a = 0
  while (a < from.length && a < to.length && from[a] === to[a]) a++
  let b = 0
  while (b < from.length - a && b < to.length - a && from[from.length - 1 - b] === to[to.length - 1 - b]) b++
  return { from: a, to: from.length - b, insert: to.slice(a, to.length - b) }
}
