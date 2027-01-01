/**
 * Bring a notebook that was a folder of files into the database. The folder is not touched. The new file only gets its
 * name once everything in it has been held against the folder, so a try that goes wrong leaves nothing behind.
 */
import fs from 'node:fs'
import path from 'node:path'
import { lessonRegion } from '../../shared/pageOps.ts'
import { parseBoard, type Board } from '../../shared/board/types.ts'
import { writeBoard } from '../boards/rows.ts'
import { Db } from '../db.ts'
import { MenoError } from '../errors.ts'
import { formatPage, getKey, parsePage, titleOf } from '../frontMatter.ts'
import { hashOf, newId } from '../ids.ts'
import { Idea, Lesson } from '../learn/types.ts'
import { writeLesson } from '../learn/rows.ts'
import { indexPage } from '../search.ts'
import { Side, writeSide } from '../side.ts'
import { alive } from '../lock.ts'
import { FILE, writeView, type View } from '../store.ts'
import { check, checkHistory, withId, type Checked } from './check.ts'
import { P, filesOf, isOld } from './folder.ts'
import { history } from './history.ts'

export type Converted = Checked & { pages: number; trashed: number; drawings: number; versions: number; lost: number; kept: number }
type Page = { id: string; at: string; stem: string; parent: Page | null; raw: string; bin: string | null }
const PAGE_ID = /^p_[a-z0-9_]{4,40}$/, BOARD_ID = /^b_\w{1,60}$/

export async function convert(from: string, to: string): Promise<Converted> {
  const root = fs.realpathSync(from), file = path.join(to, FILE), tmp = `${file}.new`
  if (!isOld(root)) throw new MenoError('REFUSED', 'There is no old notebook in that folder.')
  if (fs.existsSync(file)) throw new MenoError('REFUSED', 'There is a notebook in the new place already.')
  if (`${path.resolve(to)}${path.sep}`.startsWith(`${path.resolve(from)}${path.sep}`) || (fs.existsSync(to) && `${fs.realpathSync(to)}${path.sep}`.startsWith(`${root}${path.sep}`))) throw new MenoError('REFUSED', 'The new notebook cannot be inside the old one.')
  const local = (f: string) => path.join(root, '.meno/local', f), read = (f: string) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '')
  const pid = Number(read(local('lock')))
  if (pid && alive(pid)) throw new MenoError('REFUSED', `The old notebook is still open (process ${pid}).`)
  if (fs.existsSync(local('doing.json')) || (fs.existsSync(local('txn')) && fs.readdirSync(local('txn')).some((n) => n.endsWith('.json')))) throw new MenoError('REFUSED', 'The old Meno stopped in the middle of something. Start that version once more and close it first.')
  fs.mkdirSync(to, { recursive: true, mode: 0o700 })
  const clean = () => { for (const end of ['', '-wal', '-shm']) fs.rmSync(tmp + end, { force: true }) }
  clean()
  const thumbs = path.join(to, 'cache', 'thumbs')
  const db = new Db(tmp, { sync: false })
  try {
    const { counts } = db.tx(() => bring(db, root, thumbs))
    const past = await history(db, root)
    const found = check(root, db, thumbs), versions = checkHistory(db)
    if (found.different.length) throw new MenoError('CONFLICT', `The old notebook did not come over whole, so nothing was changed. Different: ${[...new Set(found.different.map((d) => `${d.kind} (${d.why}, ${d.where})`))].slice(0, 12).join('; ')}.`)
    db.run("insert into meta(key, value) values ('from', ?)", JSON.stringify({ at: new Date().toISOString(), files: Object.values(found.same).reduce((a, b) => a + b, 0) }))
    if (db.get<{ integrity_check: string }>('pragma integrity_check')!.integrity_check !== 'ok' || db.all('pragma foreign_key_check').length) throw new MenoError('CONFLICT', 'The new notebook is damaged, so nothing was changed.')
    db.flush()
    db.close()
    for (const f of [tmp, to]) { const fd = fs.openSync(f, 'r'); try { fs.fsyncSync(fd) } finally { fs.closeSync(fd) } }
    fs.renameSync(tmp, file)
    return { ...found, ...counts, versions, lost: past.lost }
  } catch (e) { db.close(); clean(); throw e }
}

function bring(db: Db, root: string, thumbs: string): { counts: { pages: number; trashed: number; drawings: number; kept: number } } {
  const files = filesOf(root), given = new Map<string, { id: string; created: string }>()
  const text = (at: string) => files.get(at)?.toString('utf8') ?? null
  const keep = (at: string, body: Uint8Array = files.get(at)!) => { db.run('insert into leftover(path, body) values (?, ?)', at, body); files.delete(at) }
  /** A file that cannot be read is kept as it is. */
  const json = <T>(at: string): T | undefined => { const t = text(at); if (t === null) return undefined; try { const x = JSON.parse(t) as T; files.delete(at); return x } catch { keep(at); return undefined } }
  /** The lines that can be read. The others are kept apart, by the place they stood. */
  const lines = <T extends object>(at: string, fits: (x: T) => boolean = () => true): T[] => {
    const bad: string[] = []
    const out = (text(at) ?? '').split('\n').flatMap((l, i) => { if (!l.trim()) return []; try { const x = JSON.parse(l) as T; if (x && typeof x === 'object' && fits(x)) return [x] } catch { /* below */ } bad.push(`${i + 1} ${l}`); return [] })
    files.delete(at)
    if (bad.length) db.run('insert into meta(key, value) values (?, ?)', `damaged lines of ${at}`, JSON.stringify(bad))
    return out
  }

  // What was done, first: it says which pages Meno made.
  const actions = new Map(lines<{ id: string; what?: string; steps?: { do?: { op: string; page: string; text?: string } }[] }>(P.actions, (a) => !!a.id).map((a) => [a.id, a]))
  const made = new Set([...actions.values()].filter((a) => a.what?.startsWith('Made the page ')).flatMap((a) => (a.steps ?? []).flatMap((s) => (s.do?.op === 'create' && s.do.text ? [s.do.page] : []))))
  for (const a of actions.values()) db.run('insert into action(id, data) values (?, ?)', a.id, JSON.stringify(a))

  const pages = pagesIn(root, files, keep)
  const ids = new Set<string>()
  const known = (() => { try { return JSON.parse(fs.readFileSync(path.join(root, '.meno/local/pages.json'), 'utf8')) as Record<string, string> } catch { return {} } })()
  // Two files with one id: the one that was there before keeps it, and the copy gets its own.
  for (const p of [...pages].sort((a, b) => Number(known[b.id] === b.at) - Number(known[a.id] === a.at))) {
    if (!PAGE_ID.test(p.id) || ids.has(p.id)) {
      const now = { id: newId('p'), created: getKey(parsePage(p.raw).head, 'created') ?? new Date().toISOString() }
      p.id = now.id
      p.raw = withId(p.raw, now)
      given.set(p.at, now)
    }
    ids.add(p.id)
  }
  if (given.size) db.run("insert into meta(key, value) values ('given', ?)", JSON.stringify(Object.fromEntries(given)))
  const cards = new Map(pages.flatMap((p) => (p.bin && !p.parent ? [[p.bin, json<{ parent: string | null; at: string }>(`.trash/${p.bin}/trash.json`)] as const] : [])))
  let drawings = 0
  for (const p of pages) {
    const f = parsePage(p.raw), s = fs.statSync(path.join(root, p.at), { throwIfNoEntry: false })
    if (!given.has(p.at) && formatPage(f) !== files.get(p.at)?.toString('utf8')) db.run('insert into leftover(path, body) values (?, ?)', `as it was/${p.at}`, files.get(p.at)!)
    files.delete(p.at)
    const card = p.bin && !p.parent ? cards.get(p.bin) : undefined
    const kind = lessonRegion(f.body) ? 'lesson' : 'note', changed = (s?.mtime ?? new Date()).toISOString()
    const title = titleOf(p.stem, getKey(f.head, 'title'))
    db.run('insert into page(id, parent, title, body, hash, kind, author, role, hidden, board, created, changed, trashed, bin, head, eol, file) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', p.id, card?.parent && ids.has(card.parent) ? null : p.parent?.id, title, f.body, hashOf(f.body), kind, kind === 'lesson' || made.has(p.id) ? 'meno' : 'me', getKey(f.head, 'meno'), getKey(f.head, 'hidden') === 'true' ? 1 : 0, BOARD_ID.exec(getKey(f.head, 'board') ?? '')?.[0], getKey(f.head, 'created') ?? changed, changed, card?.at, p.bin, JSON.stringify(f.head), f.eol === '\n' ? 'lf' : 'crlf', p.stem)
    indexPage(db, p.id, title, f.body)
  }
  for (const [bin, card] of cards) if (card?.parent && ids.has(card.parent)) db.run('update page set parent = ? where id = ?', card.parent, bin)
  // Drawings on pages that are there come before those in the trash, should two have the same name.
  for (const p of [...pages].sort((a, b) => Number(!!a.bin) - Number(!!b.bin))) {
    const dir = `${p.at.slice(0, -3)}/_boards/`.normalize('NFC').toLowerCase()
    for (const at of [...files.keys()].filter((k) => k.normalize('NFC').toLowerCase().startsWith(dir) && k.endsWith('.board.json'))) {
      const id = path.basename(at, '.board.json')
      let raw: unknown = null
      try { raw = JSON.parse(text(at)!) } catch { /* kept below */ }
      const got = parseBoard(raw)
      if (!BOARD_ID.test(id) || !got.ok || got.board.id !== id || db.get('select 1 from board where id = ?', id)) { keep(at); continue }
      writeBoard(db, p.id, raw as Board, 'git', false)
      drawings++
      files.delete(at)
    }
  }

  for (const at of [...files.keys()]) {
    const m = /^\.meno\/pages\/([^/]+)\/(side|lesson)\.json$/.exec(at)
    if (!m || !ids.has(m[1]!)) continue
    let raw: unknown = null
    try { raw = JSON.parse(text(at)!) } catch { /* kept */ }
    if (m[2] === 'side' && Side.safeParse(raw).success && new Set((raw as Side).threads.map((t) => t.id)).size === (raw as Side).threads.length) writeSide(db, m[1]!, raw as Side)
    else { const l = m[2] === 'lesson' ? Lesson.safeParse(raw).data : undefined; if (!l) { keep(at); continue } writeLesson(db, m[1]!, l) }
    files.delete(at)
  }
  const entries = new Map<string, Record<string, unknown>>()
  for (const e of lines<{ id: string } & Record<string, unknown>>(P.entries, (x) => !!x.id && (entries.has(x.id) || !!(x.via && x.ctx)) && (entries.set(x.id, entries.get(x.id) ?? x), true))) { const had = entries.get(e.id)!; entries.set(e.id, { ...had, ...e, at: had.at }) }
  for (const [id, e] of entries) db.run('insert into entry(id, data) values (?, ?)', id, JSON.stringify(e))
  for (const [at, table] of [[P.events, 'event'], [P.activity, 'activity'], [P.examples, 'filing_example']] as const) for (const l of lines(at)) db.run(`insert into ${table}(data) values (?)`, JSON.stringify(l))
  const ideas = json<{ ideas: unknown[] }>(P.ideas)?.ideas ?? []
  for (const [i, x] of ideas.entries()) db.run('insert into idea(id, place, data) values (?, ?, ?)', Idea.safeParse(x).data?.id ?? `unread ${i}`, i, JSON.stringify(x))
  const values = (table: string, set: Record<string, unknown> | undefined | null) => { for (const [k, v] of Object.entries(set ?? {})) if (v !== null) db.run(`insert into ${table}(key, value) values (?, ?)`, k, JSON.stringify(v)) }
  values('plan_value', json<{ set: Record<string, unknown> }>(P.plan)?.set)
  values('setting', json(P.settings))
  values('setting', { lastPage: json<{ lastPage: string | null }>(P.state)?.lastPage ?? null })
  for (const [k, p] of Object.entries(json<{ places: Record<string, { x: number; y: number }> }>(P.places)?.places ?? {})) db.run('insert into map_place(key, x, y) values (?, ?, ?)', k, p.x, p.y)
  writeView(db, json<{ view: View | null }>(P.views)?.view ?? null)
  const waiting = new Map<string, { page: string; op?: unknown }>()
  for (const o of lines<{ id: string; page: string; op?: unknown }>(P.ops)) if (o.op) waiting.set(o.id, o); else waiting.delete(o.id)
  // The page of one may be gone. It is kept, but there is nothing to do with it.
  const gone = [...waiting].filter(([, o]) => !ids.has(o.page)).map(([id, o]) => ({ id, page: o.page, op: o.op }))
  if (gone.length) db.run("insert into meta(key, value) values ('ops for no page', ?)", JSON.stringify(gone))
  for (const [id, o] of waiting) if (ids.has(o.page)) db.run('insert into pending_op(id, page, op) values (?, ?, ?)', id, o.page, JSON.stringify(o.op))

  for (const at of [...files.keys()].sort((a, b) => Number(b.endsWith('/job.json')) - Number(a.endsWith('/job.json')))) {
    const job = /^\.meno\/local\/jobs\/([^/]+)\/(?:job|answers\/([^/]+))\.json$/.exec(at)
    if (job) {
      const [, id, key] = job, x = key && !db.get('select 1 from job where id = ?', id) ? undefined : json(at)
      if (x === undefined) continue
      if (key) db.run('insert into job_step(job, key, data) values (?, ?, ?)', id, key, JSON.stringify(x))
      else db.run('insert into job(id, data) values (?, ?)', id, JSON.stringify(x))
    } else if (/^\.meno\/local\/(pastes|imports)\//.test(at) && Buffer.from(text(at)!).equals(files.get(at)!)) { db.run('insert into blob(id, body) values (?, ?)', at, text(at)); files.delete(at) }
    else if (/^\.meno\/local\/thumbs\/[^/]+\.png$/.test(at)) { fs.mkdirSync(thumbs, { recursive: true }); fs.writeFileSync(path.join(thumbs, path.basename(at)), files.get(at)!); files.delete(at) }
  }
  for (const at of [...files.keys()]) if (!db.get('select 1 from leftover where path = ?', at)) keep(at)
  return { counts: { pages: pages.filter((p) => !p.bin).length, trashed: pages.filter((p) => p.bin).length, drawings, kept: db.get<{ n: number }>('select count(*) as n from leftover')!.n } }
}

/** Every page, the ones it is under first. A folder of pages without a page of its own name is a page with nothing in it yet. */
function pagesIn(root: string, files: Map<string, Buffer>, keep: (at: string) => void): Page[] {
  const out: Page[] = [], byDir = new Map<string, Page>(), low = (s: string) => s.normalize('NFC').toLowerCase()
  const add = (at: string, raw: string, dir: string, bin: string | null): Page => {
    const base = bin ? `.trash/${bin}` : ''
    let parent: Page | null = null
    if (dir !== base) parent = byDir.get(low(dir)) ?? add(`${dir}.md`, '', path.posix.dirname(dir) === '.' ? '' : path.posix.dirname(dir), bin)
    const p: Page = { id: getKey(parsePage(raw).head, 'id') ?? '', at, stem: path.posix.basename(at, '.md'), parent, raw, bin }
    out.push(p)
    byDir.set(low(at.slice(0, -3)), p)
    return p
  }
  const depth = (s: string) => s.split('/').length
  for (const at of [...files.keys()].filter((k) => k.endsWith('.md')).sort((a, b) => depth(a) - depth(b))) {
    const bin = /^\.trash\/(p_\w+)\//.exec(at)?.[1] ?? null, own = bin ? at.slice(`.trash/${bin}/`.length) : at
    if (own.split('/').some((s) => /^[._]/.test(s)) || (!bin && own.startsWith('assets/'))) continue
    const raw = files.get(at)!, s = raw.toString('utf8')
    if (!Buffer.from(s).equals(raw)) { keep(at); continue }
    const dir = path.posix.dirname(at)
    add(at, s, dir === '.' ? '' : dir, bin)
  }
  return out
}
