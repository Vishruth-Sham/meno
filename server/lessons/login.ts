/**
 * Lessons on the Claude login of this Mac, which costs nothing but counts towards the plan's limits.
 * Whoever writes can search the web and read pages. Those are fetched here, by code that can only reach public addresses.
 */
import { createSdkMcpServer, query, tool, type HookInput, type HookJSONOutput } from '@anthropic-ai/claude-agent-sdk'
import dns from 'node:dns'
import fs from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { LOST, ModelError, cleanEnv, errorOf, withRule } from '../learn/gateway.ts'
import { joined, named, type Named } from '../traces/record.ts'
import { recording } from '../traces/traces.ts'
import { LESSON_ROLES, READ_PAGE, TURNS, byFor, msFor, readJson, schemaOf, type Ask, type Hit, type LessonModels, type LessonRole, type Long, type Page, type Writer } from './models.ts'
import { prompt } from '../prompts.ts'

const Every = prompt('shared/every-call')

/** What a call may be given beside its question. Only one that looks things up is read again, from one turn to the next within seconds. To keep the question of any other would cost more and serve nobody. */
type On = { long?: Long }
/** A whole lesson in one answer, and nothing of what was read is shortened on the way. */
const WHOLE = { CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(LESSON_ROLES.write.out), MAX_MCP_OUTPUT_TOKENS: '60000', DISABLE_AUTO_COMPACT: '1' }

export class LoginModels implements LessonModels {
  constructor(private readonly signal?: AbortSignal, private readonly fetchPage: typeof readPage = readPage) {}

  private async run(role: LessonRole, writer: Writer, system: string, prompt: string, { long }: On = {}, parts?: Named): Promise<string> {
    if (this.signal?.aborted) throw new ModelError('cancelled')
    const { model, effort } = byFor(role, writer), ms = msFor(role, model), look = long?.look
    const stop = new AbortController()
    const timer = setTimeout(() => stop.abort(), ms)
    const end = () => stop.abort()
    this.signal?.addEventListener('abort', end, { once: true })
    let limit: number | null = null, lost = false
    const tools = look ? ['WebSearch'] : [], own = look && createSdkMcpServer({ name: 'meno', alwaysLoad: true, tools: [tool('read_page', READ_PAGE, { url: z.string() }, async ({ url }) => ({ content: [{ type: 'text' as const, text: await look.read(url) }] }))] })
    /** Every search is seen before it leaves. */
    const seen = async (i: HookInput): Promise<HookJSONOutput> => {
      const no = i.hook_event_name === 'PreToolUse' ? look!.refuse(String((i.tool_input as { query?: unknown }).query)) : null
      return no ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: no } } : {}
    }
    const rec = recording(() => ({ role, model, behind: true, via: 'sdk', effort, thinking: true, system: withRule(system), text: parts ? joined(parts) : prompt, parts, more: look ? [...tools, 'read_page'] : [] }))
    try {
      const q = query({ prompt, options: { model, title: 'Meno', systemPrompt: withRule(system), effort, tools, allowedTools: [...tools, ...(look ? ['mcp__meno__read_page'] : [])], permissionMode: 'dontAsk', settingSources: [], mcpServers: own ? { meno: own } : {}, strictMcpConfig: true, plugins: [], agents: {}, hooks: look ? { PreToolUse: [{ matcher: 'WebSearch', hooks: [seen] }] } : {}, persistSession: false, maxTurns: look ? TURNS + 1 : 1, cwd: empty(), ...((rec || long) && { includePartialMessages: true }), env: { ...cleanEnv(), ...(long && WHOLE), ...(look ? { CLAUDE_CODE_PROMPT_CACHE_TTL: '5m' } : { DISABLE_PROMPT_CACHING: '1' }) }, abortController: stop } })
      for await (const m of q) {
        rec?.sdk(m)
        if (long && m.type === 'stream_event' && !m.parent_tool_use_id) {
          if (m.event.type === 'message_start') long.turn()
          if (m.event.type === 'content_block_delta' && m.event.delta.type === 'text_delta') long.hear(m.event.delta.text)
        }
        if (m.type === 'rate_limit_event' && m.rate_limit_info.status === 'rejected') limit = (m.rate_limit_info.resetsAt ?? 0) * 1000
        if (m.type === 'system' && m.subtype === 'api_retry') { lost = m.error_status === null; if (m.usage_limit) throw new ModelError('limit', undefined, m.usage_limit.resets_at * 1000); if (lost && m.attempt >= LOST) throw new ModelError('offline') }
        if (m.type === 'assistant' && m.error) throw errorOf(m.error, limit, lost)
        if (m.type === 'user' && look) look.found(hitsIn(m.tool_use_result))
        if (m.type === 'result') {
          if (m.subtype !== 'success' || m.is_error) throw limit !== null ? new ModelError('limit', undefined, limit || null) : new ModelError(lost ? 'offline' : 'failed', m.subtype)
          rec?.end('ok')
          return m.result
        }
      }
      throw new ModelError('failed', 'The session ended.')
    } catch (e) {
      const err = this.signal?.aborted ? new ModelError('cancelled') : e instanceof ModelError ? e : stop.signal.aborted ? new ModelError(lost ? 'offline' : 'timeout') : new ModelError(lost ? 'offline' : 'failed', (e as Error).message)
      rec?.end(err.why === 'cancelled' ? 'stopped' : err.why, err.why, err.message)
      throw err
    } finally { clearTimeout(timer); this.signal?.removeEventListener('abort', end); await own?.instance.close().catch(() => {}) }
  }
  async ask<T extends z.ZodType>(a: Ask<T>): Promise<z.infer<T>> {
    // A session cannot be started in the middle, so what was said before is given as text.
    const before = a.turns.slice(0, -1).map((t) => (t.by === 'us' ? t.text : Every('your answer then', { text: t.text }))).join('\n\n')
    const last = a.turns.at(-1)!.text
    const parts = named([['earlier_turns', before], ['user_message', before ? Every('only the last step', { text: last }) : last]]), text = joined(parts)
    const system = `${a.system}\n\n${Every('the shape of a review', { shape: JSON.stringify(schemaOf(a.shape)) })}`
    for (let n = 0; n < 2; n++) {
      const got = readJson(await this.run(a.role, a.writer, system, text, {}, parts), a.shape)
      if (got !== undefined) return got
    }
    throw new ModelError('failed', `${a.role}: not readable`, null, true)
  }
  async long(a: Long): Promise<void> { await this.run(a.role, a.writer, a.system, a.text(), { long: a }) }
  page(url: string): Promise<Page | null> { return this.fetchPage(url, this.signal) }
}
let made: string | null = null
const empty = () => (made ??= fs.mkdtempSync(path.join(os.tmpdir(), 'meno-lesson-')))
function hitsIn(result: unknown): Hit[] {
  const all = (result as { results?: unknown[] } | null)?.results
  return Array.isArray(all) ? all.flatMap((r) => { const c = (r as { content?: unknown }).content; return Array.isArray(c) ? c.flatMap((h: Partial<Hit>) => (typeof h.url === 'string' ? [{ url: h.url, title: h.title ?? '' }] : [])) : [] }) : []
}

// ---------------------------------------------------------------- reading a page

const home = new net.BlockList()
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]] as const) home.addSubnet(a, n, 'ipv4')
/** Only an ordinary public address. Of the newer kind just the part handed out for the internet, without the ranges that wrap an old address. */
export function isPublic(ip: string): boolean {
  if (net.isIPv4(ip)) return !home.check(ip, 'ipv4')
  if (!net.isIPv6(ip)) return false
  const wide = new net.BlockList(), wraps = new net.BlockList()
  wide.addSubnet('2000::', 3, 'ipv6')
  for (const [a, n] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) wraps.addSubnet(a, n, 'ipv6')
  return wide.check(ip, 'ipv6') && !wraps.check(ip, 'ipv6')
}
const MOST = 3_000_000
type Got = { status: number; to: string | null; type: string; body: string }
/** The address is looked up and checked at the moment of connecting, so a name cannot point somewhere else a second later. */
function get(url: URL, signal: AbortSignal): Promise<Got> {
  return new Promise((ok, no) => {
    const lookup: net.LookupFunction = (name, opts, done) => {
      dns.lookup(name, { ...opts, all: true }, (e, all) => {
        if (e) { done(e, '', 0); return }
        const bad = all.length === 0 || all.some((a) => !isPublic(a.address))
        if (bad) { done(new Error('Not a public address.'), '', 0); return }
        if (opts.all) done(null, all)
        else done(null, all[0]!.address, all[0]!.family)
      })
    }
    const req = (url.protocol === 'https:' ? https : http).get(url, { lookup, signal, agent: false, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; reader)', Accept: 'text/html,text/plain', 'Accept-Encoding': 'identity' } }, (res) => {
      const parts: Buffer[] = []
      let size = 0
      res.on('data', (d: Buffer) => { size += d.length; if (size > MOST) req.destroy(new Error('Too large.')); else parts.push(d) })
      res.on('end', () => ok({ status: res.statusCode ?? 0, to: res.headers.location ?? null, type: res.headers['content-type'] ?? '', body: Buffer.concat(parts).toString('utf8') }))
      res.on('error', no)
    })
    req.on('error', no)
  })
}
/** Whether this Mac reaches anything at all, by the name of the one that is asked all the time anyway. */
const online = (): Promise<boolean> => new Promise((ok) => { const t = setTimeout(() => ok(false), 5000); dns.lookup('api.anthropic.com', (e) => { clearTimeout(t); ok(!e) }) })
export async function readPage(address: string, signal?: AbortSignal): Promise<Page | null> {
  const stop = AbortSignal.any([AbortSignal.timeout(20_000), ...(signal ? [signal] : [])])
  try {
    let url = new URL(address)
    for (let n = 0; n < 5; n++) {
      // An address written as a number is not looked up, so it is checked here.
      const name = url.hostname.replace(/^\[|\]$/g, '')
      if (!/^https?:$/.test(url.protocol) || url.username || url.password || (url.port && !['80', '443'].includes(url.port)) || (net.isIP(name) && !isPublic(name))) return null
      const r = await get(url, stop)
      if (r.status >= 300 && r.status < 400 && r.to) { url = new URL(r.to, url); continue }
      if (r.status !== 200 || !/^text\/(html|plain)|^application\/xhtml/i.test(r.type)) return null
      return /plain/i.test(r.type) ? { url: url.href, title: '', text: r.body } : { url: url.href, ...textOf(r.body) }
    }
    return null
  } catch {
    if (signal?.aborted) throw new ModelError('cancelled')
    // What comes back from here is kept for good, so a page is only given up when it was the page.
    if (!(await online())) throw new ModelError('offline')
    return null
  }
}
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…', times: '×', minus: '−', le: '≤', ge: '≥' }
const plain = (t: string) => t.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, x: string, d: string, n: string) => { const c = x ? parseInt(x, 16) : d ? Number(d) : 0; return c ? (c < 0x110000 ? String.fromCodePoint(c) : '') : (NAMED[n?.toLowerCase()] ?? all) })
const EMPTY = /<!--|<(script|style|noscript|svg|nav|header|footer|aside|form|button)\b/gi
/** Takes out what is not the text of a page, in one pass: a page made to be slow to read must not hold up everything else. */
function without(html: string): string {
  const low = html.toLowerCase(), never = new Set<string>()
  let out = '', from = 0
  EMPTY.lastIndex = 0
  for (let m = EMPTY.exec(html); m; m = EMPTY.exec(html)) {
    const close = m[1] ? `</${m[1].toLowerCase()}>` : '-->'
    const end = never.has(close) ? -1 : low.indexOf(close, m.index)
    if (end < 0) { never.add(close); continue }
    out += `${html.slice(from, m.index)} `
    from = EMPTY.lastIndex = end + close.length
  }
  return out + html.slice(from)
}
/** The words of a page, one block to a line. */
export function textOf(html: string): { title: string; text: string } {
  const low = html.toLowerCase()
  const inside = (tag: string, end: 'indexOf' | 'lastIndexOf'): string | null => { const a = low.indexOf(`<${tag}`), b = low[end](`</${tag}`, end === 'indexOf' ? a : undefined); return a >= 0 && b > a ? html.slice(a, b) : null }
  const title = plain((inside('title', 'indexOf') ?? '').replace(/^[^>]*>/, '')).replace(/\s+/g, ' ').trim()
  const text = without(inside('main', 'lastIndexOf') ?? inside('article', 'lastIndexOf') ?? inside('body', 'lastIndexOf') ?? html)
    // A line break inside a paragraph is only how the file was written.
    .replace(/\s+/g, ' ').replace(/<br\s*\/?>|<\/?(p|div|section|article|li|ul|ol|dl|dt|dd|h[1-6]|tr|table|pre|blockquote|figure|figcaption)\b[^<>]*>/gi, '\n').replace(/<\/t[dh]>/gi, ' ').replace(/<[^<>]+>/g, '')
  return { title, text: plain(text).split('\n').map((l) => l.replace(/¶/g, '').replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n') }
}
