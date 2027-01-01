import { isRow, together } from './table.ts'

/** Formulas in what Meno says: \( \) or $ $ in a line, \[ \] or $$ $$ on their own. Used by both sides. */
export type Piece = { kind: 'text' | 'code' | 'block' | 'math' | 'display'; text: string }

// A single $ only opens a formula where it cannot be money: nothing blank inside its ends, and no digit after it.
const PIECES = /```[^\n`]*\n([\s\S]*?)\n?```|`([^`]+)`|(?<!\\)\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$|\\\(([\s\S]+?)\\\)|(?<![\\$\w])\$(?![\s$])((?:\\.|[^$\\\n])*?(?:\\.|[^\s$\\]))\$(?![\d$])/g
/** Code in a list stands as far in as the mark that ends it. That place is not a part of it. */
const outdented = (code: string): string => { const place = /(?:^|\n)([ \t]+)$/.exec(code)?.[1]; return place ? code.slice(0, -place.length).replace(/\n$/, '').split('\n').map((l) => (l.startsWith(place) ? l.slice(place.length) : l.trimStart())).join('\n') : code }
export function pieces(t: string): Piece[] {
  const out: Piece[] = []
  let at = 0
  for (const m of t.matchAll(PIECES)) {
    if (m.index > at) out.push({ kind: 'text', text: t.slice(at, m.index) })
    const [, block, code, a, b, c, d] = m
    out.push(block !== undefined ? { kind: 'block', text: /\n```$/.test(m[0]) ? block : outdented(block) } : code !== undefined ? { kind: 'code', text: code } : (a ?? b) !== undefined ? { kind: 'display', text: (a ?? b)!.trim() } : { kind: 'math', text: (c ?? d)!.trim() })
    at = m.index + m[0].length
  }
  if (at < t.length) out.push({ kind: 'text', text: t.slice(at) })
  return out
}
/** Where the formulas of a page are. One never runs over an empty line, so a stray mark cannot swallow what follows it. */
export function formulas(t: string): { from: number; to: number; tex: string; display: boolean }[] {
  const out: ReturnType<typeof formulas> = []
  const re = new RegExp(PIECES)
  for (let m = re.exec(t); m; m = re.exec(t)) {
    const [all, block, code, a, b, c, d] = m
    if (block !== undefined || code !== undefined) continue
    if (/\n[ \t]*\n/.test(all)) { re.lastIndex = m.index + 2; continue }
    out.push({ from: m.index, to: m.index + all.length, tex: (a ?? b ?? c ?? d)!.trim(), display: (a ?? b) !== undefined })
  }
  return out
}
/** Paragraphs, where a formula shown on its own is one, whatever lines it was written over. A block of code is one too, line for line. */
export const paragraphs = (t: string): string[] => t.split(/(```[^\n`]*\n[\s\S]*?```)/).flatMap((x, i) => (i % 2 ? [x] : prose(x)))
const prose = (t: string): string[] => together(t
  .replace(/(`[^`\n]*`)|((?<!\\)\\\[[\s\S]+?\\\]|\$\$[\s\S]+?\$\$)[ \t]*[.,;:]?/g, (_, code: string | undefined, f: string) => code ?? `\n${f.replace(/\s+/g, ' ')}\n`)
  .split(/\n+/).map((p) => p.trim()).filter(Boolean))
/** Whether a text stops in the middle of a formula, a block of code or the first two lines of a table. */
export const inFormula = (t: string): boolean => {
  const n = (re: RegExp) => t.match(re)?.length ?? 0
  const last = t.trimEnd().split('\n')
  if (last.at(-1)!.trimStart().startsWith('|') && (!isRow(last.at(-1)!) || !isRow(last.at(-2) ?? '') )) return true
  return n(/```/g) % 2 === 1 || n(/(?<!\\)\\\[/g) > n(/\\\]/g) || n(/\\\(/g) > n(/\\\)/g) || n(/\$\$/g) % 2 === 1
}
