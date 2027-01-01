/**
 * Keeps one open page and its file in step. Typing is saved shortly after it pauses. Operations from
 * the server are applied to the text being typed. When the file has moved on, both versions are merged here.
 */
import type { PendingOp } from '../shared/api.ts'
import { diffChanges, merge3 } from '../shared/merge.ts'
import { applyOp, changesFor, type Change } from '../shared/pageOps.ts'

/** `maybe` are texts that were sent without an answer, so one of them may be what the file holds. */
export type Draft = { base: string; text: string; maybe?: string[]; /** The saves that carried exactly this text. */ saves?: string[] }
export type SaveBody = { text: string; baseHash: string; ops: string[]; save: string; /** What `baseHash` stands for. Never sent. */ base: string }
export type SyncHost = {
  text(): string
  change(c: Change[]): void
  load(): Promise<{ text: string; hash: string }>
  save(b: SaveBody, leaving: boolean): Promise<{ hash: string }>
  /** True from the first unsaved keystroke until everything is saved. */
  dirty(is: boolean): void
  /** A plain sentence when saving is failing, or null once it works again. */
  trouble(message: string | null): void
  keep(d: Draft | null): void
}
/** `saved` names the last save of this tab that did reach the file, whether or not its answer came back. */
type StaleInfo = { text: string; hash: string; applied: string[]; saved: string | null }
const stale = (e: unknown): StaleInfo | null => ((e as { code?: string }).code === 'STALE' ? ((e as { reply: StaleInfo }).reply) : null)

export class PageSync {
  private base: string
  private baseHash: string
  /** Operations that are in the editor but not yet in a save that came back. */
  private ops: PendingOp[] = []
  private seen = new Set<string>()
  /** Saves that were sent and never answered. */
  private unsure: { id: string; text: string; ops: string[] }[] = []
  private count = 0
  private saving: Promise<void> | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private firstAt = 0
  private isDirty = false
  private failures = 0
  private closed = false

  constructor(private readonly host: SyncHost, loaded: { text: string; hash: string }, private readonly wait = 400, private readonly most = 2000) {
    this.base = loaded.text
    this.baseHash = loaded.hash
  }
  private get behind(): boolean {
    return this.ops.length > 0 || this.host.text() !== this.base
  }
  private mark(): void {
    const now = this.behind
    if (now !== this.isDirty) { this.isDirty = now; this.host.dirty(now) }
  }

  /** Tell the server again, when it asked or may have lost track. */
  report(): boolean {
    this.isDirty = this.behind
    this.host.dirty(this.isDirty)
    return this.isDirty
  }

  /** The learner typed something. */
  typed(): void {
    this.mark()
    if (!this.isDirty) return
    const now = Date.now()
    if (this.timer) clearTimeout(this.timer)
    else this.firstAt = now
    this.timer = setTimeout(() => void this.flush(), Math.max(0, Math.min(this.wait, this.firstAt + this.most - now)))
  }
  /** Save everything there is, now. Resolves when it is saved, or when saving has failed and will be tried again. */
  async flush(leaving = false): Promise<void> {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (leaving && this.behind) {
      // The page is going away: send it at once, and keep a copy in case it does not arrive.
      void this.host.save(this.next(), true).catch(() => {})
      this.keep()
      return
    }
    while (this.saving) await this.saving
    if (!this.behind) { this.mark(); return }
    this.saving = this.once()
    try { await this.saving } finally { this.saving = null }
    if (this.failures === 0 && this.behind && !this.closed) await this.flush()
  }
  private next(): SaveBody {
    const b = { text: this.host.text(), baseHash: this.baseHash, ops: this.ops.map((o) => o.id), save: String(++this.count), base: this.base }
    this.unsure.push({ id: b.save, text: b.text, ops: b.ops })
    return b
  }
  private keep(): void {
    const text = this.host.text()
    this.host.keep({ base: this.base, text, maybe: this.unsure.slice(-5).map((u) => u.text), saves: this.unsure.filter((u) => u.text === text).map((u) => u.id) })
  }
  private async once(): Promise<void> {
    const b = this.next()
    try {
      const { hash } = await this.host.save(b, false)
      this.base = b.text
      this.baseHash = hash
      this.ops = this.ops.filter((o) => !b.ops.includes(o.id))
      this.unsure = []
      this.recovered()
    } catch (e) {
      const now = stale(e)
      if (now) { if (this.failures) this.host.trouble(null); this.failures = 0; this.merge(now); if (!this.behind) this.host.keep(null); return }
      this.failures++
      this.keep()
      if (this.failures > 1) this.host.trouble(`Not saved. ${(e as Error).message}`)
      if (!this.closed) this.timer = setTimeout(() => { this.timer = null; void this.flush() }, Math.min(500 * 2 ** this.failures, 5000))
    }
  }
  private recovered(): void {
    if (this.failures) this.host.trouble(null)
    this.failures = 0
    this.host.keep(null)
    this.mark()
  }
  /** Bring the file's text and the typed text together, in small changes so the cursor stays where it is. */
  private merge(now: StaleInfo): void {
    const mine = this.host.text()
    // An earlier save may have arrived even though its answer did not. Then that is what both sides started from.
    const arrived = this.unsure.find((u) => u.id === now.saved)
    let base = arrived?.text ?? this.base
    // An operation both sides already applied is not a difference between them.
    for (const o of this.ops) if (now.applied.includes(o.id) && !arrived?.ops.includes(o.id)) { try { base = applyOp(base, o.op) } catch { } }
    const merged = merge3(mine, base, now.text)
    const c = diffChanges(mine, merged)
    if (c.length) this.host.change(c)
    this.base = now.text
    this.baseHash = now.hash
    this.ops = this.ops.filter((o) => !now.applied.includes(o.id))
    this.unsure = []
    this.mark()
  }

  /** An operation for this page. It goes into the text being typed and is saved with it. */
  async op(o: PendingOp): Promise<void> {
    if (this.seen.has(o.id)) return
    let changes: Change[]
    try { changes = changesFor(this.host.text(), o.op) } catch { return }
    this.seen.add(o.id)
    this.ops.push(o)
    if (changes.length) this.host.change(changes)
    this.mark()
    await this.flush()
  }
  /** The file changed somewhere else: another tab, another editor, or Meno. */
  async moved(hash: string): Promise<void> {
    while (this.saving) await this.saving
    if (hash === this.baseHash || this.closed) return
    // With something unsaved, or a save whose fate is unknown, only the server can say what both sides share.
    if (this.behind || this.unsure.length) { await this.flush(); return }
    const now = await this.host.load()
    if (now.hash === this.baseHash || this.closed) return
    this.merge({ ...now, applied: [], saved: null })
    if (this.behind) this.typed()
  }
  /** Typing kept from a tab that closed or lost its server before it could save. */
  recover(d: Draft): void {
    if (d.text === d.base) return
    const mine = this.host.text()
    const base = d.maybe?.includes(mine) ? mine : d.base
    const merged = d.text === mine ? mine : merge3(d.text, base, mine)
    const c = diffChanges(mine, merged)
    if (c.length) { this.host.change(c); this.typed() }
    else this.host.keep(null)
  }
  async close(): Promise<void> {
    await this.flush()
    this.closed = true
    if (this.timer) clearTimeout(this.timer)
  }
}
