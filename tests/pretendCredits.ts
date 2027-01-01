/** The Claude API as a server on this Mac, so that the real client meets real refusals, and nothing is paid for. */
import Anthropic from '@anthropic-ai/sdk'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { ModelError } from '../server/learn/gateway.ts'
import { maker, type Maker } from '../server/lessons/jobs.ts'
import type { LessonModels } from '../server/lessons/models.ts'
import { Spend } from '../server/lessons/spend.ts'
import { PRIMARY, answer, pretendLessons, pretendRun, review, settings, type Script, type Seen } from './pretendLessons.ts'

/** What the API does next. `cut`: it begins to answer and breaks off. `shut`: nobody is there. `hang`: it takes the question and says nothing. `long`: it begins at once and takes its time. */
export type Mood = 'fine' | 'empty' | 'unpaid' | 'capped' | 'key' | 'forbidden' | 'busy' | 'overloaded' | 'broken' | 'cut' | 'shut' | 'hang' | 'long' | 'bad' | 'odd'
const NO: Partial<Record<Mood, [number, string, string, object?]>> = {
  empty: [400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.'],
  unpaid: [402, 'billing_error', 'There is an issue with your billing.'], capped: [429, 'rate_limit_error', 'You have reached your API usage limits.', { error_code: 'enforced_spend_limit_reached' }],
  key: [401, 'authentication_error', 'invalid x-api-key'], forbidden: [403, 'permission_error', 'Not allowed.'], busy: [429, 'rate_limit_error', 'Slow down.'], overloaded: [529, 'overloaded_error', 'Overloaded'], broken: [500, 'api_error', 'Internal server error'], bad: [400, 'invalid_request_error', 'That was wrong.'],
}
type Block = { type: string; text?: string; content?: string; cache_control?: { ttl?: '5m' | '1h' } }
type Body = { model: string; max_tokens: number; system: string; tools?: { name: string }[]; messages: { role: string; content: string | Block[] }[]; output_config: { effort: string; format?: { schema: { required: string[] } } } }
/** What a question cost, in the words of the API, and what it was for. */
export type Bill = { model: string; task: string; in: number; read: number; five: number; hour: number }
/**
 * What the real one keeps of the beginning of a question, as its documentation has it: only up to a mark, only when everything
 * before that is the same, for as long as was asked for since it was last used, found up to twenty blocks before a mark, and
 * not before the first answer has begun. `now` is a clock of the test.
 */
export function keeping(now: () => number = Date.now) {
  const kept = new Map<string, { until: number; lasts: number }>()
  return (b: Body): { bill: Bill; begun: () => void } => {
    const blocks = b.messages.flatMap((m) => (typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content)) as Block[], tokens = (t: string) => Math.ceil(t.length / 2.67)
    const head = JSON.stringify([b.model, b.output_config, b.tools, b.system]), hash = createHash('sha256').update(head), ends: { key: string; at: number }[] = []
    let at = tokens(head)
    for (const x of blocks) { const { cache_control: _, ...own } = x, said = JSON.stringify(own); hash.update(said); at += tokens(said); ends.push({ key: hash.copy().digest('hex'), at }) }
    const marks = blocks.flatMap((x, i) => (x.cache_control ? [i] : [])), alive = (i: number) => (kept.get(ends[i]!.key)?.until ?? 0) > now()
    const had = marks.flatMap((m) => Array.from({ length: 20 }, (_, k) => m - k).filter((i) => i >= 0 && alive(i)).slice(0, 1)), best = Math.max(-1, ...had), read = best < 0 ? 0 : ends[best]!.at
    const bill: Bill = { model: b.model, task: words(blocks), in: 0, read, five: 0, hour: 0 }
    let done = read
    for (const m of marks) { const more = Math.max(0, ends[m]!.at - done); bill[blocks[m]!.cache_control!.ttl === '1h' ? 'hour' : 'five'] += more; done += more }
    bill.in = at - done
    return { bill, begun: () => { for (const i of new Set([...had, ...marks])) { const lasts = marks.includes(i) ? (blocks[i]!.cache_control!.ttl === '1h' ? 3_600_000 : 300_000) : kept.get(ends[i]!.key)!.lasts; kept.set(ends[i]!.key, { until: now() + lasts, lasts }) } } }
  }
}
const words = (c: string | Block[]) => (typeof c === 'string' ? c : c.map((x) => x.text ?? x.content ?? '').join('\n\n'))
export type Api = { url: string; /** Questions that were answered in full, with what they were for. */ answered: { text: string; role: string }[]; /** What each would have cost. */ bills: Bill[]; /** Questions that were asked at all. */ asked: () => number; close: () => Promise<void>; client: () => Anthropic }
/** `mood` is asked before every question, with how many came before it. */
export async function pretendApi(mood: (n: number) => Mood, script: Script = {}, cost: { in: number; out: number } | { real: () => number; out: number } = { in: 1000, out: 200 }, slow = 0): Promise<Api> {
  const answered: Api['answered'] = [], bills: Bill[] = [], keep = keeping('real' in cost ? cost.real : undefined)
  let n = 0
  const server = http.createServer((req, res) => {
    let raw = ''
    req.on('data', (d: Buffer) => { raw += d.toString() }).on('end', () => void (async () => {
      const b = JSON.parse(raw) as Body, json = (status: number, x: object) => { res.writeHead(status, { 'content-type': 'application/json', 'retry-after': '0.01' }).end(JSON.stringify(x)) }
      const m = mood(n++), no = NO[m]
      if (m === 'shut') { req.socket.destroy(); return }
      if (m === 'hang') return
      if (no) { json(no[0], { type: 'error', error: { type: no[1], message: no[2], ...(no[3] && { details: no[3] }) } }); return }
      // What is kept is looked up when the question comes in, and new when the answer begins.
      const { bill, begun } = keep(b)
      if (slow) await new Promise((r) => setTimeout(r, slow))
      const text = words(b.messages[0]!.content), send = (type: string, x: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...x })}\n\n`)
      const real = 'real' in cost
      const usage = { input_tokens: 'real' in cost ? bill.in : cost.in, output_tokens: 1, cache_creation_input_tokens: real ? bill.five + bill.hour : 0, cache_read_input_tokens: real ? bill.read : 0, ...(real && { cache_creation: { ephemeral_5m_input_tokens: bill.five, ephemeral_1h_input_tokens: bill.hour } }), server_tool_use: null, inference_geo: 'global' }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      bills.push(bill); begun()
      send('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: b.model, content: [], stop_reason: null, stop_sequence: null, usage } })
      if (m === 'cut') { setTimeout(() => res.destroy(), 20); return }
      if (m === 'long') await new Promise((r) => setTimeout(r, 1500))
      const role = roleOf(b), blocks = m === 'odd' ? [{ type: 'text', text: role === 'review' ? '{"no":1}' : 'No.' }] : say(b, role, text, script), turn = blocks.some((x) => x.type === 'tool_use')
      for (const [i, block] of blocks.entries()) {
        if (block.type === 'text') { send('content_block_start', { index: i, content_block: { type: 'text', text: '' } }); for (let k = 0; k < block.text!.length; k += 400) send('content_block_delta', { index: i, delta: { type: 'text_delta', text: block.text!.slice(k, k + 400) } }) }
        else if (block.type === 'tool_use') { send('content_block_start', { index: i, content_block: { ...block, input: {} } }); send('content_block_delta', { index: i, delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } }) }
        else send('content_block_start', { index: i, content_block: block })
        send('content_block_stop', { index: i })
      }
      send('message_delta', { delta: { stop_reason: turn ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { ...usage, output_tokens: cost.out } })
      send('message_stop', {})
      res.end()
      if (m !== 'odd') answered.push({ text, role })
    })().catch((e: unknown) => { console.error('pretend API:', e); res.destroy() }))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return { url, answered, bills, asked: () => n, close: () => new Promise((r) => { server.close(() => r()); server.closeAllConnections() }), client: () => new Anthropic({ apiKey: 'pretend', authToken: null, baseURL: url, maxRetries: 0, logLevel: 'off' }) }
}
const roleOf = (b: Body): string => (b.tools?.some((t) => t.name === 'web_search') ? 'search' : b.output_config.format ? 'review' : /This chapter has a draft/.test(b.system) ? 'final' : 'write')
/** Whoever writes looks something up first: it searches, reads what was found, and then writes. */
function say(b: Body, role: string, text: string, script: Script): { type: string; text?: string; input?: object; [k: string]: unknown }[] {
  if (role === 'search') return [{ type: 'web_search_tool_result', tool_use_id: 't', content: [{ type: 'web_search_result', url: PRIMARY, title: 'Trees', encrypted_content: '', page_age: null }] }, { type: 'text', text: 'done' }]
  if (role === 'review') return [{ type: 'text', text: JSON.stringify(review(script, text)) }]
  if (b.tools && b.messages.length === 1) return [{ type: 'tool_use', id: 't1', name: 'search', input: { query: 'how decision trees split' } }]
  if (b.tools && b.messages.length === 3) return [{ type: 'tool_use', id: 't2', name: 'read_page', input: { url: PRIMARY } }]
  return [{ type: 'text', text: answer(script, role as 'write', b.system, text).map((x) => { if (x instanceof Error) throw x; return x }).join('\n') }]
}
/** The plan, which answers as well, and can be at its limit. */
export const pretendPlan = (full: () => boolean, seen: Seen[], script: Script = {}, signal?: AbortSignal, slow = 0): LessonModels => {
  const m = pretendLessons(script, slow, seen, signal), may = () => { if (full()) throw new ModelError('limit') }
  return { ask: async (a) => { may(); return m.ask(a) }, long: async (a) => { may(); return m.long(a) }, page: (u) => m.page(u) }
}
/**
 * For trying it out: everything is in one folder. `mood` holds a word for what the API does and `plan` the word `full` when
 * the plan is at its limit, both read before every question. `credits.json` is as in the real one, and `asked.log` says who answered what.
 */
export async function pretendCredits(dir: string): Promise<Maker> {
  const word = (f: string) => { try { return fs.readFileSync(path.join(dir, f), 'utf8').trim() } catch { return '' } }
  const slow = Number(process.env.MENO_SLOW ?? 400), log = (who: string, what: string) => fs.appendFileSync(path.join(dir, 'asked.log'), `${who} ${what.replace(/\s+/g, ' ').slice(0, 120)}\n`)
  const api = await pretendApi(() => (word('mood') || 'fine') as Mood, {}, { in: 20_000, out: 12_000 }, slow)
  api.answered.push = (...x) => { x.forEach((a) => log('api', `${a.role}: ${a.text}`)); return 0 }
  const seen: Seen[] = []
  seen.push = (...x) => { x.forEach((a) => log('plan', `${a.role}: ${a.text}`)); return 0 }
  return { ...maker(new Spend(dir), api.client, (signal) => pretendPlan(() => word('plan') === 'full', seen, {}, signal, slow)), settings: () => ({ ...settings(), route: 'login' }), ready: () => true, run: pretendRun }
}
