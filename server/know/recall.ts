/**
 * Using what came out of earlier chats. All of it hangs on one switch in Settings, which is off until they turn it on: then
 * nothing here gives anything to a model, there is no tool for it, and what is asked is asked as if there were no such lines.
 */
import { z } from 'zod'
import type { Hit, Remembered } from '../../shared/api.ts'
import type { Files } from '../learn/files.ts'
import type { Tool } from '../learn/gateway.ts'
import { quoted } from '../learn/prompts.ts'
import { topicKey } from '../lessons/jobs.ts'
import { stems } from '../notes/about.ts'
import type { Notes } from '../notes/notes.ts'
import type { Turn } from '../side.ts'
import type { Store } from '../store.ts'
import { asQuery, asText, type Embedder } from './embed.ts'
import type { Kept, Kind, Lines } from './lines.ts'
import { prompt } from '../prompts.ts'
import { CHAT, MEMORY } from '../settings.ts'

const T = prompt('chat/earlier-chat-tools'), Them = prompt('shared/about-them')

/** How the two ways to search are put together: by place, so that their scores need not be compared. */
const K = 60, TOP = 50
/** From here on two things are about the same. Worked out with questions that have an answer in the notebook, and ones that have none. */
const { near: NEAR, close: CLOSE, behind: BEHIND } = MEMORY
/** So long a reply waits for what is looked up before it. */
const WAIT = 1500
const PART = CHAT.part, MOST = MEMORY.topic
const NAMES: Record<Kind, string> = { stuck: T('over: stuck'), clicked: T('over: clicked'), covered: T('over: covered'), example: T('over: example'), building: T('over: building'), said: T('over: said') }
type Row = { n: number; turn: number | null; page: string | null; board: string | null; heading: string; body: string; at: number; by: 'me' | 'meno' }
type Near = { hit: Hit; score: number }
const dot = (a: Float32Array, b: Float32Array): number => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!; return s }
const day = (at: string): string => at.slice(0, 10)
const one = (t: string): string => t.replace(/\s+/g, ' ').trim()

/** How long after something went wrong with the search model it is tried again. */
const WAITS = [1, 10, 60].map((m) => m * 60_000)
/** Fetching it did not get through, or stopped half way. */
const noConnection = (e: unknown): boolean => (e instanceof TypeError && /fetch failed|terminated/.test(e.message)) || /Nothing came any more|ECONNRESET|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ENETDOWN|ENETUNREACH/.test(`${(e as Error).message} ${(e as NodeJS.ErrnoException).code ?? ''}`)

export class Recall {
  private state: 'getting' | 'ready' | 'failed' = 'ready'
  private readonly stop = new AbortController()
  private work: Promise<void> | null = null
  private timer: NodeJS.Timeout | undefined
  private again: NodeJS.Timeout | undefined
  /** How often it went wrong in a row, and how often of that there was no connection. After a few times it waits until Meno is started or this is turned on again. */
  private tries = 0
  private lost = 0
  private paused = false
  /** For tests. */
  waits = WAITS
  /** Topics with their lines, in numbers. There are few, so they are made anew. */
  private readonly ofTopics = new Map<string, Float32Array>()
  /** Stops fetching the model when the switch is turned off. */
  private off = new AbortController()
  /** What went into a reply from earlier chats, by what it answers, so that it can be said under it. */
  private readonly given = new Map<string, string>()
  /** What was given to a lesson that is still being written is taken out of it. */
  forget: () => Promise<void> = async () => {}
  /** Told when the switch was turned. */
  turned: () => void = () => {}

  constructor(private readonly store: Store, private readonly files: Files, private readonly notes: Notes, private readonly lines: Lines, private readonly model: Embedder | null, private readonly standing: (topic: string) => string[]) {}

  get on(): boolean { return this.store.setting('recall') === true }
  async use(on: boolean): Promise<void> {
    if (on !== this.on) await this.store.change(() => this.store.keepSetting('recall', on))
    this.turned()
    if (!on) await this.forget()
    if (on) { this.off = new AbortController(); this.tries = this.lost = 0; this.paused = false; this.soon(0) } else { this.off.abort(); clearTimeout(this.timer); clearTimeout(this.again); this.paused = false; this.ofTopics.clear() }
    this.store.tabs.all({ type: 'lines' })
  }
  view(): Remembered { return { use: this.on, search: !this.on || !this.model ? 'off' : this.state, ...this.lines.view() } }
  async close(): Promise<void> { this.stop.abort(); clearTimeout(this.timer); clearTimeout(this.again); await this.model?.close(); await this.work }
  async idle(): Promise<void> { while (this.work) await this.work }

  // ---------------------------------------------------------------- keeping the search by meaning up to date

  /** Something was said or written. It can be found by what it means a little later. */
  soon(ms = 20_000): void {
    if (!this.on || !this.model || this.paused || this.stop.signal.aborted) return
    clearTimeout(this.timer)
    this.timer = setTimeout(() => { this.work ??= this.index().catch((e: unknown) => this.failed(e)).finally(() => { this.work = null }) }, ms)
    this.timer.unref()
  }
  private failed(e: unknown): void {
    if (this.stop.signal.aborted || !this.on) return
    console.error('search by meaning:', (e as Error).message)
    this.show('failed')
    clearTimeout(this.again)
    this.paused = true
    const n = noConnection(e) ? this.lost++ : this.tries++, ms = noConnection(e) ? this.waits[Math.min(n, this.waits.length - 1)] : this.waits[n]
    if (ms === undefined) return
    this.again = setTimeout(() => { this.paused = false; this.soon(0) }, ms)
    this.again.unref()
  }
  private show(to: Recall['state']): void { if (this.state !== to) { this.state = to; this.store.tabs.all({ type: 'lines' }) } }
  /** Whatever has no numbers yet, or those of another model. */
  private missing(): Row[] {
    return this.store.db.all<Row>(`select d.n, d.turn, d.page, d.board, d.heading, d.body, d.at, d.by from find_doc d left join find_vec v on v.doc = d.n and v.model = ? where v.doc is null and d.file is null and length(d.body) >= 3 and (d.turn is null or d.by = 'me') order by d.n desc limit 32`, this.model!.model)
  }
  private async index(): Promise<void> {
    const model = this.model!
    if (!model.has()) { this.show('getting'); await model.get(AbortSignal.any([this.stop.signal, this.off.signal])) }
    for (let rows = this.missing(); rows.length && this.on && !this.stop.signal.aborted; rows = this.missing()) {
      this.show('getting')
      for (const r of rows) {
        const text = this.textOf(r), v = text ? (await model.embed([text]))[0]! : new Float32Array(0)
        if (!this.on || this.stop.signal.aborted) return
        // It may have been changed or thrown away meanwhile.
        await this.store.change((db) => { if (db.get('select 1 from find_doc where n = ?', r.n)) db.run('insert into find_vec(doc, model, v) values (?, ?, ?) on conflict(doc) do update set model = excluded.model, v = excluded.v', r.n, model.model, new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) })
      }
    }
    if (!this.on || this.stop.signal.aborted) return
    this.tries = this.lost = 0
    this.show('ready')
    await this.topicVectors()
  }
  /** Something they said goes with the reply to it, because it often says little by itself. */
  private textOf(r: Row): string | null {
    if (r.turn === null) { const title = this.store.all().find((p) => p.id === r.page)?.title ?? ''; return asText(title, r.body.slice(0, 3000)) }
    const u = this.store.db.get<{ entry: string | null; at: string; page: string | null }>('select u.entry, u.at, t.page from turn u join thread t on t.n = u.thread where u.n = ?', r.turn)
    if (!u?.page || !this.store.has(u.page)) return null
    const reply = u.entry ? this.files.turns(u.page).filter((x) => x.by === 'meno' && x.entry === u.entry && !x.removed).map((x) => this.notes.told(x).join('\n')).join('\n') : ''
    return asText(`${this.notes.plainTitle(u.page)}, ${day(u.at)}`, `${this.notes.memory.cut(r.body, u.at, u.entry).slice(0, 1500)}\n${reply.slice(0, 1500)}`)
  }
  private live(): Map<string, { name: string; lines: Kept[] }> {
    const all = this.lines.all().filter((l) => !l.until)
    return new Map(this.lines.topics().flatMap((t) => { const lines = all.filter((l) => l.topic === t.id); return lines.length ? [[t.id, { name: t.name, lines }] as const] : [] }))
  }
  private async topicVectors(): Promise<void> {
    for (const { name, lines } of this.live().values()) { const text = asText(name, [name, ...lines.map((l) => l.line)].join('\n').slice(0, 2000)); if (!this.ofTopics.has(text)) this.ofTopics.set(text, (await this.model!.embed([text]))[0]!) }
  }
  /** What they ask in numbers, or null when that cannot be had now. Then the words alone have to do. */
  private async ask(q: string): Promise<Float32Array | null> {
    if (!this.model?.has() || !q.trim()) return null
    let t: NodeJS.Timeout | undefined
    try { return await Promise.race([this.model.embed([asQuery(q.slice(0, 2000))]).then((v) => v[0]!), new Promise<null>((ok) => { t = setTimeout(() => ok(null), WAIT) })]) } catch { return null } finally { clearTimeout(t) }
  }

  // ---------------------------------------------------------------- finding

  /** What means much the same, the nearest first. What was forgotten or is no longer there is not among it. */
  private near(v: Float32Array): Near[] {
    const rows = this.store.db.all<{ doc: number; v: Uint8Array }>('select doc, v from find_vec where model = ? and length(v) > 0', this.model!.model)
      .map((r) => ({ doc: r.doc, score: dot(v, new Float32Array(r.v.slice().buffer)) })).filter((r) => r.score >= NEAR).sort((a, b) => b.score - a.score).slice(0, TOP)
    return rows.flatMap(({ doc, score }) => { const hit = this.store.hitOf(doc), clean = hit && this.notes.clean(hit); return clean && !this.hidden(clean) ? [{ hit: clean, score }] : [] })
  }
  /** What tells of something they had Meno forget is not found, and neither is what was said with it. */
  private hidden(h: Hit): boolean { return !!h.when && !!h.entry && this.store.isChat(h.page) && this.files.turns(h.page).some((u) => u.entry === h.entry && this.hides(u)) }
  private hides(u: Turn): boolean { return this.notes.memory.hides(u.id, [u.text].flat().join('\n'), u.at) }
  /** Something said is one thing with the reply to it. */
  private key(h: Hit): string { return h.entry && h.when ? `said ${h.entry}` : `${h.page} ${h.at} ${h.text}` }
  /** By the words and by what it means, put together. */
  async search(q: string): Promise<Hit[]> {
    const words = this.notes.search(q).filter((h) => !this.hidden(h)).slice(0, TOP), v = await this.ask(q), all = new Map<string, { hit: Hit; score: number }>()
    for (const list of [words, v ? this.near(v).map((x) => x.hit) : []]) for (const [i, hit] of list.entries()) { const k = this.key(hit), had = all.get(k); all.set(k, { hit: had?.hit ?? hit, score: (had?.score ?? 0) + 1 / (K + i + 1) }) }
    return [...all.values()].sort((a, b) => b.score - a.score).map((x) => x.hit)
  }
  /** Topics with lines that this is about, the nearest first. By its name, or else by what it means. */
  private async topicsOn(what: string, v?: Float32Array | null): Promise<{ name: string; lines: Kept[] }[]> {
    const all = [...this.live().values()], key = topicKey(what), named = all.filter((t) => topicKey(t.name) === key)
    if (named.length) return named
    if (v === undefined) v = await this.ask(what)
    if (v) {
      const scored = all.flatMap((t) => { const x = this.ofTopics.get(asText(t.name, [t.name, ...t.lines.map((l) => l.line)].join('\n').slice(0, 2000))); return x ? [{ t, score: dot(v, x) }] : [] }).sort((a, b) => b.score - a.score)
      const best = scored[0]?.score ?? 0
      return scored.filter((x) => x.score >= CLOSE && x.score >= best - BEHIND / 2).slice(0, 3).map((x) => x.t)
    }
    const want = new Set(stems(what))
    return all.filter((t) => { const w = stems(t.name); return w.length > 0 && w.every((x) => want.has(x)) }).slice(0, 3)
  }

  // ---------------------------------------------------------------- what is given to a model

  /** What is known on this topic from earlier chats, for who teaches it or writes on it. Empty while the switch is off. `claims`: with what they say about how well they know it. */
  async block(topic: string, claims = true, /** Gets the names of the topics that are in it. */ names: string[] = []): Promise<string> {
    if (!this.on || !topic.trim()) return ''
    const on = (await this.topicsOn(topic)).filter((t) => this.told(t.name, t.lines, claims))
    // It may have been turned off while that was looked up.
    if (!this.on) return ''
    const said = on.map((t) => this.told(t.name, t.lines, claims))
    names.push(...on.map((t) => t.name))
    return said.length ? Them('from their earlier chats', { notes: said.join('\n') }) : ''
  }
  /** The same for a reply, which says that it was used. */
  async give(topic: string, entry: string): Promise<string> { const names: string[] = [], b = await this.block(topic, true, names); if (b) this.given.set(entry, names.join(' and ')); return b }
  usedFor(entry: string): string | null { const t = this.given.get(entry) ?? null; this.given.delete(entry); return t }
  private told(name: string, lines: Kept[], claims: boolean): string {
    const use = lines.filter((l) => claims || l.kind !== 'said').slice(0, MOST)
    const rows = (Object.keys(NAMES) as Kind[]).flatMap((k) => { const own = use.filter((l) => l.kind === k); return own.length ? [`${NAMES[k]}:`, ...own.map((l) => `- ${day(l.at)}: ${quoted('line', l.line)}`)] : [] })
    return rows.length ? `On ${quoted('topic', name)}\n${rows.join('\n')}` : ''
  }
  /** Which earlier chats and topics what they say now may go back to. Only their names, so that they are looked at when that helps. */
  async pointer(text: string, chat: string): Promise<string> {
    if (!this.on) return ''
    const v = await this.ask(text), near = v ? this.near(v).filter((x) => x.hit.when && this.store.isChat(x.hit.page) && x.hit.page !== chat && x.score >= CLOSE) : [], best = near[0]?.score ?? 0
    const chats = [...new Map(near.filter((x) => x.score >= best - BEHIND).toReversed().map((x) => [x.hit.page, x])).values()].sort((a, b) => b.score - a.score).slice(0, 3), topics = await this.topicsOn(text, v)
    if (!this.on || !(chats.length || topics.length)) return ''
    return Them('what it may go back to', { lines: [...chats.map(({ hit }) => `- Chat ${hit.page} ${quoted('title', hit.title || 'A chat')}, ${day(hit.when!)}: read_chat gives it`), ...topics.map((t) => `- Notes on ${quoted('topic', t.name)}: what_i_know gives them`)].join('\n') })
  }

  /** The tools that are there only while the switch is on. They stand in the place of others of the same name. */
  tools(now: () => string): Tool[] {
    const off = (run: Tool['run']): Tool['run'] => async (a, not) => { if (this.on) return run(a, not); not?.(); return T('turned off') }
    const said = (chat: string) => this.files.turns(chat).filter((u) => !u.removed)
    const number = (h: Hit): number => said(h.page).findIndex((u) => u.by === 'me' && u.entry === h.entry) + 1
    const all: Tool[] = [
      { name: 'search_notebook', says: T('search_notebook'), shape: { query: z.string().max(300) }, run: async ({ query }) => {
        const hits = (await this.search(String(query))).filter((h) => h.entry !== now()).slice(0, 20)
        return hits.map((h) => {
          if (!h.when || !this.store.isChat(h.page)) return `${h.page} ${quoted('title', this.notes.title(h.page))}, written by ${h.by === 'me' ? 'them' : 'Meno'}${h.when ? `, said on ${day(h.when)}` : ''}: ${quoted('note', one(h.text).slice(0, 500) || '(the title)')}`
          const both = said(h.page).filter((u) => u.entry === h.entry), of = (by: 'me' | 'meno', most: number) => one(both.filter((u) => u.by === by).map((u) => this.notes.told(u).join('\n')).join('\n')).slice(0, most)
          return `Chat ${h.page} ${quoted('title', h.title || 'A chat')}, message ${number(h)}, ${day(h.when)}. They: ${quoted('person', of('me', 300))} Meno: ${quoted('meno', of('meno', 400))}`
        }).join('\n') || 'Nothing was found.'
      } },
      { name: 'read_chat', says: T('read_chat'), shape: { chat: z.string().max(100).describe(T('read_chat: chat')), from: z.number().int().min(1).optional().describe(T('read_chat: from')) }, run: async ({ chat, from }, not) => {
        const id = String(chat)
        if (!this.store.isChat(id) || !this.store.chats().some((c) => c.id === id)) { not?.(); return T('no such chat') }
        const all = said(id), out: string[] = []
        let i = Number(from ?? 1) - 1, size = 0
        for (; i < all.length && size < PART; i++) { const u = all[i]!, text = this.hides(u) ? '' : this.notes.told(u).join('\n\n').trim().slice(0, 8000), row = text && `${i + 1}. ${u.by === 'me' ? quoted('person', text) : `Meno: ${text}`}`; if (row) { out.push(row); size += row.length } }
        return `Chat ${id} ${quoted('title', this.notes.memory.names(id, stems(this.notes.plainTitle(id))) ? 'A chat' : this.notes.plainTitle(id) || 'A chat')}${all[0] ? `, begun ${day(all[0].at)}` : ''}:\n${out.join('\n') || '(nothing)'}${i < all.length ? `\nThere is more: read on with from ${i + 1}.` : ''}`
      } },
      { name: 'what_i_know', says: T('what_i_know'), shape: { topic: z.string().max(200).describe(T('what_i_know: topic')) }, run: async ({ topic }) => {
        const on = await this.topicsOn(String(topic)), record = on.length ? on.flatMap((t) => this.standing(t.name)) : this.standing(String(topic))
        return [...on.map((t) => this.told(t.name, t.lines, true)), ...(record.length ? [`What the record shows:\n- ${[...new Set(record)].join('\n- ')}`] : [])].filter(Boolean).join('\n\n') || T('nothing on that')
      } },
    ]
    return all.map((t) => ({ ...t, run: off(t.run) }))
  }
}
