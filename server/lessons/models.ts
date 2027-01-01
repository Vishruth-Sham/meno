/**
 * How a lesson is made on a model. Here on the Claude API, which only the credits of the month pay for (credits.ts): the key is read from
 * its own file at the moment of a call, is given only to the client made for that call, and every call is held to the ledger.
 */
import Anthropic, { APIConnectionError, APIConnectionTimeoutError, APIError, APIUserAbortError } from '@anthropic-ai/sdk'
import { setTimeout as sleep } from 'node:timers/promises'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Agent, fetch as fetchApart } from 'undici'
import { z } from 'zod'
import { ModelError } from '../learn/gateway.ts'
import { joined, named, type Rec } from '../traces/record.ts'
import { recording } from '../traces/traces.ts'
import { CapError, type Spend, type Used } from './spend.ts'
import { prompt } from '../prompts.ts'
import { SIZES } from '../../shared/api.ts'
import { CALLS, LESSONS, LESSON_CALLS, MODELS as ALL, PATIENCE, SEARCHER as FINDS, WRITER, WRITERS } from '../settings.ts'

/** The API has no credit left for this key, or a limit that was set in the Console is reached. */
export class NoCredit extends ModelError { constructor() { super('limit', 'The API has no credit left.') } }
/** What a 402, or one of these, means is said nowhere but in its words. */
const noCredit = (e: APIError): boolean => e.status === 402 || e.errorCode === 'enforced_spend_limit_reached' || (e.status === 400 && /credit balance|usage limits/i.test(e.message))

export type LessonRole = 'write' | 'review' | 'final' | 'search'
/** Each step can also be set by itself. */
export type Cast = Record<'write' | 'review' | 'final', { model: string; effort: 'low' | 'medium' | 'high' }>
export type Writer = keyof typeof WRITERS | Cast
export const MODELS = { opus: ALL.big, sonnet: ALL.mid }
export const castOf = (writer: Writer): Cast => (typeof writer === 'string' ? WRITERS[writer] : writer)
export const LESSON_ROLES: Record<LessonRole, { out: number; ms: number }> = LESSON_CALLS
export { WRITERS }
export const byFor = (role: LessonRole, writer: Writer): Cast['write'] => (role === 'search' ? FINDS : castOf(writer)[role])
const slow = (model: string): number => PATIENCE[SIZES.find((s) => ALL[s] === model) ?? 'mid']
/** How long a step may take. The times are for who does it when nothing is picked, and a slower one has longer. */
export const msFor = (role: LessonRole, model: string): number => LESSON_ROLES[role].ms * Math.max(1, slow(model) / slow(modelFor(role, WRITER)))
export const modelFor = (role: LessonRole, writer: Writer): string => byFor(role, writer).model

export type Said = { by: 'us' | 'model'; text: string }
export type Ask<T extends z.ZodType> = { role: LessonRole; writer: Writer; system: string; turns: Said[]; shape: T }
export type Hit = { url: string; title: string }
export type Page = { url: string; title: string; text: string }
/** What whoever writes may look up. Both are answered here, by code, so that nothing about a person leaves and no address is made up. */
export type Look = { /** Why this is not to be searched for, or null. */ refuse: (query: string) => string | null; found: (hits: Hit[]) => void; read: (url: string) => Promise<string> }
/** One long answer that is read while it comes. `text` is asked for at every try, because by then some of it may be written. `turn`: a message begins, `hear`: more of it. */
export type Long = { role: 'write' | 'final'; writer: Writer; system: string; text: () => string; turn: () => void; hear: (text: string) => void; look?: Look }
export interface LessonModels {
  ask<T extends z.ZodType>(a: Ask<T>): Promise<z.infer<T>>
  long(a: Long): Promise<void>
  /** The words of a page, or null when it cannot be read. */
  page(url: string): Promise<Page | null>
}
/** The most times one call may look something up before it has to write. */
export const TURNS = LESSONS.turns

export const readJson = <T extends z.ZodType>(text: string, shape: T): z.infer<T> | undefined => { try { return shape.safeParse(JSON.parse(/\{[\s\S]*\}/.exec(text)?.[0] ?? '')).data } catch { return undefined } }
/** The shape as the API takes it: every field named, nothing more allowed, and none of the limits it does not know. */
export function schemaOf(shape: z.ZodType): Record<string, unknown> {
  const strip = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(strip)
    if (!v || typeof v !== 'object') return v
    const o = Object.fromEntries(Object.entries(v).filter(([k]) => !['$schema', 'default', 'minimum', 'maximum', 'minItems', 'maxItems', 'minLength', 'maxLength'].includes(k)).map(([k, x]) => [k, strip(x)]))
    return o.type === 'object' && o.properties ? { ...o, required: Object.keys(o.properties), additionalProperties: false } : o
  }
  return strip(z.toJSONSchema(shape, { io: 'input' })) as Record<string, unknown>
}

export const KEY_FILE = path.join(os.homedir(), '.meno.env')
export function readKey(file = KEY_FILE): string | null {
  let raw: string
  try { raw = fs.readFileSync(file, 'utf8') } catch { return null }
  return /^\s*(?:export\s+)?MENO_ANTHROPIC_API_KEY\s*=\s*["']?([^\s"'#]+)/m.exec(raw)?.[1] ?? null
}
/**
 * Each question gets a connection of its own. Node's own fetch puts questions to a server that speaks HTTP/2 on one
 * connection and sends the next only when the one before it is answered in full, so pages that are written at one time
 * waited for each other here, and were given up as silent before they had been sent. `ca`: for a server in a test.
 */
const lines = new Map<string, Agent>()
const apart = (ca = ''): typeof fetch => {
  const dispatcher = lines.get(ca) ?? new Agent({ allowH2: false, ...(ca && { connect: { ca } }) })
  lines.set(ca, dispatcher)
  return ((url: string, init: object) => fetchApart(url, { ...init, dispatcher })) as unknown as typeof fetch
}
/** Everything a client could pick up by itself is named here, so nothing in the environment can change who pays or where it goes. */
export const client = (key: string, baseURL = 'https://api.anthropic.com', ca?: string) => new Anthropic({ apiKey: key, authToken: null, baseURL, maxRetries: 0, logLevel: 'off', fetch: apart(ca) })

type Body = Anthropic.MessageCreateParamsNonStreaming
/** Work kept inside one country costs a tenth more. The reply says whether it was. */
const GEO = 1.1
const usedOf = (u: Pick<Anthropic.Usage, 'input_tokens' | 'output_tokens'> & Partial<Anthropic.Usage>): Used => { const x = u.inference_geo === 'us' ? GEO : 1; return { in: u.input_tokens * x, write: (u.cache_creation_input_tokens ?? 0) * x, ...(u.cache_creation?.ephemeral_1h_input_tokens && { hour: u.cache_creation.ephemeral_1h_input_tokens * x }), read: (u.cache_read_input_tokens ?? 0) * x, out: u.output_tokens * x, searches: u.server_tool_use?.web_search_requests ?? 0 } }
/** Calls at one time. */
const AT_ONCE = CALLS.api

/** How long the API may take before it says anything at all. Without this a server that hangs holds a lesson for many minutes. */
export const SILENT = { first: 90_000 }
/** How long the first wait is before something is asked again. Each one after it is twice as long. Told to wait longer than `most`, it is not asked again here. */
export const AGAIN = { first: 2000, most: 60_000 }

export class ApiModels implements Omit<LessonModels, 'page'> {
  private running = 0
  private readonly waiting: (() => void)[] = []
  private async turn(): Promise<void> { if (this.running >= AT_ONCE) await new Promise<void>((r) => this.waiting.push(r)); else this.running++ }
  /** The place goes to the next in line, if there is one. */
  private pass(): void { const next = this.waiting.shift(); if (next) next(); else this.running-- }
  constructor(private readonly spend: Spend, private readonly job: string, private readonly signal?: AbortSignal, private readonly make: () => Anthropic = () => { const k = readKey(); if (!k) throw new ModelError('login', 'There is no API key.'); return client(k) },
    /** Throws when nothing more is to be asked here, also by those that were already waiting. `tries`: how often one that was turned away is asked again. */
    private readonly may: () => void = () => {}, private readonly tries = 4,
    /** How often it is asked for an answer that can be read. */ private readonly asks = 2) {}

  /** The only place an API call is made: written down, made, and settled at what the API says it used. */
  private async call(role: LessonRole, by: Cast['write'], body: Omit<Body, 'model' | 'max_tokens'>, on?: (e: Anthropic.RawMessageStreamEvent) => void): Promise<Anthropic.Message> {
    await this.turn()
    try { return await this.paid(role, by, body, on) } finally { this.pass() }
  }
  private async paid(role: LessonRole, { model, effort }: Cast['write'], body: Omit<Body, 'model' | 'max_tokens'>, on?: (e: Anthropic.RawMessageStreamEvent) => void): Promise<Anthropic.Message> {
    const { out } = LESSON_ROLES[role]
    const full: Body = { ...body, model, max_tokens: out, output_config: { ...body.output_config, effort } }
    const api = this.make()
    // Only what is asked. The key and the client never come near it.
    const rec = recording(() => {
      const words = (c: Anthropic.MessageParam['content']) => (typeof c === 'string' ? c : c.flatMap((b) => (b.type === 'text' ? [b.text] : b.type === 'tool_result' && typeof b.content === 'string' ? [b.content] : [])).join('\n\n'))
      const parts = named(full.messages.map((m): [string, string] => [m.role, words(m.content)]))
      return { role, model, behind: true, via: 'api', effort, thinking: true, system: typeof full.system === 'string' ? full.system : '', text: joined(parts), parts, more: [...(full.tools ?? []), ...(full.output_config?.format ? [{ output_format: full.output_config.format }] : [])] }
    })
    try {
      const m = await this.tried(role, full, api, rec, on)
      rec?.end('ok')
      return m
    } catch (e) { const why = e instanceof ModelError ? e.why : e instanceof CapError ? 'limit' : 'failed'; rec?.end(why === 'cancelled' ? 'stopped' : why, why, (e as Error).message); throw e }
  }
  private async tried(role: LessonRole, full: Body, api: Anthropic, rec: Rec | null, on?: (e: Anthropic.RawMessageStreamEvent) => void): Promise<Anthropic.Message> {
    const { model } = full, ms = msFor(role, model)
    for (let n = 0; ; n++) {
      if (this.signal?.aborted) throw new ModelError('cancelled')
      this.may()
      let id: string | null = null, seen: Parameters<typeof usedOf>[0] | null = null
      try {
        id = await this.spend.begin(this.job, role, model)
        if (!n) rec?.got(0)
        const s = api.messages.stream(full, { signal: this.signal ? AbortSignal.any([this.signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms), timeout: SILENT.first })
        s.on('streamEvent', (e) => { rec?.event(e); on?.(e); if (e.type === 'message_start') seen = e.message.usage
          else if (e.type === 'message_delta' && seen) seen = { ...seen, ...Object.fromEntries(Object.entries(e.usage).filter(([, v]) => v !== null)) } })
        const m = await s.finalMessage()
        seen = m.usage
        await this.spend.settle(id, model, usedOf(m.usage))
        id = null
        return m
      } catch (e) {
        const status = e instanceof APIError ? e.status : undefined
        // Refused before any work was done, so it cost nothing.
        const free = typeof status === 'number' && status >= 400
        // Broken off: only what the API had reported until then is counted, and when that is nothing, nothing is.
        if (id) await this.spend.settle(id, model, free ? { in: 0, write: 0, read: 0, out: 0, searches: 0 } : seen && usedOf(seen))
        if (!(e instanceof APIError)) throw this.signal?.aborted ? new ModelError('cancelled') : id && !(e instanceof CapError) ? new ModelError('offline') : e
        if (!this.signal?.aborted && noCredit(e)) throw new NoCredit()
        // A connection that could not be made, or broke before anything came back, is as good as never asked.
        const dropped = e instanceof APIConnectionError && !(e instanceof APIConnectionTimeoutError) && !seen
        // Those that were turned away together do not come back together.
        const told = Number(e.headers?.get('retry-after')) * 1000, wait = told || AGAIN.first * 2 ** n * (0.75 + Math.random() / 2)
        const again = (e.status === 429 || (free && e.status >= 500) || dropped) && wait <= AGAIN.most
        if (again && n < this.tries && !this.signal?.aborted) { rec?.retry(String(e.status ?? 'offline'), { type: 'api_error', attempt: n + 1, max_retries: this.tries, error_status: e.status ?? null, retry_delay_ms: wait }); await sleep(wait, undefined, this.signal && { signal: this.signal }).catch(() => {}); continue }
        // The message of an API error never holds the key, but only its number goes any further.
        throw this.signal?.aborted ? new ModelError('cancelled') : e.status === 401 || e.status === 403 ? new ModelError('login', 'The API key was not accepted.') : e instanceof APIUserAbortError ? new ModelError('timeout') : e instanceof APIConnectionError ? new ModelError('offline') : e.status === 429 ? new ModelError('limit') : new ModelError('failed', `The API answered ${e.status ?? 'nothing'}.`, null, [400, 404, 413, 422].includes(e.status ?? 0))
      }
    }
  }

  async ask<T extends z.ZodType>(a: Ask<T>): Promise<z.infer<T>> {
    const messages: Anthropic.MessageParam[] = a.turns.map((t) => ({ role: t.by === 'us' ? 'user' : 'assistant', content: t.text }))
    let why = ''
    for (let n = 0; n < this.asks; n++) {
      const m = await this.call(a.role, byFor(a.role, a.writer), { system: a.system, messages, output_config: { format: { type: 'json_schema', schema: schemaOf(a.shape) } } })
      const got = m.stop_reason === 'end_turn' ? readJson(m.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join(''), a.shape) : undefined
      if (got !== undefined) return got
      why = m.stop_reason ?? 'no reason'
    }
    throw new ModelError('failed', `${a.role}: ${why}`, null, true)
  }

  async long(a: Long): Promise<void> {
    const { look } = a, messages: Anthropic.MessageParam[] = [{ role: 'user', content: [{ type: 'text', text: a.text() }] }]
    for (let n = 1; ; n++) {
      // Each turn reads again what came before it, so all of that is kept from one to the next. After the last one nothing more is looked up, and what was kept would not be used.
      const last = messages.at(-1)!.content as Anthropic.ContentBlockParam[], end = last.at(-1) as Anthropic.TextBlockParam | Anthropic.ToolResultBlockParam
      if (look) end.cache_control = { type: 'ephemeral' }
      const m = await this.call(a.role, byFor(a.role, a.writer), { system: a.system, messages, ...(look && { tools: TOOLS, ...(n >= TURNS && { tool_choice: { type: 'none' as const } }) }) }, (e) => {
        if (e.type === 'message_start') a.turn()
        if (e.type === 'content_block_delta' && e.delta.type === 'text_delta') a.hear(e.delta.text)
      })
      if (look) delete end.cache_control
      const uses = m.content.flatMap((b) => (b.type === 'tool_use' ? [b] : []))
      if (m.stop_reason !== 'tool_use' || !look || !uses.length) {
        // Cut off in the middle, so the piece it was at is not whole.
        if (m.stop_reason !== 'end_turn') a.turn()
        return
      }
      messages.push({ role: 'assistant', content: m.content }, { role: 'user', content: await Promise.all(uses.map(async (u) => ({ type: 'tool_result' as const, tool_use_id: u.id, content: await this.used(u, look) }))) })
    }
  }
  private async used(u: Anthropic.ToolUseBlock, look: Look): Promise<string> {
    const { query, url } = u.input as { query?: unknown; url?: unknown }
    if (u.name === 'read_page') return look.read(String(url))
    const no = look.refuse(String(query))
    if (no) return no
    const hits = await this.search(String(query))
    look.found(hits)
    return hits.length ? hits.map((h) => `${h.title}\n${h.url}`).join('\n\n') : 'Nothing was found.'
  }
  /** A small call of its own, which does nothing but use the search of the API, so that code sees the words before they leave. */
  private async search(looking: string): Promise<Hit[]> {
    const m = await this.call('search', FINDS, { system: SEARCHER, messages: [{ role: 'user', content: looking }], tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 1 }] })
    const hits = m.content.flatMap((b) => (b.type === 'web_search_tool_result' && Array.isArray(b.content) ? b.content.map((r) => ({ url: r.url, title: r.title })) : []))
    return hits.filter((h, i) => hits.findIndex((x) => x.url === h.url) === i).slice(0, 10)
  }
}
const LookUp = prompt('lessons/look-up')
export const READ_PAGE = LookUp('tool: read_page')
const text = (description: string) => ({ type: 'string' as const, description })
const TOOLS: Anthropic.Tool[] = [
  { name: 'search', description: LookUp('tool: search'), input_schema: { type: 'object', properties: { query: text(LookUp('tool: search: query')) }, required: ['query'], additionalProperties: false } },
  { name: 'read_page', description: READ_PAGE, input_schema: { type: 'object', properties: { url: text(LookUp('tool: read_page: url')) }, required: ['url'], additionalProperties: false } },
]
const SEARCHER = LookUp('the small call that searches')
