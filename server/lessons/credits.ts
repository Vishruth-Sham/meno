/**
 * Lessons on the credits of the month first, and on the Claude plan when those cannot be used. It is decided for every
 * single question, so a lesson goes on in the middle: what was answered is kept by its job and never asked again, and only
 * the question that failed is put to the plan.
 */
import type Anthropic from '@anthropic-ai/sdk'
import type { z } from 'zod'
import { ModelError } from '../learn/gateway.ts'
import { ApiModels, NoCredit, type Ask, type LessonModels, type Long, type Page } from './models.ts'
import { CapError, monthEnd, type Spend } from './spend.ts'

const MINUTE = 60_000
/** How long the credits are left alone after each kind of trouble. A try costs nothing when it is still there. `none`: the API says that there are no credits. */
const REST = { none: 6 * 60 * MINUTE, up: 6 * 60 * MINUTE, key: 60 * MINUTE, down: 10 * MINUTE }
/** Answers in a row that were no use, for whatever reason. A lesson is only three calls, so a third would be the next lesson's. */
const BAD = 2
class Resting extends Error {}

/** What writes lessons now. `credits`: what they may take of them this month, in dollars, when there are any. `why`: what keeps them from being used. `next`: when that begins anew. */
export type LessonsPay = { by: 'credits' | 'plan'; credits: { used: number; amount: number; next: string; why: /** Meno's own limit for the month. */ 'up' | /** The API says that there are none. */ 'none' | 'key' | 'down' | null } | null }

export class Credits {
  private rest: { why: keyof typeof REST; until: number } | null = null
  private bad = 0
  /** Lessons that took all that one lesson may take. */
  private readonly full = new Set<string>()
  private readonly now: () => number
  constructor(readonly spend: Spend) { this.now = spend.now }
  /** Null when there are none, and also when what was spent cannot be read, because then nothing more may be. */
  private state(): LessonsPay['credits'] {
    try {
      const c = this.spend.credits()
      if (!c) return null
      const used = this.spend.spent().month
      const why = used >= c.amount ? 'up' : this.rest && this.now() < this.rest.until ? this.rest.why : null
      return { used: Math.min(used, c.amount), amount: c.amount, next: new Date(c.next).toISOString(), why }
    } catch { return null }
  }
  can(job: string): boolean { const c = this.state(); return !!c && !this.full.has(job) && c.why === null }
  worked(): void { this.bad = 0 }
  failed(job: string, e: unknown): void {
    if (e instanceof Resting) return
    if (e instanceof CapError) { if (e.cap === 'lesson') this.full.add(job); else this.set('up'); return }
    const why = e instanceof NoCredit ? 'none' : e instanceof ModelError && e.why === 'login' ? 'key' : e instanceof ModelError && ['offline', 'limit', 'timeout'].includes(e.why) ? 'down' : ++this.bad >= BAD ? 'down' : null
    if (why) this.set(why)
  }
  /** There was no connection at all, which is no trouble with the credits. */
  offline(): void { if (this.rest?.why === 'down') this.rest = null }
  /** When this lesson can be asked on them again, while they rest. */
  soon(job: string): number | null { const c = this.state(); return c && c.why && c.why !== 'up' && !this.full.has(job) ? this.rest!.until : null }
  private set(why: keyof typeof REST): void {
    this.bad = 0
    // Those that were still running tell the same thing again. The first one counts, unless this one is worse. A new month always begins with a try.
    const until = Math.min(this.now() + REST[why], monthEnd(this.now()))
    if (!this.rest || until > this.rest.until) { this.rest = { why, until }; console.error(`lessons: on the Claude plan for now, credits: ${why}`) }
  }
  pays(): LessonsPay {
    const credits = this.state()
    return { by: credits && !credits.why ? 'credits' : 'plan', credits }
  }
}

export class CreditsFirst implements LessonModels {
  private readonly api: ApiModels
  constructor(private readonly credits: Credits, private readonly job: string, private readonly plan: LessonModels, private readonly signal?: AbortSignal, make?: () => Anthropic) {
    this.api = new ApiModels(credits.spend, job, signal, make, () => { if (!credits.can(job)) throw new Resting() }, 2, 1)
  }
  private async first<T>(api: () => Promise<T>, plan: () => Promise<T>): Promise<T> {
    let was: unknown = null
    if (this.credits.can(this.job)) {
      try { const got = await api(); this.credits.worked(); return got } catch (e) {
        if (this.signal?.aborted || (e instanceof ModelError && e.why === 'cancelled')) throw e
        this.credits.failed(this.job, was = e)
      }
    }
    try { return await plan() } catch (e) {
      if (!(e instanceof ModelError)) throw e
      // Neither got through, so it is the connection, which comes back. The plan cannot tell that by itself.
      if (e.why === 'offline' || (e.why === 'failed' && was instanceof ModelError && was.why === 'offline')) { this.credits.offline(); throw e.why === 'offline' ? e : was }
      // The limit of the plan may be hours away, and the credits are there again long before.
      if (e.why === 'limit') { const soon = this.credits.can(this.job) ? this.credits.spend.now() + 5 * MINUTE : this.credits.soon(this.job); if (soon && !(e.until && e.until < soon)) throw new ModelError('limit', undefined, soon) }
      throw e
    }
  }
  ask<T extends z.ZodType>(a: Ask<T>): Promise<z.infer<T>> { return this.first(() => this.api.ask(a), () => this.plan.ask(a)) }
  /** What was written on the credits until then stays, and the plan goes on from there. */
  long(a: Long): Promise<void> { return this.first(() => this.api.long(a), () => this.plan.long(a)) }
  /** Read by this Mac either way, which costs nothing. */
  page(url: string): Promise<Page | null> { return this.plan.page(url) }
}
