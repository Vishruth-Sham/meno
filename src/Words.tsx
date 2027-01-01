import katex from 'katex'
import { Fragment, useEffect, useRef, type ReactNode } from 'react'
import 'katex/dist/katex.min.css'
import { around } from '../shared/diagram.ts'
import { pieces } from '../shared/math.ts'
import { shown, type Table } from '../shared/table.ts'
import { diagramOf } from './diagram.ts'

/** A formula KaTeX cannot read is shown as it was written. */
export const typeset = (tex: string, displayMode: boolean): string => katex.renderToString(tex, { displayMode, throwOnError: false, errorColor: 'inherit', trust: false, strict: false })
/** Strong and slanted words. A lone * stays what it is, and so does a mark with \ before it, which is not shown. */
export const marks = (t: string): { text: string; as: 'strong' | 'em' | null }[] =>
  t.split(/(\*\*(?=\S)[^*\n]+?(?<=\S)\*\*|(?<![\w*])\*(?=\S)[^*\n]+?(?<=\S)\*(?![\w*]))/).filter(Boolean).map((x) => (/^\*\*.+\*\*$/.test(x) ? { text: plain(x.slice(2, -2)), as: 'strong' } : /^\*[^*]+\*$/.test(x) ? { text: plain(x.slice(1, -1)), as: 'em' } : { text: plain(x), as: null }))
const plain = (t: string): string => t.replace(/\\([$*_`#|~[\]<>])/g, '$1')
const LINK = /\[([^\]\n]+)\]\((https?:\/\/[^\s()]+(?:\([^\s()]*\)[^\s()]*)*)\)/
/** Links in what is said open beside Meno. */
export const words = (t: string): ReactNode[] => t.split(new RegExp(LINK, 'g')).flatMap((x, i, all) => (i % 3 === 1 ? [<a key={`a${i}`} href={all[i + 1]} target="_blank" rel="noopener noreferrer">{x}</a>] : i % 3 === 2 || !x ? [] : [<Fragment key={i}>{run(x)}</Fragment>]))
const run = (t: string): ReactNode[] => pieces(t).map((x, i) => (x.kind === 'text' ? marks(x.text).map((m, k) => (m.as === 'strong' ? <strong key={`${i}.${k}`}>{m.text}</strong> : m.as === 'em' ? <em key={`${i}.${k}`}>{m.text}</em> : m.text))
  : x.kind === 'block' ? <code key={i} className="block">{x.text}</code> : x.kind === 'code' ? <code key={i}>{x.text}</code> : <span key={i} className={x.kind} dangerouslySetInnerHTML={{ __html: typeset(x.text, x.kind === 'display') }} />))
const Grid = ({ of: t }: { of: Table }) => (
  <div className="grid"><table>
    <thead><tr>{t.head.map((h, k) => <th key={k} style={{ textAlign: t.sides[k] }}>{words(h)}</th>)}</tr></thead>
    <tbody>{t.rows.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k} style={{ textAlign: t.sides[k] }}>{words(c)}</td>)}</tr>)}</tbody>
  </table></div>
)
function Diagram({ of: source }: { of: string }) {
  const at = useRef<HTMLDivElement>(null)
  useEffect(() => { at.current?.replaceChildren(diagramOf(source)) }, [source])
  return <div className="figure" ref={at} />
}
/** What Meno says: a paragraph, or the table, list or diagram that stands in its place. */
export const Said = ({ text }: { text: string }) => around(text).map((x, i) => (x.diagram ? <Diagram key={i} of={x.text} /> : <Plain key={i} text={x.text} />))
const Plain = ({ text }: { text: string }) => shown(text).map((b, i) => (b.kind === 'table' ? <Grid key={i} of={b.table} />
  : b.kind === 'list' ? (b.ordered ? <ol key={i} start={b.start}>{b.items.map((x, k) => <li key={k}>{words(x)}</li>)}</ol> : <ul key={i}>{b.items.map((x, k) => <li key={k}>{words(x)}</li>)}</ul>)
    : <p key={i}>{b.kind === 'head' ? <strong>{words(b.text)}</strong> : words(b.text)}</p>))
/** The same table for the page, which is not drawn by React. */
export function gridOf(t: Table): HTMLElement {
  const box = document.createElement('div'), table = document.createElement('table')
  box.className = 'grid'
  const row = (into: HTMLTableSectionElement, cell: 'th' | 'td', texts: string[]) => {
    const tr = into.insertRow()
    texts.forEach((x, k) => {
      const c = document.createElement(cell)
      c.style.textAlign = t.sides[k] ?? 'left'
      for (const p of pieces(x)) {
        if (p.kind === 'math' || p.kind === 'display') { const s = document.createElement('span'); s.innerHTML = typeset(p.text, false); c.append(s) }
        else if (p.kind === 'text') for (const m of marks(p.text)) { if (!m.as) { c.append(m.text); continue } const s = document.createElement(m.as); s.textContent = m.text; c.append(s) }
        else { const s = document.createElement('code'); s.textContent = p.text; c.append(s) }
      }
      tr.append(c)
    })
  }
  row(table.createTHead(), 'th', t.head)
  const body = table.createTBody()
  for (const r of t.rows) row(body, 'td', r)
  box.append(table)
  return box
}
