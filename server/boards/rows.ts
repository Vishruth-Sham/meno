/** Drawings in the database: one row for each thing on them. Callers are inside a transaction. */
import { labels } from '../../shared/board/digest.ts'
import { MAX_RECENT_CHANGES, SCHEMA_VERSION, parseBoard, type Board, type ChangeRecord } from '../../shared/board/types.ts'
import type { Db } from '../db.ts'
import { MenoError } from '../errors.ts'
import { boardChanged, type Hand } from '../history.ts'
import { indexBoard } from '../search.ts'

/** The page of a drawing, unless it is in the trash or nothing was ever drawn on it. */
export function pageOfBoard(db: Db, id: string): string | null {
  return db.get<{ page: string }>('select b.page from board b join page p on p.id = b.page where b.id = ? and p.bin is null', id)?.page ?? null
}
/** As it was put together, before anybody has looked whether it makes sense. */
export function rawBoard(db: Db, id: string): unknown {
  const b = db.get<{ title: string; revision: number; applied: string | null }>('select title, revision, applied from board where id = ?', id)
  if (!b) return null
  const rows = db.all<{ id: string; data: string }>('select id, data from board_item where board = ? order by z', id)
  return {
    schemaVersion: SCHEMA_VERSION, id, title: b.title, revision: b.revision,
    items: Object.fromEntries(rows.map((r) => [r.id, JSON.parse(r.data) as unknown])), order: rows.map((r) => r.id),
    ...(b.applied && { lastApplied: JSON.parse(b.applied) as unknown }), recentChanges: lately(db, id).map((c) => JSON.parse(c.data) as unknown),
  }
}
const lately = (db: Db, id: string) => db.all<{ n: number; data: string }>('select n, data from board_change where board = ? order by n desc limit ?', id, MAX_RECENT_CHANGES).reverse()
export function readBoard(db: Db, id: string): Board | null {
  const raw = rawBoard(db, id)
  if (!raw) return null
  const got = parseBoard(raw)
  if (!got.ok) throw new MenoError('CONFLICT', 'This drawing could not be read.')
  return got.board
}

/** Only what is different is written. `past` is off for a drawing that is brought in with a history of its own. */
export function writeBoard(db: Db, page: string, b: Board, by: Hand, past = true): void {
  const was = past ? readBoard(db, b.id) : null
  const applied = b.lastApplied ? JSON.stringify(b.lastApplied) : null
  if (was) boardChanged(db, b.id, was, b, { made: null, at: new Date().toISOString(), by })
  db.run('insert into board(id, page, title, revision, applied) values (?, ?, ?, ?, ?) on conflict(id) do update set title = excluded.title, revision = excluded.revision, applied = excluded.applied', b.id, page, b.title, b.revision, applied)
  const had = new Map(db.all<{ id: string; z: number; data: string }>('select id, z, data from board_item where board = ?', b.id).map((r) => [r.id, r]))
  for (const [z, id] of b.order.entries()) {
    const data = JSON.stringify(b.items[id]), old = had.get(id)
    had.delete(id)
    if (old?.z !== z || old.data !== data) db.run('insert into board_item(board, id, z, data) values (?, ?, ?, ?) on conflict(board, id) do update set z = excluded.z, data = excluded.data', b.id, id, z, data)
  }
  for (const id of had.keys()) db.run('delete from board_item where board = ? and id = ?', b.id, id)
  changes(db, b.id, b.recentChanges)
  words(db, b)
}
/** A drawing carries its last changes with it. All of them are kept here, so what comes in is added to what is there. */
function changes(db: Db, id: string, now: ChangeRecord[]): void {
  const had = lately(db, id), next = now.map((c) => JSON.stringify(c))
  let from = 0
  while (from < had.length && had.slice(from).some((c, i) => c.data !== next[i])) from++
  if (from === had.length && next.length) for (const c of had) db.run('delete from board_change where n = ?', c.n)
  for (const c of next.slice(had.length - from)) db.run('insert into board_change(board, data) values (?, ?)', id, c)
}
/** So that a search for the words on it finds its page. */
export const words = (db: Db, b: Board): void => indexBoard(db, b.id, { me: labels(b, 'human'), meno: labels(b, 'agent') })
