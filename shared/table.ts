/** Tables and lists written in markdown. The page, Meno's replies and the check before a lesson is published all read them here. */
export type Side = 'left' | 'center' | 'right'
export type Table = { from: number; to: number; head: string[]; sides: Side[]; rows: string[][] }

const RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/
/** The cells of one line. `\|` is a bar that belongs to a cell. */
export const cells = (line: string): string[] => {
  const out = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'))
  return out
}
/** The line with one cell in other words, and all else on it as it was, also what is past the last column. */
export function withCell(line: string, at: number, words: string): string {
  const indent = /^\s*/.exec(line)![0], text = line.trim(), body = text.replace(/^\|/, '').replace(/(?<!\\)\|$/, ''), parts = body.split(/(?<!\\)\|/)
  while (parts.length <= at) parts.push('  ')
  parts[at] = ` ${words.replace(/\|/g, '\\|')} `
  return `${indent}|${parts.map((p, i) => (i === 0 && !p.startsWith(' ') ? ` ${p}` : p)).join('|')}|`
}
const barred = (line: string): boolean => /(?<!\\)\|/.test(line)
/** A line that starts or goes on with a table, and the line under its head. */
export const isRow = (line: string): boolean => /^\s*\|.*\|\s*$/.test(line)
export function tables(t: string): Table[] {
  const out: Table[] = []
  const lines = t.split('\n')
  let at = 0, fence = ''
  const starts = lines.map((l) => { const s = at; at += l.length + 1; return s })
  for (let i = 0; i < lines.length; i++) {
    const mark = /^\s*(`{3,}|~{3,})(.*)$/.exec(lines[i]!)
    // Only the mark that opened a block of code closes it.
    if (mark && (!fence || (mark[1]!.startsWith(fence) && !mark[2]!.trim()))) { fence = fence ? '' : mark[1]!; continue }
    const under = lines[i + 1]
    if (fence || under === undefined || !barred(lines[i]!) || !barred(under) || !RULE.test(under)) continue
    const head = cells(lines[i]!), rule = cells(under)
    if (head.length !== rule.length) continue
    let end = i + 1
    while (end + 1 < lines.length && lines[end + 1]!.trim() && barred(lines[end + 1]!)) end++
    const rows = lines.slice(i + 2, end + 1).map((l) => { const c = cells(l); return head.map((_, k) => c[k] ?? '') })
    out.push({ from: starts[i]!, to: starts[end]! + lines[end]!.length, head, sides: rule.map((r) => (/^:.*:$/.test(r) ? 'center' : r.endsWith(':') ? 'right' : 'left')), rows })
    i = end
  }
  return out
}
/** Numbers stand under each other. */
export const drawTable = (head: string[], rows: string[][]): string => {
  const line = (c: string[]) => `| ${c.map((x) => x.replace(/\|/g, '\\|')).join(' | ')} |`
  const numbers = head.map((_, k) => rows.every((r) => /^[−-]?[\d.,]+$/.test(r[k] ?? '')))
  return [line(head), `| ${numbers.map((n) => (n ? '---:' : '---')).join(' | ')} |`, ...rows.map(line)].join('\n')
}

const ITEM = /^\s*(?:[-*+]|(\d+)[.)])\s+(.*)$/
export type Block = { kind: 'text'; text: string } | { kind: 'head'; text: string } | { kind: 'table'; table: Table } | { kind: 'list'; ordered: boolean; start: number; items: string[] }
/** What Meno says, as the parts it is shown in. */
export function shown(t: string): Block[] {
  const out: Block[] = []
  const rest = (s: string) => {
    let text: string[] = []
    const flush = () => { const x = text.join('\n').trim(); if (x) out.push({ kind: 'text', text: x }); text = [] }
    let fence = false
    for (const l of s.split('\n')) {
      if (/^\s*```/.test(l)) fence = !fence
      const item = fence ? null : ITEM.exec(l), head = fence ? null : /^#{1,6}\s+(.*)$/.exec(l)
      if (head) { flush(); out.push({ kind: 'head', text: head[1]! }); continue }
      if (!item) { text.push(l); continue }
      flush()
      const last = out.at(-1), ordered = item[1] !== undefined
      if (last?.kind === 'list' && last.ordered === ordered) last.items.push(item[2]!)
      else out.push({ kind: 'list', ordered, start: Number(item[1] ?? 1), items: [item[2]!] })
    }
    flush()
  }
  let at = 0
  for (const x of tables(t)) { rest(t.slice(at, x.from)); out.push({ kind: 'table', table: x }); at = x.to }
  rest(t.slice(at))
  return out
}
/** Tables and lists stay in one piece when a text is cut into paragraphs. */
export const together = (lines: string[]): string[] => lines.reduce<string[]>((out, l) => {
  const was = out.at(-1)
  const same = was !== undefined && ((isRow(l) && isRow(was.split('\n').at(-1)!)) || (ITEM.test(l) && ITEM.test(was.split('\n').at(-1)!)))
  if (same) out[out.length - 1] = `${was}\n${l}`
  else out.push(l)
  return out
}, [])
