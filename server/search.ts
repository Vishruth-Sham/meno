/**
 * Finding things: titles, headings, paragraphs, the words on drawings, and what was said. The index is
 * in the database and changes together with what it is about.
 */
import { spoken } from '../shared/diagram.ts'
import { blocks, lessonRegion } from '../shared/pageOps.ts'
import type { Hit } from '../shared/api.ts'
import type { Db } from './db.ts'
import { saved } from './side.ts'
export type { Hit }

/** The words on one drawing, by who wrote them. */
export type Drawn = { me: string[]; meno: string[] }
type By = 'me' | 'meno'
type Doc = { heading: string; body: string; at: number; by: By }
type Kept = Doc & { n: number }
/** `thread` is set for something said in a chat, which is on no page. */
export type Found = { page: string | null; thread: string | null; title: string; text: string; at: number; board: string | null; by: By; turn: number | null; entry: string | null; when: string | null; score: number }

/** More hits than anybody looks through. */
const MOST = 400
const words = (t: string): string[] => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

const add = (db: Db, on: { page?: string; board?: string; turn?: number; file?: string }, title: string, d: Doc): void => {
  const n = db.run('insert into find_doc(page, board, turn, file, heading, body, at, by) values (?, ?, ?, ?, ?, ?, ?, ?)', on.page, on.board, on.turn, on.file, d.heading, d.body, d.at, d.by)
  db.run('insert into find(rowid, title, heading, body) values (?, ?, ?, ?)', n, title, d.heading, d.body)
}
const drop = (db: Db, n: number): void => { db.run('delete from find where rowid = ?', n); db.run('delete from find_doc where n = ?', n) }

/** The page as it is now. What did not change is left alone. */
export function indexPage(db: Db, page: string, title: string, text: string, author: By = 'me', renamed = false): void {
  const region = lessonRegion(text)
  // On a page of theirs that was merged with one of Meno's, its paragraphs stay Meno's.
  const kept = db.get<{ value: string }>('select value from setting where key = ?', `meno:${page}`), wrote = new Set(kept ? JSON.parse(kept.value) as string[] : [])
  const want: Doc[] = blocks(text).flatMap((b): Doc[] => {
    const body = /^!\[[^\]]*\]\(board:b_\w+\)/.test(b.text) ? '' : bare(b.text)
    return body ? [{ heading: /^#{1,6}\s+(.*)/.exec(b.text)?.[1] ?? '', body, at: b.from, by: region && b.from >= region.from && b.from < region.to ? 'meno' : (author === 'meno' && !region) || wrote.has(b.text) ? 'meno' : 'me' }] : []
  })
  const key = (d: Doc) => `${d.by} ${d.body}`
  const have = new Map<string, Kept[]>()
  let named = false
  for (const d of db.all<Kept>('select n, heading, body, at, by from find_doc where page = ?', page)) {
    // The one without words of its own is the title.
    if (!d.body) { if (renamed) drop(db, d.n); else named = true; continue }
    const same = have.get(key(d))
    if (same) same.push(d); else have.set(key(d), [d])
  }
  if (!named) add(db, { page }, title, { heading: '', body: '', at: 0, by: 'me' })
  for (const d of want) {
    const same = have.get(key(d))?.shift()
    if (!same) add(db, { page }, '', d)
    else if (same.at !== d.at) db.run('update find_doc set at = ? where n = ?', d.at, same.n)
  }
  for (const d of [...have.values()].flat()) drop(db, d.n)
}
export function indexBoard(db: Db, board: string, drawn: Drawn): void {
  const had = db.all<Kept>('select n, heading, body, at, by from find_doc where board = ?', board)
  for (const by of ['me', 'meno'] as const) {
    const body = drawn[by].join(', '), was = had.find((d) => d.by === by)
    if (was?.body === body) continue
    if (was) drop(db, was.n)
    if (body) add(db, { board }, '', { heading: '', body, at: 0, by })
  }
}
/** Something said. Nothing is kept of it when `text` is null. */
export function indexTurn(db: Db, turn: number, by: By, text: string | null): void {
  const body = text === null ? '' : spoken(text), had = db.all<Kept>('select n, heading, body, at, by from find_doc where turn = ?', turn)
  if (had.length === 1 && had[0]!.body === body) return
  for (const d of had) drop(db, d.n)
  if (body) add(db, { turn }, '', { heading: '', body, at: 0, by })
}

/** The words of a file about them, in pieces of a size to show. `at` is the page. */
export function indexFile(db: Db, file: string, name: string, pages: string[]): void {
  for (const { n } of db.all<{ n: number }>('select n from find_doc where file = ?', file)) drop(db, n)
  add(db, { file }, name, { heading: '', body: '', at: 1, by: 'me' })
  for (const [i, text] of pages.entries()) for (const part of pieces(text)) add(db, { file }, '', { heading: '', body: part, at: i + 1, by: 'me' })
}
const pieces = (text: string): string[] => text.split(/\n\s*\n/).flatMap((p) => { const out: string[] = []; for (const l of p.split('\n').flatMap((x) => x.match(/.{1,600}(?:\s|$)|.{1,600}/gu) ?? [])) if (out.length && out.at(-1)!.length + l.length < 600) out[out.length - 1] += `\n${l}`; else out.push(l); return out.map((x) => x.trim()).filter(Boolean) })
/** It leaves the notebook, with every version of it. */
export function dropFile(db: Pick<Db, 'all' | 'run'>, file: string): void {
  for (const { n } of db.all<{ n: number }>('select n from find_doc where file = ?', file)) { db.run('delete from find where rowid = ?', n); db.run('delete from find_doc where n = ?', n) }
  db.run('delete from file where id = ?', file)
}
/** In the files about them, but not those in the trash. */
export function findInFiles(db: Db, q: string): Hit[] {
  const terms = termsOf(db, q)
  return !terms ? [] : db.all<{ id: string; name: string; body: string; at: number; score: number }>(`select f.id, f.name, d.body, d.at, -bm25(find, 3.0, 2.0, 1.0) as score from find join find_doc d on d.n = find.rowid join file f on f.id = d.file where find match ? and f.trashed is null order by score desc, d.n limit ${MOST}`, terms)
    .map((r) => ({ page: '', title: r.name, text: r.body, at: 0, by: 'me', entry: null, when: null, score: r.score, file: { id: r.id, page: r.at } }))
}

/** How many letters apart two words are, or more than `most`. */
function apart(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    let least = i
    for (let j = 1; j <= b.length; j++) { const d = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)); next.push(d); if (d < least) least = d }
    if (least > most) return least
    row = next
  }
  return row[b.length]!
}

/** What to look for. A word may be cut short or a letter or so off. */
function termsOf(db: Db, q: string): string {
  const want = [...new Set(words(q))]
  if (!want.length) return ''
  const all = want.some((w) => w.length > 3) ? db.all<{ term: string }>('select term from find_word where length(term) > 2').map((r) => r.term) : []
  const terms = [...new Set(want.flatMap((w) => {
    const off = Math.round(w.length * 0.15)
    // The word itself counts twice, so it comes before one that only begins with it.
    return [`"${w}"`, `"${w}"*`, ...(off ? all.filter((x) => !x.startsWith(w) && apart(w, x, off) <= off).map((x) => `"${x}"`) : [])]
  }))]
  if (want.length < 2) return terms.join(' OR ')
  // Having only a word that is nearly everywhere is no reason to come up beside words that say more.
  const most = Math.max(15, db.get<{ n: number }>('select count(*) as n from find_doc')!.n * 0.1)
  const telling = terms.filter((x) => { const { n } = db.get<{ n: number }>('select count(*) as n from find where find match ?', x)!; return n > 0 && n <= most })
  return telling.length ? `(${terms.join(' OR ')}) AND (${telling.join(' OR ')})` : terms.join(' OR ')
}
/** Every page with one of the words comes up, the best first. */
export function find(db: Db, q: string, { chats = false } = {}): Found[] {
  const terms = termsOf(db, q)
  if (!terms) return []
  const rows = db.all<Omit<Found, 'text' | 'title'> & { title: string | null; body: string }>(`
    select p.id as page, t.id as thread, p.title as title, d.body as body, d.at as at, d.board as board, d.by as by, d.turn as turn, u.entry as entry, u.at as "when", -bm25(find, 3.0, 2.0, 1.0) as score
    from find join find_doc d on d.n = find.rowid left join board b on b.id = d.board left join turn u on u.n = d.turn left join thread t on t.n = u.thread
    left join page p on p.id = coalesce(d.page, b.page, t.page)
    where find match ? and ((p.id is not null and p.bin is null) or (${chats ? 1 : 0} and t.n is not null and t.page is null)) and (t.page is null or ${saved('t.page')}) order by score desc, d.n limit ${MOST}`, terms)
  return rows.map(({ body, title, ...r }) => ({ ...r, text: body, title: title ?? '' }))
}
/** One thing that can be found, by its number. Null when it is in the trash, or not to be found. */
export function foundBy(db: Db, n: number): Found | null {
  const r = db.get<Omit<Found, 'text' | 'title'> & { title: string | null; body: string }>(`
    select p.id as page, t.id as thread, p.title as title, d.body as body, d.at as at, d.board as board, d.by as by, d.turn as turn, u.entry as entry, u.at as "when", 0 as score
    from find_doc d left join board b on b.id = d.board left join turn u on u.n = d.turn left join thread t on t.n = u.thread left join page p on p.id = coalesce(d.page, b.page, t.page)
    where d.n = ? and p.id is not null and p.bin is null and (t.page is null or ${saved('t.page')})`, n)
  if (!r) return null
  const { body, title, ...rest } = r
  return { ...rest, text: body, title: title ?? '' }
}
/** Without the marks only Meno reads. */
export const bare = (t: string): string => spoken(t).replace(/<!-- \/?meno:.*?-->/g, '').trim()
