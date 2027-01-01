/**
 * Reading notes: what is kept of each PDF they ask about in Preview, and used only when they ask in that PDF again.
 * The PDF itself is never kept. A PDF is known by how its pages begin and end, so it is the same one after it was renamed
 * or moved, and another edition is another one.
 *
 * Notes come only from what they ask about: the highlight, the page it stands on, and what was said. They are written when
 * the chat is read for main memory (`server/know/lines.ts`), in that same call. Nothing here calls a model by itself.
 */
import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { BookNotes, BookRow, NoteLine } from '../../shared/api.ts'
import type { Db } from '../db.ts'
import { MenoError } from '../errors.ts'
import { newId } from '../ids.ts'
import type { Files } from '../learn/files.ts'
import { quoted } from '../learn/prompts.ts'
import { alike, flat, oneLine, stems } from '../notes/about.ts'
import type { Notes } from '../notes/notes.ts'
import { pdfOf, type Near, type PdfBit, type Pdfs, type Whole } from '../pdf.ts'
import type { Turn } from '../side.ts'
import type { Store } from '../store.ts'
import { record, sittingMsg } from './prompts.ts'
import { PDFS } from '../settings.ts'

type Kind = NoteLine['kind']
type Row = { n: number; id: string; name: string; path: string; pages: number; at: string; gone: string | null }
type LineRow = { n: number; id: string; book: string; kind: Kind; line: string; page: number | null; quote: string; turn: string | null; chat: string | null; whole: number; at: string; until_at: string | null; edits: string; gone: string | null }
export type Line = LineRow & { mine: boolean }

const list = <T extends z.ZodType>(of: T) => z.array(of.nullable().catch(null)).catch([]).transform((a) => a.filter((x) => x !== null))
/** What comes back on the PDF. One that cannot be read takes nothing away from what is kept of them. */
export const Sitting = z.object({
  asked: list(z.object({ message: z.number(), line: z.string() })),
  lines: list(z.object({ kind: z.enum(['book', 'term', 'stuck', 'clicked']), line: z.string(), page: z.number().nullish().catch(null), message: z.number().nullish().catch(null), quote: z.string().catch(''), clears: z.array(z.number()).catch([]) })),
}).catch({ asked: [], lines: [] })
export type Part = { u: Turn; text: string }[]

/** In characters: how much of the notes goes with a question, and how much of each page and of all of them goes along when notes are written. */
const ROOM = PDFS.notes, PAGE = PDFS.page, PAGES = PDFS.pages
const WORDS = 40, END = 160

const mark = (t: string): string => createHash('sha256').update(t).digest('base64url').slice(0, 16)
/** Without spaces, because where a line breaks is not always read the same way. */
const plain = (t: string): string => t.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
/** How a page begins and ends. One that says next to nothing could be any page. A page that was cut tells only of the end it still has. */
function ends(text: string): { head: string; tail: string } {
  const t = plain(text.replace(/^… | …$/g, ''))
  return t.length < 60 ? { head: '', tail: '' } : { head: text.startsWith('… ') ? '' : mark(t.slice(0, END)), tail: text.endsWith(' …') ? '' : mark(t.slice(-END)) }
}
/** The same words were picked, give or take a little at either end. */
const sameWords = (a: string, b: string): boolean => { const [x, y] = [plain(a), plain(b)].sort((p, q) => p.length - q.length) as [string, string]; return x.length > 0 && y.includes(x) && x.length >= y.length * 0.85 }
/** Too few words, such as “it” or “(1)”, mean something else in every place they stand. */
const says = (a: string, page: number | null, b: string, there: number | null): boolean => page !== null && there !== null && Math.abs(page - there) <= 1 && plain(b).length >= (page === there ? 12 : 25) && sameWords(a, b)
const NAMES: Record<Kind, string> = { book: '', term: '', asked: 'they asked: ', stuck: 'they were stuck: ', clicked: 'it clicked: ' }

/** The last line of a reply says which notes it leans on. It is taken off, and while the reply still comes, so is the beginning of such a line. */
export function leansOn(text: string): { text: string; notes: number[] } {
  const rows = text.split('\n'), mine = (r: string, end: boolean) => (end && /^[\s>*_(]*NOTES:/.test(r)) || /^[\s>*_(]*notes:[\s*_[(]*(?:\d[\d\s,\]*_.and]*(?:\([^)]*\))?|none|n\/a|[-–])?[\s)*_.\]]*$/i.test(r)
  const last = rows.findLastIndex((r) => r.trim()), at = rows.findLastIndex((r, i) => mine(r, i === last))
  if (at >= 0) return { text: [...rows.slice(0, at), ...rows.slice(at + 1)].join('\n').replace(/\n{3,}/g, '\n\n').trimEnd(), notes: [...new Set((rows[at]!.replace(/^[\s>*_(]*notes:[\s*_[(]*/i, '').split('(')[0]!.match(/\d+/g) ?? []).map(Number))].slice(0, 3) }
  return { text: last > 0 && 'NOTES:'.startsWith(rows[last]!.trimStart()) ? rows.slice(0, last).join('\n').trimEnd() : text, notes: [] }
}

export class Books {
  private line: Promise<unknown> = Promise.resolve()
  private readonly behind = new Set<Promise<unknown>>()
  private readonly stop = new AbortController()

  constructor(private readonly store: Store, private readonly files: Files, private readonly notes: Notes, private readonly pdfs: Pdfs, private readonly now: () => number) {}

  async close(): Promise<void> { this.stop.abort(); await Promise.all(this.behind) }
  async idle(): Promise<void> { while (this.behind.size) await Promise.all(this.behind) }
  private at = (): string => new Date(this.now()).toISOString()

  get on(): boolean { return this.store.setting('reading.on') === true }
  /** What was asked before this was turned on is not looked at. */
  async use(on: boolean): Promise<void> {
    if (on === this.on) return
    await this.store.change(() => { this.store.keepSetting('reading.on', on); if (on) this.store.keepSetting('reading.since', this.at()) })
    this.changed()
  }

  // ---------------------------------------------------------------- which PDF it is

  private stands = (r: { gone: string | null }): boolean => !r.gone || this.store.undone(r.gone)
  private rows(): Row[] { return this.store.db.all<Row>('select n, id, name, path, pages, at, gone from book order by at desc, n desc').filter(this.stands) }
  private row(id: string): Row | undefined { return this.rows().find((b) => b.id === id) }
  /** At once, from what is kept, by the pages around the highlight. Where a PDF is does not say that it is still the same one. */
  find(path: string, near: Near): Row | null {
    const all = this.rows(), marks = near.map((p) => ({ n: p.n, ...ends(p.text) })).filter((m) => m.head || m.tail)
    if (!marks.length) return null
    const hits = new Map<string, number>()
    for (const m of marks) for (const r of this.store.db.all<{ book: string }>("select book from book_page where page = ? and (? = '' or head = ?) and (? = '' or tail = ?)", m.n, m.head, m.head, m.tail, m.tail)) hits.set(r.book, (hits.get(r.book) ?? 0) + 1)
    const good = all.filter((b) => (hits.get(b.id) ?? 0) * 2 > marks.length)
    return good.find((b) => b.path === path) ?? good.sort((a, b) => hits.get(b.id)! - hits.get(a.id)!)[0] ?? null
  }
  /** The one a chat is about. */
  ofChat(chat: string): Row | null {
    const path = this.store.pdfOf(chat)
    if (!path) return null
    const mine = this.store.db.get<{ book: string }>('select book from book_line where chat = ? order by n desc limit 1', chat)?.book
    return (mine && this.row(mine)) || this.find(path, this.pdfs.of(chat))
  }
  /** The names chats are gathered under, while this is on. */
  names(): Map<string, { name: string; book?: string }> {
    const out = new Map<string, { name: string; book?: string }>()
    if (!this.on) return out
    const all = this.rows(), by = new Map(all.map((b) => [b.id, b])), lines = new Map(this.store.db.all<{ chat: string; book: string }>('select distinct chat, book from book_line where chat is not null').map((r) => [r.chat, r.book]))
    for (const { id } of this.store.chats()) {
      const path = this.store.pdfOf(id), b = path ? by.get(lines.get(id) ?? '') ?? all.find((x) => x.path === path) : undefined
      if (path) out.set(id, b ? { name: b.name, book: b.id } : { name: path.split('/').at(-1)!.normalize('NFC') })
    }
    return out
  }
  /** Read whole, once the reply is there. The pages say whether there are notes on it already. */
  private async know(path: string, name: string): Promise<{ book: Row; whole: Whole } | null> {
    let whole: Whole
    // A scan has no words, and one that cannot be read has no notes. The next question tries again.
    try { whole = await this.pdfs.whole(path) } catch (e) { if (e instanceof MenoError) return null; throw e }
    const marks = whole.pages.map((p) => ({ n: p.n, ...ends(p.text) })), same = (id: string) => { const had = new Map(this.store.db.all<{ page: number; head: string; tail: string }>('select page, head, tail from book_page where book = ?', id).map((p) => [p.page, p])), both = marks.filter((m) => had.has(m.n)); return both.length > 0 && both.filter((m) => had.get(m.n)!.head === m.head && had.get(m.n)!.tail === m.tail).length >= both.length * 0.9 }
    const had = this.rows().find((b) => b.pages === whole.of && same(b.id)), id = had?.id ?? newId('b')
    await this.store.change((db) => {
      // A long one may not have been read to its end the first time.
      const put = () => { for (const m of marks) db.run('insert into book_page(book, page, head, tail) values (?, ?, ?, ?) on conflict do nothing', id, m.n, m.head, m.tail) }
      if (had) { db.run('update book set name = ?, path = ? where id = ?', name, path, id); put(); return }
      db.run('insert into book(id, name, path, pages, made, at) values (?, ?, ?, ?, ?, ?)', id, name, path, whole.of, this.at(), this.at())
      put()
    })
    const book = this.row(id)
    return book ? { book, whole } : null
  }

  // ---------------------------------------------------------------- when it is written

  /** At launch: what was asked before Meno was closed and not put down yet. The part that reads PDFs needs a moment to be there. */
  settle(): void { if (this.on) for (const c of this.store.chats()) if (this.store.pdfOf(c.id) && this.now() - Date.parse(c.at) < 7 * 24 * 3600_000 && this.missing(c.id).length) setTimeout(() => this.heard(c.id), 5000).unref() }
  /** A reply beside a PDF is there. What was asked is put down, so that the same highlight gets that answer again. No model is asked. */
  heard(chat: string): void { if (this.on && !this.stop.signal.aborted && this.store.isChat(chat) && this.store.pdfOf(chat)) this.do(() => this.book(chat)) }
  private do(work: () => Promise<void>): void {
    const p = this.line.then(() => (this.stop.signal.aborted ? undefined : work())).catch((e: unknown) => { if (!(e instanceof MenoError) && !this.stop.signal.aborted) console.error('books:', (e as Error).stack) }).finally(() => { this.behind.delete(p) })
    this.line = p
    this.behind.add(p)
  }
  private since = (): string => this.store.setting<string>('reading.since') ?? ''
  private turns(chat: string): Turn[] { const since = this.since(); return this.store.has(chat) ? this.files.turns(chat).filter((u) => u.at >= since) : [] }
  private counts(u: Turn): boolean { const e = u.entry ? this.files.entries.get(u.entry) : undefined; return !u.removed && !(e?.forgotten && !(e.forgotBy && this.store.undone(e.forgotBy))) }
  /** What they highlighted that there is no line for yet. One that got its answer of before is no new question. */
  private missing(chat: string): Turn[] { const all = this.turns(chat), given = new Set(all.flatMap((u) => (u.entry && u.bits?.some((b) => b.kind === 'saved') ? [u.entry] : []))); return all.filter((u) => pdfOf(u) && !given.has(u.entry ?? '') && this.counts(u) && !this.store.db.get("select 1 from book_line where turn = ? and kind = 'asked'", u.id)) }
  private async book(chat: string): Promise<void> {
    const path = this.store.pdfOf(chat), last = this.turns(chat).findLast((u) => pdfOf(u))
    if (!this.on || !path || !last) return
    // Nothing new was highlighted, so the PDF is not looked at again.
    if (!this.missing(chat).length && !this.turns(chat).some((u) => pdfOf(u)?.page && this.store.db.get("select 1 from book_line where turn = ? and kind = 'asked' and page is null", u.id))) return
    const got = await this.know(path, pdfOf(last)!.name)
    if (!got || !this.on) return
    const { id } = got.book, all = this.turns(chat)
    await this.store.change((db) => {
      for (const u of this.missing(chat)) {
        // An answer that broke off, or that had no pages to go by, is not given again.
        const bit = pdfOf(u)!, reply = all.find((x) => x.by === 'meno' && x.entry === u.entry), good = bit.page !== null && this.answer(reply) !== null
        db.run("insert into book_line(id, book, kind, line, page, quote, turn, chat, whole, at) values (?, ?, 'asked', '', ?, ?, ?, ?, ?, ?)", newId('l'), id, bit.page, bit.quote.slice(0, 2000), u.id, chat, good ? 1 : 0, u.at)
      }
      // It may only have been known later which page it was.
      for (const u of all) { const page = pdfOf(u)?.page; if (page) db.run("update book_line set page = ?, whole = ? where turn = ? and kind = 'asked' and (page is null or whole = 0)", page, this.answer(all.find((x) => x.by === 'meno' && x.entry === u.entry)) ? 1 : 0, u.id) }
      db.run('update book set at = ? where id = ?', last.at, id)
    })
    this.changed()
  }

  // ---------------------------------------------------------------- when the chat is read

  /** What goes along when a chat beside a PDF is read, and what keeps what comes back. Null when there are no notes to write. */
  async sitting(chat: string, part: Part): Promise<{ text: string; keep: (db: Db, got: z.infer<typeof Sitting>) => void } | null> {
    const since = this.since()
    if (!this.on || !this.store.pdfOf(chat) || !part.some((p) => p.u.by === 'me' && p.u.at >= since)) return null
    await this.book(chat)
    const b = this.ofChat(chat)
    if (!b) return null
    // What was highlighted last before it is what a question is about.
    const all = this.turns(chat), pageAt = (u: Turn) => pdfOf(all.slice(0, all.findIndex((x) => x.id === u.id) + 1).findLast((x) => pdfOf(x)) ?? {})?.page ?? null
    const whole = await this.pdfs.whole(b.path).catch((e: unknown) => { if (e instanceof MenoError) return null; throw e }), on = new Set(part.flatMap((p) => pageAt(p.u) ?? []))
    let room = PAGES
    const pages = (whole?.pages ?? []).filter((p) => on.has(p.n)).flatMap((p) => { const text = p.text.slice(0, PAGE); return (room -= text.length) >= 0 ? [{ n: p.n, text }] : [] }), quotes = part.flatMap((p) => { const bit = pdfOf(p.u); return bit ? [bit] : [] })
    const now = this.lines(b.id), stuck = now.filter((l) => l.kind === 'stuck')
    return {
      text: sittingMsg({ name: b.name, notes: now.filter((l) => l.kind === 'book' || l.kind === 'term').map((l) => l.line).slice(-80), stuck: stuck.map((l) => l.line), pages }),
      keep: (db, got) => {
        if (!this.on || !this.row(b.id)) return
        const had: { kind: Kind; line: string }[] = this.lines(b.id, true), good = (t: string) => { const line = oneLine(t); return line && line.split(' ').length <= WORDS && !this.notes.memory.isForgotten(line) ? line : null }
        const put = (kind: Kind, line: string, page: number | null, quote: string, u?: Turn) => { db.run('insert into book_line(id, book, kind, line, page, quote, turn, chat, at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)', newId('l'), b.id, kind, line, page, quote, u?.id, u && chat, u?.at ?? this.at()); had.push({ kind, line }) }
        for (const a of got.asked) {
          const u = part[a.message - 1]?.u, line = good(a.line)
          if (!u || u.by !== 'me' || u.at < since || !line) continue
          if (pdfOf(u)) db.run("update book_line set line = ? where turn = ? and kind = 'asked' and line = ''", line, u.id)
          else if (!db.get("select 1 from book_line where turn = ? and kind = 'asked'", u.id)) put('asked', line, pageAt(u), '', u)
        }
        let room = 2 * on.size + 2
        for (const n of got.lines) {
          const line = good(n.line), quote = oneLine(n.quote)
          if (!line) continue
          if (n.kind === 'book' || n.kind === 'term') {
            if (!room || !n.page || !on.has(n.page) || had.some((l) => (l.kind === 'book' || l.kind === 'term') && alike(l.line, line))) continue
            // Without words that stand there, a click can still go to the page.
            const there = [whole?.pages.find((p) => p.n === n.page)?.text ?? '', ...quotes.filter((q) => q.page === n.page).map((q) => q.quote)].some((t) => plain(t).includes(plain(quote)))
            put(n.kind, line, n.page, quote.length > 5 && there ? quote.slice(0, 200) : '')
            room--
            continue
          }
          // It has to be them who said it.
          const p = part[(n.message ?? 0) - 1]
          if (!p || p.u.by !== 'me' || p.u.at < since || pdfOf(p.u) || flat(quote).length < 3 || !flat(p.text).includes(flat(quote)) || had.some((l) => l.kind === n.kind && alike(l.line, line))) continue
          put(n.kind, line, pageAt(p.u), quote, p.u)
          if (n.kind === 'clicked') for (const c of n.clears) { const l = stuck[c - 1]; if (l) db.run('update book_line set until_at = ? where id = ?', p.u.at, l.id) }
        }
      },
    }
  }
  /** Something was kept. */
  kept(): void { this.changed() }

  // ---------------------------------------------------------------- what there is

  /** Every line that counts, in the order of the book. What was asked is there as long as that is still in its chat. `hidden`: also what they had forgotten, so that it is not written again. */
  private lines(book: string, hidden = false): Line[] {
    const turns = new Map<string, Turn | undefined>(), { memory } = this.notes
    const turn = (l: LineRow) => { if (!turns.has(l.turn!)) turns.set(l.turn!, this.store.has(l.chat!) ? this.files.turns(l.chat!).find((u) => u.id === l.turn) : undefined); return turns.get(l.turn!) }
    return this.store.db.all<LineRow>('select * from book_line where book = ? order by coalesce(page, 1000000), turn is not null, n', book).flatMap((l) => {
      const now = (JSON.parse(l.edits) as { action: string; line: string }[]).findLast((e) => !this.store.undone(e.action)), line = now?.line ?? l.line
      if (!hidden) {
        if (!this.stands(l) || l.until_at) return []
        const u = l.turn ? turn(l) : undefined
        if (l.turn && (!u || !this.counts(u))) return []
        if (l.turn && line && (memory.isForgotten(line) || memory.cut(line, l.at) !== line)) return []
      }
      return [{ ...l, line, mine: !!now }]
    })
  }
  private one(id: string): Line {
    const book = this.store.db.get<{ book: string }>('select book from book_line where id = ?', id)?.book, l = book && this.row(book) ? this.lines(book).find((x) => x.id === id) : undefined
    if (!l) throw new MenoError('NOT_FOUND', 'That note is not here any more.')
    return l
  }
  /** A chat is drawn in one go and asks for many of them. The lines are gone through once for that. */
  private drawn: Map<string, Line[]> | null = null
  private shown(id: string): Line {
    if (!this.drawn) { this.drawn = new Map(); queueMicrotask(() => { this.drawn = null }) }
    const book = this.store.db.get<{ book: string }>('select book from book_line where id = ?', id)?.book ?? ''
    if (!this.drawn.has(book)) this.drawn.set(book, this.row(book) ? this.lines(book) : [])
    const l = this.drawn.get(book)!.find((x) => x.id === id)
    if (!l) throw new MenoError('NOT_FOUND', 'That note is not here any more.')
    return l
  }
  private readonly gist = (l: Line): string => l.line || `“${l.quote.replace(/\s+/g, ' ').trim().slice(0, 80)}${l.quote.length > 80 ? '…' : ''}”`
  private label(l: Line): string {
    const where = l.kind === 'asked' ? 'You asked' : l.kind === 'stuck' ? 'You were stuck' : l.kind === 'clicked' ? 'It clicked' : ''
    return [where, l.page !== null && `p. ${l.page}`].filter(Boolean).join(' · ') || 'From this PDF'
  }

  // ---------------------------------------------------------------- what is used of it

  /** The notes that go with a highlight or a question in this PDF, each with a number. All of them while there is room, and then those that have the most to do with it. */
  told(b: Row, about: string, page: number | null): { text: string; lines: Line[] } {
    const all = this.lines(b.id), words = new Set(stems(about))
    if (!all.length) return { text: '', lines: [] }
    const text = (l: Line) => `${l.page === null ? '' : `p. ${l.page}, `}${NAMES[l.kind]}${quoted('note', this.gist(l))}`, size = (l: Line) => text(l).length + 8
    const score = (l: Line) => { const own = stems(l.line); return (own.length ? own.filter((w) => words.has(w)).length / own.length : 0) + (l.kind === 'term' ? 0 : l.kind === 'book' ? 0.15 : 0.3) + (page !== null && l.page !== null ? 2 / (10 + Math.abs(l.page - page)) : 0) }
    let room = ROOM
    const some = all.reduce((n, l) => n + size(l), 0) <= ROOM ? all : [...all].map((l) => ({ l, s: score(l) })).sort((x, y) => y.s - x.s).filter(({ l }) => (room -= size(l)) >= 0).map((x) => x.l).sort((x, y) => all.indexOf(x) - all.indexOf(y))
    return { lines: some, text: record({ name: b.name, lines: some.map((l, i) => `${i + 1}. ${text(l)}`).join('\n') }) }
  }
  /** For a highlight: the notes, and an earlier question on the same spot. `again` is the answer to the very same highlight. */
  forHighlight(chat: string, turn: string, bit: PdfBit): { told: { text: string; lines: Line[] }; before: string | null; again: { line: string; parts: string[]; bits: { kind: string }[] } | null } {
    const near = this.pdfs.of(chat), b = this.on ? this.find(bit.path, near) : null
    if (!b) return { told: { text: '', lines: [] }, before: null, again: null }
    const asked = this.lines(b.id).filter((l) => l.kind === 'asked' && l.turn !== turn && l.quote), apart = (l: Line) => (bit.page === null || l.page === null ? 9 : Math.abs(l.page - bit.page))
    const same = asked.filter((l) => says(l.quote, l.page, bit.quote, bit.page)).at(-1)
    // What was asked in this same chat a moment ago needs no telling.
    const others = asked.filter((l) => l.chat !== chat), close = (same && same.chat !== chat ? same : undefined) ?? others.filter((l) => apart(l) === 0).sort((x, y) => this.overlap(y.quote, bit.quote) - this.overlap(x.quote, bit.quote) || y.at.localeCompare(x.at))[0]
    const reply = same?.whole ? this.replyTo(same) : undefined, parts = this.answer(reply)
    return { told: this.told(b, `${bit.quote} ${near.map((p) => p.text).join(' ')}`, bit.page), before: close?.id ?? null, again: same && parts ? { line: same.id, parts, bits: (reply!.bits ?? []).filter((x) => x.kind === 'used') } : null }
  }
  private overlap(a: string, b: string): number { const x = stems(a), y = new Set(stems(b)); return x.length ? x.filter((w) => y.has(w)).length / x.length : 0 }
  private replyTo(l: Line): Turn | undefined { const all = this.files.turns(l.chat!), u = all.find((x) => x.id === l.turn); return all.find((x) => x.by === 'meno' && !x.removed && x.entry === u?.entry) }
  /** A whole answer, or null for one that broke off or never came. */
  private answer(u: Turn | undefined): string[] | null { const parts = u && !u.removed && u.move === 'talk' ? [u.text].flat() : []; return parts.length && !/^(Stopped\.|It broke off here\.)$/.test(parts.at(-1)!) ? parts : null }
  /** For what they ask next in a chat about a PDF. */
  forQuestion(chat: string, bit: PdfBit, words: string): { text: string; lines: Line[] } {
    const b = this.on ? this.ofChat(chat) : null
    return b ? this.told(b, `${words} ${bit.quote}`, bit.page) : { text: '', lines: [] }
  }

  // ---------------------------------------------------------------- what is shown

  /** The tags under a reply. What was forgotten since is not among them. */
  used(ids: string[]): { id: string; label: string }[] {
    const all = ids.flatMap((id) => { try { const l = this.shown(id); return [{ id, label: this.label(l) }] } catch { return [] } })
    // Two notes on one page are one place to go to.
    return all.filter((x, i) => all.findIndex((y) => y.label === x.label) === i)
  }
  earlier(id: string): { chat: string; turn: string; at: string; line: string } | null { try { const l = this.shown(id); return { chat: l.chat!, turn: l.turn!, at: l.at, line: this.gist(l) } } catch { return null } }
  list(): { on: boolean; books: BookRow[] } { return { on: this.on, books: this.rows().map((b) => ({ id: b.id, name: b.name, pages: b.pages })) } }
  /** The same highlight asked about anew is one question here, with the chat it was last asked in. */
  private once(all: Line[]): Line[] { return all.filter((l) => !all.some((x) => this.twin(l, x) && (x.line && !l.line || !!x.line === !!l.line && all.indexOf(x) > all.indexOf(l)))) }
  private twin(a: Line, b: Line): boolean { return a.id !== b.id && a.kind === 'asked' && b.kind === 'asked' && a.page === b.page && says(a.quote, a.page, b.quote, b.page) }
  view(id: string): BookNotes {
    const b = this.row(id)
    if (!b) throw new MenoError('NOT_FOUND', 'There are no notes on that PDF any more.')
    const all = this.once(this.lines(id)), chats = new Map(this.store.chats().map((c) => [c.id, c.name]))
    const row = (l: Line): NoteLine => ({ id: l.id, kind: l.kind, line: this.gist(l), page: l.page, at: l.at, ...(l.chat && { chat: { id: l.chat, name: chats.get(l.chat) ?? 'A chat' } }) })
    return { id, name: b.name, pages: b.pages, on: this.on, lines: all.map(row) }
  }
  /** Where a note stands, to show it in Preview: the PDF, and some words that are nowhere else in it. */
  async spot(id: string): Promise<{ path: string; name: string; page: number | null; words: string }> {
    const l = this.one(id), b = this.row(l.book)!, all = l.quote || (l.chat ? pdfOf(this.files.turns(l.chat).slice(0, this.files.turns(l.chat).findIndex((u) => u.id === l.turn) + 1).findLast((u) => pdfOf(u)) ?? {})?.quote ?? '' : '')
    const whole = await this.pdfs.whole(b.path).catch(() => null)
    return { path: b.path, name: b.name, page: l.page, words: once(whole, l.kind === 'stuck' || l.kind === 'clicked' ? '' : all, l.page) }
  }

  // ---------------------------------------------------------------- by hand

  async fix(id: string, text: string): Promise<{ text: string; action: string }> {
    const l = this.one(id), line = oneLine(text).slice(0, 300)
    if (!line) return this.forget(id)
    if (line === l.line) return { text: 'It says that already', action: '' }
    const what = 'Changed the note', action = await this.store.act(what, null, [{ op: 'none', page: '' }])
    await this.store.change((db) => db.run('update book_line set edits = ? where id = ?', JSON.stringify([...(JSON.parse(l.edits) as object[]), { action, line }]), id))
    this.changed()
    return { text: what, action }
  }
  async forget(id: string): Promise<{ text: string; action: string }> {
    const l = this.one(id), all = [id, ...this.lines(l.book).filter((x) => this.twin(l, x)).map((x) => x.id)]
    const what = 'Forgot the note', action = await this.store.act(what, null, [{ op: 'none', page: '' }])
    await this.store.change((db) => { for (const x of all) db.run('update book_line set gone = ? where id = ?', action, x) })
    this.changed()
    return { text: what, action }
  }
  /** All of it. Asked about again, the PDF starts anew. */
  async forgetBook(id: string): Promise<{ text: string; action: string }> {
    const b = this.row(id)
    if (!b) throw new MenoError('NOT_FOUND', 'There are no notes on that PDF any more.')
    const what = `Forgot the notes on ${b.name}`, action = await this.store.act(what, null, [{ op: 'none', page: '' }])
    await this.store.change((db: Db) => db.run('update book set gone = ? where id = ?', action, id))
    this.changed()
    return { text: what, action }
  }
  /** One that was forgotten and asked about again has notes of its own by then. When it comes back, the two are one. */
  async mend(): Promise<void> {
    const all = this.rows().reverse(), marks = new Map(all.map((b) => [b.id, new Map(this.store.db.all<{ page: number; m: string }>("select page, head || '.' || tail m from book_page where book = ?", b.id).map((p) => [p.page, p.m]))]))
    const first = (b: Row) => all.find((a) => a.id !== b.id && a.n < b.n && a.pages === b.pages && [...marks.get(b.id)!].every(([n, m]) => (marks.get(a.id)!.get(n) ?? m) === m)), pairs = all.flatMap((b) => { const a = first(b); return a ? [[a.id, b.id] as const] : [] })
    if (!pairs.length) return
    await this.store.change((db) => { for (const [a, b] of pairs.reverse()) {
      const had = this.lines(a, true)
      for (const l of this.lines(b, true)) if ((l.kind === 'book' || l.kind === 'term') && had.some((x) => alike(x.line, l.line))) db.run('delete from book_line where id = ?', l.id)
      db.run('update book_line set book = ? where book = ?', a, b)
      db.run('update book set at = max(at, (select at from book where id = ?)) where id = ?', b, a)
      db.run('delete from book_page where book = ?', b)
      db.run('delete from book where id = ?', b)
    } })
    this.changed()
  }
  private changed(): void { this.store.tabs.all({ type: 'books' }); this.store.tabs.all({ type: 'chats' }) }
}

/** The first few words of a quote that stand together only once in the PDF, so that Preview goes to that place. When the quote cannot be found, the page's own beginning does. */
export function once(whole: Whole | null, quote: string, page: number | null): string {
  const words = quote.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean)
  if (!whole) return words.slice(0, 6).join(' ')
  const all = whole.pages.map((p) => ({ n: p.n, t: p.text.replace(/\s+/g, ' ').toLowerCase() })), count = (t: string) => { let n = 0; for (const p of all) for (let i = p.t.indexOf(t); i >= 0 && n < 2; i = p.t.indexOf(t, i + 1)) n++; return n }
  const pick = (from: string[]): string => { for (let at = 0; at < Math.min(from.length, 40); at++) for (let n = 3; n <= 8 && at + n <= from.length; n++) { const t = from.slice(at, at + n).join(' '); const c = count(t.toLowerCase()); if (!c) break; if (c === 1) return t } return '' }
  // Preview finds nothing that runs over the end of a line, so the words are taken from within one.
  const lines = (whole.pages.find((p) => p.n === page)?.text ?? '').split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean)), low = words.map((w) => w.toLowerCase())
  /** The part of each line that is in the quote. */
  const inside = (() => {
    const all = lines.flatMap((l, i) => l.map((w) => ({ w, i }))), is = (k: number, w: string, at: number) => { const x = all[k + at]?.w.toLowerCase() ?? ''; return at === 0 ? x.endsWith(w) : at === low.length - 1 ? x.startsWith(w) : x === w }
    const from = low.length ? all.findIndex((_, k) => low.every((w, at) => is(k, w, at))) : -1, out = new Map<number, string[]>()
    if (from >= 0) low.forEach((_, at) => { const { i } = all[from + at]!; out.set(i, [...(out.get(i) ?? []), words[at]!]) })
    return [...out.values()]
  })()
  const first = (from: string[][]): string => { for (const l of from) { const t = pick(l); if (t) return t } return '' }
  return first(inside) || (words.length <= 2 && count(words.join(' ').toLowerCase()) === 1 ? words.join(' ') : '') || first(lines)
}
