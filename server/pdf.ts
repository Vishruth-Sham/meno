/** What they highlight in a PDF in Preview, and what is known of the page it stands on. The PDF itself is never kept: only the words, its name and where it is. */
import { joined, named, type Named } from './traces/record.ts'
import { MenoError } from './errors.ts'
import { quoted } from './learn/prompts.ts'
import { prompt } from './prompts.ts'
import { PDFS } from './settings.ts'

/** It stands with what they asked. `page` is only there when the words were found on that page. `path` is for opening it again, and no model is told it. */
export type PdfBit = { kind: 'pdf'; quote: string; name: string; path: string; page: number | null }
export type Near = { n: number; text: string }[]
export const pdfOf = (u: { bits?: { kind: string }[] | undefined }): PdfBit | undefined => u.bits?.find((b): b is PdfBit => b.kind === 'pdf')

const where = (b: PdfBit) => `the PDF “${b.name}”${b.page ? `, page ${b.page}` : ''}`
/** For whoever reads the chat later. It has to be plain that these are not their words. */
export const inWords = (b: PdfBit): string => `(Highlighted in ${where(b)}. This is what the PDF says and not what they say: “${b.quote.replace(/\s+/g, ' ').trim()}”)`

const Highlight = prompt('pdf/highlight'), Beside = prompt('pdf/chat-about-a-pdf')
export const READER = Highlight('instructions')

const pages = (near: Near): string => near.map((p) => `Page ${p.n}:\n${quoted('pdf', p.text)}`).join('\n')
/** `told`: the notes on this PDF, when there are any. */
export const readerParts = (b: PdfBit, near: Near, card: string, before: string, told = ''): Named => named([
  ['about_you', card],
  ['pdf_notes', told],
  ['history', before && Highlight('so far', { before })],
  ['pdf', Highlight('they are reading', { where: where(b) })],
  ['pdf_pages', near.length ? Highlight('pages around it', { pages: pages(near) }) : Highlight('no pages')],
  ['highlight', Highlight('they have highlighted', { quote: quoted('highlight', b.quote) })],
])
export const readerMsg = (...a: Parameters<typeof readerParts>): string => joined(readerParts(...a))

/** For what they ask next, in the same chat. */
export const beside = (b: PdfBit, near: Near, rest: boolean, now: boolean): string => `${now ? Beside('reading it now', { where: where(b) }) : Beside('it was about it', { where: where(b) })}\n${Beside('highlighted last', { quote: quoted('highlight', b.quote.slice(0, 4000)) })}\n${near.length ? Beside('pages around it', { all: rest ? '' : Beside('which is all of it'), pages: pages(near) }) : rest ? '' : Beside('it cannot be seen')}${rest ? `\n${Beside('the rest can be read')}` : ''}`

/** `to`: the last page that was read, when it was too long to read all of it. */
export type Whole = { of: number; to: number; pages: Near }
const read = (w: Whole) => `The PDF has ${w.of} pages.${w.to < w.of ? ` It is so long that only pages 1 to ${w.to} could be looked through, so what comes after is not known.` : ''}`
const MOST = PDFS.look
const tokens = (t: string): string[] => t.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
const cut = (t: string, at: number, most: number): string => { const from = Math.max(0, Math.min(at - most / 3, t.length - most)); return `${from > 0 ? '… ' : ''}${t.slice(from, from + most)}${from + most < t.length ? ' …' : ''}` }
/** The pages that say most about some words, those with the rare ones first, and what stands around them. */
export function findIn(w: Whole, query: string): string {
  const want = [...new Set(tokens(query))], had = w.pages.map((p) => ({ p, all: new Set(tokens(p.text)), low: p.text.toLowerCase() }))
  // Half a word counts as well, such as “converge” in “convergence”.
  const has = (h: (typeof had)[number], t: string) => h.all.has(t) || (t.length > 3 && h.low.includes(t)), rare = new Map(want.map((t) => [t, Math.log(1 + had.length / (1 + had.filter((h) => has(h, t)).length))]))
  const phrase = query.toLowerCase().replace(/\s+/g, ' ').trim()
  const found = had.map((h) => ({ ...h, score: want.reduce((s, t) => s + (has(h, t) ? rare.get(t)! : 0), 0) + (want.length > 1 && h.low.replace(/\s+/g, ' ').includes(phrase) ? 5 : 0) })).filter((h) => h.score > 0).sort((a, b) => b.score - a.score || a.p.n - b.p.n)
  if (!found.length) return `${read(w)} ${Beside('no such words')}`
  const best = found.slice(0, 5), each = Math.floor(MOST / best.length), also = found.slice(5, 25).map((h) => h.p.n).sort((a, b) => a - b)
  const at = (h: (typeof had)[number]) => { const i = h.low.indexOf(phrase); if (i >= 0) return i; const t = want.filter((x) => has(h, x)).sort((a, b) => rare.get(b)! - rare.get(a)!)[0]; return t ? Math.max(0, h.low.indexOf(t)) : 0 }
  return `${read(w)} The pages that fit best:\n${best.map((h) => `Page ${h.p.n}:\n${quoted('pdf', cut(h.p.text, at(h), each))}`).join('\n')}${also.length ? `\nAlso on pages ${also.join(', ')}.` : ''}`
}
/** Some pages whole, as far as there is room. */
export function pagesIn(w: Whole, from: number, to: number): string {
  const some = w.pages.filter((p) => p.n >= from && p.n <= Math.max(from, to))
  if (!some.length && from > w.to && w.to < w.of) return read(w)
  if (!some.length) return from > w.of ? `The PDF has only ${w.of} pages.` : Beside('no words on those pages')
  let room = MOST
  const out: string[] = []
  for (const p of some) { if (room < 300) { out.push(Beside('no room', { page: p.n })); break } out.push(`Page ${p.n}:\n${quoted('pdf', p.text.length > room ? `${p.text.slice(0, room)} …` : p.text)}`); room -= p.text.length }
  return `${read(w)}\n${out.join('\n')}`
}

/** The pages around the last highlight of each chat, for as long as Meno runs. They are not kept: they belong to the PDF. */
export class Pdfs {
  /** Reads a whole PDF. Only the Mac app can, because macOS lets it into the folder and not Meno itself. */
  from: ((path: string) => Promise<{ read: boolean; of?: number; to?: number; pages?: Near }>) | null = null
  private last: { path: string; at: number; whole: Promise<Whole> } | null = null
  /** The one that was read last is at hand for a while. */
  whole(path: string): Promise<Whole> {
    if (this.last?.path === path && Date.now() - this.last.at < 600_000) return this.last.whole
    const whole = (async () => {
      const got = await this.from?.(path)
      if (!got?.read) throw new MenoError('NOT_FOUND', Beside('cannot be read now'))
      if (!got.pages?.length) throw new MenoError('NOT_FOUND', Beside('only pictures'))
      const of = got.of ?? got.pages.length
      return { of, to: got.to ?? of, pages: got.pages }
    })()
    this.last = { path, at: Date.now(), whole }
    whole.catch(() => { if (this.last?.whole === whole) this.last = null })
    return whole
  }
  private readonly near = new Map<string, Near>()
  put(chat: string, near: Near): void { this.near.delete(chat); this.near.set(chat, near); for (const c of this.near.keys()) { if (this.near.size <= 12) break; this.near.delete(c) } }
  of(chat: string): Near { return this.near.get(chat) ?? [] }
}

/** The Mac app that started this Meno reads a PDF for it, over the line between the two. */
export function askApp(): NonNullable<Pdfs['from']> {
  const waits = new Map<number, (got: { read: boolean; of?: number; pages?: Near }) => void>()
  let n = 0
  process.on('message', (m: { id: number; got: { read: boolean } | null }) => { waits.get(m.id)?.(m.got ?? { read: false }); waits.delete(m.id) })
  // It does not keep Meno running by itself.
  process.channel?.unref()
  return (path) => new Promise((ok) => { const id = ++n; waits.set(id, ok); setTimeout(() => { if (waits.delete(id)) ok({ read: false }) }, 45_000).unref(); process.send!({ ask: 'pdf', id, path }, undefined, undefined, (e) => { if (e && waits.delete(id)) ok({ read: false }) }) })
}
