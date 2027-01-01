/**
 * The marks that only help an answer: a loop around something, or a number over it. They are kept as what they are about and worked out
 * from the board as it is now, so they are never on it: nothing can select, erase, save or undo them.
 */
import type { MarkOp } from '../../shared/board/ops.ts'
import { newId, type Board, type Id, type Item, type Point, type Rect } from '../../shared/board/types.ts'
import { env } from './actions.ts'
import { AGENT_INK, draft, type ItemDraft } from './commands.ts'
import { boundsOf, contains, intersects, union } from './geometry.ts'
import { boxOf } from './liveOps.ts'

const round = (v: number) => Math.round(v)
const bounds = (board: Board, id: Id): Rect => boundsOf(board.items[id]!, board, env.measurer)

/** A loop drawn by hand around some things. */
function circle(board: Board, ids: Id[], id: Id): ItemDraft[] {
  const b = union(ids.filter((x) => board.items[x]).map((x) => bounds(board, x)))
  if (!b) return []
  const rx = b.w / 2 + Math.max(16, b.w * 0.14), ry = b.h / 2 + Math.max(14, b.h * 0.2)
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2
  const points: Point[] = []
  // It starts at the top left and runs a little past where it began, the way a hand does.
  for (let i = 0; i <= 44; i++) {
    const k = i / 44, a = -2.3 + k * (Math.PI * 2 + 0.28), grow = 1 + 0.035 * Math.sin(k * 5 + 1) + 0.03 * k
    points.push({ x: round((cx + Math.cos(a) * rx * grow) * 10) / 10, y: round((cy + Math.sin(a) * ry * grow) * 10) / 10 })
  }
  return [{ id, kind: 'ink', points, style: { ink: AGENT_INK, strokeWidth: 2 } }]
}
/** A small numbered circle over something, moved along when others are already there. */
function number(board: Board, about: Id, n: number, taken: Rect[], id: Id): ItemDraft[] {
  if (!board.items[about]) return []
  // Over the box, when it is the words in one that are named.
  const own = bounds(board, about)
  const b = board.order.filter((o) => o !== about && board.items[o]!.kind !== 'text' && board.items[o]!.kind !== 'arrow').map((o) => bounds(board, o)).filter((o) => contains(o, own)).sort((p, q) => p.w * p.h - q.w * q.h)[0] ?? own
  const d = 26, groupId = `${id}g`
  const box = { x: round(b.x + b.w / 2 - d / 2), y: round(b.y - d - 10), w: d, h: d }
  while (taken.some((m) => intersects(m, box))) box.x += d + 6
  taken.push({ ...box })
  const text = { id: `${id}t`, kind: 'text' as const, at: { x: 0, y: 0 }, source: String(n), format: 'plain' as const, fontSize: 15, width: 60, style: { ink: AGENT_INK, strokeWidth: 1 }, groupId }
  const size = env.measurer.text(text)
  return [{ id, kind: 'ellipse', box, style: { ink: AGENT_INK, strokeWidth: 1.6 }, groupId }, { ...text, at: { x: box.x + (d - size.w) / 2, y: box.y + (d - size.h) / 2 } }]
}
/** For each mark, what it looks like. Nothing for one whose subject is gone. */
export function draftsOf(board: Board, marks: MarkOp[], name: (i: number) => Id = () => newId('i')): ItemDraft[][] {
  const taken: Rect[] = []
  return marks.map((m, i) => (m.op === 'circle' ? circle(board, m.ids, name(i)) : number(board, m.id, m.n, taken, name(i))))
}
/** To be shown. The names stay the same, so a mark draws itself in only once. */
export const itemsOf = (board: Board, marks: MarkOp[]): Item[] => draftsOf(board, marks, (i) => `mark${i}`).flat().map(draft)

const COUNTED = [['arrow', 'arrow', 'arrows'], ['box', 'box', 'boxes'], ['circle', 'circle', 'circles'], ['number', 'number', 'numbers'], ['line', 'line', 'lines'], ['text', 'text', 'texts']] as const
/** "2 arrows on the board": what Meno drew for a reply, or null. */
export function drewWords(board: Board, entry: string | null, marks: MarkOp[]): string | null {
  const n: Partial<Record<(typeof COUNTED)[number][0], number>> = {}
  const add = (k: (typeof COUNTED)[number][0]) => { n[k] = (n[k] ?? 0) + 1 }
  const ids = drawnFor(board, entry)
  // Only what can still be shown.
  if (marks.length) for (const m of marks) { if ((m.op === 'circle' ? m.ids : [m.id]).some((x) => board.items[x])) add(m.op) }
  else for (const id of ids) {
    const it = board.items[id]!
    if (it.kind === 'arrow') add('arrow')
    else if (it.kind === 'ink') add('line')
    else if (it.kind !== 'text') add('box')
    else if (!boxOf(board, it)) add('text')
  }
  // Many strokes are one picture.
  if ((n.line ?? 0) > 8) return 'A sketch on the board'
  const said = COUNTED.flatMap(([k, one, many]) => (n[k] ? [`${n[k]} ${n[k] === 1 ? one : many}`] : []))
  return said.length ? `${said.join(', ')} on the board` : null
}
/** What is on the board because of this ask. */
export const drawnFor = (board: Board, entry: string | null): Id[] => (entry ? board.order.filter((id) => board.items[id]!.runId === entry && board.items[id]!.createdBy === 'agent') : [])
