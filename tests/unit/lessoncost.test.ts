import { expect, test } from 'vitest'
import { SHORT, setCost, type Lesson } from '../lessonCost.ts'

const sum = (l: Lesson, role: string) => l.used.filter((x) => x.role === role).reduce((n, x) => ({ in: n.in + x.used.in + x.used.read + x.used.write, out: n.out + x.used.out }), { in: 0, out: 0 })
test('a set of eighteen is three calls a lesson, and the last one is told no more than short notes of the others', async () => {
  const all = await setCost(18), [first, last] = [all[0]!, all[17]!], turns = (l: Lesson) => l.used.map((x) => x.role)
  // The first call is one of three turns, because it searches and reads. The search is a small one of its own.
  for (const l of all) expect(turns(l)).toEqual(['write', 'search', 'write', 'write', 'review', 'final'])
  for (const role of ['write', 'review', 'final']) expect(sum(last, role).in - sum(first, role).in).toBeLessThan(((SHORT.length + 80) * 17 / 2.5) * (role === 'write' ? 3 : 1))
  // What stands in the draft already is not written again.
  expect(all.every((l) => l.done.parts.length === 7 && l.done.parts[0]!.part.body.includes('Words that were put right.') && l.done.summary === SHORT.trim())).toBe(true)
}, 60_000)
