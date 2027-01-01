/** The open board and its file: every change is saved, and changes made in another tab are put together with these. */
import type { BoardData, ServerEvent } from '../../shared/api.ts'
import { mergeBoards } from '../../shared/board/merge.ts'
import { emptyBoard, parseBoard, type Board } from '../../shared/board/types.ts'
import { ApiError, TAB, api } from '../api.ts'
import { draftFrom, joined, readDraft, type Draft } from './draft.ts'
import { commitEditing, env, fitClear, hooks } from './actions.ts'
import { renderCrop } from './crop.ts'
import { stopDrawing } from './draw.ts'
import { boundsOfMany, pad, type Camera } from './geometry.ts'
import { finishGesture } from './pointer.ts'
import { emptyHistory } from './history.ts'
import { forget } from './scene.ts'
import { getState, initialState, setState } from './store.ts'

const SAVE_MS = 400, PICTURE_MS = 4000
const KEY = 'meno.board.', VIEW = 'meno.view.'
/** Each tab keeps its own, so that two with the same board open do not take each other's away. */
const key = (id: string) => `${KEY}${id}~${TAB}`
/** All that is kept of one board, also from before there was one for each tab. */
const keptOf = (id: string): { key: string; raw: string; draft: Draft }[] => {
  try { return Object.keys(localStorage).filter((k) => k === `${KEY}${id}` || k.startsWith(`${KEY}${id}~`)).flatMap((k) => { const raw = localStorage.getItem(k), draft = readDraft(raw); return raw && draft ? [{ key: k, raw, draft }] : [] }) } catch { return [] }
}
/** Something newer may have been kept in the meantime. That stays. */
const drop = (all: { key: string; raw: string }[]): void => { try { for (const k of all) if (localStorage.getItem(k.key) === k.raw) localStorage.removeItem(k.key) } catch { /* It is sent once more, which changes nothing. */ } }

/** Boards that have been left and are still being saved. */
const closing = new Map<string, Promise<void>>()
/** Boards that are open here. They save themselves. */
const here = new Set<string>()

/**
 * Drawings this browser still keeps, because the tab was gone before they reached the file. They are saved now, whether or
 * not their board is opened again. Whatever cannot be saved stays here for the next time.
 */
export function sendDrafts(): void {
  let ids: Set<string>
  try { ids = new Set(Object.keys(localStorage).filter((k) => k.startsWith(KEY)).map((k) => k.slice(KEY.length).split('~')[0]!)) } catch { return }
  for (const id of ids) {
    if (here.has(id) || closing.has(id)) continue
    // Opened meanwhile, it waits for this, so that it does not begin without it.
    const done = sendDraft(id).catch(() => {}).finally(() => { if (closing.get(id) === done) closing.delete(id) })
    closing.set(id, done)
  }
}
async function sendDraft(id: string): Promise<void> {
  const all = keptOf(id)
  if (!all.length) return
  for (let tries = 0; tries < 4; tries++) {
    const held = await api.board(id), page = held?.page ?? all.find((k) => k.draft.page)?.draft.page, { board, used } = withKept(id, all, held?.board ?? null)
    if (!page || !board) return
    if (board !== held?.board) {
      try { await api.saveBoard(id, page, board, held?.board.revision ?? 0) } catch (e) { if (e instanceof ApiError && e.code === 'STALE') continue; throw e }
    }
    drop(used)
    return
  }
}
/** The board with everything that was kept in it. One that does not go with it is left where it is. */
function withKept(id: string, all: ReturnType<typeof keptOf>, held: Board | null): { board: Board | null; used: typeof all } {
  let board = held
  const used: typeof all = []
  for (const k of all) { const next = joined(id, k.draft, board); if (next) { board = next; used.push(k) } }
  return { board, used }
}

export class BoardFile {
  /** What the server has. */
  private base: Board | null = null
  private timer = 0
  private later = 0
  private saving: Promise<void> | null = null
  private closed = false
  private ready = false
  private drawnRev = -1
  /** The board as this file last saw it: once closed, the store holds another one. */
  private last: Board = emptyBoard()
  /** What this browser still kept from before. */
  private before: Draft | null = null

  constructor(private readonly id: string, private readonly page: string, private readonly trouble: (m: string | null) => void) {
    setState({ ...initialState(), viewport: getState().viewport, look: getState().look, board: { ...emptyBoard(), id } })
    forget()
    hooks.changed = () => this.changed()
    hooks.stop = stopDrawing
    here.add(id)
    this.before = this.draft()
  }
  async open(): Promise<void> {
    // Left and opened again at once: what was drawn is on its way to the file.
    await closing.get(this.id)
    const got = await this.fetch()
    if (!got.here) return
    this.base = got.held?.board ?? null
    let board = this.base ?? { ...emptyBoard(), id: this.id }
    const kept = withKept(this.id, keptOf(this.id), this.base)
    if (kept.used.length) board = kept.board ?? board
    // Something may have been drawn before the file was there.
    const early = getState().board
    if (early.order.length) board = mergeBoards(null, early, board)
    setState({ board, history: emptyHistory() })
    this.ready = true
    this.fit()
    if (board !== this.base && board.order.length + (this.base?.order.length ?? 0)) this.changed()
    // What was kept had reached the file after all.
    else if (kept.used.length && board === this.base) this.keepRest()
    // From here on it is in what this tab keeps.
    if (board === this.base || this.draft()) drop(kept.used.filter((k) => k.key !== key(this.id)))
  }
  /** Until it is there, however long the server is away. What is drawn meanwhile is kept in this browser. */
  private async fetch(): Promise<{ here: true; held: BoardData } | { here: false }> {
    for (let failed = false; !this.closed;) {
      try {
        const held = await api.board(this.id)
        if (this.closed) break
        if (failed) this.trouble(null)
        return { here: true, held }
      } catch (e) {
        if (this.closed) break
        this.trouble((e as Error).message)
        // One that cannot be read will not be readable in a moment.
        if (e instanceof ApiError && ['CONFLICT', 'NOT_FOUND', 'BAD_REQUEST'].includes(e.code)) throw e
        failed = true
        await new Promise((r) => setTimeout(r, 1500))
      }
    }
    return { here: false }
  }
  /** Everything in view above the box, and never larger than life. */
  private fit(): void {
    const { board } = getState()
    const b = boundsOfMany(board.order, board, env.measurer)
    // After a reload it is looked at as it was.
    let seen: Camera | null = null
    try { seen = JSON.parse(sessionStorage.getItem(VIEW + this.id) ?? 'null') as Camera | null; sessionStorage.removeItem(VIEW + this.id) } catch { /* Then all of it is shown. */ }
    if (seen) setState({ camera: seen })
    else if (b) setState({ camera: fitClear(b, 1) })
  }
  private changed(): void {
    if (this.closed) return
    if (!this.ready) { if (this.mine.order.length) this.keep(draftFrom(null, this.mine, this.page, this.before)); return }
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => void this.save().catch(() => {}), SAVE_MS)
    // A tab can be gone from one moment to the next, so it is kept here until it is in the file.
    this.keepRest()
  }
  private get mine(): Board { const { board } = getState(); if (!this.closed && board.id === this.id) this.last = board; return this.last }
  private get dirty(): boolean { const board = this.mine; return this.ready && board !== this.base && (!!this.base || board.order.length > 0) }
  private save(): Promise<void> {
    return (this.saving ??= this.put().finally(() => { this.saving = null }))
  }
  private async put(): Promise<void> {
    clearTimeout(this.timer)
    for (let tries = 0; this.dirty; tries++) {
      const board = this.mine
      try {
        await api.saveBoard(this.id, this.page, board, this.base?.revision ?? 0)
        this.base = board
        this.keepRest()
        this.trouble(null)
      } catch (e) {
        if (e instanceof ApiError && e.code === 'STALE' && tries < 6) { this.join((e.reply as { board: Board | null }).board); continue }
        this.keep(draftFrom(this.base, board, this.page))
        this.trouble(`Not saved. ${(e as Error).message}`)
        // It is tried again, as long as the board is open.
        if (!this.closed && !(e instanceof ApiError && e.code === 'NOT_FOUND')) this.timer = window.setTimeout(() => void this.save().catch(() => {}), 3000)
        throw e
      }
    }
    if (!this.closed) { clearTimeout(this.later); this.later = window.setTimeout(() => void this.picture(), PICTURE_MS) }
  }
  /** The file has moved on. */
  private join(raw: Board | null): void {
    const got = raw ? parseBoard(raw) : null
    const theirs = got?.ok ? got.board : null
    const { mine } = this
    const next = !theirs ? mine : this.dirty ? mergeBoards(this.base, mine, theirs) : theirs
    this.base = theirs
    if (this.closed) { this.last = next; return }
    setState((s) => ({ board: next, selection: s.selection.filter((id) => next.items[id]) }))
  }
  /** Something happened to a board, perhaps this one, in another tab. */
  event(e: ServerEvent): void {
    const mine = e.type === 'board' && e.id === this.id && e.tab !== TAB && e.revision !== this.base?.revision
    if (!this.ready || (!mine && e.type !== 'hello')) return
    void api.board(this.id).then((got) => {
      if (this.closed || this.saving || !got || got.board.revision === this.base?.revision) return
      this.join(got.board)
      this.changed()
    }, () => {})
  }
  async flush(leaving = false): Promise<void> {
    // What is still under the pen would go with the page.
    if (!this.closed && leaving) finishGesture()
    if (!this.closed && getState().editing) commitEditing()
    if (!this.closed && leaving && this.ready) try { sessionStorage.setItem(VIEW + this.id, JSON.stringify(getState().camera)) } catch { /* Only the view is lost. */ }
    if (!this.dirty) return
    if (leaving) {
      // A closing tab may not get its answer, so a copy stays here until the board is opened again.
      const board = this.mine
      this.keep(draftFrom(this.base, board, this.page))
      void api.saveBoard(this.id, this.page, board, this.base?.revision ?? 0, true).then(() => { this.base = board; this.keepRest() }, () => {})
      return
    }
    await this.save()
    if (this.dirty) await this.save()
  }
  /** What the board looks like, for the models of a later day. */
  private async picture(): Promise<void> {
    const { board } = getState()
    const b = boundsOfMany(board.order, board, env.measurer)
    if (this.closed || !b || board.revision === this.drawnRev) return
    this.drawnRev = board.revision
    try { await api.boardPicture(this.id, (await renderCrop(board, board.order, pad(b, 24), { scaleCap: 1, annotate: false })).pngBase64) } catch { /* The next change makes another. */ }
  }
  /** What is not in the file yet. */
  private keepRest(): void { this.keep(this.dirty ? draftFrom(this.base, this.mine, this.page) : null) }
  private draft(): Draft | null { try { return readDraft(localStorage.getItem(key(this.id))) } catch { return null } }
  private keep(d: Draft | null): void {
    try { if (d) localStorage.setItem(key(this.id), JSON.stringify(d)); else localStorage.removeItem(key(this.id)) } catch { /* The disk is what counts. */ }
  }
  async close(): Promise<void> {
    const done = this.flush().catch(() => {})
    this.closed = true
    clearTimeout(this.later)
    closing.set(this.id, done)
    here.delete(this.id)
    await done
    if (closing.get(this.id) === done) closing.delete(this.id)
    clearTimeout(this.timer)
    // Left before it was there, or while it could not be saved.
    if (!here.has(this.id)) sendDrafts()
  }
}
