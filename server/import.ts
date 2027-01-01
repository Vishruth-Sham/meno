/** Markdown files from elsewhere become pages. */
import { LIMITS } from '../shared/api.ts'
import { MenoError } from './errors.ts'
import { getKey, parsePage, stemFor } from './frontMatter.ts'
import { newId } from './ids.ts'
import type { Act, Store } from './store.ts'

/** What a page made from a file is called and holds. What stands at its top between two rules, such as tags, is left out. */
export function pageFrom(name: string, raw: string): { title: string; text: string; /** With its own name still at the top, as it came in before. */ whole: string; cut: boolean } {
  const file = parsePage(raw), title = (getKey(file.head, 'title') ?? name).replace(/[\s\p{Cc}]+/gu, ' ').trim()
  if (file.body.length > LIMITS.page) throw new MenoError('BAD_REQUEST', `${name} is too long.`)
  const called = (stemFor(title) === 'Untitled' ? name : title).slice(0, LIMITS.title)
  // A file mostly begins with its own name as a heading, which the page has above it already.
  const clean = (t: string) => t.replace(/\r\n?/g, '\n').replace(/<!--(\s*\/?meno:)/g, '<! --$1')
  const body = file.body.replace(/^\s*#[ \t]+([^\r\n]*?)[ \t#]*(?:\r?\n)+(?=\S)/, (all, head: string) => (head.trim().toLowerCase() === called.toLowerCase() ? '' : all))
  // A mark that only Meno writes would make part of it a lesson.
  return { title: called, text: clean(body), whole: clean(file.body), cut: file.head.some((l) => l.trim() && !l.startsWith('title:')) }
}
/** Copies of files from their folder become pages, each on its own. One that is in Meno already just as it is does not come in twice. */
export async function copyIn(store: Store, files: { name: string; text: string }[], entry: string | null = null): Promise<{ pages: { id: string; title: string; had: boolean; /** Something at its top was left out. */ cut: boolean }[]; action: string }> {
  const low = (s: string) => s.normalize('NFC').toLowerCase(), all = store.all().filter((p) => !p.role), taken = new Set(all.map((p) => low(p.title)))
  const acts: Act[] = [], pages = files.map((f) => {
    const { title, text, whole, cut } = pageFrom(f.name, f.text), had = all.find((p) => (p.text === text || p.text === whole) && low(p.title).startsWith(low(title)))
    if (had) return { id: had.id, title: had.title, had: true, cut }
    let name = title
    for (let n = 2; taken.has(low(name)); n++) name = `${title} ${n}`
    taken.add(low(name))
    const id = newId('p')
    acts.push({ op: 'create', page: id, title: name, text, parent: null })
    return { id, title: name, had: false, cut }
  })
  const action = await store.act(`Brought in ${acts.length === 1 ? pages.find((p) => !p.had)!.title : `${acts.length} pages`}`, acts[0]?.page ?? null, acts, entry)
  return { pages, action }
}

/** `path` is where the file stood in what was dropped. A file in a folder goes under the page of that folder. Taking it back takes all of them. */
export async function importFiles(store: Store, files: { path: string; text: string }[]): Promise<{ pages: string[]; action: string }> {
  const acts: Act[] = [], folders = new Map<string, string>(), named = new Map<string, { path: string; text: string }[]>()
  const low = (s: string) => s.normalize('NFC').toLowerCase()
  const parts = (p: string) => p.replace(/\.(md|markdown|txt)$/i, '').split('/').map((s) => s.replace(/[\s\p{Cc}]+/gu, ' ').trim()).filter(Boolean)
  for (const f of files) {
    const at = parts(f.path)
    if (!at.length) throw new MenoError('BAD_REQUEST', 'A file needs a name.')
    const key = low(at.join('/'))
    named.set(key, [...(named.get(key) ?? []), f])
  }
  const add = (name: string, raw: string, parent: string | null): string => {
    const id = newId('p')
    const { title, text } = pageFrom(name, raw)
    acts.push({ op: 'create', page: id, title, text, parent })
    return id
  }
  const make = (at: string[]): string => {
    const key = low(at.join('/')), had = folders.get(key)
    if (had) return had
    const parent = at.length > 1 ? make(at.slice(0, -1)) : null, name = at.at(-1)!, [first, ...more] = named.get(key) ?? []
    const id = add(name, first?.text ?? '', parent)
    folders.set(key, id)
    // Two files can have one name but for its ending. Each gets a page.
    for (const [i, f] of more.entries()) add(`${name} ${i + 2}`, f.text, parent)
    return id
  }
  for (const f of files) make(parts(f.path))
  if (!acts.length) throw new MenoError('BAD_REQUEST', 'There is nothing to bring in.')
  const action = await store.act(`Brought in ${acts.length === 1 ? 'a page' : `${acts.length} pages`}`, acts[0]!.page, acts)
  return { pages: acts.map((a) => a.page), action }
}
