/** What is written down of one call to a model while it runs. It only listens: nothing here can stop, slow or change the call. */
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import type Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import type { Part, Span, Status, Tokens, TraceCall } from '../../shared/traces.ts'
import type { Tool } from '../learn/gateway.ts'

/** Pieces of a prompt with their names. Joined with `by` they are the prompt, to the letter. */
export type Named = { by: string; list: [name: string, text: string][] }
export const joined = (p: Named): string => p.list.map(([, t]) => t).join(p.by)
/** Without what is empty, as every prompt here is put together. */
export const named = (list: [string, string | false | null | undefined][], by = '\n\n'): Named => ({ by, list: list.filter((x): x is [string, string] => !!x[1]) })

export type Begun = {
  role: string; model: string; behind: boolean; via: 'sdk' | 'api'; effort: string; thinking: boolean
  system: string; text: string; parts?: Named | undefined
  /** What may still be done to the text on its way, such as a drawing put in words. */
  as?: (t: string) => string
  tools?: Tool[] | undefined; more?: unknown[]; image?: string | undefined
  /** When whoever asks began to put the prompt together, as performance.now(). */
  from?: number | undefined
}
type Block = { type: 'text'; text: string } | { type: 'tool_use'; id: string; name: string; input: unknown; json?: string } | { type: 'thinking' } | { type: string; [k: string]: unknown }
export type Where = { entry: string | null; page: string | null; job: string | null }

const bare = (name: string) => name.replace(/^mcp__meno__/, '')
/** A key never gets this far, and if a message ever held one it would not be written down. */
const clean = (t: string) => t.replace(/sk-ant-[\w-]+/g, 'sk-ant-…').slice(0, 400)
const usage = (u: { input_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null; output_tokens?: number | null }, was?: Tokens): Tokens => {
  const read = u.cache_read_input_tokens ?? was?.read ?? 0, write = u.cache_creation_input_tokens ?? was?.write ?? 0
  return { in: u.input_tokens != null ? u.input_tokens + read + write : was?.in ?? 0, read, write, out: u.output_tokens ?? was?.out ?? 0 }
}
/** The tools as they are told to the model. The same list is asked for with every call. */
const lists = new WeakMap<Tool[], string>()
const listed = (tools: Tool[]): string => { let t = lists.get(tools); if (t === undefined) lists.set(tools, t = tools.map((x) => `${x.name}\n${x.says}\n${JSON.stringify((({ $schema: _, ...rest }) => rest)(z.toJSONSchema(z.object(x.shape), { io: 'input' }) as Record<string, unknown>))}`).join('\n\n')); return t }

export class Rec {
  readonly call: TraceCall
  /** The texts, by key. What came from a tool is with the name of that tool. */
  readonly texts = new Map<string, { text: string; name?: string }>()
  readonly tools: Tool[]
  /** Whether what they are told was in pieces. Then each is judged by itself. */
  readonly split: boolean
  /** It was deleted before it was written. */
  gone = false
  /** The steps that the screen has not heard of yet. */
  readonly news = new Set<number>()
  private readonly t0: number
  /** Where the next step begins. */
  private mark: number
  private readonly blocks = new Map<number, Block[]>()
  private readonly open = new Map<string, Span>()
  private readonly at = new Map<number, Block>()
  private fails = 0

  constructor(id: string, b: Begun, w: Where, private readonly heard: (r: Rec) => void, private readonly over: (r: Rec) => void, private readonly oops: () => void) {
    const now = performance.now(), as = b.as ?? ((t: string) => t)
    this.t0 = Math.min(b.from ?? now, now)
    this.tools = b.tools ?? []
    const keep = (key: string, name: string, text: string, fixed = false): Part => { this.texts.set(key, { text, name }); return { key, name, chars: text.length, ...(fixed && { fixed: true as const }) } }
    const whole = as(b.text), pieces = b.parts?.list.map(([n, t]): [string, string] => [n, as(t)])
    this.split = !!pieces && !!b.parts && pieces.map(([, t]) => t).join(b.parts.by) === whole
    const tools = [this.tools.length ? listed(this.tools) : '', b.more?.length ? JSON.stringify(b.more, null, 1) : ''].filter(Boolean).join('\n\n')
    this.call = { id, ...w, role: b.role, model: b.model, behind: b.behind, at: Date.now() - Math.round(now - this.t0), ms: null, via: b.via, effort: b.effort, thinking: b.thinking, kept: 0, status: null, why: null,
      parts: [keep('system', 'system', b.system, true), ...(tools ? [keep('tools', 'tools', tools, true)] : []), ...(this.split ? pieces!.map(([n, t], i) => keep(`p${i}`, n, t)) : [keep('p0', 'message', whole)]), ...(b.image ? [{ key: 'image', name: 'image (png, base64)', chars: b.image.length }] : [])], spans: [] }
    this.mark = this.now()
    if (b.from !== undefined) this.push({ kind: 'build', name: 'build_context', from: 0, to: this.mark })
  }
  private now(): number { return Math.round((performance.now() - this.t0) * 10) / 10 }
  private push(s: Omit<Span, 'n'>): Span { const x: Span = { n: this.call.spans.length + 1, ...s }; this.call.spans.push(x); this.news.add(x.n); return x }
  private last(kind: Span['kind']): Span | undefined { const s = this.call.spans.findLast((x) => x.kind === kind); return s?.to === null ? s : undefined }
  private safe(fn: () => void): void { if (this.call.ms !== null || this.lost) return; try { fn(); this.heard(this) } catch { this.lost = true; this.oops() } }
  /** Something went wrong in here. What there is is kept, and no more is taken in. */
  private lost = false

  /** There is a process for it. `kept`: how many calls before this one it remembers. */
  got(kept: number): void {
    this.safe(() => { const now = this.now(); if (now - this.mark >= 5) this.push({ kind: 'wait', name: 'queue', from: this.mark, to: now }); this.call.kept = kept; this.mark = now })
  }
  /** Where the first generation or attempt begins, or the next one after a wait. */
  private from(): number { const w = this.last('backoff'); if (w) { w.to = Math.max(w.from, Math.min(this.now(), w.from + ((w.raw as { retry_delay_ms?: number }).retry_delay_ms ?? 0))); this.mark = w.to; this.news.add(w.n) } return this.mark }
  private failed(note: string, raw: unknown): void {
    const from = this.from(), now = this.now(), g = this.last('gen')
    if (g) { g.to = now; g.bad = true; this.news.add(g.n) }
    this.push({ kind: 'error', name: `attempt ${++this.fails}`, from: g ? now : from, to: now, bad: true, note, raw })
    this.mark = now
  }
  /** It is tried again after so long. */
  retry(note: string, raw: { retry_delay_ms: number; [k: string]: unknown }): void {
    this.safe(() => { this.failed(note, raw); this.push({ kind: 'backoff', name: 'backoff', from: this.mark, to: null, raw: { retry_delay_ms: raw.retry_delay_ms } }) })
  }
  /** Everything the Agent SDK says while this is asked. */
  sdk(m: SDKMessage): void { try { this.heed(m) } catch { this.oops() } }
  private heed(m: SDKMessage): void {
    if (m.type === 'stream_event') { if (!m.parent_tool_use_id) this.event(m.event as Anthropic.RawMessageStreamEvent); return }
    if (m.type === 'system' && m.subtype === 'api_retry') {
      this.retry(m.usage_limit ? 'limit' : String(m.error_status ?? 'offline'), { type: m.type, subtype: m.subtype, attempt: m.attempt, max_retries: m.max_retries, error_status: m.error_status, error: m.error, retry_delay_ms: m.retry_delay_ms, ...(m.no_response && { no_response: m.no_response }), ...(m.usage_limit && { usage_limit: m.usage_limit }) })
      return
    }
    if (m.type === 'rate_limit_event' && m.rate_limit_info.status === 'rejected') { const { status, resetsAt, rateLimitType } = m.rate_limit_info; this.safe(() => this.failed('limit', { type: m.type, rate_limit_info: { status, resetsAt, rateLimitType } })) }
    if (m.type === 'user' && Array.isArray(m.message.content)) for (const b of m.message.content) if (b.type === 'tool_result') this.result(b.tool_use_id, typeof b.content === 'string' ? b.content : (b.content ?? []).map((c) => (c.type === 'text' ? c.text : `[${c.type}]`)).join('\n'), !!b.is_error)
  }
  private result(id: string, text: string, bad: boolean): void {
    this.safe(() => {
      const now = this.now(), s = this.open.get(id)
      if (!s) return
      this.open.delete(id)
      s.to = now
      s.chars = text.length
      if (bad) { s.bad = true; s.note = 'failed' }
      this.texts.set(`o${s.n}`, { text, name: s.name })
      this.news.add(s.n)
      this.mark = now
    })
  }
  /** One event of a message as it comes from the API, on either way there. */
  event(e: Anthropic.RawMessageStreamEvent): void {
    this.safe(() => {
      if (e.type === 'message_start') {
        const s = this.push({ kind: 'gen', name: `generation ${this.call.spans.filter((x) => x.kind === 'gen').length + 1}`, from: this.from(), to: null, use: usage(e.message.usage), chars: 0 })
        this.blocks.set(s.n, [])
        this.at.clear()
        return
      }
      const g = this.last('gen')
      if (!g) return
      const mine = this.blocks.get(g.n)!
      if (e.type === 'content_block_start') {
        const c = e.content_block
        const b: Block = c.type === 'text' ? { type: 'text', text: c.text } : c.type === 'tool_use' ? { type: 'tool_use', id: c.id, name: bare(c.name), input: c.input, json: '' } : c.type === 'thinking' || c.type === 'redacted_thinking' ? { type: 'thinking' } : c.type === 'server_tool_use' ? { type: c.type, name: c.name, input: c.input, json: '' } : { ...(c as unknown as { type: string }) }
        if (b.type === 'thinking') g.thought = true
        mine.push(b)
        this.at.set(e.index, b)
      } else if (e.type === 'content_block_delta') {
        g.first ??= this.now()
        const b = this.at.get(e.index) as { type: string; text?: string; json?: string } | undefined
        if (e.delta.type === 'text_delta' && b) { b.text = (b.text ?? '') + e.delta.text; g.chars = (g.chars ?? 0) + e.delta.text.length }
        if (e.delta.type === 'input_json_delta' && b) b.json = (b.json ?? '') + e.delta.partial_json
      } else if (e.type === 'content_block_stop') {
        const b = this.at.get(e.index) as { type: string; id?: string; name?: string; input?: unknown; json?: string } | undefined
        if (b?.json !== undefined) { if (b.json) try { b.input = JSON.parse(b.json) } catch { b.input = b.json } delete b.json }
        if (b?.type === 'tool_use') {
          const s = this.push({ kind: 'tool', name: b.name!, from: this.now(), to: null })
          this.open.set(b.id!, s)
          this.texts.set(`i${s.n}`, { text: JSON.stringify(b.input ?? {}, null, 2) })
        }
      } else if (e.type === 'message_delta') { g.stop = e.delta.stop_reason; g.use = usage(e.usage, g.use) }
      else if (e.type === 'message_stop') { g.to = this.now(); this.mark = g.to; this.said(g) }
      this.news.add(g.n)
    })
  }
  private said(g: Span): void { const text = JSON.stringify(this.blocks.get(g.n) ?? [], (k, v: unknown) => (k === 'json' ? undefined : v)); this.texts.set(`g${g.n}`, { text }); g.chars = wordsOf(text).length }
  /** A text as it is by now, also of what is still being written. */
  textNow(key: string): string | undefined { const g = this.call.spans.find((s) => `g${s.n}` === key); if (g && g.to === null) this.said(g); return this.texts.get(key)?.text }
  /** However it ended. Nothing is taken in after this. */
  end(status: Status, why: string | null = null, message = ''): void {
    if (this.call.ms !== null) return
    this.safe(() => {
      const now = this.now(), lost = status !== 'ok' && status !== 'stopped'
      const g = this.last('gen'), last = this.call.spans.at(-1)
      if (lost && !(last?.kind === 'error' && last.note === 'limit' && status === 'limit')) {
        if (g) { g.bad = true; g.note = status; g.raw = { why, message: clean(message) } }
        else if (last?.kind !== 'tool' || last.to !== null) this.failed(status, { why, message: clean(message) })
      }
      for (const s of this.call.spans) if (s.to === null) { s.to = now; if (s.kind === 'gen') this.said(s); if (s.kind !== 'backoff') s.bad = true; this.news.add(s.n) }
      this.call.status = status
      this.call.why = why
    })
    this.call.status ??= status
    try { this.call.ms = this.now(); this.over(this) } catch { this.oops() }
  }
}
/** What a generation gave, to read: its words, and the tools it asked for. */
export function wordsOf(blocks: string): string {
  try { return (JSON.parse(blocks) as { type: string; text?: string; name?: string; input?: unknown }[]).flatMap((b) => (b.type === 'text' ? [b.text ?? ''] : b.type === 'tool_use' || b.type === 'server_tool_use' ? [`${b.type}  ${b.name}\n${JSON.stringify(b.input ?? {}, null, 2)}`] : b.type === 'thinking' ? [] : [`${b.type}\n${JSON.stringify(b, null, 2)}`])).join('\n\n') } catch { return blocks }
}
