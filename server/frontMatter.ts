/** The few lines at the top of a page file. Lines Meno does not know are kept exactly as they are. */
export type PageFile = { head: string[]; body: string; eol: '\n' | '\r\n' }

export function parsePage(raw: string): PageFile {
  const eol = raw.includes('\r\n') ? '\r\n' : '\n'
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  // A page may simply start with a rule (---), so the first line inside has to look like "key: value".
  const m = /^---\n((?:[A-Za-z][\w-]*:.*\n)(?:.*\n)*?)---(?:\n|$)/.exec(text)
  return m ? { head: m[1]!.slice(0, -1).split('\n'), body: text.slice(m[0].length), eol } : { head: [], body: text, eol }
}
export function formatPage(p: PageFile): string {
  const text = (p.head.length ? `---\n${p.head.join('\n')}\n---\n` : '') + p.body
  return p.eol === '\n' ? text : text.replace(/\n/g, '\r\n')
}
export function getKey(head: string[], key: string): string | undefined {
  const v = head.find((l) => l.startsWith(`${key}:`))?.slice(key.length + 1).trim()
  if (!v?.startsWith('"')) return v
  try { return String(JSON.parse(v)) } catch { return v }
}
export function setKey(head: string[], key: string, value: string | null): string[] {
  const i = head.findIndex((l) => l.startsWith(`${key}:`))
  const rest = head.filter((_, n) => n !== i)
  if (value === null) return rest
  const line = `${key}: ${/^[\w][\w .:+-]*$/.test(value) && value === value.trim() ? value : JSON.stringify(value)}`
  return i < 0 ? [...head, line] : head.map((l, n) => (n === i ? line : l))
}

/** The file name for a title. The title itself is kept in the front matter whenever the two differ. */
export function stemFor(title: string): string {
  // eslint-disable-next-line no-control-regex
  let s = title.normalize('NFC').replace(/[/\\:\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim().replace(/^[._]+/, '').replace(/[. ]+$/, '')
  while (Buffer.byteLength(s) > 150) s = [...s].slice(0, -1).join('')
  return s.trim() || 'Untitled'
}
/** The title of a file: the stored one if it still belongs to this file name, otherwise the name. */
export function titleOf(stem: string, stored: string | undefined): string {
  const name = stem.normalize('NFC')
  if (stored === undefined) return name
  const base = stemFor(stored)
  return name === base || (name.startsWith(`${base} `) && /^\d+$/.test(name.slice(base.length + 1))) ? stored : name
}
