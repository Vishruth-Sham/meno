/**
 * Lessons could be typed in once. What somebody wrote in one goes to a page of their own beside it, word for word, and
 * the lesson says again what Meno published. Nothing is moved unless every word is accounted for.
 */
import { NOTES, blocks, lessonRegion } from '../../shared/pageOps.ts'
import { newId } from '../ids.ts'
import type { Notes } from '../notes/notes.ts'
import { sampleText } from '../learn/samples.ts'
import type { Files } from '../learn/files.ts'
import type { Act, Store } from '../store.ts'

const heading = (b: string): string | null => /^##[ \t]+\S.*/.exec(b)?.[0] ?? null
const count = (list: string[]): Map<string, number> => { const n = new Map<string, number>(); for (const x of list) n.set(x, (n.get(x) ?? 0) + 1); return n }
const wordsOf = (t: string): string[] => t.replace(/<!-- \/?meno:lesson.*?-->/g, '').split(/\s+/).filter(Boolean)

/**
 * The lesson as it was published, and what somebody added to it. A paragraph of Meno's that they changed is theirs as it
 * stands. Their paragraphs keep their order, each group under the heading of the lesson it stood under. Null when the page is
 * not such a lesson, or when a word would be lost.
 */
export function takeApart(text: string, published: string): { lesson: string; notes: string } | null {
  const region = lessonRegion(text)
  if (!region) return null
  const left = count(blocks(published).map((b) => b.text)), heads = new Set(blocks(published).flatMap((b) => heading(b.text) ?? []))
  const own: string[] = [], under: { head: string | null; list: string[] }[] = []
  let head: string | null = null, notes = false
  const add = (words: string) => { const last = under.at(-1); if (last && last.head === head) last.list.push(words); else under.push({ head, list: [words] }) }
  for (const b of blocks(text.slice(0, region.from))) own.push(b.text)
  for (const { text: words } of blocks(region.inner)) {
    const h = heading(words)
    if (h && heads.has(h)) head = h
    if (left.get(words)) left.set(words, left.get(words)! - 1); else add(words)
  }
  for (const { text: words } of blocks(text.slice(region.to))) {
    const [first, ...rest] = words.split('\n')
    if (first!.trim() === NOTES) { notes = true; if (rest.join('').trim()) own.push(rest.join('\n')) }
    else if (notes) own.push(words)
    else add(words)
  }
  const out = {
    lesson: `<!-- meno:lesson v=${region.version} -->\n${published.trim()}\n<!-- /meno:lesson -->`,
    // A heading they changed says itself where its words belong.
    notes: [...own, ...under.flatMap((u) => (u.head && !heading(u.list[0]!) ? [u.head, ...u.list] : u.list))].join('\n\n'),
  }
  return whole(text, published, out) ? out : null
}
/** Every word that stood on the page is on one of the two, as often as it was, and so is every paragraph of theirs. */
function whole(text: string, published: string, out: { lesson: string; notes: string }): boolean {
  if (lessonRegion(out.lesson)?.inner !== published.trim()) return false
  const have = count([...wordsOf(out.lesson), ...wordsOf(out.notes)])
  const need = count(wordsOf(text.replace(/^## Your notes[ \t]*$/gm, '')))
  for (const [w, n] of need) if ((have.get(w) ?? 0) < n) return false
  const known = new Set(blocks(published).map((b) => b.text)), kept = `\n\n${out.notes}\n\n`
  return blocks(text.replace(/^<!-- \/?meno:lesson.*-->$/gm, '').replace(/^## Your notes[ \t]*$/gm, '')).every((b) => known.has(b.text) || kept.includes(`\n\n${b.text}\n\n`))
}

/** What Meno wrote on this page, when that is known. */
export function publishedOn(files: Files, page: string): string | null {
  const l = files.lesson(page)
  return typeof l.markdown === 'string' ? l.markdown : sampleText(l.topic)
}

export type Moved = 'nothing' | 'moved' | 'left'
/** One lesson. It is one step, which can be taken back. */
export async function moveWords(store: Store, files: Files, notes: Notes, page: string): Promise<Moved> {
  if (!store.locked(page)) return 'nothing'
  const { text, title } = store.read(page), published = publishedOn(files, page)
  if (!lessonRegion(text)) return 'nothing'
  const parts = published === null ? null : takeApart(text, published)
  if (!parts) {
    await store.leaveOpen(page)
    store.db.problems.push(`What was typed in a lesson could not be taken out of it, so that lesson can still be typed in (${page}).`)
    return 'left'
  }
  if (parts.lesson === text) return 'nothing'
  const had = notes.ofLesson(page), id = 'page' in had ? had.page : newId('p'), back: Act = { op: 'text', page, from: text, to: parts.lesson, open: false }
  const own = parts.notes.trim() !== ''
  const drawings = [...parts.notes.matchAll(/\]\(board:(b_\w+)\)/g)].map((m) => m[1]!).filter((b, i, a) => a.indexOf(b) === i && store.hasDrawing(page, b))
  const action = await store.act(own ? `Put your words from ${title || 'a lesson'} on a page of their own` : `Put ${title || 'a lesson'} back as it was written`, page, () => [
    ...(own ? [...('page' in had ? [{ op: 'edit', page: id, edit: { kind: 'append_note', text: parts.notes } } satisfies Act] : notes.side.beside(id, page, `${title || 'Lesson'} notes`, parts.notes).map((a): Act => (a.op === 'create' ? { ...a, kept: true } : a))), ...drawings.map((board): Act => ({ op: 'drawing', page: id, from: page, board }))] : []), back])
  if (own) await notes.wentAlong(page, id, action)
  return 'moved'
}
/** At launch. A lesson that is being worked on waits for the next one. */
export async function moveAllWords(store: Store, files: Files, notes: Notes, busy: (page: string) => boolean): Promise<Record<Moved, number>> {
  const n = { nothing: 0, moved: 0, left: 0 }
  for (const p of store.all()) if (p.kind === 'lesson' && !busy(p.id)) n[await moveWords(store, files, notes, p.id)]++
  return n
}
