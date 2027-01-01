/**
 * A diagram on a page or in a reply: whiteboard operations in a ```diagram block, one JSON object each. This side reads
 * them and says them in words. Laying them out is in src/board/diagram.ts, which the server uses too.
 */
import { LiveOpSchema, type LiveOp } from './board/ops.ts'

export type DiagramOp = Extract<LiveOp, { op: 'graph' | 'box' | 'text' | 'arrow' | 'path' }>
const KINDS = new Set(['graph', 'box', 'text', 'arrow', 'path'])
/** `caption`: what stands under it, where figures have captions. */
export type Read = { ops: DiagramOp[]; bad: string[]; caption?: string }

/** The objects of a block, whatever lines they were written over. A line end inside a word is a space. */
function objects(t: string): string[] {
  const out: string[] = []
  let depth = 0, inWord = false, now = ''
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!
    if (inWord) {
      if (c === '\\') { now += c + (t[++i] ?? ''); continue }
      if (c === '"') inWord = false
      now += c < ' ' ? ' ' : c
      continue
    }
    if (c === '{') depth++
    if (depth) now += c
    if (c === '"' && depth) inWord = true
    if (c === '}' && depth && !--depth) { out.push(now); now = '' }
  }
  if (now.trim()) out.push(now)
  return out
}
/** In a label \frac is a formula, not a form feed. */
const whole = (t: string): string => t.replace(/\\\\|\\"|\\\/|\\u[\da-fA-F]{4}|\\n(?!abla|eq|u\b)|\\/g, (m) => (m === '\\' ? '\\\\' : m))
const known = new Map<string, Read>()
export function readDiagram(t: string): Read {
  const had = known.get(t)
  if (had) return had
  const ops: DiagramOp[] = [], bad: string[] = []
  let caption = ''
  for (const x of objects(t)) {
    let json: unknown
    try { json = JSON.parse(whole(x)) } catch { bad.push(`${x.slice(0, 60)} is not JSON`); continue }
    const c = json as { op?: unknown; text?: unknown } | null
    if (c?.op === 'caption') { if (typeof c.text === 'string') caption = one(c.text); else bad.push('its caption has no text'); continue }
    const op = LiveOpSchema.safeParse(json)
    if (!op.success) bad.push(`${x.slice(0, 60)} is not an operation: ${op.error.issues[0]?.path.join('.') ?? ''} ${op.error.issues[0]?.message ?? ''}`)
    else if (!KINDS.has(op.data.op)) bad.push(`"${op.data.op}" cannot be used in a diagram`)
    else ops.push(op.data as DiagramOp)
  }
  if (!ops.length && !bad.length) bad.push('it is empty')
  if (known.size > 200) known.clear()
  const out: Read = { ops, bad, ...(caption && { caption }) }
  known.set(t, out)
  return out
}

const one = (t: string): string => t.replace(/\s+/g, ' ').trim()
/** Every word written in it. */
export const wordsIn = (t: string): string[] => readDiagram(t).ops.flatMap((o) => (o.op === 'graph' ? [...o.nodes.map((n) => n.text), ...(o.edges ?? []).map((e) => e.label ?? '')] : o.op === 'arrow' ? [o.label ?? ''] : o.op === 'path' ? [] : [o.text ?? ''])).concat(readDiagram(t).caption ?? '').map(one).filter(Boolean)
/** What it shows, in words: what is in it, and what leads where. */
export function listing(t: string): string {
  const { ops, caption } = readDiagram(t), names = new Map<string, string>(), things: string[] = [], ties: string[] = []
  const thing = (id: string | undefined, text: string | undefined) => { const s = one(text ?? ''); if (id && s) names.set(id, s); if (s) things.push(s) }
  for (const o of ops) { if (o.op === 'graph') for (const n of o.nodes) thing(n.id, n.text); else if (o.op === 'box' || o.op === 'text') thing(o.id, o.text) }
  const tie = (from: string, to: string, label?: string, plain = false) => ties.push(`${from} ${plain ? 'joined to' : 'to'} ${to}${label?.trim() ? ` (${one(label)})` : ''}`)
  const end = (e: string | [number, number]) => (typeof e === 'string' ? names.get(e) ?? 'an unnamed shape' : 'a point')
  for (const o of ops) { if (o.op === 'graph') for (const e of o.edges ?? []) tie(end(e.from), end(e.to), e.label); else if (o.op === 'arrow') tie(end(o.from), end(o.to), o.label, o.head === 'none') }
  return `Diagram of ${things.join('; ') || 'lines without words'}${ties.length ? `. Arrows: ${ties.join('; ')}` : ''}${caption ? `. Under it stands: ${caption}` : ''}`
}
const BLOCK = /^```diagram[ \t]*\n([\s\S]*?)\n?^```[ \t]*$/gm
/** The same after a label or between tags, as it stands in what a model is sent. */
const ANYWHERE = /```diagram[ \t]*\n([\s\S]*?)\n?```/g
/** A text with every diagram in it said in words, for whoever cannot see it. */
export const spoken = (t: string): string => (t.includes('```diagram') ? t.replace(ANYWHERE, (_, x: string) => `[${listing(x)}]`) : t)
/** Only its words. */
export const without = (t: string): string => (t.includes('```diagram') ? t.replace(ANYWHERE, '').replace(/\n{3,}/g, '\n\n').trim() : t)
/** A text cut at its diagrams. */
export function around(t: string): { diagram: boolean; text: string }[] {
  if (!t.includes('```diagram')) return [{ diagram: false, text: t }]
  return t.split(BLOCK).map((text, i) => ({ diagram: i % 2 === 1, text })).filter((x) => x.diagram || x.text.trim())
}
