import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { fences, readPlot, ticks } from '../../shared/plot.ts'
import { NoPython, hasPython, runner } from '../../server/lessons/run.ts'

describe('plots', () => {
  test('what can be drawn', () => {
    expect(readPlot('{"points":[{"name":"a","at":[[1,2]]}]}')).not.toBeNull()
    for (const x of ['', '{}', 'plot()', '{"points":[{"at":[[1,"x"]]}]}', '{"points":[]}', JSON.stringify({ lines: Array.from({ length: 3 }, () => ({ at: [[1, 2]] })), points: [{ at: [[1, 2]] }] })]) expect([x, readPlot(x)]).toEqual([x, null])
  })
  test('blocks of code are found with their kind, a shorter mark inside does not end them', () => {
    expect(fences('a\n```python\nx\n\ny\n```\n~~~~output\n```\n~~~~').map((f) => [f.kind, f.text])).toEqual([['python', 'x\n\ny'], ['output', '```']])
    expect(fences('```python\nnever closed')).toEqual([])
  })
  test('ticks are round and cover everything', () => {
    for (const [a, b] of [[0, 1], [-3.2, 17], [5, 5], [0, 0], [0.0012, 0.0019], [120_000, 980_000]] as const) { const t = ticks(a, b); expect(t[0]).toBeLessThanOrEqual(a); expect(t.at(-1)).toBeGreaterThanOrEqual(b); expect(t.length).toBeLessThan(9) }
  })
})
test('without Python it says so instead of making something up', async () => { await expect(runner('/nowhere')(['print(1)'])).rejects.toBeInstanceOf(NoPython) })
// Needs `npm run python` once.
describe.skipIf(!hasPython())('code from a lesson', { timeout: 120_000 }, () => {
  const run = runner(), one = async (c: string) => (await run([c]))[0]!
  test('prints, draws, and shares its names with the next block', async () => {
    const [a, b] = await run(['import numpy as np\nx = np.arange(3)\nprint(x.sum())', 'plot(title="t", points=[{"name": "p", "at": zip(x, x)}])'])
    expect(a).toEqual({ out: '3', plots: [], error: '' })
    expect(b!.plots[0]!.points[0]!.at).toEqual([[0, 0], [1, 1], [2, 2]])
  })
  test('an error names its line, and what comes after it is not run', async () => {
    const [a, b] = await run(['x = 1\nraise ValueError("no")', 'print(x)'])
    expect(a!.error).toBe('ValueError: no (line 2)')
    expect(b!.error).toContain('earlier block failed')
  })
  test('a plot of nan says so and leaves the block before it alone', async () => {
    const [a, b] = await run(['print(1)', 'plot(points=[{"at": [(1, float("nan"))]}])'])
    expect([a!.out, a!.error, b!.error]).toEqual(['1', '', expect.stringContaining('nan or inf')])
  })
  test('it cannot read or write files, reach the network or this Mac, or start anything', async () => {
    for (const c of [`open(${JSON.stringify(path.resolve('package.json'))})`, 'import os; os.listdir("/Users")', 'open("/tmp/meno-x", "w")', 'import socket; socket.create_connection(("127.0.0.1", 5180), 2)', 'import socket; socket.create_connection(("1.1.1.1", 80), 2)', 'import subprocess; subprocess.run(["/bin/ls"])', 'import os; os.fork()', 'import os; os.kill(os.getppid(), 0)']) expect([c, (await one(c)).error]).toEqual([c, expect.stringContaining('not permitted')])
    expect((await one('import os; print([k for k in os.environ if "KEY" in k or "TOKEN" in k or "CLAUDE" in k])')).out).toBe('[]')
  })
  test('it is stopped when it does not end', async () => { expect((await runner(undefined, 3000)(['while True: pass']))[0]!.error).toContain('did not finish') })
})
