import { expect, test } from 'vitest'
import { groups, place } from '../../src/dotplan.ts'

const topics = (n: number, subjects: number) => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, name: `Topic ${i}`, subject: `Subject ${i % subjects}`, lines: [] })) as unknown as Parameters<typeof groups>[0]

test.each([[10, 3], [50, 5], [200, 9], [150, 1], [30, 30]])('%i topics in %i subjects are apart and inside the page', (n, subjects) => {
  for (const wide of [330, 560, 720]) {
    const { dots, tall } = place(groups(topics(n, subjects)), wide), at = [...dots.values()]
    expect(at).toHaveLength(n)
    for (const [i, a] of at.entries()) {
      expect(a.x).toBeGreaterThanOrEqual(8); expect(a.x).toBeLessThanOrEqual(wide - 8)
      expect(a.y).toBeGreaterThanOrEqual(0); expect(a.y).toBeLessThanOrEqual(tall)
      for (const b of at.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(14)
    }
  }
})
