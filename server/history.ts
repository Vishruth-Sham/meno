/**
 * Earlier versions of pages and drawings. A row holds the state before a change: as what turns the state after it back
 * into it, or whole every so often, so that going back never has to replay many. It is written together with the change.
 */
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import { diffChange } from '../shared/merge.ts'
import { applyChanges, type Change } from '../shared/pageOps.ts'
import type { Board, Item } from '../shared/board/types.ts'
import type { Db } from './db.ts'
import { MenoError } from './errors.ts'
import { hashOf } from './ids.ts'

/** Who made the change that ended a version: the person typing, Meno, something that was asked for, or whoever it was before there was a database. */
export type Hand = 'me' | 'meno' | 'action' | 'git'
/** `made` is when that state came to be, `at` when it was changed. */
export type Version = { n: number; made: string | null; at: string; by: Hand }
type Row = Version & { whole: number; hash: string; data: Uint8Array }

/** Saves of what somebody is typing are one version, as long as nothing else comes in between. */
const SITTING = 10 * 60_000
const WHOLE = { page: 40, board: 200 }
const pack = (x: unknown): Uint8Array => deflateRawSync(JSON.stringify(x))
const unpack = <T>(b: Uint8Array): T => JSON.parse(inflateRawSync(b).toString('utf8')) as T

/** What a drawing looks like, without the parts that only say how it got there. */
export type Drawing = Pick<Board, 'title' | 'revision' | 'items' | 'order'>
type Back = { title?: string; revision: number; put: Record<string, Item>; drop: string[]; order?: string[] }
const drawing = ({ title, revision, items, order }: Drawing): Drawing => ({ title, revision, items, order })
const drawingHash = (d: Drawing): string => hashOf(JSON.stringify([d.title, d.revision, d.order.map((id) => d.items[id])]))

function backTo(was: Drawing, now: Drawing): Back {
  const put: Back['put'] = {}
  for (const [id, item] of Object.entries(was.items)) if (!now.items[id] || JSON.stringify(now.items[id]) !== JSON.stringify(item)) put[id] = item
  const drop = Object.keys(now.items).filter((id) => !was.items[id])
  const left = now.order.filter((id) => was.items[id])
  return { revision: was.revision, put, drop, ...(was.title !== now.title && { title: was.title }), ...(left.join() !== was.order.join() && { order: was.order }) }
}
function goBack(now: Drawing, b: Back): Drawing {
  const items = { ...now.items, ...b.put }
  for (const id of b.drop) delete items[id]
  return { title: b.title ?? now.title, revision: b.revision, items, order: b.order ?? now.order.filter((id) => items[id]) }
}

const newest = (db: Db, doc: string) => db.get<Row>('select n, made, at, by, whole, hash, data from revision where doc = ? order by n desc limit 1', doc)
const put = (db: Db, doc: string, n: number, v: Omit<Version, 'n'>, whole: boolean, hash: string, data: unknown): void => {
  db.run('insert or replace into revision(doc, n, made, at, by, whole, hash, data) values (?, ?, ?, ?, ?, ?, ?, ?)', doc, n, v.made, v.at, v.by, whole ? 1 : 0, hash, pack(data))
}

/** The text of a page is about to change from one thing to another. `made` is when it was last changed. */
export function pageChanged(db: Db, id: string, was: string, now: string, v: { made: string | null; at: string; by: Hand }): void {
  if (was === now) return
  const last = newest(db, id)
  if (last && v.by === 'me' && last.by === 'me' && Date.parse(v.at) - Date.parse(last.at) < SITTING) {
    if (last.whole) return
    const old = applyChanges(was, unpack<Change[]>(last.data)), back = diffChange(now, old)
    put(db, id, last.n, last, false, last.hash, back ? [back] : [])
    return
  }
  const n = (last?.n ?? 0) + 1, whole = n % WHOLE.page === 0
  put(db, id, n, v, whole, hashOf(was), whole ? was : [diffChange(now, was)!])
}
export function boardChanged(db: Db, id: string, was: Drawing, now: Drawing, v: { made: string | null; at: string; by: Hand }): void {
  const last = newest(db, id), n = (last?.n ?? 0) + 1, whole = n % WHOLE.board === 0
  put(db, id, n, { ...v, made: v.made ?? last?.at ?? null }, whole, drawingHash(was), whole ? drawing(was) : backTo(was, now))
}

/** Newest first. What stands there now is not one of them. */
export function versions(db: Db, doc: string): Version[] {
  return db.all<Version>('select n, made, at, by from revision where doc = ? order by n desc', doc)
}
function rowsTo(db: Db, doc: string, n: number): Row[] {
  const rows = db.all<Row>('select n, made, at, by, whole, hash, data from revision where doc = ? and n >= ? and n <= coalesce((select min(n) from revision where doc = ? and n >= ? and whole = 1), 9e15) order by n desc', doc, n, doc, n)
  if (rows.at(-1)?.n !== n) throw new MenoError('NOT_FOUND', 'That version is not here.')
  return rows
}
const broken = () => new MenoError('CONFLICT', 'That version could not be put together again.')
export function pageAt(db: Db, id: string, n: number, now: string): string {
  let text = now
  const rows = rowsTo(db, id, n)
  for (const r of rows) text = r.whole ? unpack<string>(r.data) : applyChanges(text, unpack<Change[]>(r.data))
  if (hashOf(text) !== rows.at(-1)!.hash) throw broken()
  return text
}
export function boardAt(db: Db, id: string, n: number, now: Drawing): Drawing {
  let d = drawing(now)
  const rows = rowsTo(db, id, n)
  for (const r of rows) d = r.whole ? unpack<Drawing>(r.data) : goBack(d, unpack<Back>(r.data))
  if (drawingHash(d) !== rows.at(-1)!.hash) throw broken()
  return d
}
