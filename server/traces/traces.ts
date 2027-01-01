/**
 * What was recorded of the calls to a model, for whoever builds Meno. All of it is behind one flag, `traces`, which is off unless it was
 * turned on with `npm run notebook -- traces on`. It lies in a file of its own beside the notebook and is no part of the copies.
 *
 * Text from their own folder, files about them, other chats and PDFs is never written here: only how long it was and its hash. Whatever
 * goes wrong in here is counted and goes no further.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { promisify } from 'node:util'
import { deflateRaw, deflateRawSync, inflateRawSync } from 'node:zlib'
import { firstOf, retries, tokens, type Filter, type Status, type TraceCall, type TraceList, type TraceRow, type TraceText } from '../../shared/traces.ts'
import type { Tabs } from '../tabs.ts'
import { Rec, wordsOf, type Begun, type Where } from './record.ts'

export const TRACES = 'traces.db'
const DAYS = 30, DAY = 86_400_000, PAGE = 100, LIVE_MS = 200
const zip = promisify(deflateRaw)
/** Where a line ends does not make it another text. */
const tight = (t: string) => t.replace(/\s+/g, ' ').trim()
const hashOf = (t: string) => createHash('sha256').update(t).digest('hex')

/** What is being worked on, so that a call knows what it was for without being told by everybody on the way. */
export const where = new AsyncLocalStorage<Where & { traces: Traces }>()

/** What is put off is for nobody who happens to be answered when it is done. */
export const forNobody = <T>(fn: () => T): T => where.exit(fn)
/** Says what a piece of work is for that no line of theirs began. */
export const workOn = <T>(traces: Traces | null, at: Partial<Where>, fn: () => T): T => (traces?.on ? where.run({ entry: null, page: null, job: null, ...at, traces }, fn) : fn())
/** For a call that is made outside of the gateway. `make` is only called while calls are recorded. */
export function recording(make: () => Begun): Rec | null { const t = where.getStore()?.traces; if (!t?.on) return null; try { return t.begin(make()) } catch { t.failures++; return null } }

/** These are given nothing but what they said here, what is in the notebook and the prompts of Meno. A role that is not here is never written down in full. */
const PLAIN: ReadonlySet<string> = new Set(['draft', 'grader', 'second', 'guard', 'watch', 'router', 'identity', 'teacher', 'explain', 'chain', 'course', 'match', 'proof', 'filer', 'shelf', 'outliner', 'reviser', 'about', 'order', 'terms', 'merge', 'folders', 'profile', 'write', 'memory', 'planner', 'board', 'sorter', 'holes', 'talk', 'namer', 'you', 'meet', 'maker', 'checker',
  'review', 'final', 'search'])
/** Pieces of a prompt that come from elsewhere, or stand in the notebook already. They are read there again. */
const APART: ReadonlySet<string> = new Set(['history', 'files', 'earlier', 'pdf', 'pdf_notes', 'pdf_pages', 'highlight'])
/** What was said before in the same chat. It is only foreign when something foreign was read there. */
const SAID: ReadonlySet<string> = new Set(['history', 'said_before'])

/** What the rest of Meno knows about where a text came from. */
export type Knows = {
  /** The lines about them that came from a file and stand in it. */
  theirs: (text: string) => string[]
  /** Whether what it was for is still there. */
  there: (call: Where) => boolean
  /** It is about a PDF, or something from their folder or another chat was read in it. */
  mixed: (page: string) => boolean
  /** Reads a text again where it came from. Null when it is not there any more, undefined when there is no one place. */
  again: (call: TraceCall, key: string, what: { name: string; given: Record<string, unknown> | null }) => Promise<string | null | undefined>
  /** What a call is called, and where it was. */
  names: (call: Where) => { name: string; where: string; progress?: { done: number; of: number } | undefined; chat: boolean }
}
type Piece = { key: string; text: string; hash: string; apart: boolean }
type Row = { id: string; entry: string | null; page: string | null; job: string | null; role: string; model: string; behind: number; at: number; ms: number; first: number | null; status: Status; spans: number; tin: number; tout: number; retries: number }

/** What is done when nobody waits for it, by its role. */
const WORK: Record<string, string> = { namer: 'Name chat', jotter: 'Extract memory from chat', sitting: 'Extract memory from PDF chat', gather: 'Group topics', sweep: 'Forget in chats', traces: 'Find what to forget', memory: 'Keep what they said about themselves', about: 'Read a line about them', file: 'Read a file about them', scan: 'Read a scanned page', filer: 'File a note', maker: 'Write questions', checker: 'Check questions' }
const EARLIER = /^FROM (?:THEIR EARLIER CHATS|EARLIER),/m
/** Every run of four words, by which it is seen whether a text repeats another. */
const runs = (t: string): string[] => { const w = t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []; return w.length < 4 ? [] : w.slice(3).map((_, i) => w.slice(i, i + 4).join(' ')) }

export class Traces {
  private readonly db: DatabaseSync
  private readonly running = new Set<Rec>()
  private saving: Rec[] = []
  private readonly mixed = new WeakMap<Rec, boolean>()
  private busy: Promise<void> | null = null
  private closed = false
  private readonly daily: NodeJS.Timeout
  /** What went wrong in here, which nobody else hears of. */
  failures = 0
  knows: Knows = { theirs: () => [], there: () => true, mixed: () => false, again: async () => undefined, names: () => ({ name: '', where: '', chat: false }) }
  tabs: Tabs | null = null
  private readonly watched = new Map<string, string>()
  private readonly news = new Set<Rec>()
  private telling: NodeJS.Timeout | null = null

  /** `on`: whether anything is recorded and shown. Without that, what is there only gets older and is deleted with its chat. */
  private constructor(private readonly file: string, readonly on: boolean, private readonly now: () => number) {
    this.db = new DatabaseSync(file, { timeout: 2000 })
    try {
      fs.chmodSync(file, 0o600)
      this.db.exec(`pragma journal_mode = wal; pragma synchronous = off; pragma secure_delete = on; pragma foreign_keys = on;
        create table if not exists call(n integer primary key, id text not null unique, entry text, page text, job text, role text not null, model text not null, behind int not null, at int not null, ms real not null, first real, status text not null, spans int not null, tin int not null, tout int not null, retries int not null, data text not null) strict;
        create index if not exists call_entry on call(entry); create index if not exists call_page on call(page); create index if not exists call_job on call(job); create index if not exists call_at on call(at);
        create table if not exists body(hash text primary key, z blob not null) strict;
        create table if not exists piece(call int not null references call(n) on delete cascade, key text not null, hash text not null, chars int not null, apart int not null, primary key (call, key)) strict, without rowid;
        create index if not exists piece_hash on piece(hash);`)
      this.prune()
    } catch (e) { this.db.close(); throw e }
    this.daily = setInterval(() => this.safe(() => this.prune()), DAY)
    this.daily.unref()
  }
  /** Null when there is nothing to do: the flag is off and nothing was kept, or the file cannot be used. Meno goes on without it. */
  static open(root: string, on: boolean, now: () => number = Date.now): Traces | null {
    const file = path.join(root, TRACES)
    if (!on && !fs.existsSync(file)) return null
    try {
      const t = new Traces(file, on, now)
      if (!on && !t.db.prepare('select 1 from call limit 1').get()) { t.close(); Traces.erase(root); return null }
      return t
    } catch (e) { console.error('traces cannot be kept:', (e as Error).message); return null }
  }
  static erase(root: string): void { for (const end of ['', '-wal', '-shm']) fs.rmSync(path.join(root, TRACES + end), { force: true }) }

  private safe<T>(fn: () => T): T | undefined { try { return fn() } catch { this.failures++; return undefined } }
  private tx(fn: () => void): void { this.db.exec('begin immediate'); try { fn(); this.db.exec('commit') } catch (e) { this.db.exec('rollback'); throw e } }
  private run(sql: string, ...a: SQLInputValue[]): void { this.db.prepare(sql).run(...a) }

  // ---------------------------------------------------------------- recording

  /** A call is about to be made. Null when nothing is recorded, or when that failed. */
  begin(b: Begun): Rec | null {
    if (!this.on || this.closed) return null
    return this.safe(() => {
      const w = where.getStore()
      const r: Rec = new Rec(`tc_${randomUUID().replaceAll('-', '').slice(0, 16)}`, b, { entry: w?.entry ?? null, page: w?.page ?? null, job: w?.job ?? null }, (x) => this.hear(x), (x) => { this.hear(x); this.over(x) }, () => { this.failures++ })
      // As it was when it was asked. What it reads itself is seen step by step.
      this.mixed.set(r, !!w?.page && this.knows.mixed(w.page))
      this.hear(r)
      this.running.add(r)
      return r
    }) ?? null
  }
  private over(r: Rec): void {
    if (r.gone) { this.running.delete(r); return }
    this.saving.push(r)
    if (!this.busy && !this.closed) this.busy = this.work().finally(() => { this.busy = null })
  }
  /** One after another, and only once the reply is out. */
  private async work(): Promise<void> {
    while (this.saving.length) {
      await new Promise((ok) => setImmediate(ok))
      const r = this.saving[0]
      if (!r) return
      try {
        const zips = new Map<string, Uint8Array>(), pieces = this.pieces(r)
        for (const p of pieces) if (!p.apart && !this.has(p.hash)) { zips.set(p.hash, await zip(p.text, { level: 3 })); await new Promise((ok) => setImmediate(ok)) }
        if (this.saving[0] === r) this.write(r, pieces, zips)
      } catch { this.failures++ }
      if (this.saving[0] === r) { this.saving.shift(); this.running.delete(r) }
    }
  }
  private has(hash: string): boolean { return !!this.db.prepare('select 1 from body where hash = ?').get(hash) }
  /** Every text of a call, and whether it may be written down. In case of doubt it may not. */
  private pieces(r: Rec): Piece[] {
    const { call } = r, { theirs } = this.knows, plain = PLAIN.has(call.role)
    // What belongs to nothing could not be deleted with anything, so nothing of it is kept.
    const mixed = !!this.mixed.get(r), loose = !call.page && !call.job
    const names = new Map(call.parts.map((p) => [p.key, p])), foreign = new Set<string>(), out: { key: string; text: string; apart: boolean }[] = []
    /** It has read something that may not be written down. What it says from then on may tell of it in any words. */
    let knows = mixed || loose || (!plain && !r.split)
    const lines = (text: string): boolean => { const l = theirs(text); for (const x of l) for (const w of runs(x)) foreign.add(w); return l.length > 0 }
    // In the order in which they came.
    for (const [key, { text, name = '' }] of r.texts) {
      if (names.get(key)?.fixed) { out.push({ key, text, apart: false }); continue }
      const other = EARLIER.test(text)
      let away = other || lines(text)
      if (key.startsWith('p')) {
        const what = name.split(':')[0]!
        // The names of their files are in every chat, and say nothing of what is in them.
        if (other || (APART.has(what) && !SAID.has(what) && what !== 'files')) knows = true
        away ||= loose || APART.has(what) || (r.split ? SAID.has(what) && mixed : mixed || !plain)
      } else if (key.startsWith('o')) {
        const t = r.tools.find((x) => x.name === name)
        away ||= knows
        if (other || (t ? !!t.apart : !/^web_?search$/i.test(name))) away = knows = true
      } else away ||= knows
      out.push({ key, text, apart: away })
    }
    // A line about them that came from a file is in every chat too. Whatever says it again is not kept.
    if (foreign.size) for (const x of out) if (!x.apart && /^[gio]\d/.test(x.key) && runs(x.text).some((w) => foreign.has(w))) x.apart = true
    // A reply is read again as words, so that is what it is known by.
    return out.map((x) => { const text = x.apart && x.key.startsWith('g') ? wordsOf(x.text) : x.text; return { ...x, text, hash: hashOf(x.apart ? tight(text) : text) } })
  }
  private write(r: Rec, pieces: Piece[], zips?: Map<string, Uint8Array>): void {
    if (r.gone || !this.knows.there(r.call)) return
    const c = r.call, use = tokens(c.spans)
    const { parts, spans, via, effort, thinking, kept, why } = c
    this.tx(() => {
      const n = Number(this.db.prepare('insert into call(id, entry, page, job, role, model, behind, at, ms, first, status, spans, tin, tout, retries, data) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(c.id, c.entry, c.page, c.job, c.role, c.model, Number(c.behind), c.at, c.ms!, firstOf(c), c.status!, spans.length, use.in, use.out, retries(c), JSON.stringify({ parts, spans, via, effort, thinking, kept, why })).lastInsertRowid)
      for (const p of pieces) {
        if (!p.apart) this.run('insert or ignore into body(hash, z) values (?, ?)', p.hash, zips?.get(p.hash) ?? deflateRawSync(p.text, { level: 3 }))
        this.run('insert into piece(call, key, hash, chars, apart) values (?, ?, ?, ?, ?)', n, p.key, p.hash, p.text.length, Number(p.apart))
      }
    })
  }

  // ---------------------------------------------------------------- deleting

  private prune(): void { this.drop('at < ?', this.now() - DAYS * DAY) }
  private drop(which: string, ...a: SQLInputValue[]): void {
    if (!this.db.prepare(`select 1 from call where ${which} limit 1`).get(...a)) return
    this.tx(() => { this.run(`delete from call where ${which}`, ...a); this.run('delete from body where hash not in (select hash from piece where apart = 0)') })
    this.db.exec('pragma wal_checkpoint(truncate)')
  }
  /** A chat, a page or something that was said is gone, and so is what was recorded for it. */
  forget(what: { entries?: string[]; pages?: string[] }): void {
    const entries = new Set(what.entries), pages = new Set(what.pages)
    if (!entries.size && !pages.size) return
    for (const r of this.running) if ((r.call.entry && entries.has(r.call.entry)) || (r.call.page && pages.has(r.call.page))) r.gone = true
    this.safe(() => { const list = JSON.stringify([...entries]), at = JSON.stringify([...pages]); this.drop('entry in (select value from json_each(?)) or page in (select value from json_each(?))', list, at) })
  }

  // ---------------------------------------------------------------- reading

  private read(w: string, ...a: SQLInputValue[]): TraceCall[] {
    return this.db.prepare(`select id, entry, page, job, role, model, behind, at, ms, status, data from call where ${w} order by at, n`).all(...a).map((x) => { const { data, behind, ...row } = x as unknown as Row & { data: string }; return { ...row, behind: !!behind, ...(JSON.parse(data) as object) } as unknown as TraceCall })
  }
  /** `id`: something they said, a lesson that was made, or one call. */
  private calls(id: string): TraceCall[] {
    const fits = (c: TraceCall) => c.id === id || c.job === id || (c.entry === id && !c.behind), live = [...this.running].filter((r) => !r.gone).map((r) => r.call).filter(fits), had = new Set(live.map((c) => c.id))
    return [...this.read('id = ? or job = ? or (entry = ? and behind = 0)', id, id, id).filter((c) => !had.has(c.id)), ...live].sort((a, b) => a.at - b.at)
  }
  trace(id: string): { id: string; name: string; calls: TraceCall[]; progress?: { done: number; of: number } } | null {
    const calls = this.calls(id), one = calls[0]
    if (!one) return null
    const { name, progress } = this.knows.names(one)
    return { id, name: one.behind && !one.job ? WORK[one.role] ?? one.role : name, calls, ...(progress && { progress }) }
  }
  /** Which of these have one. */
  having(entries: string[]): Set<string> {
    return this.safe(() => new Set([...this.db.prepare('select distinct entry from call where behind = 0 and entry in (select value from json_each(?))').all(JSON.stringify(entries)).map((x) => (x as { entry: string }).entry), ...[...this.running].flatMap((r) => (r.call.entry && !r.call.behind && !r.gone ? [r.call.entry] : []))])) ?? new Set()
  }
  async text(id: string, key: string): Promise<TraceText | null> {
    const live = [...this.running].find((r) => r.call.id === id && !r.gone)
    if (live) { const text = live.textNow(key); return text === undefined ? null : { text: this.shown(key, text), is: 'kept', chars: text.length, hash: hashOf(text) } }
    const p = this.db.prepare('select piece.hash, chars, apart, z from piece join call on call.n = piece.call left join body on body.hash = piece.hash and piece.apart = 0 where call.id = ? and key = ?').get(id, key) as { hash: string; chars: number; apart: number; z: Uint8Array | null } | undefined
    if (!p) return null
    if (p.z) return { text: this.shown(key, inflateRawSync(p.z).toString('utf8')), is: 'kept', chars: p.chars, hash: p.hash }
    const call = this.read('id = ?', id)[0]!, span = call.spans.find((s) => key === `o${s.n}`)
    const given = span ? await this.text(id, `i${span.n}`) : null
    let got: string | null | undefined
    try { got = await this.knows.again(call, key, { name: (span ?? call.spans.find((s) => key === `i${s.n}`))?.name ?? call.parts.find((x) => x.key === key)?.name ?? '', given: given && (given.is === 'kept' || given.is === 'original') ? (JSON.parse(given.text) as Record<string, unknown>) : null }) } catch { got = null }
    return { text: got ?? '', is: got === undefined ? 'apart' : got === null ? 'gone' : hashOf(tight(got)) === p.hash ? 'original' : 'changed', chars: p.chars, hash: p.hash }
  }
  /** What a generation wrote is kept as it came, and read as words. */
  private shown(key: string, text: string): string { return key.startsWith('g') ? wordsOf(text) : text }

  /** What Meno handed over for a call, and the messages that came back. Never what went over the wire: the Agent SDK stands in between. */
  async raw(id: string): Promise<unknown> {
    const live = [...this.running].find((r) => r.call.id === id && !r.gone), call = live?.call ?? this.read('id = ?', id)[0]
    if (!call) return null
    const of = async (key: string): Promise<unknown> => {
      const t = await this.text(id, key)
      if (!t) return null
      if (t.is !== 'kept') return { chars: t.chars, sha256: t.hash, stored: false }
      if (!key.startsWith('g')) return t.text
      const z = this.db.prepare('select z from body where hash = ?').get(t.hash) as { z: Uint8Array } | undefined, own = live?.texts.get(key)?.text ?? (z && inflateRawSync(z.z).toString('utf8'))
      return own ? JSON.parse(own) : t.text
    }
    const system = await this.text(id, 'system'), tools = await this.text(id, 'tools')
    const sent = { to: call.via === 'sdk' ? 'Agent SDK' : 'Messages API', model: call.model, effort: call.effort, thinking: call.thinking ? 'on' : 'disabled', system: system && { chars: system.chars, sha256: system.hash }, ...(tools && { tools: { chars: tools.chars, sha256: tools.hash } }), content: await Promise.all(call.parts.filter((p) => !p.fixed).map(async (p) => ({ part: p.name, text: await of(p.key) }))) }
    const received: unknown[] = []
    for (const s of call.spans) {
      if (s.kind === 'gen') received.push({ span: s.n, type: 'assistant', content: await of(`g${s.n}`), stop_reason: s.stop ?? null, ...(s.use && { usage: { input_tokens: s.use.in - s.use.read - s.use.write, cache_read_input_tokens: s.use.read, cache_creation_input_tokens: s.use.write, output_tokens: s.use.out } }), start_ms: s.from, first_token_ms: s.first ?? null, end_ms: s.to })
      if (s.kind === 'tool') received.push({ span: s.n, type: 'tool_result', name: s.name, input: s.to === null ? null : await of(`i${s.n}`).then((x) => { try { return typeof x === 'string' ? (JSON.parse(x) as unknown) : x } catch { return x } }), content: await of(`o${s.n}`), is_error: !!s.bad, start_ms: s.from, end_ms: s.to })
      if (s.kind === 'error') received.push({ span: s.n, ...(s.raw as object), start_ms: s.from, end_ms: s.to })
    }
    return { sent, received, status: call.status, why: call.why, duration_ms: call.ms }
  }

  list({ filter = 'All', q = '', from = 0 }: { filter?: Filter; q?: string; from?: number } = {}): TraceList {
    const groups = new Map<string, Row[]>()
    for (const x of this.db.prepare('select id, entry, page, job, role, model, behind, at, ms, first, status, spans, tin, tout, retries from call order by at, n').all() as unknown as Row[]) { const k = x.job ?? (x.entry && !x.behind ? x.entry : x.id), g = groups.get(k); if (g) g.push(x); else groups.set(k, [x]) }
    const want = q.trim().toLowerCase(), names = (k: Row) => this.knows.names(k)
    const rows = [...groups].flatMap(([id, all]): (TraceRow & { chat: boolean })[] => {
      const a = all[0]!, bad = all.filter((x) => x.status !== 'ok').at(-1), behind = !a.job && !!a.behind
      if (filter === 'Background' && !behind && !a.job) return []
      if (filter === 'Chat' && (behind || a.job)) return []
      const tries = all.reduce((n, x) => n + x.retries, 0)
      if (filter === 'Errors' && !bad && !tries) return []
      const { name, where: at, progress, chat } = names(a), role = [...new Set(all.map((x) => x.role))].join(', '), model = [...new Set(all.map((x) => x.model))].join(', ')
      if (filter === 'Chat' && !chat) return []
      if (want && !`${behind ? WORK[a.role] ?? '' : name} ${at} ${role} ${model}`.toLowerCase().includes(want)) return []
      const last = all.at(-1)!, end = Math.max(...all.map((x) => x.at + x.ms))
      return [{ id, name: behind ? WORK[a.role] ?? a.role : name, where: at, at: a.at, role, model, spans: all.reduce((n, x) => n + x.spans, 0), in: all.reduce((n, x) => n + x.tin, 0), out: all.reduce((n, x) => n + x.tout, 0), first: a.job || last.first === null ? null : last.at + last.first - a.at, ms: end - a.at, retries: tries, status: bad?.status ?? 'ok', chat, ...(progress && { progress }) }]
    }).sort((a, b) => b.at - a.at)
    const took = rows.map((r) => r.ms).sort((a, b) => a - b), at = (p: number) => took[Math.min(took.length - 1, Math.max(0, Math.ceil(p * took.length) - 1))] ?? 0
    return { rows: rows.slice(from, from + PAGE).map(({ chat: _, ...r }) => r), more: rows.length > from + PAGE, count: rows.length, p50: at(0.5), p95: at(0.95), in: rows.reduce((n, r) => n + r.in, 0), out: rows.reduce((n, r) => n + r.out, 0), ...(this.failures && { failed: this.failures }) }
  }

  // ---------------------------------------------------------------- while it goes on

  /** This tab has a trace open, or none any more. */
  watch(tab: string, id: string | null): void { if (id) this.watched.set(tab, id); else this.watched.delete(tab) }
  private hear(r: Rec): void {
    if (!this.watched.size) { r.news.clear(); return }
    this.news.add(r)
    this.telling ??= setTimeout(() => this.safe(() => this.tell()), LIVE_MS)
  }
  private tell(): void {
    this.telling = null
    const all = [...this.news]
    this.news.clear()
    for (const r of all) {
      const { spans, ...head } = r.call, changed = spans.filter((s) => r.news.has(s.n) || s.to === null)
      r.news.clear()
      if (r.gone) continue
      for (const [tab, id] of [...this.watched]) {
        if (!this.tabs?.has(tab)) { this.watched.delete(tab); continue }
        if (id === r.call.id || id === r.call.job || (id === r.call.entry && !r.call.behind)) this.tabs.to(tab, { type: 'trace', id, call: head, spans: changed })
      }
    }
  }

  /** When everything is written. For tests. */
  async idle(): Promise<void> { while (this.busy) await this.busy }
  /** What is not written yet is written now. */
  close(): void {
    if (this.closed) return
    this.closed = true
    clearInterval(this.daily)
    if (this.telling) clearTimeout(this.telling)
    for (const r of this.saving.splice(0)) this.safe(() => this.write(r, this.pieces(r)))
    this.running.clear()
    this.safe(() => this.db.close())
  }
}
