/**
 * What an ask on a board carries, and what it may change. The same check runs on the server, before
 * an operation is sent, and in the browser, before it is carried out.
 */
import { z } from 'zod'
import { IdSchema, RectSchema } from './base.ts'
import { LIVE_LIMITS, MarkOpSchema, type LiveOp } from './ops.ts'

export const PROFILES = ['answer', 'draw', 'holes', 'trace', 'edit'] as const
export type Profile = (typeof PROFILES)[number]
/** Things code in the browser does by itself, with no model. */
export type BoardAct = 'erase' | 'clean' | 'undo' | 'redo' | 'keep' | 'note'

const n = z.number().finite()
const End = z.union([IdSchema, z.tuple([n, n])])
export const SceneItem = z.object({
  id: IdSchema,
  kind: z.enum(['ink', 'rect', 'ellipse', 'text', 'arrow']),
  /** x, y, w, h, rounded. */
  b: z.tuple([n, n, n, n]),
  text: z.string().max(LIVE_LIMITS.itemText).optional(),
  by: z.enum(['you', 'me']),
  from: End.optional(),
  to: End.optional(),
  /** The box this text sits in. */
  in: IdSchema.optional(),
  /** The corners of a stroke drawn by hand: x1,y1,x2,y2,... */
  pts: z.array(n).max(32).optional(),
})
export type SceneItem = z.infer<typeof SceneItem>
/** The board as it stood when something was asked. */
export const Scene = z.object({
  board: IdSchema,
  items: z.array(SceneItem).max(LIVE_LIMITS.items),
  omitted: z.number().int().min(0),
  view: RectSchema,
  /** What the ask is about: what they marked with the asking marker, or selected, or have the cursor on. */
  pointed: z.array(IdSchema).max(60),
  /** Whether that was the marker or a selection. The cursor alone may simply have been left there. */
  meant: z.boolean(),
  pointer: z.object({ x: n, y: n }).nullable(),
  /** The part of the board they marked. The marker is never on the board itself. */
  ring: RectSchema.nullable(),
  recent: z.array(IdSchema).max(20),
  /** What Meno circled or numbered for its last answer. It is not among the items. "Step 3" is about it. */
  marks: z.array(MarkOpSchema).max(60).optional(),
  free: z.array(RectSchema).max(8),
  /** Sent only when there is handwriting, which exists as strokes and not as words. */
  image: z.object({ world: RectSchema, width: n, height: n, png: z.string().max(LIVE_LIMITS.pngBytes * 1.4).regex(/^[A-Za-z0-9+/]+=*$/) }).nullable(),
})
export type Scene = z.infer<typeof Scene>

const ADDS: ReadonlySet<LiveOp['op']> = new Set(['box', 'text', 'table', 'arrow', 'path', 'svg', 'plot', 'graph', 'circle', 'number'])
const CHANGES: ReadonlySet<LiveOp['op']> = new Set(['edit', 'move', 'delete'])
export type Known = {
  /** How many marks this turn has made. */
  marks: number
  /** Whether something is Meno's own. Null when there is nothing of that name. */
  mine: (id: string) => boolean | null
  pointed: ReadonlySet<string>
}
export function permits(profile: Profile, op: LiveOp, k: Known): boolean {
  if (op.op === 'say') return true
  const adds = ADDS.has(op.op)
  switch (profile) {
    // Meno marks the board only when it is asked to.
    case 'answer': return false
    case 'holes': return op.op === 'circle' && k.marks < 1
    case 'trace': return op.op === 'number' && k.mine(op.id) !== null
    case 'draw': return adds || op.op === 'frame' || op.op === 'look' || ('id' in op && !!op.id && CHANGES.has(op.op) && k.mine(op.id) === true)
    case 'edit': return ['box', 'text', 'arrow'].includes(op.op) || ('id' in op && !!op.id && CHANGES.has(op.op) && k.mine(op.id) !== null && (k.mine(op.id) === true || !k.pointed.size || k.pointed.has(op.id)))
  }
}
/** The kinds of turn whose marks only help the answer. They leave with it. */
export const passes = (p: Profile): boolean => p === 'holes' || p === 'trace'
export const isMark = (op: LiveOp): boolean => ADDS.has(op.op)
