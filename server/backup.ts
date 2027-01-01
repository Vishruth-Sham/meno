/** Copies of the notebook: one a day as a whole, and the pages as files that any program can read. */
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { gunzipSync, gzipSync } from 'node:zlib'
import { rawBoard } from './boards/rows.ts'
import { Db } from './db.ts'
import { MenoError } from './errors.ts'
import { free, pageFiles } from './layout.ts'
import { PASTED } from './notes/notes.ts'
import { inWords, pdfOf } from './pdf.ts'
import { UNSAVED, readSide, writeSide } from './side.ts'
import { dropFile } from './search.ts'
import { stemFor } from './frontMatter.ts'
import { lock, unlock } from './lock.ts'
import { FILE } from './store.ts'

const DAY = 24 * 3600_000, DAILY = 7, WEEKLY = 4
const NAME = /^(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d)\.db\.gz$/
const timeOf = (name: string): number => { const [d, t] = NAME.exec(name)![1]!.split('T'); return Date.parse(`${d}T${t!.replaceAll('-', ':')}Z`) }
const folder = (root: string): string => path.join(root, 'snapshots')
/** Newest first. */
export const snapshots = (root: string): string[] => (fs.existsSync(folder(root)) ? fs.readdirSync(folder(root)).filter((n) => NAME.test(n)).sort().reverse() : [])

/** The last seven days, and before that one for each of four weeks. */
export function kept(names: string[], now: number): Set<string> {
  const keep = new Set<string>(), days = new Set<string>(), weeks = new Set<number>()
  for (const n of [...names].sort().reverse()) {
    const day = n.slice(0, 10), week = Math.floor(timeOf(n) / (7 * DAY))
    if (days.size < DAILY && !days.has(day) && now - timeOf(n) < (DAILY + 1) * DAY) { days.add(day); keep.add(n) } else if (!days.has(day) && weeks.size < WEEKLY && !weeks.has(week)) { weeks.add(week); keep.add(n) }
  }
  // Whatever its age, the newest one stays.
  if (names.length) keep.add([...names].sort().at(-1)!)
  return keep
}
/** A whole copy of the database, packed. What was pasted and not settled yet is not in it, and nothing of a setup that is not saved. */
export function snapshot(db: Db, root: string, now = Date.now()): string {
  const dir = folder(root), name = `${new Date(now).toISOString().slice(0, 19).replaceAll(':', '-')}.db.gz`, tmp = path.join(dir, 'making.db')
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const clean = () => { for (const end of ['', '-wal', '-shm', '.gz']) fs.rmSync(tmp + end, { force: true }) }
  clean()
  try {
    db.sql.prepare('vacuum into ?').run(tmp)
    const copy = new Db(tmp, { sync: false, version: Math.max(1, db.get<{ user_version: number }>('pragma user_version')!.user_version) })
    try {
      copy.run("delete from blob where id like '.meno/local/imports/%' or (id like '.meno/local/pastes/%' and (length(body) <= 2000 or exists (select 1 from turn where turn.entry = substr(blob.id, 20, length(blob.id) - 22) and json_extract(turn.data, '$.text') = ?)))", PASTED)
      for (const { id } of copy.all<{ id: string }>('select id from blob where id like ?', `${UNSAVED}%`)) {
        const page = id.slice(UNSAVED.length, -5)
        writeSide(copy, page, { threads: [] })
        copy.run("delete from blob where id in (select json_extract(data, '$.textRef') from entry where json_extract(data, '$.ctx.page') = ?)", page)
        copy.run("delete from entry where json_extract(data, '$.ctx.page') = ?", page)
        copy.run('delete from blob where id = ?', id)
      }
      if (copy.get<{ quick_check: string }>('pragma quick_check')!.quick_check !== 'ok') throw new MenoError('CONFLICT', 'The copy of the notebook is damaged.')
      copy.flush()
    } finally { copy.close() }
    const fd = fs.openSync(`${tmp}.gz`, 'w', 0o600)
    try { fs.writeFileSync(fd, gzipSync(fs.readFileSync(tmp))); fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
    fs.renameSync(`${tmp}.gz`, path.join(dir, name))
  } finally { clean() }
  const all = snapshots(root), keep = kept(all, now)
  for (const n of all) if (!keep.has(n)) fs.rmSync(path.join(dir, n))
  return name
}
/** Put a copy back. What is there now is set aside, not thrown away. */
export function restore(root: string, name: string): string | null {
  if (!snapshots(root).includes(name)) throw new MenoError('NOT_FOUND', 'There is no copy with that name.')
  try { lock(root, false) } catch { throw new MenoError('REFUSED', 'Close Meno first.') }
  try { return swap(root, name) } finally { unlock(root) }
}
function swap(root: string, name: string): string | null {
  const file = path.join(root, FILE), tmp = `${file}.back`, aside = `${file}.before-${Date.now()}`
  fs.writeFileSync(tmp, gunzipSync(fs.readFileSync(path.join(folder(root), name))), { mode: 0o600 })
  const had = fs.existsSync(file)
  // A database that was not closed has a part of it in a file beside it, which goes along.
  for (const end of ['', '-wal', '-shm']) if (fs.existsSync(file + end)) fs.renameSync(file + end, aside + end)
  fs.renameSync(tmp, file)
  return had ? path.basename(aside) : null
}

/** Takes a file about them out of every daily copy. */
export function forgetFile(root: string, id: string): void {
  const dir = folder(root), tmp = path.join(dir, 'cleaning.db'), clean = () => { for (const end of ['', '-wal', '-shm', '.gz']) fs.rmSync(tmp + end, { force: true }) }
  for (const name of snapshots(root)) {
    clean()
    try {
      fs.writeFileSync(tmp, gunzipSync(fs.readFileSync(path.join(dir, name))), { mode: 0o600 })
      const version = (() => { const d = new DatabaseSync(tmp, { readOnly: true }); try { return (d.prepare('pragma user_version').get() as { user_version: number }).user_version } finally { d.close() } })()
      // A copy from before there were such files has none in it, and stays as it is.
      if (version < 2) continue
      const copy = new Db(tmp, { sync: false, version })
      try {
        if (!copy.get('select 1 from file where id = ?', id)) continue
        copy.tx(() => dropFile(copy, id))
        copy.sql.exec('vacuum')
        copy.flush()
      } finally { copy.close() }
      fs.writeFileSync(`${tmp}.gz`, gzipSync(fs.readFileSync(tmp)), { mode: 0o600, flush: true })
      fs.renameSync(`${tmp}.gz`, path.join(dir, name))
    } finally { clean() }
  }
}

const README = 'Meno writes these files so that other programs can read your notes.\nChanging them changes nothing in Meno. To bring a file in, drop it on the Meno window.\n'
/** The pages as markdown, with their drawings and what was said beside them, and the record. Only what is different is written, and only files that were made here are ever removed. */
export function writeFiles(db: Db, root: string): number {
  const dir = path.join(root, 'export'), list = path.join(dir, '.files.json')
  const want = new Map<string, string | Uint8Array>([['README.txt', README]])
  const names = new Set<string>()
  for (const p of pageFiles(db)) {
    want.set(`Pages/${p.path}`, p.content)
    for (const b of db.all<{ id: string }>('select id from board where page = ?', p.id)) want.set(`Pages/${p.dir}/_boards/${b.id}.board.json`, JSON.stringify(rawBoard(db, b.id)))
    // One they have not saved is no conversation yet.
    if (db.get('select 1 from blob where id = ?', `${UNSAVED}${p.id}.json`)) continue
    const said = readSide(db, p.id).threads.flatMap((t) => t.turns.filter((u) => !u.removed).map((u) => `**${u.by === 'me' ? 'You' : 'Meno'}** (${u.at.slice(0, 16).replace('T', ' ')})\n\n${[pdfOf(u) && inWords(pdfOf(u)!), ...[u.text].flat()].filter(Boolean).join('\n\n')}`))
    if (said.length) want.set(`Conversations/${free(names, stemFor(p.dir.split('/').at(-1)!))}.md`, `${said.join('\n\n---\n\n')}\n`)
  }
  for (const [name, q] of [['events', 'select data from event order by n'], ['ideas', 'select data from idea order by place']] as const) { const rows = db.all<{ data: string }>(q); if (rows.length) want.set(`Record/${name}.jsonl`, rows.map((r) => `${r.data}\n`).join('')) }
  // What an old notebook had in it that Meno has no place for.
  for (const l of db.all<{ path: string; body: Uint8Array }>("select path, body from leftover where path not like '.meno/local/pastes/%' and path not like '.meno/local/imports/%'")) want.set(`Other files/${l.path}`, l.body)
  const had = (() => { try { return JSON.parse(fs.readFileSync(list, 'utf8')) as string[] } catch { return [] } })()
  const at = (f: string) => path.join(dir, f)
  let wrote = 0
  // Named before they are written, so that one is never forgotten. What goes is gone first: a new name may differ only in its case.
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  fs.writeFileSync(list, JSON.stringify([...new Set([...had, ...want.keys()])]))
  for (const f of had) if (!want.has(f)) {
    fs.rmSync(at(f), { force: true })
    for (let d = path.dirname(at(f)); d !== dir; d = path.dirname(d)) try { fs.rmdirSync(d) } catch { break }
  }
  for (const [f, text] of want) {
    if (had.includes(f) && fs.existsSync(at(f)) && fs.readFileSync(at(f)).equals(Buffer.from(text))) continue
    fs.mkdirSync(path.dirname(at(f)), { recursive: true })
    fs.writeFileSync(at(f), text)
    wrote++
  }
  fs.writeFileSync(list, JSON.stringify([...want.keys()]))
  return wrote
}

/** Looks once a minute. The files follow when nothing was written for that long, the whole copy when the newest is a day old. */
export function keepCopies(db: Db, root: string, every = 60_000): () => void {
  const count = () => db.get<{ n: number }>('select total_changes() as n')!.n
  let seen = -1, done = -1
  const safe = (what: string, fn: () => void) => { try { fn() } catch (e) { const p = `${what}: ${(e as Error).message}`; if (!db.problems.includes(p)) db.problems.push(p) } }
  const whole = () => { const [last] = snapshots(root); if (!last || Date.now() - timeOf(last) >= DAY) safe('The daily copy could not be made', () => { snapshot(db, root) }) }
  const files = () => safe('The files for other programs could not be written', () => { writeFiles(db, root) })
  whole()
  const timer = setInterval(() => {
    const n = count()
    if (n === seen && n !== done) { done = n; files() }
    seen = n
    whole()
  }, every)
  timer.unref()
  return () => { clearInterval(timer); if (count() !== done) files() }
}
