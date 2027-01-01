/** What the open board is doing right now. Only `board` is the document. The rest is gone when it closes. */
import { useSyncExternalStore } from 'react'
import { emptyBoard, type Board, type Endpoint, type Id, type Item, type Point, type Rect } from '../../shared/board/types.ts'
import type { Step } from '../../shared/api.ts'
import type { MarkOp } from '../../shared/board/ops.ts'
import { USER_INK } from './commands.ts'
import type { Camera } from './geometry.ts'
import { emptyHistory, type History } from './history.ts'

export type Tool = 'select' | 'pen' | 'shape' | 'text' | 'rect' | 'ellipse' | 'arrow' | 'eraser' | 'ask'
/** How the next thing they draw looks. */
export type Look = { ink: string; strokeWidth: number; fill: string | null; fontSize: number }
export type Preview =
  | { kind: 'ink'; id: Id; points: Point[] }
  /** The asking marker, which is never ink. */
  | { kind: 'ask'; points: Point[] }
  | { kind: 'erase'; ids: Id[] }
  | { kind: 'move'; ids: Id[]; dx: number; dy: number }
  /** What is being resized, or the arrow whose end is being moved, as it is now. `snapId` is what the end would stay with. */
  | { kind: 'change'; items: Item[]; snapId?: Id | null }
  | { kind: 'shape'; id: Id; shape: 'rect' | 'ellipse'; box: Rect }
  | { kind: 'arrow'; id: Id; from: Endpoint; to: Endpoint; snapId: Id | null }
  | { kind: 'marquee'; box: Rect; ids: Id[] }
export type Editing = { id: Id; isNew: boolean; kind: 'text' | 'label'; at: Point; width: number; fontSize: number; original: string; /** The box whose words these are. */ box?: Id }

/** What Meno says just above the box. `at` is when all of it was there, and 0 before that. */
export type Reply = { entry: string | null; asked: string; parts: string[]; /** What it looked at for it, such as a file. */ steps: Step[]; /** Something of it is on the board already. */ drew: boolean; at: number }
/** A stroke of the asking marker. Once it has gone with an ask, it stays only as long as the reply. */
export type Marker = { points: Point[]; sent: boolean }

export type EditorState = {
  board: Board
  history: History
  camera: Camera
  viewport: { w: number; h: number }
  selection: Id[]
  selectionDeliberate: boolean
  tool: Tool
  look: Look
  spaceHeld: boolean
  editing: Editing | null
  preview: Preview | null
  gestureActive: boolean
  /** Changes when the fonts arrive, so that text is measured and drawn again. */
  fontVersion: number
  /** Something the person should know, in a sentence. */
  notice: string | null
  /** Meno's marks that are drawing themselves in. */
  drawIds: Id[]
  /** The stroke Meno is in the middle of. The real one takes its place when it is whole. */
  liveGhost: { lines: Point[][]; width: number } | null
  reply: Reply | null
  /** Meno's marks that only help an answer. They are drawn over the board and are not on it. */
  passing: MarkOp[]
  /** The ask whose drawing is lit up, because its reply was clicked in the history. */
  lit: string | null
  marker: Marker[]
}
export const initialState = (): EditorState => ({
  board: emptyBoard(), history: emptyHistory(), camera: { pan: { x: 0, y: 0 }, zoom: 1 }, viewport: { w: 1280, h: 720 }, selection: [], selectionDeliberate: false,
  tool: 'select', look: { ink: USER_INK, strokeWidth: 2.2, fill: null, fontSize: 20 }, spaceHeld: false, editing: null, preview: null, gestureActive: false, fontVersion: 0, notice: null, drawIds: [], liveGhost: null, reply: null, passing: [], lit: null, marker: [],
})

let state = initialState()
const listeners = new Set<() => void>()
export const getState = () => state
export function setState(patch: Partial<EditorState> | ((s: EditorState) => Partial<EditorState>)): void {
  state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) }
  for (const l of listeners) l()
}
export function subscribe(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
export function useEditor<T>(selector: (s: EditorState) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state))
}
export function resetStore(): void {
  state = initialState()
  for (const l of listeners) l()
}
export const viewportWorld = (s: EditorState = state): Rect => ({ x: -s.camera.pan.x / s.camera.zoom, y: -s.camera.pan.y / s.camera.zoom, w: s.viewport.w / s.camera.zoom, h: s.viewport.h / s.camera.zoom })
