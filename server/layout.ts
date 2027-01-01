/** The pages as files: where each one goes, and what it says. For the copy that other programs can read, and for looking whether an old notebook came over whole. */
import type { Db } from './db.ts'
import { formatPage, getKey, setKey, stemFor, titleOf } from './frontMatter.ts'

type Row = { id: string; parent: string | null; title: string; text: string; role: string | null; hidden: number; board: string | null; created: string; head: string; eol: 'lf' | 'crlf'; file: string | null; bin: string | null }
/** `dir` is the folder beside the page, for what is under it. */
export type Placed = { id: string; path: string; dir: string; content: string }

/** One tree of pages: the live ones, or what is in the trash with the page `bin`. */
export function pageFiles(db: Db, bin: string | null = null): Placed[] {
  const rows = db.all<Row>('select id, parent, title, body as text, role, hidden, board, created, head, eol, file, bin from page where bin is ? order by created, id', bin)
  const here = new Set(rows.map((r) => r.id)), under = new Map<string | null, Row[]>()
  // One with a file name of its own goes first, so that it gets it.
  for (const r of rows.sort((a, b) => Number(b.file !== null) - Number(a.file !== null))) { const k = r.id !== bin && r.parent && here.has(r.parent) ? r.parent : null; under.set(k, [...(under.get(k) ?? []), r]) }
  const out: Placed[] = []
  const walk = (parent: string | null, dir: string) => {
    const taken = new Set<string>()
    for (const r of under.get(parent) ?? []) {
      const stem = free(taken, r.file ?? stemFor(r.title)), at = dir + stem
      out.push({ id: r.id, path: `${at}.md`, dir: at, content: formatPage({ head: headOf(r, stem), body: r.text, eol: r.eol === 'crlf' ? '\r\n' : '\n' }) })
      walk(r.id, `${at}/`)
    }
  }
  walk(null, '')
  return out
}
/** A name nothing else in the folder has, whatever its case. */
export function free(taken: Set<string>, stem: string): string {
  const low = (s: string) => s.normalize('NFC').toLowerCase()
  for (let n = 1; ; n++) { const s = n === 1 ? stem : `${stem} ${n}`; if (!taken.has(low(s))) { taken.add(low(s)); return s } }
}
/** The lines a file came with stay as they were, and only what is no longer true is written again. */
function headOf(r: Row, stem: string): string[] {
  let head = JSON.parse(r.head) as string[]
  const put = (key: string, value: string | null) => { if ((getKey(head, key) ?? null) !== value) head = setKey(head, key, value) }
  if (getKey(head, 'id') !== r.id) { put('id', r.id); put('created', r.created) }
  if (titleOf(stem, getKey(head, 'title')) !== r.title) put('title', stem === r.title ? null : r.title)
  if (r.board) put('board', r.board)
  if (!!r.hidden !== (getKey(head, 'hidden') === 'true')) put('hidden', r.hidden ? 'true' : null)
  put('meno', r.role)
  return head
}
