/**
 * What Meno draws with. The model streams small operations, one JSON object on a line, and the board carries out each one
 * as it arrives. Each is checked on its own: a bad line is skipped, never the whole turn.
 */
import { z } from 'zod'

export const LIVE_LIMITS = {
  sayChars: 4000,
  items: 140,
  itemText: 400,
  textChars: 600,
  ops: 400,
  pngBytes: 3 * 1024 * 1024,
} as const

/** Numbers from the model are clamped into range rather than rejected: a slightly-off size should not cost the mark. */
const within = (lo: number, hi: number) => z.number().finite().transform((v) => Math.min(hi, Math.max(lo, v)))
const short = (max: number) => z.string().transform((t) => t.slice(0, max))
const coord = within(-50_000, 50_000)
const size = within(4, 6000)
const stroke = within(0.5, 12)
/** Models like to name a colour here. Any name means filled. */
const Fill = z.unknown().transform((v) => (v ? true : undefined)).optional()
/** A name the model gives a new object, or the ID of one already on the board. */
const Ref = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
const End = z.union([Ref, z.tuple([coord, coord])])

/** These mark something already on the board. Code decides where the mark goes. */
const Circle = z.object({ op: z.literal('circle'), ids: z.array(Ref).min(1).max(12) })
const Numbered = z.object({ op: z.literal('number'), id: Ref, n: z.number().int().min(1).max(99) })
/** Objects are non-strict on purpose: an unknown extra key from the model is dropped, not fatal. */
export const LiveOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('say'), text: short(LIVE_LIMITS.sayChars).pipe(z.string().min(1)) }),
  z.object({ op: z.literal('frame'), w: size, h: size, x: coord.optional(), y: coord.optional() }),
  z.object({ op: z.literal('box'), id: Ref.optional(), x: coord, y: coord, w: size, h: size, text: short(LIVE_LIMITS.textChars).optional(), shape: z.enum(['rect', 'ellipse']).optional().catch(undefined), fill: Fill }),
  z.object({ op: z.literal('text'), id: Ref.optional(), x: coord, y: coord, text: short(LIVE_LIMITS.textChars).pipe(z.string().min(1)), size: z.enum(['small', 'normal', 'large']).optional().catch(undefined), math: z.boolean().optional(), w: within(24, 1600).optional(), align: z.enum(['left', 'center', 'right']).optional().catch(undefined) }),
  z.object({ op: z.literal('table'), id: Ref.optional(), x: coord, y: coord, cols: z.array(short(80)).min(1).max(8), rows: z.array(z.array(short(200)).max(8)).min(1).max(16), w: within(120, 3000).optional(), size: z.enum(['small', 'normal']).optional().catch(undefined) }),
  z.object({ op: z.literal('arrow'), id: Ref.optional(), from: End, to: End, label: short(56).optional(), dashed: z.boolean().optional(), head: z.enum(['arrow', 'none']).optional().catch(undefined), via: z.array(z.tuple([coord, coord])).max(8).optional() }),
  z.object({ op: z.literal('path'), id: Ref.optional(), points: z.array(coord).min(4).max(1200), smooth: z.boolean().optional(), closed: z.boolean().optional(), dashed: z.boolean().optional(), width: stroke.optional(), fill: Fill }),
  z.object({ op: z.literal('svg'), id: Ref.optional(), d: z.string().min(3).max(8000), x: coord.optional(), y: coord.optional(), scale: within(0.01, 50).optional(), dashed: z.boolean().optional(), width: stroke.optional(), fill: Fill }),
  z.object({ op: z.literal('plot'), x: coord, y: coord, w: size, h: size, fn: z.string().min(1).max(200), xMin: z.number().finite(), xMax: z.number().finite(), yMin: z.number().finite().optional(), yMax: z.number().finite().optional(), xLabel: short(56).optional(), yLabel: short(56).optional() }),
  z.object({
    op: z.literal('graph'), x: coord.optional(), y: coord.optional(), dir: z.enum(['down', 'right']).optional().catch(undefined),
    nodes: z.array(z.object({ id: Ref, text: short(120), shape: z.enum(['rect', 'ellipse']).optional().catch(undefined), fill: Fill })).min(1).max(40),
    edges: z.array(z.object({ from: Ref, to: Ref, label: short(40).optional(), dashed: z.boolean().optional() })).max(80).optional(),
  }),
  Circle,
  Numbered,
  z.object({ op: z.literal('look'), x: coord, y: coord, w: size, h: size }),
  z.object({ op: z.literal('edit'), id: Ref, text: short(LIVE_LIMITS.textChars).pipe(z.string().min(1)) }),
  z.object({ op: z.literal('move'), id: Ref, dx: coord, dy: coord }),
  z.object({ op: z.literal('delete'), id: Ref }),
])
export type LiveOp = z.infer<typeof LiveOpSchema>
/** The marks that can be there only to help an answer. They say what they are about, and the board works out where that is. */
export const MarkOpSchema = z.discriminatedUnion('op', [Circle, Numbered])
export type MarkOp = z.infer<typeof MarkOpSchema>

export type PartialStroke = { d: string; x: number; y: number; scale: number; width?: number }

/**
 * Splits streamed model text into operations. Tolerates code fences, blank lines, a JSON array
 * wrapper and trailing commas: whatever is not a valid operation is reported to `onSkip`.
 */
export class OpParser {
  private buf = ''
  count = 0
  constructor(
    private readonly onOp: (op: LiveOp) => void,
    private readonly onSkip: (line: string, why: string) => void = () => {},
  ) {}
  push(chunk: string): void {
    this.buf += chunk
    let nl: number
    while ((nl = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, nl)
      this.buf = this.buf.slice(nl + 1)
      this.line(line)
    }
  }
  /** The words on the line still being received, up to the last whole one. */
  saying(): string | null {
    const m = /^\s*\{\s*"op"\s*:\s*"say"\s*,\s*"text"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(this.buf)
    if (!m) return null
    const part = m[1]!.replace(/\S*$/, '')
    try { return (JSON.parse(`"${part}"`) as string).trim() || null } catch { return null }
  }
  /** The svg stroke on the line still being received, if that is what it is. */
  partial(): PartialStroke | null {
    const b = this.buf
    if (!/^\s*\[?\s*\{\s*"op"\s*:\s*"svg"/.test(b)) return null
    const at = b.search(/"d"\s*:\s*"/)
    if (at < 0) return null
    const d = b.slice(b.indexOf('"', b.indexOf(':', at)) + 1).replace(/".*$/s, '')
    if (d.length < 8) return null
    const num = (key: string) => {
      const m = new RegExp(`"${key}"\\s*:\\s*(-?\\d+(?:\\.\\d+)?)`).exec(b)
      return m ? Number(m[1]) : undefined
    }
    const width = num('width')
    return { d, x: num('x') ?? 0, y: num('y') ?? 0, scale: num('scale') ?? 1, ...(width ? { width } : {}) }
  }
  end(): void {
    const rest = this.buf
    this.buf = ''
    this.line(rest)
  }
  private line(raw: string): void {
    let s = raw.trim()
    if (!s || s.startsWith('```') || s === '[' || s === ']') return
    if (s.startsWith('[')) s = s.slice(1).trim()
    s = s.replace(/,\s*$/, '')
    if (!s.startsWith('{')) return this.onSkip(raw, 'not an object')
    let json: unknown
    try {
      json = JSON.parse(s)
    } catch {
      try {
        json = JSON.parse(s.replace(/\]\s*$/, ''))
      } catch {
        return this.onSkip(raw, 'bad JSON')
      }
    }
    if (this.count >= LIVE_LIMITS.ops) return this.onSkip(raw, 'too many operations')
    const parsed = LiveOpSchema.safeParse(json)
    if (!parsed.success) return this.onSkip(raw, parsed.error.issues[0]?.message ?? 'invalid operation')
    this.count++
    this.onOp(parsed.data)
  }
}
