/** How a lesson looks. Every formula, table, list and block of code is read here with the same code that draws it. */
import katex from 'katex'
import { formulas, pieces } from '../../shared/math.ts'
import { cells, isRow, tables } from '../../shared/table.ts'
import { around, wordsIn } from '../../shared/diagram.ts'
import { diagramFaults } from '../../src/board/diagram.ts'
import { fakeMeasurer } from '../../src/board/measure.ts'

/** What in a text would not be shown as it was meant, in words the writer can act on. */
export function faults(t: string): string[] {
  const parts = around(t)
  return parts.some((x) => x.diagram) ? [...new Set(parts.flatMap((x) => (x.diagram ? undrawn(x.text) : read(x.text))))] : read(t)
}
/** Why a diagram would not be shown as it was meant. A formula in it is read like any other. */
export const undrawn = (t: string, tallest?: number): string[] => [...diagramFaults(t, fakeMeasurer, tallest), ...wordsIn(t).flatMap(read)]
function read(t: string): string[] {
  const out: string[] = []
  if ((t.match(/^\s*```/gm)?.length ?? 0) % 2) out.push('a block of code is never closed')
  for (const p of pieces(t)) {
    if (p.kind !== 'math' && p.kind !== 'display') continue
    try { katex.renderToString(p.text, { displayMode: p.kind === 'display', throwOnError: true, strict: false, trust: false }) } catch (e) { out.push(`the formula ${p.text.slice(0, 80)} cannot be drawn: ${(e as Error).message.replace(/^KaTeX parse error: /, '').slice(0, 120)}`) }
  }
  // The page reads formulas over line ends, a reply piece by piece. Both have to find the same ones.
  if (formulas(t).length !== pieces(t).filter((p) => p.kind === 'math' || p.kind === 'display').length) out.push('a formula has an empty line in it')
  const plain = pieces(t).filter((p) => p.kind === 'text').map((p) => p.text).join(' ')
  if (/\$\$|\\[([\])]/.test(plain)) out.push('a formula mark has no partner')
  const command = /\\[a-zA-Z]{2,}|[A-Za-z0-9)][_^]\{/.exec(plain)
  if (command) out.push(`"${command[0]}" is written outside a formula`)
  if ((plain.match(/\*\*/g)?.length ?? 0) % 2) out.push('a ** has no partner')
  if (/<\/?(?:br|b|i|sub|sup|table|td|tr|p|div|span|ul|li)\b[^>]*>/i.test(plain)) out.push('it holds an HTML tag')
  const inside = tables(t), lines = t.replace(/^```[\s\S]*?^```$/gm, (x) => x.replace(/[^\n]/g, ' ')).split('\n')
  let at = 0
  for (const l of lines) {
    const own = inside.find((x) => at >= x.from && at <= x.to)
    if (!own && isRow(l)) out.push('a line of a table is not part of a whole table')
    if (own && cells(l).length !== own.head.length) out.push('the lines of a table do not have the same number of cells')
    at += l.length + 1
  }
  for (const x of inside) if (!x.rows.length) out.push('a table has no rows')
  // A list that hangs on to a sentence is not one.
  if (/[^\n]\s(?:[-*•]\s+\S[^\n]*?\s){2,}/.test(plain) && /:\s+[-*•]\s/.test(plain)) out.push('a list is written inside a line. Each of its items needs a line of its own')
  return [...new Set(out)]
}

/** In JSON a single \\ before some letters is read as a mark of its own: \\frac arrives as a form feed and "rac". Put back, outside code. */
export const mended = (t: string): string => t.split(/((?:^|\n)[ \t]*(?:```|~~~)[\s\S]*?\n[ \t]*(?:```|~~~)(?=\n|$))/).map((x, i) => (i % 2 ? x : x.replace(/\f/g, '\\f').replace(/[\b]/g, '\\b').replace(/\r(?=[a-z])/g, '\\r').replace(/\t(?=(?:ext|imes|heta|au|ilde|frac|binom|op|an|anh|riangle|herefore|o)(?![a-z])|ext[a-z]{2}\b)/g, '\\t').replace(/\n(?=(?:abla|eq|otin)\b)/g, '\\n'))).join('')
