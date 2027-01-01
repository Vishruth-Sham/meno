/** Reads pages.md, for Docs in Meno and for the docs site. Both show what comes out of here. */
export type Part = { id: string; title: string; /** What it says, without marks. */ text: string }
export type Doc = { id: string; group: string; about: string; title: string; html: string; /** The page itself first, then what is under each heading in it. */ parts: Part[] }
export type Picture = (name: string, alt: string) => string

export const esc = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const inline = (t: string) => t.split(/(`[^`]+`)/).map((p, i) => (i % 2 ? `<code>${esc(p.slice(1, -1))}</code>` : esc(p).replace(/&lt;(\/?kbd)&gt;/g, '<$1>').replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\[([^\]]+)\]\((#[a-z0-9-]+)\)/g, '<a href="$2">$1</a>'))).join('')
const plain = (t: string) => t.replace(/<\/?kbd>|\*\*|`/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')

function page(id: string, title: string, about: string, md: string, picture: Picture, site: boolean): Pick<Doc, 'html' | 'parts'> {
  const html: string[] = [], lines = md.split('\n'), parts: Part[] = [{ id, title, text: about }]
  let i = 0, off = false
  const add = (h: string, text = '') => { if (off) return; html.push(h); if (text) parts.at(-1)!.text += ` ${plain(text)}` }
  const take = (re: RegExp) => { const a: string[] = []; while (i < lines.length && re.test(lines[i]!)) a.push(lines[i++]!.replace(re, '')); return a }
  while (i < lines.length) {
    const l = lines[i]!
    let m: RegExpExecArray | null
    if (!l.trim()) i++
    else if (l.startsWith('```')) { const a: string[] = []; while (++i < lines.length && !lines[i]!.startsWith('```')) a.push(lines[i]!); i++; add(`<div class="code"><pre><code>${esc(a.join('\n'))}</code></pre><button type="button" class="copy">Copy</button></div>`, a.join(' ')) }
    else if ((m = /^### (.+?)( \(site\))?$/.exec(l))) { i++; off = !!m[2] && !site; if (off) continue; const at = `${id}-${slug(m[1]!)}`; parts.push({ id: at, title: plain(m[1]!), text: '' }); add(`<h2 id="${at}">${inline(m[1]!)}</h2>`) }
    else if ((m = /^!\[(.*?)\]\(img\/(.+?)\.webp\)$/.exec(l))) { i++; add(off ? '' : picture(m[2]!, m[1]!)) }
    else if (l.startsWith('- ')) { const a = take(/^- /); add(`<ul>${a.map((x) => `<li>${inline(x)}</li>`).join('')}</ul>`, a.join(' ')) }
    else if ((m = /^(\d+)\. /.exec(l))) { const a = take(/^\d+\. /); add(`<ol start="${m[1]}">${a.map((x) => `<li>${inline(x)}</li>`).join('')}</ol>`, a.join(' ')) }
    else if (l.startsWith('> ')) { const t = take(/^> /).join(' '); add(`<aside>${inline(t)}</aside>`, t) }
    else if (l.startsWith('|')) {
      const [head, , ...rows] = take(/^\|/).map((x) => x.split('|').slice(0, -1).map((c) => c.trim())), cells = (r: string[], t: string) => `<tr>${r.map((c) => `<${t}>${inline(c)}</${t}>`).join('')}</tr>`
      add(`<table><thead>${cells(head ?? [], 'th')}</thead><tbody>${rows.map((r) => cells(r, 'td')).join('')}</tbody></table>`, rows.map((r) => r.join(' ')).join(', '))
    } else { const a: string[] = [l]; while (++i < lines.length && /^(?!$|```|### |!\[|- |\d+\. |> |\|)/.test(lines[i]!)) a.push(lines[i]!); add(`<p>${inline(a.join(' '))}</p>`, a.join(' ')) }
  }
  return { html: html.join('\n'), parts }
}

/** `site`: with what is only for somebody who does not have Meno yet. */
export function readDocs(md: string, picture: Picture, site = false): { intro: string; docs: Doc[] } {
  const [head = '', ...rest] = md.split(/^<!-- page: /m)
  const docs = rest.flatMap((r) => {
    const m = /^(\S+) \| (.+?) \| (.+?) -->\n## (.+)\n([\s\S]*)$/.exec(r)
    if (!m) throw new Error(`This page does not begin as it should: ${r.slice(0, 60)}`)
    const [, id, group, about, title, body] = m as unknown as string[]
    return group === 'hold' ? [] : [{ id: id!, group: group!, about: about!, title: title!, ...page(id!, title!, about!, body!, picture, site) }]
  })
  return { intro: (head.split('# Meno\n')[1] ?? '').trim(), docs }
}
export const groupsOf = (docs: Doc[]): { name: string; docs: Doc[] }[] => [...new Set(docs.map((d) => d.group))].map((name) => ({ name, docs: docs.filter((d) => d.group === name) }))

const flat = (t: string) => t.toLowerCase().replace(/[’‘]/g, "'")
export type Found = Part & { /** The page it is on. */ page: Doc }
/** The parts that have every word, the ones with it in their name first. */
export function findDocs(docs: Doc[], q: string): Found[] {
  const words = flat(q).split(/\s+/).filter(Boolean)
  if (!words.length) return []
  return docs.flatMap((page) => page.parts.map((p) => {
    const t = flat(p.title), b = flat(p.text), all = `${t} ${b} ${flat(page.title)}`
    return { ...p, page, n: words.every((w) => all.includes(w)) ? words.reduce((n, w) => n + (t.startsWith(w) ? 6 : t.includes(w) ? 4 : 0) + (b.includes(w) ? 1 : 0), 0) : 0 }
  })).filter((f) => f.n).sort((a, b) => b.n - a.n).slice(0, 12)
}
/** A piece of the text with the first of the words in it. */
export function around(text: string, q: string, long = 110): string {
  const t = text.trim().replace(/\s+/g, ' '), f = flat(t), first = flat(q).split(/\s+/).filter(Boolean).map((w) => f.indexOf(w)).filter((n) => n >= 0).sort((a, b) => a - b)[0] ?? 0
  const from = first > 50 ? t.indexOf(' ', first - 40) + 1 : 0
  return `${from ? '…' : ''}${t.slice(from, from + long)}${t.length > from + long ? '…' : ''}`
}
