/** Who shows a picture of a whiteboard hears when it has changed. */
const shown = new Map<string, Set<() => void>>()
export const drawn = (board: string): void => { for (const f of shown.get(board) ?? []) f() }
export function onDrawing(board: string, f: () => void): () => void {
  const all = shown.get(board) ?? new Set()
  shown.set(board, all.add(f))
  return () => { all.delete(f); if (!all.size) shown.delete(board) }
}
