/** Two tabs changed one board. Both sets of changes are kept, item by item. */
import { checkInvariants, type Board, type Endpoint, type Id, type Item, type Point } from './types.ts'

const same = (a: Item | undefined, b: Item | undefined): boolean => a === b || JSON.stringify(a) === JSON.stringify(b)

/** `base` is what `mine` started from. Where both changed the same item, mine stands: it is the one being looked at. */
export function mergeBoards(base: Board | null, mine: Board, theirs: Board): Board {
  const items: Record<Id, Item> = {}
  const ids = [...theirs.order, ...mine.order.filter((id) => !theirs.items[id])]
  for (const id of ids) {
    const was = base?.items[id], m = mine.items[id], t = theirs.items[id]
    // Without the start there is no telling what was taken away, so nothing is.
    const pick = !base ? (m && t ? (m.modifiedRev >= t.modifiedRev ? m : t) : m ?? t) : same(m, was) ? t : m
    if (pick) items[id] = pick
  }
  // An arrow may be left pointing at something the other tab took away. It stays, and ends where that was.
  const spot = (id: Id): Point => {
    const i = base?.items[id] ?? mine.items[id] ?? theirs.items[id]
    return !i || i.kind === 'arrow' ? { x: 0, y: 0 } : i.kind === 'text' ? i.at : i.kind === 'ink' ? i.points[0]! : { x: i.box.x + i.box.w / 2, y: i.box.y + i.box.h / 2 }
  }
  const fix = (e: Endpoint): Endpoint => (e.type === 'point' || items[e.itemId] ? e : { type: 'point', p: spot(e.itemId) })
  for (const [id, it] of Object.entries(items)) if (it.kind === 'arrow') items[id] = { ...it, from: fix(it.from), to: fix(it.to) }
  const kept = (list: Id[]) => list.filter((id) => items[id])
  const revision = Math.max(mine.revision, theirs.revision) + 1
  const next: Board = { ...theirs, revision, items, order: kept(ids), recentChanges: theirs.recentChanges }
  checkInvariants(next)
  return next
}
