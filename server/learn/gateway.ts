/**
 * The only code that calls a model. It knows roles, not what the prompts mean. Every call goes through
 * the Claude login for now: no key is read, and the process that makes the call is given an environment without one.
 */
import { spoken } from '../../shared/diagram.ts'
import { createSdkMcpServer, query, tool, type Query, type SDKAssistantMessageError, type SDKMessage, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import type { z } from 'zod'
import { prompt } from '../prompts.ts'
import type { Named, Rec } from '../traces/record.ts'
import { forNobody, where, type Traces } from '../traces/traces.ts'
import { CALLS, JOBS, MODELS, PATIENCE, PERSONA, THINKS as MAY_THINK, type Effort, type Size } from '../settings.ts'

/** `draft` writes the likely hint while the answer is still being graded, on a line of its own. */
export type Role = 'draft' | 'grader' | 'second' | 'guard' | 'watch' | 'router' | 'identity' | 'teacher' | 'explain' | 'chain' | 'course' | 'match' | 'proof'
  // The notes.
  | 'filer' | 'shelf' | 'outliner' | 'reviser' | 'about' | 'order' | 'terms' | 'quotes' | 'merge' | 'folders' | 'profile' | 'write'
  // What they say about themselves, and where they said it.
  | 'memory' | 'traces'
  // What came out of a chat, once it is quiet.
  | 'jotter' | 'sweep' | 'gather'
  // Files about them.
  | 'file' | 'scan'
  // The plan.
  | 'planner'
  // The board.
  | 'board' | 'sorter' | 'holes'
  // The chat.
  | 'talk' | 'namer'
  // What was highlighted in a PDF.
  | 'reader'
  // Like the jotter, for a chat beside a PDF: what is kept of that PDF comes out of the same reading.
  | 'sitting'
  // The page About you.
  | 'you'
  // Getting to know them.
  | 'meet'
  // Practice: who writes the questions, and who answers them without knowing what is right.
  | 'maker' | 'checker'
export const ROLES = JOBS
const THINKS: ReadonlySet<Role> = new Set(MAY_THINK)
export { MODELS }

/** Work beside the replies, which is tried again and again. When it fails, that never keeps anybody waiting for an answer. */
const BESIDE: ReadonlySet<Role> = new Set(['memory', 'traces', 'file', 'scan', 'jotter', 'sweep', 'gather', 'sitting'])

/** Work nobody waits for. While Claude is signed out, or cannot be reached, none of it is asked. */
const BEHIND: ReadonlySet<Role> = new Set(['memory', 'traces', 'file', 'jotter', 'sweep', 'gather', 'sitting', 'filer', 'about', 'namer'])
/** After each time in a row that there was no connection, so long nothing of it is asked. */
const OFFLINE = CALLS.offline
/** Claude Code tries ten times, over three minutes, before it says that there is no connection. Somebody who waits is told after this many, which is about ten seconds. */
export const LOST = CALLS.lost
/** While the login is at its limit, what they ask themselves is still tried this often: the limit may have been raised, or begun anew, before its time. */
const PROBE = CALLS.probe
/** How often it is looked whether they have signed in. That asks this Mac only, and no model. */
const SIGNED_MS = 5 * 60_000

/** `until`: when it is worth asking again, if that is known. `never`: asked again, the same thing would be turned away again. */
export class ModelError extends Error {
  constructor(readonly why: 'limit' | 'offline' | 'login' | 'timeout' | 'cancelled' | 'failed', message: string = why, readonly until: number | null = null, readonly never = false) { super(message) }
}
/** It says nothing about what was asked, only that nobody could be asked just now. That is waited out (`Gateway.later`), and never counts as a try. */
export const away = (e: unknown): e is ModelError & { why: 'limit' | 'offline' | 'login' | 'failed' } => e instanceof ModelError && (['limit', 'offline', 'login'].includes(e.why) || (e.why === 'failed' && e.until !== null))
/** What Claude Code says went wrong. `lost`: it did not get through before that. */
export function errorOf(said: SDKAssistantMessageError, limit: number | null, lost: boolean): ModelError {
  if (said === 'rate_limit' || said === 'billing_error') return new ModelError('limit', undefined, limit || null)
  if (['authentication_failed', 'oauth_org_not_allowed', 'account_on_hold', 'verification_required'].includes(said)) return new ModelError('login')
  if (said === 'invalid_request' || said === 'model_not_found') return new ModelError('failed', said, null, true)
  return new ModelError(lost ? 'offline' : 'failed', said)
}
/** One running conversation with a model. `ask` is never called twice at once. */
export interface Line { ask(text: string, onText: (piece: string) => void, image?: string, onDid?: (d: Did) => void, /** Is told what comes back, while calls are recorded. */ rec?: Rec): Promise<string>; clear(): Promise<void>; close(): void
  /** True once a try to reach the model never got through. */
  lost?(): boolean }
/** Something a model can have done while it answers. `run` always answers in words, and calls `not` when it did not work. */
export type Tool = { name: string; says: string; shape: z.ZodRawShape; run: (args: Record<string, unknown>, not?: () => void, on?: unknown) => Promise<string>
  /** What it gives back is from their folder, a PDF or another chat, so it is not written down anywhere. */
  apart?: boolean }
/** One use of a tool: it is begun, it is known what it is given, and it ends. */
export type Did = { id: string; name?: string; given?: Record<string, unknown>; state: 'on' | 'done' | 'failed' }
/** `tools` are there for the roles that have any. */
export type Backend = (model: string, system: string, role: Role, tools?: Tool[], /** How hard it thinks, when that is not what its role has. */ effort?: Effort) => Line

export type Call = { role: Role; system: string; text: string; onText?: (soFar: string) => void; onDid?: (d: Did) => void; signal?: AbortSignal; 
  /** A PNG in base64 that goes with the words. */
  image?: string
  /** How long the caller can wait, counted from now, so time spent behind another call is part of it. */
  ms?: number
  /** Nobody waits for this one, whatever its role. */
  behind?: boolean
  /** A persona on a whiteboard answers. */
  persona?: boolean
  /** Nothing of an earlier call is remembered. */
  fresh?: boolean
  /** No words are an answer too: it may have done something instead. */
  mayBeEmpty?: boolean
  /** What its tools are given as well, so that they know what they are used for. */
  on?: unknown
  /** The pieces that `text` was put together from, and when that began. Only for a trace: the model is given `text`. */
  parts?: Named; from?: number }
/** A call for which there is no process yet. */
type Waiting = { system: string; persona: boolean; go: (slot: Slot) => void }
/** One process. `on`: what it is busy with, for its tools. `old`: it has the tools or the model of before, and ends once it is free. */
type Slot = { role: Role; /** The model it was begun with. */ size: Size; system: string; /** As in Backend. */ effort: Effort | undefined; line: Line; used: number; calls: number; tidy: NodeJS.Timeout | null; busy: boolean; old: boolean; clearing: Promise<void> | null; on: unknown }
/** What somebody waits for in a chat or on a page. Each of these is answered by itself, so no chat waits for another. Within one, everything goes in order before it gets here. */
const TOGETHER: ReadonlySet<Role> = new Set<Role>(['router', 'talk', 'reader', 'board', 'sorter', 'holes', 'teacher', 'explain', 'course', 'chain', 'outliner', 'reviser', 'maker', 'checker'])
/** Far more than anybody has going at once. It only keeps something gone wrong from filling the Mac: each takes about 120 MB. */
const MOST = CALLS.together, SPARE_MS = 60_000
/** Every message carries all it needs, so a line forgets the last one as soon as it is idle: a short history answers twice as fast. */
const IDLE_MS = 250, HISTORY = 6
type Rest = { until: number; limit: boolean; known: boolean; /** When it was last tried. */ asked: number }
const Every = prompt('shared/every-call')
const AGAIN = Every('again')

export class Gateway {
  private readonly slots = new Map<Role, Slot[]>()
  /** Who waits for one of them, the first one first. */
  private readonly queue = new Map<Role, Waiting[]>()
  private readonly failures = new Map<Size, number[]>()
  /** How often each model has failed so far. */
  private readonly fails = new Map<Size, number>()
  private readonly rests = new Map<Size, Rest>()
  /** Those that find out whether a limit is over. */
  private readonly probes = new WeakSet<Call>()
  private readonly unknownLimits = new Map<Size, number>()
  private readonly sweep: NodeJS.Timeout
  /** The login was turned away. `had`: whether this Mac thought that somebody is signed in then. */
  private out: { had: boolean | null; look: NodeJS.Timeout } | null = null
  /** There was no connection, `n` times in a row. */
  private lost: { n: number; until: number } | null = null
  /** What is done once Claude answers again. */
  private readonly back = new Set<() => void>()
  private readonly held = new Set<() => void>()
  /** What each role may use. A role that is not here has nothing. */
  readonly tools: Partial<Record<Role, Tool[]>> = {}
  /** Timings and outcomes only, never content. */
  readonly log: { role: Role; ms: number; first: number | null; ok: boolean; why?: string }[] = []

  /** The model they picked for a job, in the place of its own. */
  private readonly picked = new Map<Role, Size>()

  /** Records the calls, while that is turned on. */
  traces: Traces | null = null

  constructor(private readonly backend: Backend = loginLine, private readonly models: Record<Size, string> = MODELS, private readonly now: () => number = Date.now,
    /** Whether somebody is signed in on this Mac. Null when that cannot be told. */ private readonly signedIn: () => Promise<boolean | null> = backend === loginLine ? loginState : async () => null) {
    // The first of each stays for a while. The others were only there because several were busy at once.
    this.sweep = setInterval(() => { for (const all of this.slots.values()) for (const [i, s] of [...all].entries()) if (!s.busy && this.now() - s.used > (i ? SPARE_MS : 600_000)) this.end(s) }, 60_000)
    this.sweep.unref()
  }
  model(role: Role): string { return this.models[this.size(role)] }
  private size(role: Role): Size { return this.picked.get(role) ?? ROLES[role].size }
  /** How long it may take, on the model it has now. */
  private time(role: Role, size = this.size(role)): number {
    const ms = ROLES[role].ms * Math.max(1, PATIENCE[size] / PATIENCE[ROLES[role].size])
    // Chat waits for an outline, so it has as much longer than that one as it has from the start.
    return role === 'talk' ? Math.max(ms, this.time('outliner') + ROLES.talk.ms - ROLES.outliner.ms) : ms
  }
  /** These go by this model from their next call on, or by their own again. One that is answering finishes with the one it has. */
  pick(roles: readonly Role[], size: Size | null): void {
    for (const role of roles) {
      const was = this.size(role)
      if (size) this.picked.set(role, size); else this.picked.delete(role)
      if (this.size(role) !== was) this.renew(role)
    }
  }
  /** Set while the login is at its limit for this role: when it ends, or null when that is not known. */
  limit(role: Role): { until: number | null } | null {
    const r = this.rests.get(this.size(role))
    return r?.limit && r.until > this.now() ? { until: r.known ? r.until : null } : null
  }
  /** Does this again when it makes sense: once they have signed in, once there is a connection, or when the limit is over. Gives back what calls it off. */
  later(e: ModelError, again: () => void): () => void {
    let t: NodeJS.Timeout | undefined
    const stop = () => { clearTimeout(t); this.back.delete(go); this.held.delete(stop) }, go = () => { stop(); forNobody(again) }
    this.held.add(stop)
    if (e.why === 'login' || e.why === 'offline') this.back.add(go)
    // When somebody signed in meanwhile, there is nothing left to wait for.
    if (e.why !== 'login' || !this.out) {
      const until = e.until ?? (e.why === 'offline' && this.lost ? this.lost.until : this.now() + (e.why === 'login' ? 0 : 5 * 60_000))
      t = setTimeout(go, Math.max(30_000, Math.min(until - this.now(), 6 * 3600_000)))
      t.unref()
    }
    return stop
  }
  /** The login was turned away, here or while a lesson was written. */
  signedOut(): void {
    if (this.out) return
    const mine = this.out = { had: null as boolean | null, look: setInterval(() => void look(), SIGNED_MS) }
    mine.look.unref()
    const look = async () => { const is = await this.signedIn(); if (this.out !== mine) return; if (is && mine.had === false) this.reached(); else mine.had = is ?? mine.had }
    void look()
  }
  /** Claude answers again. */
  private reached(): void {
    this.lost = null
    if (this.out) { clearInterval(this.out.look); this.out = null }
    for (const go of [...this.back]) go()
  }
  /** Start the processes a reply needs, so the first one is not slow, also while another chat is being answered. Costs nothing: no model is called. */
  warm(systems: Partial<Record<Role, string>>, persona = false): void {
    for (const [role, system] of Object.entries(systems) as [Role, string][]) { this.fit(role, system); const all = this.of(role); if (all.length < this.most(role) && all.every((s) => s.busy)) this.open(role, system, persona) }
  }
  close(): void {
    clearInterval(this.sweep)
    clearInterval(this.out?.look)
    for (const stop of [...this.held]) stop()
    for (const s of [...this.slots.values()].flat()) this.end(s)
  }
  /** Other tools for this role from its next call on. One that is answering finishes with those it has. */
  retool(role: Role, tools: Tool[]): void {
    this.tools[role] = tools
    this.renew(role)
  }
  private renew(role: Role): void { for (const s of [...this.of(role)]) if (s.busy) s.old = true; else this.end(s) }
  private of(role: Role): Slot[] { let all = this.slots.get(role); if (!all) this.slots.set(role, all = []); return all }
  private most(role: Role): number { return TOGETHER.has(role) ? MOST : 1 }
  /** For a persona, only its answers are weighed. Its lines are sorted as quickly as any. */
  private effort(role: Role, persona = false): Effort | undefined { return persona && role === 'board' && this.size(role) === PERSONA.size ? PERSONA.effort : undefined }
  private open(role: Role, system: string, persona: boolean): Slot {
    const slot: Slot = { role, size: this.size(role), system, effort: this.effort(role, persona), line: null!, used: this.now(), calls: 0, tidy: null, busy: false, old: false, clearing: null, on: undefined }
    this.connect(slot)
    this.of(role).push(slot)
    return slot
  }
  /** A tool is told what it is used for by the process that uses it, so two that answer at once are never taken for each other. */
  private connect(slot: Slot): void { slot.line = this.backend(this.models[slot.size], slot.system, slot.role, this.tools[slot.role]?.map((t) => ({ ...t, run: (args, not) => t.run(args, not, slot.on) })), slot.effort) }
  private end(slot: Slot): void {
    if (slot.tidy) clearTimeout(slot.tidy)
    slot.line.close()
    const all = this.of(slot.role), i = all.indexOf(slot)
    if (i >= 0) all.splice(i, 1)
  }

  /** A process is told once what it is there for. When all that are free were told something else, as with a persona on a whiteboard, one of them makes room. */
  private fit(role: Role, system: string): void { const free = this.of(role).filter((s) => !s.busy); if (free.length && !free.some((s) => s.system === system)) this.end(free[0]!) }
  /** Takes one that is free, or opens one more. Null while as many as there may be are busy. */
  private take(role: Role, system: string, persona = false): Slot | null {
    this.fit(role, system)
    const all = this.of(role), slot = all.find((s) => !s.busy && s.system === system) ?? (all.length < this.most(role) ? this.open(role, system, persona) : null)
    if (slot) { slot.busy = true; if (slot.tidy) { clearTimeout(slot.tidy); slot.tidy = null } }
    return slot
  }
  /** Whoever has waited longest is next, before anybody who comes now. */
  private leave(slot: Slot): void {
    slot.busy = false
    slot.on = undefined
    if (slot.old) this.end(slot)
    const next = this.queue.get(slot.role)?.shift()
    if (next) next.go(this.take(slot.role, next.system, next.persona)!)
  }

  async run(call: Call): Promise<string> {
    if (!this.traces?.on) return this.asked(call, null)
    const { role, behind = BEHIND.has(role) } = call, hard = this.effort(role, call.persona), thinking = !!hard || THINKS.has(role)
    // Work that is put off again and again while Claude is away is no call.
    if (behind) this.rested(call)
    const rec = (where.getStore()?.traces ?? this.traces).begin({ role, model: this.model(role), behind, via: 'sdk', effort: hard ?? ROLES[role].effort ?? 'low', thinking, system: withRule(call.system), text: call.text, parts: call.parts, as: spoken, tools: this.tools[role], more: webOf(role), image: call.image, from: call.from })
    try { const got = await this.asked(call, rec); rec?.end('ok'); return got } catch (e) { const why = e instanceof ModelError ? e.why : 'failed'; rec?.end(why === 'cancelled' ? 'stopped' : why, why, (e as Error).message); throw e }
  }
  private async asked(call: Call, rec: Rec | null): Promise<string> {
    const { role, ms, signal } = call, end = performance.now() + (ms ?? Infinity)
    this.rested(call)
    if (signal?.aborted) throw new ModelError('cancelled')
    const slot = this.take(role, call.system, call.persona) ?? (await this.turn(call, end))
    try {
      // While it waited, the one before it may have found out that there is no more to be had now.
      this.rested(call)
      if (signal?.aborted) throw new ModelError('cancelled')
      const left = end - performance.now()
      if (left <= 0) throw new ModelError('timeout')
      return await this.once(slot, ms === undefined ? call : { ...call, ms: left }, rec)
    } finally { this.leave(slot) }
  }
  /** One that is still waiting its turn when the time is up, or when it is stopped, is never asked. */
  private turn({ role, system, persona = false, signal }: Call, end: number): Promise<Slot> {
    return new Promise((ok, no) => {
      const all = this.queue.get(role) ?? []
      this.queue.set(role, all)
      let timer: NodeJS.Timeout | undefined
      const over = () => { clearTimeout(timer); signal?.removeEventListener('abort', stop); const i = all.indexOf(me); if (i >= 0) all.splice(i, 1) }
      const me: Waiting = { system, persona, go: (slot) => { over(); ok(slot) } }, stop = () => { over(); no(new ModelError('cancelled')) }
      if (end !== Infinity) timer = setTimeout(() => { over(); no(new ModelError('timeout')) }, Math.max(0, end - performance.now()))
      signal?.addEventListener('abort', stop, { once: true })
      all.push(me)
    })
  }
  /** A reply that is one JSON object. Asked for again once when it is not. */
  async json<T extends z.ZodType>(call: Call, shape: T): Promise<z.infer<T>> {
    const read = (t: string) => { try { return shape.safeParse(JSON.parse(/\{[\s\S]*\}/.exec(t)?.[0] ?? '')).data } catch { return undefined } }
    const got = read(await this.run(call)) ?? read(await this.run({ ...call, text: `${call.text}\n\n${AGAIN}`, ...(call.parts && { parts: { ...call.parts, list: [...call.parts.list, ['again', AGAIN]] } }) }))
    if (got === undefined) throw new ModelError('failed', 'The reply could not be read.')
    return got
  }
  /** While a model rests nothing is asked of it. */
  private rested(call: Call): void {
    const { role, behind = BEHIND.has(role) } = call
    if (behind && this.out) throw new ModelError('login')
    if (behind && this.lost && this.lost.until > this.now()) throw new ModelError('offline', undefined, this.lost.until)
    const rest = this.rests.get(this.size(role))
    if (!rest || rest.until <= this.now() || this.probes.has(call)) return
    // One question goes through now and then. The others are turned away until it is answered.
    if (!behind && rest.limit && rest.known && this.now() - rest.asked >= PROBE) { rest.asked = this.now(); this.probes.add(call); return }
    throw new ModelError(rest.limit ? 'limit' : 'failed', undefined, rest.known || !rest.limit ? rest.until : null)
  }
  private async once(slot: Slot, call: Call, rec: Rec | null): Promise<string> {
    const { role } = call
    const { size } = slot, most = this.time(role, size), had = this.fails.get(size) ?? 0
    const start = performance.now()
    let first: number | null = null
    let timer: NodeJS.Timeout | undefined
    const stop = new Promise<never>((_, no) => {
      timer = setTimeout(() => no(new ModelError('timeout')), call.ms ?? most)
      call.signal?.addEventListener('abort', () => no(new ModelError('cancelled')), { once: true })
    })
    stop.catch(() => {})
    try {
      if (slot.clearing) await Promise.race([slot.clearing, stop])
      if (slot.calls >= (call.fresh ? 1 : HISTORY)) { await Promise.race([slot.line.clear(), stop]); slot.calls = 0 }
      rec?.got(slot.calls)
      slot.calls++
      slot.on = call.on
      let text = ''
      const whole = await Promise.race([slot.line.ask(spoken(call.text), (piece) => { first ??= performance.now() - start; text += piece; call.onText?.(text) }, call.image, call.onDid, rec ?? undefined), stop])
      slot.used = this.now()
      slot.tidy = setTimeout(() => this.forget(slot), IDLE_MS)
      this.failures.delete(size)
      this.unknownLimits.delete(size)
      // One that began before the limit was reached says nothing about it.
      if (this.probes.has(call) || !this.rests.get(size)?.limit) this.rests.delete(size)
      this.note(role, start, first, true)
      this.reached()
      if (!whole.trim() && !call.mayBeEmpty) throw new ModelError('failed', 'The reply was empty.')
      return whole
    } catch (e) {
      const err = e instanceof ModelError ? (e.why === 'timeout' && slot.line.lost?.() ? new ModelError('offline') : e) : new ModelError('failed', (e as Error).message)
      // Whatever it was still saying must not end up in the next answer.
      this.end(slot)
      if (err.why === 'login') this.signedOut()
      if (err.why === 'offline' && !(this.lost && this.lost.until > this.now())) { const n = this.lost?.n ?? 0; this.lost = { n: n + 1, until: this.now() + OFFLINE[Math.min(n, OFFLINE.length - 1)]! } }
      if (first === null || err.why !== 'failed') this.note(role, start, first, false, err.why)
      // Running out of a caller's own short time says nothing about the model.
      if (!(err.why === 'timeout' && call.ms !== undefined && call.ms < most) && !(BESIDE.has(role) && err.why !== 'limit')) this.failed(size, err, had)
      throw err
    } finally { clearTimeout(timer) }
  }
  /** While nothing is asked of it. A call that comes meanwhile waits until it is done, which is quicker than another process. */
  private forget(slot: Slot): void {
    slot.tidy = null
    if (!slot.calls) return
    slot.calls = 0
    let timer: NodeJS.Timeout | undefined
    slot.clearing = Promise.race([slot.line.clear(), new Promise<never>((_, no) => { timer = setTimeout(() => no(new ModelError('timeout')), 3000) })])
      // Whoever waits for it by then gets a new one.
      .catch(() => { if (slot.busy) { slot.line.close(); this.connect(slot) } else this.end(slot) }).finally(() => { clearTimeout(timer); slot.clearing = null })
  }
  private note(role: Role, start: number, first: number | null, ok: boolean, why?: string): void {
    this.log.push({ role, ms: Math.round(performance.now() - start), first: first === null ? null : Math.round(first), ok, ...(why && { why }) })
    if (this.log.length > 500) this.log.shift()
  }
  private failed(size: Size, e: ModelError, had: number): void {
    const now = this.now()
    // Offline is said as such each time, and does not count against the model.
    if (e.why === 'cancelled' || e.why === 'offline' || e.never) return
    if (e.why === 'limit') {
      // With no time given, the next question after 5, 15 and then 30 minutes finds out.
      const n = this.unknownLimits.get(size) ?? 0
      if (!e.until) this.unknownLimits.set(size, n + 1)
      this.rests.set(size, { until: e.until ?? now + [5, 15, 30][Math.min(n, 2)]! * 60_000, limit: true, known: !!e.until, asked: now })
      return
    }
    // Several that were under way together and broke off together are one failure: nothing was tried again in between.
    if ((this.fails.get(size) ?? 0) !== had) return
    this.fails.set(size, had + 1)
    const recent = [...(this.failures.get(size) ?? []).filter((t) => now - t < 60_000), now]
    this.failures.set(size, recent)
    if (recent.length >= 3) { this.rests.set(size, { until: now + 60_000, limit: false, known: false, asked: now }); this.failures.delete(size) }
  }
}

/** What both ways to call a model on the login run with. Claude keeps no memory of its own there, and reads none: what Meno knows is in the notebook. */
export const cleanEnv = (): Record<string, string> => ({ ...Object.fromEntries(['PATH', 'HOME', 'TMPDIR', 'LANG', 'USER', 'LOGNAME'].flatMap((k) => (process.env[k] ? [[k, process.env[k]!]] : []))), CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' })
/** The program that runs a model puts things of its own before the first message, such as the email address of the login. There is no way to turn that off, so every model is told that it is not from the notebook. */
export const withRule = (system: string): string => `${system}\n\n${Every('rule')}`
/** Whether somebody is signed in, as Claude Code on this Mac sees it. It says so without asking anybody. */
const loginState = (): Promise<boolean | null> => new Promise((ok) => {
  try {
    const at = path.join(path.dirname(createRequire(import.meta.url).resolve(`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/package.json`)), 'claude')
    execFile(at, ['auth', 'status', '--json'], { env: cleanEnv(), timeout: 20_000 }, (_, out) => { try { const { loggedIn } = JSON.parse(out) as { loggedIn?: unknown }; ok(typeof loggedIn === 'boolean' ? loggedIn : null) } catch { ok(null) } })
  } catch { ok(null) }
})
/** Only Chat can search the web, and who writes questions on something recent. */
const webOf = (role: Role): string[] => (role === 'talk' || role === 'maker' ? ['WebSearch'] : [])
const bare = (name: string) => name.replace(/^mcp__meno__/, '')
let empty: string | null = null
/** A Claude session on the login of this Mac, with no settings, an empty folder to stand in, and no tools but the ones it is given. */
export function loginLine(model: string, system: string, role: Role, tools?: Tool[], effort?: Effort, env: Record<string, string> = cleanEnv()): Line {
  const web = webOf(role), uses = !!tools || role === 'maker'
  empty ??= fs.mkdtempSync(path.join(os.tmpdir(), 'meno-model-'))
  const waiting: SDKUserMessage[] = []
  let wake: (() => void) | null = null
  let closed = false
  let now: { ok: (t: string) => void; no: (e: Error) => void; onText: (t: string) => void; onDid?: (d: Did) => void; text: string; rec?: Rec | undefined } | null = null
  let limit: number | null = null
  let lost = false
  let ended: Error | null = null
  async function* input(): AsyncGenerator<SDKUserMessage> {
    while (!closed) {
      while (waiting.length) yield waiting.shift()!
      await new Promise<void>((r) => { wake = r })
    }
  }
  const fail = (e: Error) => { const n = now; now = null; n?.no(e) }
  const seen = (m: SDKMessage) => {
    now?.rec?.sdk(m)
    if (m.type === 'rate_limit_event') { limit = m.rate_limit_info.status === 'rejected' ? (m.rate_limit_info.resetsAt ?? 0) * 1000 : null; return }
    if (m.type === 'system' && m.subtype === 'api_retry') {
      lost = m.error_status === null
      if (m.usage_limit) fail(new ModelError('limit', undefined, m.usage_limit.resets_at * 1000))
      else if (lost && m.attempt >= LOST) fail(new ModelError('offline'))
      return
    }
    if (!now) return
    if (m.type === 'stream_event' && m.event.type === 'content_block_delta' && m.event.delta.type === 'text_delta') { now.text += m.event.delta.text; now.onText(m.event.delta.text) }
    if (uses) {
      if (m.type === 'stream_event' && m.event.type === 'content_block_start') {
        const b = m.event.content_block
        if (b.type === 'tool_use') now.onDid?.({ id: b.id, name: bare(b.name), state: 'on' })
        // What it says after a tool does not run on from what it said before.
        else if (b.type === 'text' && now.text.trim() && !now.text.endsWith('\n\n')) { now.text += '\n\n'; now.onText('\n\n') }
      }
      if (m.type === 'assistant') for (const b of m.message.content) if (b.type === 'tool_use') now.onDid?.({ id: b.id, name: bare(b.name), given: b.input as Record<string, unknown>, state: 'on' })
      if (m.type === 'user' && Array.isArray(m.message.content)) for (const b of m.message.content) if (b.type === 'tool_result') now.onDid?.({ id: b.tool_use_id, state: b.is_error ? 'failed' : 'done' })
    }
    if (m.type === 'assistant' && m.error) fail(errorOf(m.error, limit, lost))
    if (m.type === 'result' && now) {
      const n = now
      if (m.subtype !== 'success' || m.is_error) fail(limit !== null ? new ModelError('limit', undefined, limit || null) : new ModelError(lost ? 'offline' : 'failed', m.subtype))
      else if (m.stop_reason && m.stop_reason !== 'end_turn' && m.stop_reason !== 'stop_sequence') fail(new ModelError('failed', m.stop_reason))
      else { now = null; lost = false; limit = null; n.ok((uses ? n.text : '') || m.result || n.text) }
    }
  }
  let q: Query | null = null
  try {
    q = query({ prompt: input(), options: { model, title: 'Meno', systemPrompt: withRule(system), effort: effort ?? ROLES[role].effort ?? 'low', ...(!effort && !THINKS.has(role) && { thinking: { type: 'disabled' as const } }), tools: web, allowedTools: [...web, ...(tools ?? []).map((t) => `mcp__meno__${t.name}`)], permissionMode: 'dontAsk', settingSources: [],
      mcpServers: tools ? { meno: createSdkMcpServer({ name: 'meno', alwaysLoad: true, tools: tools.map((t) => tool(t.name, t.says, t.shape, async (args) => { let isError = false; const text = await t.run(args as Record<string, unknown>, () => { isError = true }); return { content: [{ type: 'text' as const, text }], isError } })) }) } : {},
      strictMcpConfig: true, plugins: [], agents: {}, hooks: {}, includePartialMessages: true, persistSession: false, cwd: empty, env } })
    const from = q
    void (async () => { try { for await (const m of from) seen(m); ended = new ModelError('failed', 'The session ended.') } catch (e) { ended = new ModelError('failed', (e as Error).message) } fail(ended) })()
  } catch (e) { ended = e as Error }
  const send = (text: string, onText: (t: string) => void, image?: string, onDid?: (d: Did) => void, rec?: Rec) => new Promise<string>((ok, no) => {
    if (ended) { no(ended); return }
    now = { ok, no, onText, onDid, text: '', rec }
    limit = null
    waiting.push({ type: 'user', message: { role: 'user', content: image ? [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: image } }, { type: 'text', text }] : text }, parent_tool_use_id: null })
    wake?.()
  })
  return { ask: send, clear: async () => { await send('/clear', () => {}) }, lost: () => lost, close: () => { closed = true; wake?.(); q?.close() } }
}
