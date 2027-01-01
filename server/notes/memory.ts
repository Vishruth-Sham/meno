/**
 * Keeping what they say about themselves, and forgetting it. Keeping never holds up a reply: it happens beside it, in a line
 * of its own, and is tried again until it worked. What was forgotten stays forgotten: their old words stay where they said
 * them, but Meno neither finds them again nor takes them from another AI.
 */
import { workOn } from '../traces/traces.ts'
import { z } from 'zod'
import { LEVELS, type Level } from '../../shared/api.ts'
import { MenoError } from '../errors.ts'
import { newId } from '../ids.ts'
import type { Entry, Files, NewEvent } from '../learn/files.ts'
import { away, ModelError, type Gateway } from '../learn/gateway.ts'
import { topicKey } from '../lessons/jobs.ts'
import type { Act, Store } from '../store.ts'
import { adding, alike, flat, marked, oneLine, stems, subjectLine, type Line } from './about.ts'
import * as P from './prompts.ts'

const Fact = z.object({ line: z.string(), kind: z.enum(['teach', 'background', 'claim', 'plan']), pictures: z.enum(['off', 'on']).nullish().catch(null), subject: z.string().nullish(), knows: z.boolean().nullish(), level: z.enum(LEVELS).nullish().catch(null),
  replaces: z.union([z.number().transform((n) => [n]), z.array(z.number())]).nullish().catch(null).transform((r) => r ?? []), same: z.number().nullish().catch(null) })
type Fact = z.infer<typeof Fact>
const Facts = z.object({ facts: z.array(z.unknown()).transform((a) => a.flatMap((f) => Fact.safeParse(f).data ?? [])) })
const Swept = z.object({ lines: z.array(z.number()).catch([]), messages: z.array(z.number()).catch([]) })
const Parts = z.object({ parts: z.array(z.object({ n: z.number(), part: z.string() })) })

/** Something they had Meno forget. `cuts`: the words in old messages that told it. */
type Gone = { id: string; at: string; words: string; subject: string | null; /** What they said about how well they know it. */ knows?: boolean | null; action: string | null; /** The line in which they asked for it. What Meno said to it names the fact as well. */ entry?: string | null; cuts: string[]; /** The old messages have been read for it. */ read: boolean; /** Lines kept from chats, and turns, that tell of the same matter. Not there until that has been looked at. */ also?: string[]; /** They said it again later. */ over?: true }
type Claim = { id: string | null; subject: string; knows: boolean; said: string }
export type Noted = { text: string; action: string }
/** What of the page about them this needs. */
type Page = { lines: () => Line[]; claims: () => Claim[]; page: () => Promise<string>; today: () => string; changed: (page: string) => void; /** It is kept, so the line need not stand by itself on the page any more. */ done: (e: Entry) => Promise<void> }

const GONE = '.meno/local/forgotten.json'
/** How long after a try that failed the next one comes. */
const WAITS = [5, 15, 45, 120, 300].map((s) => s * 1000)
/** After so many the line is put on the page as they typed it, where it is read like one typed there. */
const TRIES = 8
/** The same for reading old messages for what is to be forgotten, which costs more. After the last one it waits until something else was read, or Meno is started again. Until then whatever may tell of it stays hidden. */
const SLOW = [30, 120, 600].map((s) => s * 1000)
const SOON = 5 * 60_000
const MESSAGES = 40, LONG = 1500
/** So many characters are looked through in one go. */
const SWEEP = 40_000
const short = (t: string): string => (t.length > 60 ? `${t.slice(0, 60).replace(/\s\S*$/, '')}…` : t)
const sentences = (t: string): string[] => t.split(/(?<=[.!?;])\s+|\n+/).map((x) => x.trim()).filter(Boolean)

/** What a level says: that they know it, that they do not, or something between. */
export const knowsOf = (level: Level | null | undefined): boolean | null => (level === 'solid' ? true : level === 'new' ? false : null)
/** A line that is to be forgotten. For a subject it is what they said about it, because its name alone tells nothing. */
export const asGone = (l: Line): { words: string; subject: string | null; knows: boolean | null } => { const r = l.read; return { words: r?.kind === 'subject' ? r.own ?? [r.subject, r.level].filter(Boolean).join(', ') : l.words, subject: r?.subject ?? null, knows: r?.kind === 'subject' ? knowsOf(r.level) : r?.kind === 'claim' ? r.knows : null } }

export class Memory {
  private line: Promise<unknown> = Promise.resolve()
  /** Old messages are read in a line of their own, which nothing waits for. */
  private reading: Promise<unknown> = Promise.resolve()
  private readonly behind = new Set<Promise<unknown>>()
  private readonly queued = new Set<string>()
  private readonly timers = new Set<NodeJS.Timeout>()
  /** Messages that are being replied to, and what is to be shown with the reply once it is there. */
  private readonly replying = new Map<string, Noted[]>()
  /** What waits for the reply, which may set it by itself. */
  private readonly left = new Map<string, Fact[]>()
  private gone: Gone[]
  private closed = false
  /** For tests. */
  waits = WAITS
  slow = SLOW
  /** What waits until Claude can be asked. */
  private readonly held = new Set<() => void>()
  /** What is to be forgotten, and could not be read for. */
  private readonly stuck = new Set<string>()
  /** The lines that came out of chats. */
  lines: () => { id: string; line: string }[] = () => []
  /** What is hidden has changed. */
  swept: () => void = () => {}

  constructor(private readonly store: Store, private readonly files: Files, private readonly models: Gateway, private readonly now: () => number, private readonly me: Page) {
    const raw = store.text(GONE)
    this.gone = raw === null ? [] : (JSON.parse(raw) as Gone[])
  }
  async close(): Promise<void> { this.closed = true; for (const t of this.timers) clearTimeout(t); for (const stop of this.held) stop(); await Promise.all(this.behind) }
  get busy(): boolean { return this.behind.size > 0 }
  async idle(): Promise<void> { while (this.behind.size) await Promise.all(this.behind) }
  /** What is being kept is there, or it has taken too long to wait for. */
  async settled(ms = 1500): Promise<void> { let t: NodeJS.Timeout | undefined; await Promise.race([this.line, new Promise((ok) => { t = setTimeout(ok, ms) })]); clearTimeout(t) }
  private do(work: () => Promise<void>, of: 'line' | 'reading' = 'line'): void {
    const p = this[of].then(() => (this.closed ? undefined : work())).catch((e: unknown) => { if (!(e instanceof ModelError) && !(e instanceof MenoError) && !this.closed) console.error('memory:', (e as Error).stack) }).finally(() => { this.behind.delete(p) })
    this[of] = p
    this.behind.add(p)
  }
  private after(ms: number, work: () => void): void {
    if (this.closed) return
    const t = setTimeout(() => { this.timers.delete(t); work() }, ms)
    t.unref()
    this.timers.add(t)
  }
  private hold(e: ModelError, work: () => void): void {
    if (this.closed) return
    const stop = this.models.later(e, () => { this.held.delete(stop); work() })
    this.held.add(stop)
  }
  /** At launch: what was not done is done now. */
  settle(): void {
    for (const e of this.files.entries.values()) if (e.waits === 'about_me') this.look(e.id)
    for (const g of this.gone) if ((!g.read || !g.also) && this.counts(g)) this.do(() => this.readFor(g.id), 'reading')
  }

  // ---------------------------------------------------------------- keeping

  /** Kept from here on, whatever happens. `says`: the line to keep, when it is not all they typed. */
  async keep(entry: string, says: string | null = null): Promise<void> {
    const had = this.files.entries.get(entry)?.says ?? []
    await this.files.took(entry, { waits: 'about_me', tries: 0, ...(says && { says: [...had.filter((x) => x !== says), says] }) })
    this.look(entry)
  }
  /** A reply to it is on its way, so what the reply sets by itself is left to it. */
  begun(entry: string): void { this.replying.set(entry, []) }
  replied(entry: string): void {
    const noted = this.replying.get(entry) ?? [], left = this.left.get(entry)
    this.replying.delete(entry)
    this.left.delete(entry)
    if (noted.length) this.do(() => this.show(entry, noted))
    if (left) this.do(async () => { await this.rest(entry, left, this.files.entries.get(entry)?.says) })
  }
  look(entry: string): void { workOn(this.models.traces, { entry, page: this.files.entries.get(entry)?.ctx.page ?? null }, () => this.lookAt(entry)) }
  private lookAt(entry: string): void {
    if (this.queued.has(entry)) return
    this.queued.add(entry)
    this.do(async () => {
      this.queued.delete(entry)
      const e = this.files.entries.get(entry)
      if (e?.waits !== 'about_me') return
      const typed = this.files.wordsOf(entry), text = this.cut(e.says?.join('\n') ?? typed ?? '', e.at)
      if (!oneLine(text)) return this.files.took(entry, { waits: null })
      try { await this.read(e, text) } catch (x) {
        if (this.closed || !(x instanceof ModelError || x instanceof MenoError)) throw x
        await this.failed(e, text, x)
      }
    })
  }
  private async failed(e: Entry, text: string, x: ModelError | MenoError): Promise<void> {
    if (x instanceof ModelError && x.why === 'cancelled') return
    if (away(x)) return this.hold(x, () => this.look(e.id))
    const tries = x instanceof ModelError && x.never ? TRIES : (this.files.entries.get(e.id)?.tries ?? 0) + 1
    await this.files.took(e.id, { tries })
    if (tries >= TRIES) {
      const page = await this.me.page()
      const action = await this.store.act('Added a line about you', page, () => [{ op: 'edit', page, edit: adding(this.store.read(page).text, oneLine(text)) }], e.id)
      await this.files.took(e.id, { waits: null, filed: { page, idea: null } })
      await this.noted(e, { text: `Noted “${short(oneLine(text))}”`, action })
      return this.me.done(this.files.entries.get(e.id)!)
    }
    this.after(this.waits[Math.min(tries - 1, this.waits.length - 1)]!, () => this.look(e.id))
  }
  /** What stands about them, one row each, the way the reader is shown it. */
  private known(): { words: string; line?: Line; claim?: Claim }[] {
    return [...this.me.lines().filter((l) => l.read).map((line) => ({ words: line.words, line })), ...this.me.claims().filter((c) => c.id).map((claim) => ({ words: claim.said, claim }))]
  }
  private async read(e: Entry, text: string): Promise<void> {
    const known = this.known(), says = this.files.entries.get(e.id)?.says
    const { facts } = await this.models.json({ role: 'memory', system: P.MEMORY, text: P.memoryMsg(known.map((k) => k.words), text.slice(0, 4000)) }, Facts)
    this.unstick()
    const later: Fact[] = []
    for (const f of facts) {
      // They may have had it forgotten while it was read.
      if (this.unsaid(e, f)) continue
      // Nothing is kept that they did not say. What the reader made up is left out, and their own words stand in for it.
      const olds = [...new Set(f.replaces)].flatMap((n) => known[n - 1] ?? []), had = f.same ? known[f.same - 1] : undefined
      const from = stems(`${text} ${olds.map((o) => o.words).join(' ')}`), want = stems(f.line), found = want.filter((w) => from.some((x) => x.startsWith(w) || w.startsWith(x))).length
      const theirs = want.length > 0 && found >= want.length * 0.6, line = oneLine(theirs ? f.line : text).slice(0, 300)
      if (!line) continue
      // Words the reader did not get right take no other line away.
      if (!theirs) olds.length = 0
      // What they work towards is set in Chat, by the reply. From a page there is nobody else to keep it.
      if (f.kind === 'plan' && !this.store.isChat(e.ctx.page)) f.kind = 'background'
      // A line about them that is not true any more is put right where it stands, whatever the new one is about.
      if (f.kind === 'claim' && olds.some((o) => o.line && o.line.read?.kind !== 'subject')) f.kind = 'background'
      if (f.kind === 'claim' || f.kind === 'plan') { if (!had) later.push({ ...f, line }); continue }
      const same = this.known().find((k) => flat(k.words) === flat(line)) ?? (olds.length ? undefined : had)
      if (same) { await this.told(e.id, same.words); continue }
      await this.write(e, line, f, olds.map((o) => o.words))
    }
    if (this.replying.has(e.id)) { this.left.set(e.id, later); return }
    await this.rest(e.id, later, says, facts.length > 0)
  }
  /** One line, in the place of those that cannot be true any more. */
  private async write(e: Entry, line: string, f: Fact, olds: string[]): Promise<void> {
    const page = await this.me.page()
    let was: string[] = []
    const action = await this.store.act('Kept a line about you', page, () => {
      const here = this.me.lines().filter((l) => olds.includes(l.words) && l.read?.kind !== 'subject'), to = marked(line, this.me.today(), { kind: f.kind === 'teach' ? 'teach' : 'background', pictures: f.kind === 'teach' ? f.pictures : null })
      was = here.map((l) => l.words)
      return here.length ? here.map((l, i): Act => ({ op: 'edit', page, edit: { kind: 'set_line', line: l.line, to: i ? null : to } })) : [{ op: 'edit', page, edit: adding(this.store.read(page).text, to) }]
    }, e.id)
    for (const w of was) await this.became(w, line)
    await this.told(e.id, line)
    await this.said(e, line, null)
    if (!this.files.entries.get(e.id)?.filed) await this.files.took(e.id, { filed: { page, idea: null } })
    await this.noted(e, { text: was.length ? `Changed “${short(was[0]!)}” to “${short(line)}”` : `Noted “${short(line)}”`, action })
  }
  /** What the reply could have set by itself: where they stand on a subject, a goal, a date. */
  private async rest(entry: string, facts: Fact[], says: string[] | undefined, any = true): Promise<void> {
    const e = this.files.entries.get(entry)
    if (!e) return
    // More of it was given to keep while this was read.
    if (JSON.stringify(e.says) !== JSON.stringify(says)) { this.look(entry); return }
    const set = this.store.db.all<{ given: string }>("select given from tool_call where entry = ? and tool = 'set_about'", entry).map((r) => JSON.parse(r.given) as { what?: string; name?: string })
    for (const f of facts) if (f.kind === 'claim' && !this.unsaid(e, f) && !set.some((s) => s.what === 'subject' && (facts.length === 1 || topicKey(s.name ?? '') === topicKey(f.subject ?? '')))) await this.claim(e, f)
    const now = this.files.entries.get(entry)!
    // Nothing in it is about them for good, or it is about a plan. Then it stays where they typed it.
    const kept = !!now.filed || !!set.length || !!now.told?.length || facts.some((f) => f.kind === 'claim') || (any && !facts.length)
    await this.files.took(entry, { waits: null })
    if (!kept) return
    await this.me.done(this.files.entries.get(entry)!)
  }
  /** How well they say they know something. The newest word on a subject is the one that counts, and takes the older ones away. */
  private async claim(e: Entry, f: Fact): Promise<void> {
    const subject = oneLine(f.subject ?? '') || f.line, key = topicKey(subject), knows = f.knows !== false
    const row = this.me.lines().find((l) => l.read?.kind === 'subject' && topicKey(l.read.subject ?? '') === key)
    if (!row && this.me.claims().some((c) => topicKey(c.subject) === key && flat(c.said) === flat(f.line))) return
    const level: Level = f.level ?? (knows ? 'solid' : 'new'), page = this.store.withRole('about'), old = this.claimsOn(subject)
    const action = await this.store.act(row ? `${row.read!.subject} is ${level} now` : 'Kept what you said you know', row ? page : null, () => (row ? [{ op: 'edit', page: page!, edit: { kind: 'set_line', line: row.line, to: subjectLine(row.read!.subject!, level, null, this.me.today(), null) } }] : [{ op: 'none', page: '' }]), e.id)
    await this.files.record(...(row ? [] : [{ type: 'claim' as const, subject, knows, said: f.line, entry: e.id, action }]), ...old.map((c): NewEvent => ({ type: 'claim_withdrawn', claim: c, action })))
    await this.told(e.id, f.line)
    await this.said(e, f.line, subject, knows)
    await this.noted(e, { text: row ? `${row.read!.subject} is ${level} now` : `Noted “${short(f.line)}”`, action })
  }
  /** Everything they once said about how well they know this, also what a newer word covers. */
  claimsOn(subject: string): string[] {
    const key = topicKey(subject), gone = new Set(this.files.events.flatMap((x) => (x.type === 'claim_withdrawn' && !(x.action && this.store.undone(x.action)) ? [x.claim] : [])))
    return this.files.events.flatMap((x) => (x.type === 'claim' && topicKey(x.subject) === key && !gone.has(x.id) && !(x.action && this.store.undone(x.action)) ? [x.id] : []))
  }
  /** Seen with the reply, with an undo of its own. */
  private async noted(e: Entry, n: Noted): Promise<void> {
    const wait = this.replying.get(e.id)
    if (wait) { wait.push(n); return }
    await this.show(e.id, [n])
  }
  private async show(entry: string, noted: Noted[]): Promise<void> {
    const page = this.files.entries.get(entry)?.ctx.page
    if (!page || !this.store.has(page)) return
    if (this.store.isChat(page)) await this.files.changeTurn(page, (u) => u.entry === entry, (u) => ({ ...u, bits: [...(u.bits ?? []), ...noted.map((n) => ({ kind: 'acted', ...n }))] }))
    this.me.changed(page)
  }
  /** Which message told it, so that it is known where to look when it is to be forgotten. */
  private async told(entry: string, words: string): Promise<void> {
    const had = this.files.entries.get(entry)?.told ?? []
    if (!had.includes(words)) await this.files.took(entry, { told: [...had, words] })
  }
  /** A line reads differently now. Whoever told the old one told this one too. */
  async became(from: string, to: string): Promise<void> { for (const e of [...this.files.entries.values()]) if (e.told?.includes(from)) await this.told(e.id, to) }

  // ---------------------------------------------------------------- forgetting

  /** Taken back, or there again, it is not forgotten. */
  private counts(g: Gone): boolean { return !g.over && !(g.action && this.store.undone(g.action)) && !this.known().some((k) => flat(k.words) === flat(g.words)) }
  private keepGone(): Promise<void> { return this.store.change((db) => { db.run('insert into blob(id, body) values (?, ?) on conflict(id) do update set body = excluded.body', GONE, JSON.stringify(this.gone)) }) }
  /** What is not to come back from anywhere, in words. */
  forgotten(): string[] { return this.gone.filter((g) => this.counts(g)).map((g) => g.words) }
  /** The line they had taken off that this says again, or null. Only one with the same words in it: whether another way to put it means the same is for the reader to say. */
  isForgotten(text: string, subject: string | null = null, knows: boolean | null = null): string | null {
    const same = (g: Gone) => { const a = stems(g.words).sort().join(' '); return flat(g.words) === flat(text) || (!!a && a === stems(text).sort().join(' ') && alike(g.words, text)) }
    return this.gone.find((g) => (same(g) || (!!subject && !!g.subject && topicKey(subject) === topicKey(g.subject) && (g.knows ?? null) === knows)) && this.counts(g))?.words ?? null
  }
  /** They want these after all. */
  async again(words: string[]): Promise<void> {
    if (!words.length) return
    this.gone = this.gone.map((g) => (words.includes(g.words) ? { ...g, over: true } : g))
    await this.keepGone()
  }
  /** Forgotten after it was typed, also when only now it is read. */
  private unsaid(e: Entry, f: Fact): boolean { return this.gone.some((g) => g.at > e.at && (this.isOf(g, f.line, f.subject ?? null, f.knows ?? null) || alike(f.line, g.words, true)) && this.counts(g)) }
  /** They said it again themselves, so it counts again. */
  private async said(e: Entry, line: string, subject: string | null, knows: boolean | null = null): Promise<void> {
    const again = (g: Gone) => g.at <= e.at && this.isOf(g, line, subject, knows)
    if (!this.gone.some((g) => !g.over && again(g))) return
    this.gone = this.gone.map((g) => (again(g) ? { ...g, over: true } : g))
    await this.keepGone()
  }
  /** On a subject it is the same only when it says the same about how well they know it. */
  private isOf(g: Gone, line: string, subject: string | null, knows: boolean | null = null): boolean { return alike(g.words, line) || (!!subject && !!g.subject && topicKey(subject) === topicKey(g.subject) && (g.knows ?? null) === knows) }
  /** `lines`: what they had Meno forget. Their messages stay as they are. */
  async forget(lines: { words: string; subject?: string | null; knows?: boolean | null }[], action: string | null): Promise<void> {
    // A moment later, so that the line in which they asked for it is an old one too.
    const at = new Date(this.now() + 1).toISOString()
    const entry = action ? this.store.db.get<{ entry: string | null }>('select entry from action where id = ?', action)?.entry ?? null : null
    const fresh = lines.filter((l) => oneLine(l.words)).map((l): Gone => { const words = oneLine(l.words); return { id: newId('g'), at, words, subject: l.subject ?? null, knows: l.knows ?? null, action, entry, cuts: Memory.tells(words) ? this.messages(words, at).flatMap(sentences).filter((s) => alike(words, s, true)) : [], read: false } })
    if (!fresh.length) return
    this.gone = [...this.gone, ...fresh]
    await this.keepGone()
    for (const g of fresh) this.do(() => this.readFor(g.id), 'reading')
  }
  /** Something could be read just now, so what was given up gets one more try. */
  private unstick(): void { for (const id of this.stuck) this.do(() => this.readFor(id, this.slow.length), 'reading'); this.stuck.clear() }
  private notYet(id: string, tries: number, e: unknown, again: (tries: number) => Promise<void>): void {
    if (!(e instanceof ModelError) || e.why === 'cancelled') throw e
    if (away(e)) this.hold(e, () => this.do(() => again(tries), 'reading'))
    else if (e.never) return
    else if (tries < this.slow.length) this.after(this.slow[tries]!, () => this.do(() => again(tries + 1), 'reading'))
    else this.stuck.add(id)
  }
  /** One word, such as the name of a subject, says nothing by itself: a sentence that has it in it may be about anything. */
  private static tells(words: string): boolean { return stems(words).length > 1 }
  /** What is still to be kept, in their words. */
  pending(): string[] { return [...this.files.entries.values()].flatMap((e) => (e.waits === 'about_me' ? [oneLine(this.cut(e.says?.join('\n') ?? this.files.wordsOf(e.id) ?? '', e.at))] : [])).filter(Boolean) }
  /** Something of theirs that has not been kept yet. */
  waiting(words: string): boolean { return [...this.files.entries.values()].some((e) => e.waits === 'about_me' && alike(words, e.says?.join('\n') ?? this.files.wordsOf(e.id) ?? '', true)) }
  /** Messages in which it may have been told, by them or by Meno. */
  private messages(words: string, before: string): string[] {
    const told = [...this.files.entries.values()].filter((e) => e.told?.includes(words))
    const near = told.flatMap((e) => (this.store.has(e.ctx.page) ? this.files.turns(e.ctx.page).filter((u) => u.entry === e.id).map((u) => (u.by === 'me' ? this.files.wordsOf(e.id) ?? '' : [u.text].flat().join('\n'))) : [this.files.wordsOf(e.id) ?? '']))
    return [...new Set([...near, ...this.store.find(words).filter((h) => h.when && h.when < before).slice(0, MESSAGES).map((h) => h.text)])].filter((t) => t.trim()).slice(0, MESSAGES)
  }
  /** The old messages are read once for it, because they rarely say it in the same words. */
  private async readFor(id: string, tries = 0): Promise<void> {
    const g = this.gone.find((x) => x.id === id)
    if (!g || !this.counts(g)) return
    if (g.read) return this.sweep(id, tries)
    const all = this.messages(g.words, g.at)
    try {
      const parts = !all.length ? [] : (await this.models.json({ role: 'traces', system: P.TRACES, text: P.tracesMsg(g.words, all.map((t) => t.slice(0, LONG))) }, Parts)).parts.flatMap((p) => { const text = all[p.n - 1], part = p.part.trim(); return text?.includes(part) && stems(part).length ? [stems(part).length > 2 ? part : sentences(text).find((s) => s.includes(part)) ?? part] : [] })
      // A whole sentence was taken before anybody had read it. Now only the part of it that tells it is. A few words that are too short to go by are left to the reader altogether.
      const cuts = [...new Set([...parts, ...(stems(g.words).length > 2 ? g.cuts.filter((c) => !parts.some((p) => c.includes(p))) : [])])]
      this.gone = this.gone.map((x) => (x.id === id ? { ...x, cuts, read: true } : x))
      await this.keepGone()
      this.do(() => this.sweep(id), 'reading')
    } catch (e) {
      this.notYet(id, tries, e, (n) => this.readFor(id, n))
    }
  }
  /** Looks for whatever else tells of the same matter: in the lines from chats, and in the chats in which it was told. */
  private async sweep(id: string, tries = 0): Promise<void> {
    const g = this.gone.find((x) => x.id === id)
    if (!g || g.also || !this.counts(g)) return
    const lines = this.lines(), pages = new Set([...this.files.entries.values()].filter((e) => e.told?.includes(g.words)).map((e) => e.ctx.page))
    for (const h of this.store.find(g.words)) if (h.when && h.when < g.at) pages.add(h.page)
    for (const c of this.store.chats()) if (this.files.turns(c.id).some((u) => { const t = [u.text].flat().join('\n'); return g.cuts.some((x) => t.includes(x)) })) pages.add(c.id)
    const said = [...pages].filter((p) => this.store.isChat(p)).flatMap((p) => this.files.turns(p)).filter((u) => u.at < g.at && !u.removed).map((u) => ({ id: u.id, text: oneLine([u.text].flat().join('\n')).slice(0, LONG) })).filter((u) => u.text)
    const also: string[] = []
    try {
      for (let i = 0, first = true; first || i < said.length; first = false) {
        const part: typeof said = []
        for (let size = 0; i < said.length && size < SWEEP; i++) { part.push(said[i]!); size += said[i]!.text.length }
        const own = first ? lines : []
        if (!own.length && !part.length) break
        const got = await this.models.json({ role: 'sweep', system: P.SWEEP, fresh: true, text: P.sweepMsg(g.words, own.map((l) => l.line), part.map((u) => u.text)) }, Swept)
        also.push(...got.lines.flatMap((n) => own[n - 1]?.id ?? []), ...got.messages.flatMap((n) => part[n - 1]?.id ?? []))
      }
      this.gone = this.gone.map((x) => (x.id === id ? { ...x, also } : x))
      await this.keepGone()
      this.swept()
    } catch (e) {
      this.notYet(id, tries, e, (n) => this.sweep(id, n))
    }
  }
  /** Whether a line from a chat, or a turn, tells of something they had Meno forget. Until that has been looked at, whatever has one of its words in it does. */
  hides(id: string, text: string, at: string): boolean {
    return this.gone.some((g) => (g.also ? g.also.includes(id) : g.at > at && Memory.tells(g.words) && stems(text).some((w) => w.length > 4 && stems(g.words).includes(w))) && this.counts(g))
  }
  /** Whether a chat has a name from what was to be forgotten in it, so that the name would give it away. */
  names(page: string, want: string[]): boolean {
    return this.store.isChat(page) && this.gone.some((g) => stems(g.words).some((w) => want.some((x) => x.startsWith(w) || w.startsWith(x))) && this.counts(g)) && this.files.turns(page).some((u) => { const t = [u.text].flat().join('\n'); return this.cut(t, u.at, u.entry ?? null) !== t })
  }
  /** Something said, without what they had Meno forget since. */
  cut(text: string, when: string | null, entry: string | null = null): string {
    if (!when) return text
    let out = text
    for (const g of this.gone) if (entry && g.entry === entry && Memory.tells(g.words) && this.counts(g)) for (const s of sentences(out)) if (alike(g.words, s, true)) out = out.split(s).join('…')
    // For the moment until somebody has read them, every sentence that has one of its words in it is left out.
    for (const g of this.gone) if (g.at > when && !g.read && Memory.tells(g.words) && this.now() - Date.parse(g.at) < SOON && this.counts(g)) { const all = stems(g.words).filter((w) => w.length > 4); for (const s of sentences(out)) if (stems(s).some((w) => all.includes(w))) out = out.split(s).join('…') }
    for (const g of this.gone) if (g.at > when && g.cuts.some((c) => out.includes(c)) && this.counts(g)) for (const c of [...g.cuts].sort((a, b) => b.length - a.length)) out = out.split(c).join('…')
    return out === text ? text : out.replace(/…(?:[\s.,;!?…]*…)+/g, '…').replace(/^[\s…]+$/, '')
  }
}
