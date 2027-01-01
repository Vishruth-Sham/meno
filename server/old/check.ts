/** Whether everything in an old notebook is in the new one. It says what kind of thing is different and where, never what it says. */
import type { Db } from '../db.ts'
import { formatPage, parsePage, setKey } from '../frontMatter.ts'
import { boardAt, pageAt, versions, type Drawing } from '../history.ts'
import { hashOf } from '../ids.ts'
import { rawBoard } from '../boards/rows.ts'
import { Lesson } from '../learn/types.ts'
import { P, filesOf, oldFiles } from './folder.ts'

export type Checked = { same: Record<string, number>; different: { kind: string; where: string; why: 'missing' | 'different' | 'extra' }[] }
/** What a page says once it has an id. One in an old notebook may have had none, or that of another. */
export function withId(raw: string, { id, created }: { id: string; created: string }): string { const f = parsePage(raw); return formatPage({ ...f, head: setKey(setKey(f.head, 'id', id), 'created', created) }) }
const ASIDE = 'as it was/'

const kindOf = (at: string): string => (at === 'leftover' ? at : /\.board\.json$/.test(at) ? 'drawing' : /^\.meno\/pages\/.*\/side\.json$/.test(at) ? 'conversations' : /^\.meno\/pages\/.*\/lesson\.json$/.test(at) ? 'lesson' : /^\.meno\/local\/(pastes|imports)\//.test(at) ? 'kept apart' : /^\.meno\/local\/thumbs\//.test(at) ? 'picture' : /^\.meno\/local\/jobs\//.test(at) ? 'lesson job' : at.startsWith('.meno/') ? at.replace(/^\.meno\/(local\/)?/, '').replace(/\..*/, '') : at.startsWith('.trash/') ? (at.endsWith('/trash.json') ? 'trash card' : 'page in the trash') : 'page')
const sorted = (x: unknown): unknown => (Array.isArray(x) ? x.map(sorted) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, sorted(v)])) : x)
const same = (x: unknown): string => JSON.stringify(sorted(x))
const good = (text: string): Record<string, unknown>[] => text.split('\n').flatMap((l) => { try { return l.trim() ? [JSON.parse(l) as Record<string, unknown>] : [] } catch { return [] } })

/** What a file says, whatever way it is written. Null when it says nothing. */
function meaning(at: string, raw: Buffer): string | null {
  const text = raw.toString('utf8'), json = () => JSON.parse(text) as Record<string, unknown>
  switch (at) {
    case P.entries: {
      const all = new Map<string, Record<string, unknown>>()
      for (const e of good(text)) { const id = e.id as string, had = all.get(id); if (had) all.set(id, { ...had, ...e, at: had.at }); else if (e.via && e.ctx) all.set(id, e) }
      return same([...all.values()])
    }
    case P.actions: return same([...new Map(good(text).filter((a) => a.id).map((a) => [a.id, a])).values()])
    case P.ops: {
      const wait = new Map<unknown, unknown>()
      for (const o of good(text)) if (o.op) wait.set(o.id, { id: o.id, page: o.page, op: o.op }); else wait.delete(o.id)
      return same([...wait.values()].sort((a, b) => ((a as { id: string }).id < (b as { id: string }).id ? -1 : 1)))
    }
    case P.events: case P.activity: case P.examples: return good(text).map((l) => JSON.stringify(l)).join('\n') || null
    case P.ideas: return (json().ideas as unknown[]).length ? same(json().ideas) : null
    case P.plan: return same(json().set ?? {})
    case P.places: return same(json().places ?? {})
    case P.state: return same({ lastPage: json().lastPage ?? null })
    case P.views: {
      const v = json().view as { groups: { id?: string; name: string; pages: string[] }[]; order?: string[]; gone?: unknown[] } | null
      return same({ groups: (v?.groups ?? []).map((g, i) => ({ id: g.id ?? `f_old${i}`, name: g.name, pages: g.pages })), order: v?.order ?? [], gone: v?.gone ?? [] })
    }
  }
  if (/\.md$/.test(at) && !at.startsWith('.meno/')) return formatPage(parsePage(text))
  if (/^\.meno\/pages\/[^/]+\/lesson\.json$/.test(at)) return same(Lesson.parse(json()))
  if (/^\.meno\/pages\/[^/]+\/side\.json$/.test(at)) return (json().threads as unknown[]).length ? same(json()) : null
  if (/\.json$/.test(at)) return same(json())
  return `${raw.length} ${hashOf(raw.toString('latin1'))}`
}
const EMPTY = new Set(['{}', '[]', '{"lastPage":null}', '{"gone":[],"groups":[],"order":[]}'])
/** A file that cannot be read is held against its bytes. It was kept word for word. */
function said(at: string, raw: Buffer, whole: boolean): string | null {
  if (!whole) try { const m = meaning(at, raw); return m !== null && at.startsWith('.meno/') && EMPTY.has(m) ? null : m } catch { /* below */ }
  return `bytes ${raw.length} ${hashOf(raw.toString('latin1'))}`
}

export function check(root: string, db: Db, thumbs: string): Checked {
  const out: Checked = { same: {}, different: [] }
  const whole = new Set(db.all<{ path: string }>('select path from leftover').map((l) => l.path))
  const old = filesOf(root), now = new Map([...oldFiles(db, thumbs)].map(([k, v]) => [k, Buffer.from(v)]))
  const given = JSON.parse(db.get<{ value: string }>("select value from meta where key = 'given'")?.value ?? '{}') as Record<string, { id: string; created: string }>
  // A file that is written a little differently was kept as it was too.
  const aside = [...now].filter(([k]) => k.startsWith(ASIDE)).map(([k, v]) => { now.delete(k); return { at: k.slice(ASIDE.length), ok: old.get(k.slice(ASIDE.length))?.equals(v) } })
  for (const [at, g] of Object.entries(given)) old.set(at, Buffer.from(withId(old.get(at)?.toString('utf8') ?? '', g)))
  // On a Mac, names that differ only in their case are the same.
  const low = (s: string) => s.normalize('NFC').toLowerCase()
  const plain = [old, now].every((m) => new Set([...m.keys()].map(low)).size === m.size) ? low : (s: string) => s.normalize('NFC')
  const paths = new Map([...now.keys()].map((k) => [plain(k), k]))
  const tell = (at: string, why: Checked['different'][number]['why']) => out.different.push({ kind: whole.has(at) ? 'other file' : kindOf(at), where: /[pbje]_[a-z0-9]+/.exec(at)?.[0] ?? hashOf(at).slice(0, 8), why })
  for (const a of aside) if (!a.ok) tell(a.at, 'different')
  for (const [at, raw] of old) {
    const key = paths.get(plain(at)), mine = key === undefined ? undefined : now.get(key)
    paths.delete(plain(at))
    const a = said(at, raw, whole.has(at)), b = mine ? said(at, mine, whole.has(at)) : null
    if (a !== b) tell(at, mine ? 'different' : 'missing')
    else { const k = whole.has(at) ? 'other file' : kindOf(at); out.same[k] = (out.same[k] ?? 0) + 1 }
  }
  for (const key of paths.values()) if (said(key, now.get(key)!, whole.has(key)) !== null) tell(key, 'extra')
  return out
}
/** That every earlier version can be put together again. Returns how many there are. */
export function checkHistory(db: Db): number {
  let n = 0
  for (const p of db.all<{ id: string; body: string }>('select id, body from page')) for (const v of versions(db, p.id)) { pageAt(db, p.id, v.n, p.body); n++ }
  for (const { id } of db.all<{ id: string }>('select id from board')) for (const v of versions(db, id)) { boardAt(db, id, v.n, rawBoard(db, id) as Drawing); n++ }
  return n
}
