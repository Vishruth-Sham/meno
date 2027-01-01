/**
 * The conversations on a page or a board, never in its text. Parts that are not known
 * here are kept, so what a later phase writes survives.
 */
import { z } from 'zod'
import { IdSchema } from '../shared/board/base.ts'
import { MarkOpSchema } from '../shared/board/ops.ts'
import type { Db } from './db.ts'
import { MenoError } from './errors.ts'
import { indexTurn } from './search.ts'

const Turn = z.looseObject({
  id: z.string(),
  by: z.enum(['me', 'meno']),
  text: z.union([z.string(), z.array(z.string())]),
  at: z.string(),
  /** The entry this came in as, or the one it answers. */
  entry: z.string().optional(),
  /** Meno's: what kind of reply it is, the question it is about, and the graded moment it answers. */
  move: z.string().optional(),
  exercise: z.string().nullable().optional(),
  event: z.string().nullable().optional(),
  /** Meno's: the exercise this reply leaves open. */
  asks: z.string().nullable().optional(),
  /** Meno's: the learner card and the teacher moves on offer when it was written, so "why did you say that?" has an answer. */
  card: z.unknown().optional(),
  offered: z.array(z.string()).optional(),
  /** Meno's: what it marked on a board to help this answer. It is never on the board itself. */
  marks: z.object({ board: IdSchema, ops: z.array(MarkOpSchema) }).optional().catch(undefined),
  /** What stands with it besides its words, such as what was changed. With theirs: what they highlighted in a PDF. */
  bits: z.array(z.looseObject({ kind: z.string() })).optional(),
  /** Meno's: what it did on the way to this reply. */
  steps: z.array(z.object({ text: z.string(), state: z.enum(['on', 'done', 'failed', 'stopped']), at: z.number() })).optional().catch(undefined),
  /** Theirs: so many lines from another AI, whose words are not kept. */
  pasted: z.number().optional(),
  removed: z.boolean().optional(),
  /** Theirs: the page of the lesson that was in view when they wrote it, by its heading. */
  section: z.string().optional(),
})
const Thread = z.looseObject({
  id: z.string(),
  anchor: z.looseObject({ after: z.string(), quote: z.string().optional(), before: z.string().optional(), heading: z.string().optional() }),
  session: z.string().nullable(),
  pending: z.looseObject({ kind: z.string(), payload: z.unknown(), expires: z.string() }).nullable(),
  turns: z.array(Turn),
})
export const Side = z.looseObject({ v: z.literal(1), threads: z.array(Thread) })
export type Side = z.infer<typeof Side>
export type Turn = z.infer<typeof Turn>
export type Thread = z.infer<typeof Thread>

type Row = { n: number; place: number; data: string }
/** The threads of a page, or, with null, the one chat with this id that is on no page. */
const threadsOf = (db: Db, page: string | null, chat = '') => db.all<Row & { id: string }>('select n, id, place, data from thread where page is ?1 and (?1 is not null or id = ?2) order by place, n', page, chat)
const turnsOf = (db: Db, page: string | null, chat = '') => db.all<Row & { thread: number }>('select u.n, u.thread, u.place, u.data from turn u join thread t on t.n = u.thread where t.page is ?1 and (?1 is not null or t.id = ?2) order by u.thread, u.place, u.n', page, chat)

export function readSide(db: Db, page: string | null, chat = ''): Side {
  const turns = new Map<number, unknown[]>()
  for (const u of turnsOf(db, page, chat)) { const list = turns.get(u.thread); if (list) list.push(JSON.parse(u.data)); else turns.set(u.thread, [JSON.parse(u.data)]) }
  const side = Side.safeParse({ v: 1, threads: threadsOf(db, page, chat).map((t) => ({ id: t.id, ...(JSON.parse(t.data) as object), turns: turns.get(t.n) ?? [] })) })
  if (!side.success) throw new MenoError('CONFLICT', 'The conversations on this page could not be read.')
  return side.data
}
/** Where a conversation in which Meno gets to know them is kept until they save it. While it is there, what was said in it is in no list and is not found. */
export const UNSAVED = '.meno/local/setups/'
/** For a query: this page is not such a conversation. */
export const saved = (page: string): string => `not exists (select 1 from blob where blob.id = '${UNSAVED}' || ${page} || '.json')`
/** Put these conversations in the place of the ones that are there. Only what is different is written. */
export function writeSide(db: Db, page: string | null, next: Pick<Side, 'threads'>, chat = ''): void {
  const had = threadsOf(db, page, chat), said = turnsOf(db, page, chat)
  for (const [place, { id, turns, ...rest }] of next.threads.entries()) {
    const data = JSON.stringify(rest), i = had.findIndex((t) => t.id === id), was = i < 0 ? null : had.splice(i, 1)[0]!
    if (was && (was.place !== place || was.data !== data)) db.run('update thread set place = ?, data = ? where n = ?', place, data, was.n)
    const thread = was?.n ?? db.run('insert into thread(id, page, place, data) values (?, ?, ?, ?)', id, page, place, data)
    const old = new Map<string, Row[]>()
    for (const u of said) if (u.thread === thread) { const k = (JSON.parse(u.data) as { id: string }).id; old.set(k, [...(old.get(k) ?? []), u]) }
    for (const [at, u] of turns.entries()) {
      const text = JSON.stringify(u), same = old.get(u.id)?.shift()
      if (same && same.data === text) { if (same.place !== at) db.run('update turn set place = ? where n = ?', at, same.n); continue }
      if (same) db.run('update turn set place = ?, data = ? where n = ?', at, text, same.n)
      indexTurn(db, same?.n ?? db.run('insert into turn(thread, place, data) values (?, ?, ?)', thread, at, text), u.by, findable(u))
    }
    for (const u of [...old.values()].flat()) dropTurn(db, u.n)
  }
  for (const t of had) { for (const u of said) if (u.thread === t.n) dropTurn(db, u.n); db.run('delete from thread where n = ?', t.n) }
}
const dropTurn = (db: Db, n: number): void => { indexTurn(db, n, 'me', null); db.run('delete from turn where n = ?', n) }
/** A list to look over is not something that was said, and what was taken away is not found. */
const findable = (u: Turn): string | null => (u.removed || typeof u.listRef === 'string' ? null : Array.isArray(u.text) ? u.text.join('\n\n') : u.text)
