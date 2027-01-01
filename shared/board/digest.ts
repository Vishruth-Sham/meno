/** A board in words: its labels, boxes and arrows, with ids. Search and every model read this, never the file. */
import type { Board, Id, Item } from './types.ts'

/** The one box a text is grouped with, which it is the label of. */
export function boxAround(board: Board, it: Item): Id | null {
  if (it.kind !== 'text' || !it.groupId) return null
  const shapes = board.order.filter((id) => { const o = board.items[id]!; return o.groupId === it.groupId && (o.kind === 'rect' || o.kind === 'ellipse') })
  return shapes.length === 1 ? shapes[0]! : null
}
const at = (it: Item): { x: number; y: number } => (it.kind === 'text' ? it.at : it.kind === 'ink' ? it.points[0]! : it.kind === 'arrow' ? { x: 0, y: 0 } : it.box)
const clean = (t: string): string => t.replace(/\s+/g, ' ').trim()

/** The words on a board and nothing else, in reading order. */
export function labels(board: Board, by?: Item['createdBy']): string[] {
  const texts = board.order.map((id) => board.items[id]!).filter((i) => i.kind === 'text' && (!by || i.createdBy === by)).sort((a, b) => at(a).y - at(b).y || at(a).x - at(b).x)
  const arrows = board.order.flatMap((id) => { const i = board.items[id]!; return i.kind === 'arrow' && i.label && (!by || i.createdBy === by) ? [i.label] : [] })
  return [...texts.map((t) => clean(t.kind === 'text' ? t.source : '')), ...arrows.map(clean)].filter(Boolean)
}

export function digest(board: Board): string {
  const items = board.order.map((id) => board.items[id]!)
  const labelOf = new Map<Id, string>()
  for (const t of items) { const box = boxAround(board, t); if (box && t.kind === 'text') labelOf.set(box, clean(t.source)) }
  // A word written over a box that was drawn separately names it too.
  for (const t of items) {
    if (t.kind !== 'text' || boxAround(board, t)) continue
    const home = items.filter((b) => (b.kind === 'rect' || b.kind === 'ellipse') && t.at.x >= b.box.x && t.at.y >= b.box.y && t.at.x <= b.box.x + b.box.w && t.at.y <= b.box.y + b.box.h && !labelOf.has(b.id)).at(-1)
    if (home) labelOf.set(home.id, clean(t.source))
  }
  const named = new Set(labelOf.values())
  const name = (id: Id): string => labelOf.get(id) ?? (board.items[id]?.kind === 'text' ? clean((board.items[id] as { source: string }).source) : 'something without a name')
  const by = (i: Item) => (i.createdBy === 'agent' ? ', drawn by Meno' : '')
  const lines: string[] = []
  const sorted = [...items].sort((a, b) => at(a).y - at(b).y || at(a).x - at(b).x)
  for (const i of sorted) {
    if (i.kind === 'rect' || i.kind === 'ellipse') lines.push(`[${i.id}] ${i.kind === 'rect' ? 'box' : 'oval'} "${labelOf.get(i.id) ?? ''}"${by(i)}`)
    else if (i.kind === 'text' && !boxAround(board, i) && !named.has(clean(i.source))) lines.push(`[${i.id}] words "${clean(i.source)}"${by(i)}`)
  }
  const end = (e: Extract<Item, { kind: 'arrow' }>['from']) => (e.type === 'point' ? 'a loose end' : e.type === 'onArrow' ? 'another arrow' : `"${name(e.itemId)}"`)
  for (const i of items) if (i.kind === 'arrow') lines.push(`[${i.id}] arrow from ${end(i.from)} to ${end(i.to)}${i.label ? ` saying "${clean(i.label)}"` : ''}${by(i)}`)
  const strokes = items.filter((i) => i.kind === 'ink')
  if (strokes.length) lines.push(`${strokes.length} stroke${strokes.length > 1 ? 's' : ''} drawn by hand`)
  return lines.join('\n')
}
