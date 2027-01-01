/**
 * The small shapes every part of the whiteboard shares.
 * Runtime validators are the single source of truth; types are inferred.
 */
import { z } from 'zod'
const finite = z.number().finite()
export const PointSchema = z.strictObject({ x: finite, y: finite })
export const RectSchema = z.strictObject({ x: finite, y: finite, w: finite.min(0), h: finite.min(0) })
export type Point = z.infer<typeof PointSchema>
export type Rect = z.infer<typeof RectSchema>

/** IDs are short tokens. Reserved object keys are rejected. */
const RESERVED = new Set(['__proto__', 'prototype', 'constructor', 'toString', 'valueOf', 'hasOwnProperty'])
export const IdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,64}$/)
  .refine((s) => !RESERVED.has(s), 'reserved id')

export const OriginSchema = z.enum(['human', 'agent'])
export type Origin = z.infer<typeof OriginSchema>

export const RoleSchema = z.enum([
  'answer',
  'step',
  'assumption',
  'example',
  'correction',
  'question',
  'label',
  'uncertainty',
])
export type Role = z.infer<typeof RoleSchema>

export const SideSchema = z.enum(['n', 'e', 's', 'w', 'auto'])
export const EndpointSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('point'), p: PointSchema }),
  z.strictObject({ type: z.literal('bound'), itemId: IdSchema, side: SideSchema }),
  z.strictObject({ type: z.literal('onArrow'), itemId: IdSchema, t: finite.min(0).max(1) }),
])
export type Endpoint = z.infer<typeof EndpointSchema>

export const ItemKindSchema = z.enum(['ink', 'rect', 'ellipse', 'text', 'arrow'])
export const TextFormatSchema = z.enum(['plain', 'rich', 'math'])
export const ActionKindSchema = z.enum([
  'create',
  'editContent',
  'move',
  'resize',
  'restyle',
  'bind',
  'group',
  'delete',
  'duplicate',
  'undo',
  'redo',
])
export type ActionKind = z.infer<typeof ActionKindSchema>

/** What Meno can draw, before it becomes items on the board. Colour is not here: Meno has one. */
export type Shape =
  | { type: 'path'; points: number[]; smooth?: boolean; closed?: boolean; dashed?: boolean; width?: number; fill?: boolean }
  | { type: 'plot'; x: number; y: number; w: number; h: number; fn: string; xMin: number; xMax: number; yMin?: number; yMax?: number; xLabel?: string; yLabel?: string }
