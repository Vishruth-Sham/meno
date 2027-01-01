/**
 * Files about them: a write-up of something they built, a list of courses. Meno keeps a copy of its own in `files/`, under the name it
 * came with, and the words in the database. Each is read once by Claude, who says what in it is lasting about them, and those
 * lines go on the page about them by themselves. Chat reads the rest when it needs it.
 */
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import type { AboutFile, AboutFiles, FileKind, FileText, Hit } from '../../shared/api.ts'
import { forgetFile } from '../backup.ts'
import { MenoError } from '../errors.ts'
import { lookInPreview } from '../reading/preview.ts'
import { newId } from '../ids.ts'
import { away, ModelError, type Gateway } from '../learn/gateway.ts'
import { adding, alike, flat, marked, oneLine, remarked, stems, type Line } from '../notes/about.ts'
import type { Notes } from '../notes/notes.ts'
import { dropFile, findInFiles, indexFile } from '../search.ts'
import type { Act, Store } from '../store.ts'
import * as P from './prompts.ts'
import { kindOf, pictureOf, textIn } from './read.ts'
import { ABOUT_THEM } from '../settings.ts'

/** What it may be at most. */
export const BIGGEST = 50 * 1024 * 1024
/** How much of it is read when it comes in. A file without pages is as long as that many would be. */
const FIRST = ABOUT_THEM.first
/** How many pages of a scan are looked at. */
const SCANNED = ABOUT_THEM.scanned
const WAITS = [15, 60, 300, 900].map((s) => s * 1000)
const TRIES = 6
/** What a line on the page about them has behind it when it came from a file. */
export const markOfFile = (id: string): string => `file:${id}`

const Found = z.object({ add: z.array(z.string()).catch([]), change: z.array(z.object({ n: z.number(), to: z.string().nullable() })).catch([]) })
type Row = { id: string; name: string; kind: FileKind; added: string; trashed: string | null; n: number; stored: string; hash: string; pages: number; at: string; read: 'text' | 'none' | 'claude' }
const ROWS = 'select f.id, f.name, f.kind, f.added, f.trashed, v.n, v.stored, v.hash, v.pages, v.at, v.read from file f join file_version v on v.file = f.id and v.n = (select max(n) from file_version where file = f.id)'
const low = (t: string) => t.normalize('NFC').toLowerCase()
const lines = (n: number) => `${n} line${n === 1 ? '' : 's'}`
/** How it is called on this Mac: no place, nothing that hides it, and not longer than a disk takes. */
const nameFrom = (given: string): string => {
  const base = given.normalize('NFC').replace(/[\p{Cc}/\\:]+/gu, ' ').replace(/\s+/g, ' ').trim().replace(/^[.\s]+/, ''), end = path.extname(base)
  return `${[...base.slice(0, base.length - end.length)].slice(0, 100).join('').trim() || 'File'}${end}`
}
/** `name`, or the first with a number behind it that is not taken. */
function free(name: string, taken: (n: string) => boolean): string {
  const end = path.extname(name), stem = name.slice(0, name.length - end.length)
  let to = name
  for (let i = 2; taken(to); i++) to = `${stem} ${i}${end}`
  return to
}
const refuse = (text: string): never => { throw new MenoError('BAD_REQUEST', text) }
/** `['pdf', file, words]` shows that place of a PDF in Preview. */
export const openOnMac = (args: string[]): Promise<void> => (args[0] === 'pdf' ? lookInPreview(args[1]!, args[2]!) : new Promise((ok, no) => execFile('/usr/bin/open', args, (e) => { if (e) no(new MenoError('NOT_FOUND', 'macOS could not open it.')); else ok() })))

export class AboutThem {
  /** One after another. What Claude reads is in a line of its own, so that nobody waits for that. */
  private readonly line: Record<'keep' | 'learn', Promise<unknown>> = { keep: Promise.resolve(), learn: Promise.resolve() }
  private readonly behind = new Set<Promise<unknown>>()
  private readonly timers = new Set<NodeJS.Timeout>()
  /** Being read, by Meno or by Claude. */
  private readonly reading = new Set<string>()
  /** Pages of a scan that were read before it broke off. */
  private readonly seen = new Map<string, string[]>()
  /** Scans that were longer than what is looked at. */
  private readonly cut = new Set<string>()
  private said: { text: string; at: number } | null = null
  private closed = false
  readonly dir: string
  /** For tests. */
  waits = WAITS
  /** What waits until Claude can be asked. */
  private readonly held = new Set<() => void>()
  constructor(private readonly store: Store, private readonly notes: Notes, private readonly models: Gateway, private readonly now: () => number, private readonly show: (args: string[]) => Promise<void> = openOnMac) {
    this.dir = path.join(store.root, 'files')
    store.onFile = (id) => {
      // Another one may have taken its name since.
      const r = this.row(id), name = free(r.name, (x) => this.live().some((o) => o.id !== id && low(o.name) === low(x)))
      if (name !== r.name) { store.db.run('update file set name = ? where id = ?', name, id); indexFile(store.db, id, name, this.pagesOf(r).map((p) => p.text)) }
      if (this.unread().includes(id)) store.db.after(() => this.look(id))
    }
  }

  async close(): Promise<void> { this.closed = true; for (const t of this.timers) clearTimeout(t); for (const stop of this.held) stop(); await Promise.all(this.behind) }
  async idle(): Promise<void> { while (this.behind.size) await Promise.all(this.behind) }
  /** At launch: what was left half done is cleared away, and what was not read yet is read. */
  settle(): void {
    if (fs.existsSync(this.dir)) for (const f of fs.readdirSync(this.dir)) if (f.startsWith('.coming-')) fs.rmSync(path.join(this.dir, f), { force: true })
    this.mend()
    for (const id of this.unread()) this.look(id)
  }
  /** It stopped while one was being replaced: the old one was moved away already, and nothing says so. It goes back to its place. */
  private mend(): void {
    const before = path.join(this.dir, 'earlier'), known = new Set(this.store.db.all<{ stored: string }>('select stored from file_version').map((v) => v.stored)), hash = (f: string) => createHash('sha256').update(fs.readFileSync(f)).digest('hex')
    for (const f of fs.existsSync(before) ? fs.readdirSync(before) : []) {
      if (known.has(`earlier/${f}`)) continue
      const from = path.join(before, f), h = hash(from), r = this.all().find((x) => x.hash === h), to = r && path.join(this.dir, r.stored)
      if (!to || (fs.existsSync(to) && hash(to) === h)) continue
      // What stands there is the new one, which never came to be. It is put beside, not thrown away.
      if (fs.existsSync(to)) fs.renameSync(to, path.join(this.dir, free(path.basename(to), (x) => fs.existsSync(path.join(this.dir, x)))))
      fs.renameSync(from, to)
    }
  }

  // ---------------------------------------------------------------- what there is

  private all(): Row[] { return this.store.db.all<Row>(`${ROWS} order by v.at desc, f.id`) }
  private live(): Row[] { return this.all().filter((r) => !r.trashed) }
  private row(id: string): Row {
    const r = this.store.db.get<Row>(`${ROWS} where f.id = ?`, id)
    if (!r) throw new MenoError('NOT_FOUND', 'That file is not here any more.')
    return r
  }
  private seenAs = (r: Row): AboutFile => ({ id: r.id, name: r.name, kind: r.kind, pages: r.pages, at: r.at, replaced: r.n > 1, words: r.read !== 'none', reading: this.reading.has(r.id) })
  list(): AboutFiles { return { files: this.live().map(this.seenAs), said: this.said && this.now() - this.said.at < 10 * 60_000 ? this.said.text : null } }
  count(): number { return this.live().length }
  /** One that is not in the trash, by its id. */
  named(id: string): { id: string; name: string } | null { const r = this.store.db.get<{ id: string; name: string }>('select id, name from file where id = ? and trashed is null', id); return r ? { id: r.id, name: r.name } : null }
  /** The file a line about them came from. */
  of(l: Line): { id: string; name: string } | null { const from = l.read?.from; return from?.startsWith('file:') ? this.named(from.slice(5)) : null }
  /** One by the name it is spoken of with. */
  byName(x: string): AboutFile | null {
    const want = low(x.trim()), all = this.live(), bare = (n: string) => low(n).replace(/\.[^.]+$/, ''), r = all.find((f) => f.id === x || low(f.name) === want) ?? all.find((f) => bare(f.name) === want)
    return r ? this.seenAs(r) : null
  }
  private pagesOf(r: Row): { n: number; text: string }[] { return this.store.db.all('select page as n, body as text from file_text where file = ? and n = ? order by page', r.id, r.n) }
  text(id: string): FileText { const r = this.row(id); return { ...this.seenAs(r), text: this.pagesOf(r) } }
  /** All of it as one text, each page with its number, for Chat. */
  whole(id: string): string { const r = this.row(id), all = this.pagesOf(r); return all.map((p) => (r.kind === 'pdf' ? `[page ${p.n}]\n${p.text}` : p.text)).join('\n\n').trim() }
  /** Which version of it there is, so that it can be told whether it is still the one that was read. */
  version(id: string): number | null { return this.named(id) ? this.row(id).n : null }
  find(q: string): Hit[] { return findInFiles(this.store.db, q) }
  trashed(): { id: string; title: string; at: string; file: true }[] { return this.all().flatMap((r) => (r.trashed ? [{ id: r.id, title: r.name, at: r.trashed, file: true as const }] : [])) }

  // ---------------------------------------------------------------- bringing in and taking away

  private queue<T>(work: () => Promise<T>, of: 'keep' | 'learn' = 'keep'): Promise<T> {
    const p = this.line[of].then(work, work), done = p.catch(() => {}).finally(() => { this.behind.delete(done) })
    this.line[of] = done
    this.behind.add(done)
    return p
  }
  /** Where what is on its way stands until it is whole. */
  coming(): string { fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 }); return path.join(this.dir, `.coming-${randomUUID()}`) }
  private changed(): void { this.store.tabs.all({ type: 'tree' }) }
  private say(text: string | null): void { this.said = text === null ? null : { text, at: this.now() } }

  /** `at`: a copy that is ours already. With `instead`, it takes the place of that file, which is kept as an earlier version. */
  take(at: string, given: string, instead: string | null = null): Promise<AboutFile> {
    return this.queue(async () => {
      if (instead) { this.reading.add(instead); this.changed() }
      try { return await this.taken(at, nameFrom(given), instead ? this.row(instead) : null) } finally {
        fs.rmSync(at, { force: true })
        if (instead && !this.unread().includes(instead)) { this.reading.delete(instead); this.changed() }
      }
    })
  }
  private async taken(at: string, name: string, old: Row | null): Promise<AboutFile> {
    const kind = kindOf(name)
    if (!kind) throw new MenoError('BAD_REQUEST', 'Meno can read PDF, Word, Markdown and text files.')
    if (old?.trashed) throw new MenoError('CONFLICT', 'That file is in the trash.')
    // Case makes no difference in names on a Mac.
    const hash = createHash('sha256').update(fs.readFileSync(at)).digest('hex'), had = this.live().find((r) => r.hash === hash)
    if (had) { this.say(had.id === old?.id ? `That is the ${had.name} you have already.` : `${had.name} is there already.`); return this.seenAs(had) }
    const pages = await textIn(at, name), words = pages.some(Boolean) || (kind !== 'pdf' && refuse(`There are no words in ${name} that can be read.`)), id = old?.id ?? newId('d'), n = (old?.n ?? 0) + 1, when = new Date(this.now()).toISOString()
    let earlier: string | null = null, moved = false
    if (old) {
      const before = path.join(this.dir, 'earlier'), end = path.extname(old.stored), stem = path.basename(old.stored, end)
      fs.mkdirSync(before, { recursive: true, mode: 0o700 })
      earlier = `earlier/${free(`${stem} (${old.at.slice(0, 10)})${end}`, (x) => fs.existsSync(path.join(before, x)))}`
      // They may have taken it out of the folder themselves.
      moved = fs.existsSync(path.join(this.dir, old.stored))
      if (moved) fs.renameSync(path.join(this.dir, old.stored), path.join(this.dir, earlier))
    }
    const shown = free(name, (x) => this.live().some((r) => r.id !== id && low(r.name) === low(x))), stored = free(shown, (x) => fs.existsSync(path.join(this.dir, x)))
    try {
      fs.renameSync(at, path.join(this.dir, stored))
      fs.chmodSync(path.join(this.dir, stored), 0o600)
      await this.store.change((db) => {
        if (old) { db.run('update file set name = ?, kind = ? where id = ?', shown, kind, id); db.run('update file_version set stored = ? where file = ? and n = ?', earlier, id, old.n) } else db.run('insert into file(id, name, kind, added) values (?, ?, ?, ?)', id, shown, kind, when)
        db.run('insert into file_version(file, n, stored, hash, pages, at, read) values (?, ?, ?, ?, ?, ?, ?)', id, n, stored, hash, kind === 'pdf' ? pages.length : 0, when, words ? 'text' : 'none')
        for (const [i, body] of pages.entries()) db.run('insert into file_text(file, n, page, body) values (?, ?, ?, ?)', id, n, i + 1, body)
        indexFile(db, id, shown, pages)
        if (words) this.wait(id, true)
      })
    } catch (e) {
      fs.rmSync(path.join(this.dir, stored), { force: true })
      if (old && earlier && moved) fs.renameSync(path.join(this.dir, earlier), path.join(this.dir, old.stored))
      throw e
    }
    this.say(null)
    if (words) this.look(id)
    this.changed()
    return this.seenAs(this.row(id))
  }
  async trash(id: string, away = true): Promise<string> { const r = this.row(id); if (!!r.trashed === away) return ''; return this.store.act(away ? `Moved ${r.name} to the trash` : `Put ${r.name} back`, null, [{ op: 'file', page: '', file: id, away }]) }
  /** From everywhere Meno keeps it, also the daily copies. The lines on the page about them are theirs by now, and stay. */
  forever(id: string): Promise<void> {
    return this.queue(async () => {
      const r = this.row(id)
      if (!r.trashed) throw new MenoError('CONFLICT', 'Only a file in the trash can be deleted forever.')
      const kept = this.store.db.all<{ stored: string }>('select stored from file_version where file = ?', id)
      // The files first: if this breaks off, it is still in the trash and can be deleted again.
      for (const v of kept) fs.rmSync(path.join(this.dir, v.stored), { force: true })
      forgetFile(this.store.root, id)
      await this.store.change((db) => { this.wait(id, false); dropFile(db, id) })
      this.store.db.flush()
      this.seen.delete(r.hash)
      this.changed()
    })
  }
  /** The real one, in the program it opens with, or where it is in Finder. */
  async original(id: string, where: 'open' | 'finder'): Promise<void> {
    const at = path.join(this.dir, this.row(id).stored)
    if (!fs.existsSync(at)) throw new MenoError('NOT_FOUND', 'The original is not in Meno’s folder any more.')
    await this.show(where === 'open' ? [at] : ['-R', at])
  }

  // ---------------------------------------------------------------- what it says about them

  private unread(): string[] { return this.store.setting<string[]>('unread') ?? [] }
  private wait(id: string, on: boolean): void { this.store.db.run('insert into setting(key, value) values (?, ?) on conflict(key) do update set value = excluded.value', 'unread', JSON.stringify([...this.unread().filter((x) => x !== id), ...(on ? [id] : [])])) }
  private look(id: string, tries = 0): void {
    this.reading.add(id)
    void this.queue(async () => {
      if (this.closed) return
      try { await this.learn(id); if (this.named(id)) await this.store.change(() => this.wait(id, false)) } catch (e) {
        if (this.closed) return
        const why = e instanceof ModelError ? e : null, gone = away(e)
        if (!why && !(e instanceof MenoError)) console.error('file:', (e as Error).stack)
        if (!gone && (why?.never || tries >= TRIES)) { await this.store.change(() => this.wait(id, false)); this.say(`Claude could not read ${this.row(id).name}, so About you stays as it was.`) } else if (why?.why !== 'cancelled') {
          if (gone || tries === 1) this.say(`Claude cannot be reached. ${this.row(id).name} is read for About you later.`)
          if (gone) { const stop = this.models.later(e, () => { this.held.delete(stop); if (this.unread().includes(id)) this.look(id, tries) }); this.held.add(stop); return }
          const t = setTimeout(() => { this.timers.delete(t); if (this.unread().includes(id)) this.look(id, tries + 1) }, this.waits[Math.min(tries, this.waits.length - 1)]!)
          t.unref()
          this.timers.add(t)
        }
      } finally { this.reading.delete(id); this.changed() }
    }, 'learn').catch(() => {})
  }
  private async learn(id: string): Promise<void> {
    if (!this.named(id)) return
    const r = this.row(id), text = this.pagesOf(r).slice(0, FIRST.pages).map((p) => p.text).join('\n\n').slice(0, FIRST.letters)
    if (!text.trim()) return
    const before = this.notes.lines(), from = markOfFile(id), mine = before.filter((l) => l.read?.from === from), known = before.filter((l) => l.read?.from !== from)
    const got = await this.models.json({ role: 'file', system: P.FILE, text: P.fileMsg(mine.map((l) => l.words), known.map((l) => l.words), text, this.notes.memory.forgotten()) }, Found)
    if (!this.named(id) || this.row(id).n !== r.n) return
    // Nothing is kept that the file does not say.
    const all = stems(text), says = (t: string) => { const want = stems(t); return want.length > 0 && want.filter((w) => all.some((x) => x === w || (Math.min(x.length, w.length) > 3 && (x.startsWith(w) || w.startsWith(x))))).length >= want.length * 0.6 }
    const fit = (t: string) => { const line = oneLine(t).slice(0, 300); return line && says(line) && !this.notes.memory.isForgotten(line) ? line : null }
    const page = await this.notes.aboutPage(), today = this.notes.today(), as = { kind: 'background' as const, from }
    let changed = 0, added = 0, off = 0
    const acts = (): Act[] => {
      changed = added = off = 0
      const here = this.notes.lines(), had = new Set(here.map((l) => flat(l.words))), out: Act[] = [], done = new Set<string>()
      for (const c of got.change) {
        const l = here.find((x) => x.read?.from === from && x.words === mine[c.n - 1]?.words), to = c.to === null ? null : fit(c.to)
        if (!l || done.has(l.words) || (c.to !== null && (!to || flat(to) === flat(l.words)))) continue
        done.add(l.words)
        const twice = to !== null && had.has(flat(to))
        out.push({ op: 'edit', page, edit: { kind: 'set_line', line: l.line, to: to === null || twice ? null : remarked(l.line.replace(l.words, () => to), today, as) } })
        if (to === null || twice) off++; else { changed++; had.add(flat(to)) }
      }
      // A line that they have changed by hand is theirs now, and its old wording does not come back beside it.
      const fresh = [...new Map(got.add.flatMap((t) => { const line = fit(t); return line && !had.has(flat(line)) && !here.some((l) => l.read?.from !== from && alike(line, l.words)) ? [[flat(line), line] as const] : [] })).values()].slice(0, P.MOST)
      added = fresh.length
      if (added) out.unshift({ op: 'edit', page, edit: adding(this.store.read(page).text, fresh.map((t) => marked(t, today, as)).join('\n\n')) })
      return out
    }
    const what = () => [changed && `${changed} changed`, added && `${added} added`, off && `${off} taken off`].filter(Boolean).join(', ')
    if (!acts().length) return
    const names = [changed && `Changed ${lines(changed)}`, added && `${changed ? 'added' : 'Added'} ${lines(added)}`, off && `${changed || added ? 'took off' : 'Took off'} ${lines(off)}`].filter(Boolean).join(' and '), says_ = `${names} ${changed || off ? 'in' : 'to'} About you from ${r.n > 1 ? 'the new ' : ''}${r.name}`
    const was = what()
    if (await this.store.act(says_, page, acts) && was === what()) this.say(`${this.cut.delete(id) ? `Claude read the first ${SCANNED} pages. ` : ''}${says_}.`)
  }

  /** For a scan, which has no words in it: Claude looks at its pages, once, because they pressed for it. */
  scan(id: string): void {
    const r = this.row(id)
    if (r.kind !== 'pdf' || r.read !== 'none' || this.reading.has(id)) return
    this.reading.add(id)
    this.say(null)
    this.changed()
    void this.queue(async () => {
      try {
        const got = this.seen.get(r.hash) ?? []
        this.seen.set(r.hash, got)
        for (let n = got.length + 1; n <= Math.min(r.pages, SCANNED) && !this.closed; n++) {
          const image = await pictureOf(path.join(this.dir, r.stored), r.name, n)
          got.push((await this.models.run({ role: 'scan', system: P.SCAN, text: P.scanMsg(n), image, fresh: true })).replace(/^\(nothing\)$/i, '').trim())
        }
        if (this.closed || !this.named(id) || this.row(id).n !== r.n) return
        if (!got.some(Boolean)) { this.say(`There are no words to read in ${r.name}.`); return }
        await this.store.change((db) => {
          db.run("update file_version set read = 'claude' where file = ? and n = ?", id, r.n)
          for (const [i, body] of got.entries()) db.run('update file_text set body = ? where file = ? and n = ? and page = ?', body, id, r.n, i + 1)
          indexFile(db, id, r.name, got)
          this.wait(id, true)
        })
        this.seen.delete(r.hash)
        if (r.pages > SCANNED) { this.cut.add(id); this.say(`Claude read the first ${SCANNED} pages of ${r.name}.`) }
        this.look(id)
      } catch (e) {
        if (!(e instanceof ModelError || e instanceof MenoError)) console.error('scan:', (e as Error).stack)
        if (!this.closed) this.say(e instanceof MenoError ? e.message : `Claude could not read ${r.name} just now. Try again later.`)
      } finally { if (!this.unread().includes(id)) this.reading.delete(id); this.changed() }
    }, 'learn').catch(() => {})
  }
}
