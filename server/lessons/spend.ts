/**
 * What lessons cost on the Claude API. Only what the API itself reports for a call is counted: the tokens it says it used,
 * at its price list. Nothing is ever estimated. A call that was cut off before the API reported anything is written down as
 * unknown and counts for nothing. The ledger belongs to the key and not to a workspace, so two copies of Meno count together.
 */
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { A_LESSON, PRICES } from '../settings.ts'

export { PRICES }
export type Used = { in: number; write: number; /** How much of `write` is kept for an hour. */ hour?: number; read: number; out: number; searches: number }
export function costOf(model: string, u: Used): number {
  const m = PRICES.models[model]
  // A model with no price cannot be held to a budget, so it is never called.
  if (!m) throw new Error(`No price is known for ${model}.`)
  const p = m.long && u.in + u.write + u.read > m.long.over ? m.long : m
  return (u.in * p.in + (u.write - (u.hour ?? 0)) * p.write + (u.hour ?? 0) * p.hour + u.read * p.read + u.out * p.out) / 1e6 + u.searches * PRICES.search
}

/**
 * What lessons may take of the API credits that come with their Claude plan: `credits.json`, beside the ledger. It is only
 * there when whoever uses Meno says that the credits are. Without it no call is made at all. The key can also reach credits that
 * were bought, and nothing in the API tells the two apart, so this count keeps Meno to what is free: $50 in a calendar month,
 * the limit that is also set on the key, is never more than the $100 of one billing month, wherever in the month that begins.
 */
const Credits = z.object({ /** Dollars in a calendar month. */ amount: z.number().positive(), /** What one lesson may take before the plan writes the rest of it. */ lesson: z.number().min(0).default(A_LESSON) })
export type Cap = 'lesson' | 'month'
export class CapError extends Error {
  constructor(readonly cap: Cap, readonly limit: number) { super(`The ${cap} limit of $${limit} is reached.`) }
}
/** The first of a month, as the API counts them: this one, or the one after `on` more. */
const first = (now: number, on = 0): number => { const d = new Date(now); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + on) }
export const monthEnd = (now: number): number => first(now, 1)

type Line = { id: string; at: string } & ({ do: 'ask'; job: string; role: string; model: string } | { do: 'settle'; cost: number } | { do: 'unknown' })
const Line = z.union([
  // `reserve` is what older lines say. They also hold the most that a call could have cost, which counts for nothing.
  z.object({ id: z.string(), at: z.string(), do: z.enum(['ask', 'reserve']), job: z.string(), role: z.string(), model: z.string() }),
  z.object({ id: z.string(), at: z.string(), do: z.literal('settle'), cost: z.number().min(0) }),
  z.object({ id: z.string(), at: z.string(), do: z.literal('unknown') }),
])
export const SPEND_DIR = path.join(os.homedir(), 'Library', 'Application Support', 'Meno', 'spend')
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export class Spend {
  private readonly file: string
  constructor(private readonly dir: string = SPEND_DIR, readonly now: () => number = Date.now) { this.file = path.join(dir, 'spend.jsonl') }

  /** The credits of this month, or null when there are none to use. A file that cannot be read counts as none. */
  credits(): { amount: number; lesson: number; next: number } | null {
    let raw: unknown
    try { raw = JSON.parse(fs.readFileSync(path.join(this.dir, 'credits.json'), 'utf8')) } catch { return null }
    const c = Credits.safeParse(raw).data
    return c ? { ...c, next: monthEnd(this.now()) } : null
  }
  /** Every call that was made. `cost` is null as long as the API has not reported what it used. The last line on a call is the one that counts. */
  private calls(): { at: string; job: string; cost: number | null }[] {
    const out = new Map<string, { at: string; job: string; cost: number | null }>()
    const raw = fs.existsSync(this.file) ? fs.readFileSync(this.file, 'utf8') : ''
    for (const text of raw.split('\n')) {
      if (!text.trim()) continue
      let j: unknown
      // A torn line says nothing that can be relied on.
      try { j = JSON.parse(text) } catch { continue }
      const l = Line.safeParse(j).data
      if (!l) continue
      if ('job' in l) out.set(l.id, { at: l.at, job: l.job, cost: null })
      else { const c = out.get(l.id); if (c) c.cost = l.do === 'settle' ? l.cost : null }
    }
    return [...out.values()]
  }
  /** In dollars, and only what the API reported. `unknown`: calls of this month that it reported nothing for, those that are running among them. */
  spent(job?: string): { lesson: number; month: number; total: number; unknown: number } {
    const all = this.calls(), from = first(this.now()), here = (c: { at: string }) => Date.parse(c.at) >= from
    const sum = (f: (c: (typeof all)[number]) => boolean) => all.filter(f).reduce((n, c) => n + (c.cost ?? 0), 0)
    return { lesson: sum((c) => c.job === job), month: sum(here), total: sum(() => true), unknown: all.filter((c) => here(c) && c.cost === null).length }
  }

  /** Writes down that a call is made, or refuses because a limit is reached. No call may be made without the id this returns. Calls that run at that moment are still finished, so a limit can be passed by what those cost. */
  begin(job: string, role: string, model: string): Promise<string> {
    if (!PRICES.models[model]) throw new Error(`No price is known for ${model}.`)
    return this.alone(() => {
      const c = this.credits(), had = this.spent(job)
      if (!c) throw new CapError('month', 0)
      for (const [cap, limit] of [['month', c.amount], ['lesson', c.lesson]] as const) if (had[cap] >= limit) throw new CapError(cap, limit)
      const id = `c_${randomUUID()}`
      this.append({ id, at: new Date(this.now()).toISOString(), do: 'ask', job, role, model })
      return id
    })
  }
  /** `used`: what the API reported, or null when it reported nothing. */
  settle(id: string, model: string, used: Used | null): Promise<void> {
    const at = new Date(this.now()).toISOString(), line: Line = used ? { id, at, do: 'settle', cost: costOf(model, used) } : { id, at, do: 'unknown' }
    return this.alone(() => this.append(line))
  }

  private append(line: Line): void {
    const fd = fs.openSync(this.file, 'a+', 0o600)
    try {
      const { size } = fs.fstatSync(fd), end = Buffer.alloc(1)
      if (size) fs.readSync(fd, end, 0, 1, size - 1)
      fs.writeFileSync(fd, `${size && end.toString() !== '\n' ? '\n' : ''}${JSON.stringify(line)}\n`)
      fs.fsyncSync(fd)
    } finally { fs.closeSync(fd) }
  }
  /** One at a time, also between two copies of Meno: the total is read and added to in one go. */
  private async alone<T>(fn: () => T): Promise<T> {
    fs.mkdirSync(this.dir, { recursive: true })
    const lock = path.join(this.dir, 'lock')
    for (let n = 0; ; n++) {
      try { fs.closeSync(fs.openSync(lock, 'wx')); break } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
        // What is done under the lock takes milliseconds. One this old was left by a crash.
        const s = fs.statSync(lock, { throwIfNoEntry: false })
        if (s && Date.now() - s.mtimeMs > 10_000) { fs.rmSync(lock, { force: true }); continue }
        if (n > 2000) throw new Error('The spending ledger is in use.', { cause: e })
        await wait(5 + Math.random() * 10)
      }
    }
    try { return fn() } finally { fs.rmSync(lock, { force: true }) }
  }
}
