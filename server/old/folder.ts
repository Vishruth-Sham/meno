/**
 * The notebook as it was kept before the database: a folder of files. It is only ever read. `filesOf` says what is in it
 * and `oldFiles` makes the same files from the database, so that the two can be held against each other.
 */
import fs from 'node:fs'
import path from 'node:path'
import { rawBoard } from '../boards/rows.ts'
import type { Db } from '../db.ts'
import { readLesson } from '../learn/rows.ts'
import { pageFiles } from '../layout.ts'
import { MenoError } from '../errors.ts'
import type { View } from '../store.ts'

export const P = {
  entries: '.meno/entries.jsonl', events: '.meno/events.jsonl', ideas: '.meno/ideas.json', actions: '.meno/actions.jsonl', plan: '.meno/plan.json', views: '.meno/views.json', settings: '.meno/settings.json',
  activity: '.meno/activity.jsonl', examples: '.meno/filing-examples.jsonl', places: '.meno/map-layout.json', state: '.meno/local/state.json', ops: '.meno/local/ops.jsonl',
}
/** Files that say nothing by themselves. */
const NOTHING = /(^|\/)\.DS_Store$|^\.git(\/|$)|^\.gitignore$|^\.meno\/v$|^\.meno\/local\/(lock|pages\.json|tmp_\w+|doing\.json)$|^\.meno\/local\/txn(\/|$)/

export const isOld = (root: string): boolean => fs.existsSync(path.join(root, '.meno'))

/** Every file by its path. Links are refused, because what they point at is not part of the notebook. */
export function filesOf(root: string): Map<string, Buffer> {
  const out = new Map<string, Buffer>()
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const at = dir ? `${dir}/${e.name}` : e.name
      if (NOTHING.test(at)) continue
      if (e.isDirectory()) walk(at)
      else if (e.isFile()) out.set(at, fs.readFileSync(path.join(root, at)))
      else throw new MenoError('REFUSED', 'The old notebook has a link in it, which cannot be brought over.')
    }
  }
  walk('')
  return out
}

/** The files an old notebook with the same in it would have. */
export function oldFiles(db: Db, thumbs: string): Map<string, string | Uint8Array> {
  const out = new Map<string, string | Uint8Array>()
  const lines = (q: string) => db.all<{ data: string }>(q).map((r) => `${r.data}\n`).join('')
  const put = (at: string, text: string) => { if (text) out.set(at, text) }
  const json = (x: unknown) => JSON.stringify(x)
  const boards = db.all<{ id: string; page: string }>('select id, page from board')
  const pages = (bin: string | null, base: string) => {
    for (const p of pageFiles(db, bin)) {
      out.set(`${base}${p.path}`, p.content)
      for (const b of boards) if (b.page === p.id) out.set(`${base}${p.dir}/_boards/${b.id}.board.json`, json(rawBoard(db, b.id)))
      if (p.id === bin) out.set(`${base}trash.json`, json({ ...db.get<object>('select id, title, parent, trashed as at from page where id = ?', bin), stem: p.dir }))
    }
  }
  pages(null, '')
  for (const r of db.all<{ id: string }>('select id from page where bin = id')) pages(r.id, `.trash/${r.id}/`)
  for (const { id } of db.all<{ id: string }>('select id from page')) {
    const threads = db.all<{ n: number; id: string; data: string }>('select n, id, data from thread where page = ? order by place, n', id)
    if (threads.length) out.set(`.meno/pages/${id}/side.json`, json({ v: 1, threads: threads.map((t) => ({ id: t.id, ...(JSON.parse(t.data) as object), turns: db.all<{ data: string }>('select data from turn where thread = ? order by place, n', t.n).map((u) => JSON.parse(u.data) as unknown) })) }))
    const lesson = readLesson(db, id)
    if (lesson) out.set(`.meno/pages/${id}/lesson.json`, json(lesson))
  }
  put(P.entries, lines('select data from entry order by n'))
  put(P.events, lines('select data from event order by n'))
  put(P.actions, lines('select data from action order by n'))
  put(P.activity, lines('select data from activity order by n'))
  put(P.examples, lines('select data from filing_example order by n'))
  out.set(P.ideas, json({ v: 1, ideas: db.all<{ data: string }>('select data from idea order by place').map((r) => JSON.parse(r.data) as unknown) }))
  const values = (t: string, where = '') => Object.fromEntries(db.all<{ key: string; value: string }>(`select key, value from ${t} ${where}`).map((r) => [r.key, JSON.parse(r.value) as unknown]))
  out.set(P.plan, json({ v: 1, set: values('plan_value') }))
  out.set(P.settings, json(values('setting', "where key <> 'lastPage'")))
  out.set(P.state, json(values('setting', "where key = 'lastPage'")))
  out.set(P.places, json({ v: 1, places: Object.fromEntries(db.all<{ key: string; x: number; y: number }>('select key, x, y from map_place').map(({ key, x, y }) => [key, { x, y }])) }))
  const gone = JSON.parse(db.get<{ value: string }>("select value from meta where key = 'ops for no page'")?.value ?? '[]') as object[]
  out.set(P.ops, [...gone, ...db.all<{ id: string; page: string; op: string }>('select id, page, op from pending_op order by n').map((o) => ({ id: o.id, page: o.page, op: JSON.parse(o.op) as unknown }))].map((o) => `${json(o)}\n`).join(''))
  out.set(P.views, json({ v: 1, view: viewOf(db) }))
  for (const j of db.all<{ id: string; data: string }>('select id, data from job')) {
    out.set(`.meno/local/jobs/${j.id}/job.json`, j.data)
    for (const s of db.all<{ key: string; data: string }>('select key, data from job_step where job = ?', j.id)) out.set(`.meno/local/jobs/${j.id}/answers/${s.key}.json`, s.data)
  }
  for (const b of db.all<{ id: string; body: string }>('select id, body from blob')) out.set(b.id, b.body)
  for (const f of fs.existsSync(thumbs) ? fs.readdirSync(thumbs) : []) out.set(`.meno/local/thumbs/${f}`, fs.readFileSync(path.join(thumbs, f)))
  for (const l of db.all<{ path: string; body: Uint8Array }>('select path, body from leftover')) out.set(l.path, l.body)
  return out
}
/** Straight from the tables, and not the way the app reads them. */
function viewOf(db: Db): View | null {
  const all = db.all<{ id: string; name: string; trashed: string | null; took: string | null; stood: number | null; inside: string | null }>('select * from folder order by place').map((f) => ({ f, g: { id: f.id, name: f.name, ...(f.inside !== null && { inside: f.inside }), pages: db.all<{ page: string }>('select page from folder_page where folder = ? order by place', f.id).map((r) => r.page) } }))
  const order = db.all<{ page: string }>('select page from page_order order by place').map((r) => r.page)
  return all.length || order.length ? { groups: all.filter((x) => !x.f.trashed).map((x) => x.g), order, gone: all.filter((x) => x.f.trashed).map(({ f, g }) => ({ ...g, at: f.trashed!, ...(f.took && { with: JSON.parse(f.took) as string[] }), ...(f.stood !== null && { place: f.stood }) })) } : null
}
