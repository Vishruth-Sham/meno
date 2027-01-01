/** The drawings. Each belongs to a page and goes wherever that goes. */
import fs from 'node:fs'
import path from 'node:path'
import { digest } from '../../shared/board/digest.ts'
import type { LiveOp } from '../../shared/board/ops.ts'
import { parseBoard, type Board } from '../../shared/board/types.ts'
import { MenoError } from '../errors.ts'
import { boardAt, versions, type Drawing, type Version } from '../history.ts'
import { newId } from '../ids.ts'
import type { Store } from '../store.ts'
import { pageOfBoard, readBoard, writeBoard } from './rows.ts'

const ID = /^b_\w{1,60}$/
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47])
export type Held = { page: string; board: Board }

type Undrawn = { ops: LiveOp[]; run?: string }
export class Boards {
  constructor(private readonly store: Store) {}

  /** What was drawn on a new board from a chat, until a tab says that all of it is on there: whoever asked for it may have left, or reloaded. */
  private readonly coming = new Map<string, Undrawn>()
  /** The tab that puts it there. Only one does, for as long as it is open. */
  private readonly by = new Map<string, string>()
  private waits(): Record<string, Undrawn> { return Object.fromEntries(Object.entries((this.store.setting('undrawn') as Record<string, Undrawn | LiveOp[]> | null) ?? {}).map(([id, x]) => [id, Array.isArray(x) ? { ops: x } : x])) }
  /** `run`: the line it is drawn for, when there is something on the board already. */
  begins(id: string, run?: string): (op: LiveOp) => void { const at: Undrawn = { ops: [], ...(run && { run }) }; this.coming.set(id, at); return (op) => { at.ops.push(op) } }
  /** All of it has come. */
  async came(id: string): Promise<void> {
    const at = this.coming.get(id)
    if (at?.ops.length) await this.store.change(() => this.store.keepSetting('undrawn', { ...this.waits(), [id]: at }))
    this.coming.delete(id)
  }
  /** What has still to be put on it, for the tab that will do that. `over`: there is no more of it to come. Null when nothing has. */
  undrawn(id: string, tab: string): (Undrawn & { over: boolean }) | { taken: true } | null {
    this.find(id)
    const kept = this.waits()[id], at = kept ?? this.coming.get(id)
    if (!at) return null
    const by = this.by.get(id)
    if (by && by !== tab && this.store.tabs.has(by)) return { taken: true }
    this.by.set(id, tab)
    return { ...at, over: !!kept }
  }
  async drawn(id: string): Promise<void> {
    this.find(id)
    this.by.delete(id)
    if (this.waits()[id]) await this.store.change(() => { const { [id]: _, ...rest } = this.waits(); this.store.keepSetting('undrawn', rest) })
  }

  private find(id: string): string | null {
    if (!ID.test(id)) throw new MenoError('BAD_REQUEST', 'That is not a drawing.')
    return pageOfBoard(this.store.db, id)
  }
  /** Null for a board nothing has been drawn on yet. One that cannot be read is never written over. */
  read(id: string): Held | null {
    const page = this.find(id)
    if (!page) return null
    return { page, board: readBoard(this.store.db, id)! }
  }
  /** What was on it before, newest first, and one of those. */
  versions(id: string): Version[] { return this.find(id) ? versions(this.store.db, id) : [] }
  version(id: string, n: number): Drawing {
    const now = this.read(id)
    if (!now) throw new MenoError('NOT_FOUND', 'That drawing is not here any more.')
    return boardAt(this.store.db, id, n, now.board)
  }
  /** `base` is the revision the tab started from. If the drawing has moved on, the tab gets it back and puts the two together. */
  async save(id: string, page: string, raw: unknown, base: number, tab: string | null): Promise<{ revision: number }> {
    const got = parseBoard(raw)
    if (!got.ok || got.board.id !== id) throw new MenoError('BAD_REQUEST', 'That drawing could not be saved.')
    const { board } = got
    return this.store.change((db) => {
      const had = this.read(id)
      // It was there and is not: it is in the trash with its page.
      if (!had && (base > 0 || db.get('select 1 from board where id = ?', id))) throw new MenoError('NOT_FOUND', 'This drawing is in the trash.')
      if ((had?.board.revision ?? 0) !== base) {
        // The same save sent twice, because its answer was lost.
        if (had && had.board.revision === board.revision && JSON.stringify(had.board.items) === JSON.stringify(board.items)) return { revision: board.revision }
        throw new MenoError('STALE', 'This drawing has changed since it was opened.', { board: had?.board ?? null })
      }
      if (!had && !this.store.has(page)) throw new MenoError('NOT_FOUND', 'That page is not here any more.')
      const at = had?.page ?? page
      writeBoard(db, at, board, 'me')
      db.after(() => this.store.tabs.all({ type: 'board', id, revision: board.revision, tab }))
      return { revision: board.revision }
    })
  }
  /** "Merge Heads into Attention": the whiteboard becomes a drawing in the page, and nothing on it changes.
   *  The page gets a copy and the whiteboard goes to the trash with its own, so taking it out again never makes two of one drawing. */
  async merge(whiteboard: string, page: string, entry: string | null = null): Promise<void> {
    const board = this.store.boardOf(whiteboard)
    if (!board || whiteboard === page) throw new MenoError('BAD_REQUEST', 'That is not a whiteboard.')
    const title = this.store.read(whiteboard).title, to = this.store.read(page).title
    const text = this.store.read(whiteboard).text.trim()
    const as = newId('b')
    const block = `![${title.replace(/[[\]\n]/g, ' ')}](board:${as})${text ? `\n\n${text}` : ''}`
    await this.store.act(`Merged ${title || 'a whiteboard'} into ${to || 'a page'}`, page, [
      ...(this.find(board) ? [{ op: 'copy_drawing' as const, page, from: whiteboard, board, as }] : []),
      { op: 'edit', page, edit: { kind: 'append_note', text: block } },
      { op: 'trash', page: whiteboard },
    ], entry)
  }
  private thumb(id: string): string { return path.join(this.store.root, 'cache', 'thumbs', `${id}.png`) }
  picture(id: string, png: string): Promise<void> {
    const bytes = Buffer.from(png, 'base64')
    if (!bytes.subarray(0, 4).equals(PNG)) throw new MenoError('BAD_REQUEST', 'That is not a picture.')
    return this.store.change(() => {
      if (!this.find(id)) throw new MenoError('NOT_FOUND', 'That drawing is not here any more.')
      // It can be made again at any time, so it is not in the database.
      fs.mkdirSync(path.dirname(this.thumb(id)), { recursive: true })
      fs.writeFileSync(this.thumb(id), bytes)
    })
  }
  pictureOf(id: string): string | null { return fs.existsSync(this.thumb(id)) ? fs.readFileSync(this.thumb(id)).toString('base64') : null }
  /** What a model or a search reads of it. */
  digest(id: string): string { const b = this.read(id)?.board; return b ? digest(b) : '' }
}
