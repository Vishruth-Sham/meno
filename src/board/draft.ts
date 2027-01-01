/** What this browser keeps of a board that could not be saved in time. Only what changed, so that a large board fits too. */
import { mergeBoards } from '../../shared/board/merge.ts'
import { emptyBoard, parseBoard, type Board, type Id, type Item } from '../../shared/board/types.ts'

/** `base` is the revision it started from. `page` is where the board belongs, for one that has never been saved. */
export type Draft = { base: number; page?: string; items: Record<Id, Item>; gone: Id[]; order: Id[]
  /** All of it, as it was once kept. */
  board?: Board }

/** `before`: what was already kept, when the board has not been read yet. */
export function draftFrom(base: Board | null, board: Board, page: string, before: Draft | null = null): Draft {
  const was = before?.board?.items ?? before?.items ?? {}
  const items = { ...was, ...Object.fromEntries(board.order.flatMap((id) => (board.items[id] === base?.items[id] ? [] : [[id, board.items[id]!]]))) }
  return { base: before?.base ?? base?.revision ?? 0, page, items, gone: [...(before?.gone ?? []), ...(base?.order ?? []).filter((id) => !board.items[id])], order: [...(before?.board?.order ?? before?.order ?? []), ...board.order.filter((id) => !was[id])] }
}
export function readDraft(raw: string | null): Draft | null {
  try {
    const d = JSON.parse(raw ?? 'null') as Partial<Draft> | null
    if (!d) return null
    const page = typeof d.page === 'string' ? { page: d.page } : {}
    if (d.board) { const got = parseBoard(d.board); return got.ok ? { base: Number(d.base), ...page, items: got.board.items, gone: [], order: got.board.order, board: got.board } : null }
    return d.items && Array.isArray(d.gone) && Array.isArray(d.order) ? { base: Number(d.base), ...page, items: d.items, gone: d.gone, order: d.order } : null
  } catch { return null }
}
/** The board with the draft in it: the very same one when that adds nothing, and null when the two do not make a board. */
export function joined(id: Id, d: Draft, held: Board | null): Board | null {
  const on = held ?? { ...emptyBoard(), id }
  // One that was kept whole also says what was taken away, as long as nothing else has changed since.
  const gone = new Set(d.board && d.base === on.revision ? on.order.filter((x) => !d.items[x]) : d.gone)
  const items: Record<Id, Item> = {}
  // What was changed again after the draft was made stands as it is now.
  for (const x of on.order) { const now = on.items[x]!, mine = d.items[x]; if (mine && mine.modifiedRev >= now.modifiedRev) items[x] = mine; else if (!gone.has(x) || now.modifiedRev > d.base) items[x] = now }
  for (const x of d.order) if (!on.items[x] && d.items[x]) items[x] = d.items[x]
  const order = [...new Set([...d.order, ...on.order])].filter((x) => items[x]), here = order.filter((x) => on.items[x])
  // Several changes may have been made since, and none may be newer than the board it is in.
  const revision = Math.max(on.revision, ...Object.values(items).map((i) => i.modifiedRev))
  const mine: Board = { ...on, revision, items, order: [...on.order.filter((x) => items[x]), ...order.filter((x) => !on.items[x])] }
  if (here.length === on.order.length && order.length === on.order.length && order.every((x) => JSON.stringify(items[x]) === JSON.stringify(on.items[x]))) return on
  try { const got = parseBoard(mergeBoards(on, mine, on)); return got.ok ? got.board : null } catch { return null }
}
