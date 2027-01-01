/**
 * A folder of files that is theirs, such as an Obsidian vault. Chat reads in it. Nothing here writes, renames or deletes
 * anything there, and nothing outside of it is read: links are passed over, and so is whatever is hidden.
 */
import { constants } from 'node:fs'
import fs, { type FileHandle } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { FolderList, FolderState } from '../shared/api.ts'
import { MenoError } from './errors.ts'

/** `path` is from the folder, with its ending. `key` is what it is compared by. */
export type FileRow = { path: string; name: string; key: string }
export type Found = { path: string; changed: string; text: string }
export type Read = { path: string; name: string; changed: string; text: string }
type Chosen = { path: string; name: string }
type Keeps = { root: string; setting: <T>(key: string) => T | null; keepFolder: (to: Chosen | null) => Promise<void> }

const OURS = /\.(md|markdown|txt)$/i
const LIMIT = { files: 20_000, deep: 40, size: 5_000_000, searchMs: 15_000, readMs: 15_000, at: 16 }
/** What says nothing about what is looked for. */
const SMALL = new Set('a an and are about at by did do does for from has have how i in is it me my note notes of on or say says that the their this to was what when where which who why with you your obsidian file files vault'.split(' '))

const GONE = 'The folder they chose cannot be found any more. It was moved, renamed or deleted, or its disk is not there. They can choose it again in Settings.'
const SHUT = 'macOS does not let Meno read that folder. They can allow it in System Settings, under Privacy & Security, Files and Folders.'
const SHUT_THEM = 'macOS does not let Meno read that folder. Allow it in System Settings, under Privacy & Security, Files and Folders.'
const bad = (e: unknown): string => (e as NodeJS.ErrnoException).code ?? ''
const shut = (e: unknown) => bad(e) === 'EPERM' || bad(e) === 'EACCES'
const fold = (t: string): string => (/[^\p{ASCII}]/u.test(t) ? t.normalize('NFD').replace(/\p{M}/gu, '') : t).toLowerCase()
const same = (t: string): string => t.normalize('NFC').toLowerCase()
/** What a name looks like once it was put before the model. */
const shownAs = (t: string): string => t.replaceAll('<', '‹').replace(/\s+/g, ' ').trim()
export const bareName = (p: string): string => path.posix.basename(p).replace(OURS, '')
const holds = (outer: string, inner: string): boolean => outer === inner || `${same(inner)}/`.startsWith(`${same(outer)}${outer.endsWith('/') ? '' : '/'}`)
export const within = <T>(p: Promise<T>, ms: number, or: () => T | Promise<never>): Promise<T> => { let t: NodeJS.Timeout; return Promise.race([p, new Promise<T>((ok, no) => { t = setTimeout(() => { try { Promise.resolve(or()).then(ok, no) } catch (e) { no(e as Error) } }, ms) })]).finally(() => clearTimeout(t)) }

/** The words that are looked for. A plural finds the singular too. */
function wanted(query: string): string[] {
  const all = fold(query).match(/[\p{L}\p{N}]+/gu) ?? [], big = all.filter((w) => !SMALL.has(w))
  return [...new Set((big.length ? big : all).map((w) => (w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w)))].slice(0, 12)
}
/** Whether a word begins with it. Where words are not set apart, anywhere will do. */
function has(text: string, w: string): boolean {
  if (/[^\p{ASCII}]/u.test(w)) return text.includes(w)
  for (let i = text.indexOf(w); i >= 0; i = text.indexOf(w, i + 1)) if (i === 0 || !/[\p{L}\p{N}]/u.test(text[i - 1]!)) return true
  return false
}
/** The lines that say most of it. */
function passage(text: string, words: string[]): string {
  const lines = text.split('\n')
  let best = -1, most = 0
  for (const [i, l] of lines.entries()) { const f = fold(l), n = words.filter((w) => has(f, w)).length; if (n > most) { most = n; best = i; if (n === words.length) break } }
  if (best < 0) return lines.filter((l) => l.trim()).slice(0, 3).join(' ').slice(0, 400)
  const line = lines[best]!, f = fold(line), at = f.length === line.length ? Math.max(0, Math.min(...words.map((w) => f.indexOf(w)).filter((n) => n >= 0)) - 120) : 0
  return [line.slice(at, at + 400), ...lines.slice(best + 1, best + 3)].join(' ').replace(/\s+/g, ' ').trim().slice(0, 500)
}
export function decode(b: Buffer): string | null {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b)
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b)
  return b.includes(0) ? null : b.toString('utf8').replace(/^\uFEFF/, '')
}

export class Folder {
  constructor(private readonly store: Keeps, private readonly home = os.homedir()) {}

  chosen(): Chosen | null { return this.store.setting<Chosen | null>('folder') }
  /** For Settings: which one, and what is wrong with it. */
  async state(): Promise<FolderState | null> {
    const at = this.chosen()
    if (!at) return null
    const trouble = await within(this.root().then(() => null, (e: unknown) => (e instanceof MenoError && e.message === SHUT ? 'shut' as const : 'gone' as const)), 3000, () => null)
    return { name: at.name, path: this.shown(at.path), trouble }
  }
  private full(at: string): string { return path.resolve(this.home, at.trim().replace(/^~(?=\/|$)/, this.home)) }
  private shown(at: string): string { return holds(this.home, at) ? `~${at.slice(this.home.length)}` : at }
  /** The folders in a folder, by name, to choose one from. No file is named. */
  async inside(asked: string): Promise<FolderList> {
    const at = this.full(asked)
    let all
    try { all = await fs.readdir(at, { withFileTypes: true }) } catch (e) { throw new MenoError('NOT_FOUND', shut(e) ? SHUT_THEM : 'There is no folder at that place.') }
    const names = all.filter((d) => d.isDirectory() && !d.name.startsWith('.') && !(at === this.home && d.name === 'Library')).map((d) => d.name).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    const cloud = path.join(this.home, 'Library/Mobile Documents/iCloud~md~obsidian/Documents'), there = at === this.home && await fs.access(cloud).then(() => true, () => false)
    return { path: this.shown(at), up: at === '/' ? null : this.shown(path.dirname(at)), folders: [...(there ? [{ name: 'Obsidian in iCloud', path: this.shown(cloud) }] : []), ...names.slice(0, 2000).map((name) => ({ name, path: this.shown(path.join(at, name)) }))] }
  }
  async choose(asked: string): Promise<FolderState | null> {
    let at: string
    try { at = await fs.realpath(this.full(asked)); await fs.readdir(at) } catch (e) { throw new MenoError('REFUSED', shut(e) ? SHUT_THEM : 'That folder cannot be read.') }
    const home = await fs.realpath(os.homedir()), own = [path.join(home, 'Library', 'Application Support', 'Meno'), await fs.realpath(this.store.root)]
    if (own.some((o) => holds(o, at))) throw new MenoError('REFUSED', 'That is where Meno keeps its own files. Choose another folder.')
    if (holds(at, home) || own.some((o) => holds(at, o))) throw new MenoError('REFUSED', 'That folder holds far more than notes. Choose the one your notes are in.')
    await this.store.keepFolder({ path: at, name: path.basename(at) })
    return this.state()
  }
  async remove(): Promise<void> { await this.store.keepFolder(null) }

  /** Where it is, once it is known to be there still, and to be itself and not a link to somewhere else. */
  private async root(): Promise<string> {
    const at = this.chosen()
    if (!at) throw new MenoError('NOT_FOUND', 'No folder is chosen. They can choose one in Settings.')
    try { if ((await fs.realpath(at.path)) !== at.path || !(await fs.stat(at.path)).isDirectory()) throw new MenoError('NOT_FOUND', GONE); await fs.access(at.path, constants.R_OK | constants.X_OK); (await fs.opendir(at.path)).close().catch(() => {}) } catch (e) { throw e instanceof MenoError ? e : new MenoError('NOT_FOUND', shut(e) ? SHUT : GONE) }
    return at.path
  }
  /** Every note in it as it is now. `more`: there are too many to go through. */
  async list(signal?: AbortSignal): Promise<{ files: FileRow[]; more: boolean }> {
    const root = await this.root(), files: FileRow[] = []
    let level = [''], more = false
    for (let deep = 0; level.length && !more && !signal?.aborted; deep++) {
      if (deep > LIMIT.deep) { more = true; break }
      const next: string[] = []
      for (let i = 0; i < level.length && !more; i += LIMIT.at) {
        const got = await Promise.all(level.slice(i, i + LIMIT.at).map(async (dir) => ({ dir, all: await fs.readdir(path.join(root, dir), { withFileTypes: true }).catch(() => []) })))
        for (const { dir, all } of got) for (const d of all) {
          if (d.name.startsWith('.') || d.isSymbolicLink()) continue
          const at = dir ? `${dir}/${d.name}` : d.name
          if (d.isDirectory()) next.push(at)
          else if (d.isFile() && OURS.test(d.name)) { if (files.length >= LIMIT.files) { more = true; break } files.push({ path: at, name: bareName(at), key: same(at) }) }
        }
      }
      level = next
    }
    files.sort((a, b) => (a.path < b.path ? -1 : 1))
    return { files, more }
  }
  /** The words of one file. It is looked at after it was opened, so that what is read is what stands in the folder. */
  private async words(root: string, at: string, wait: boolean): Promise<{ text: string; changed: number } | 'away' | 'big' | 'other' | 'gone' | 'shut'> {
    const full = path.join(root, at)
    let h: FileHandle | null = null
    try {
      h = await fs.open(full, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
      const s = await h.stat(), real = await fs.realpath(full), there = await fs.lstat(full)
      if (!s.isFile() || real !== full || there.ino !== s.ino || there.dev !== s.dev) return 'gone'
      if (s.size > LIMIT.size) return 'big'
      // In iCloud and not on this Mac: reading it would fetch it, which is only worth it for the one that is asked for.
      if (!wait && s.size > 0 && s.blocks === 0) return 'away'
      const text = decode(await h.readFile())
      return text === null ? 'other' : { text, changed: s.mtimeMs }
    } catch (e) { return shut(e) ? 'shut' : 'gone' } finally { await h?.close().catch(() => {}) }
  }

  /** Those that have the words, the best first. `all`: how many there are of them. `left`: how many could not be looked into. `late`: how many there was no time for. */
  async search(query: string, signal?: AbortSignal): Promise<{ found: Found[]; all: number; left: number; late: number; of: number; more: boolean }> {
    const words = wanted(query), root = await this.root(), { files, more } = await this.list(signal), end = Date.now() + LIMIT.searchMs
    const hits: (Found & { n: number; at: number })[] = []
    let left = 0, late = 0, i = 0
    const one = async () => {
      while (i < files.length && !signal?.aborted) {
        const f = files[i++]!, name = fold(f.path)
        const got = Date.now() > end ? 'late' : await this.words(root, f.path, false)
        if (got === 'gone') continue
        if (got === 'late') late++
        else if (typeof got === 'string') left++
        const text = typeof got === 'string' ? '' : got.text, low = fold(text), at = typeof got === 'string' ? 0 : got.changed
        const inName = words.filter((w) => has(name, w)).length, all = words.filter((w) => has(low, w) || has(name, w)).length
        if (all) hits.push({ path: f.path, changed: at ? new Date(at).toISOString() : '', text: text && passage(text, words), n: all * 10 + inName * 4, at })
      }
    }
    await Promise.all(Array.from({ length: LIMIT.at }, one))
    hits.sort((a, b) => b.n - a.n || b.at - a.at)
    const least = Math.floor((hits[0]?.n ?? 0) / 10) / 2
    const fit = hits.filter((h) => Math.floor(h.n / 10) >= least)
    return { found: fit.slice(0, 20).map(({ path: p, changed, text }) => ({ path: p, changed, text })), all: fit.length, left, late, of: files.length, more }
  }
  /** The files that a name means: a path in the folder, or the name in a link. `from` is the file the link is in. */
  static find(files: FileRow[], name: string, from: string | null = null): FileRow[] {
    // As it was given out, whatever is in it: a file can have a | or a blank at the start in its name.
    const given = files.filter((f) => f.key === same(name)), alike = given.length ? given : files.filter((f) => shownAs(f.key) === shownAs(same(name)))
    if (alike.length) return alike
    const bare = same(name.normalize('NFC').replace(/\\?\|.*$/, '').trim().replace(/^\/+/, '')), forms = [bare, bare.replace(/#.*$/, '').trim()].filter(Boolean)
    const plain = (p: string) => p.replace(OURS, '')
    for (const want of forms) {
      const exact = files.filter((f) => f.key === want), byPath = exact.length ? exact : files.filter((f) => plain(f.key) === want)
      if (byPath.length) return byPath
      if (from !== null) {
        const beside = path.posix.normalize(path.posix.join(path.posix.dirname(same(from)), want)), there = files.filter((f) => f.key === beside || plain(f.key) === beside)
        if (there.length) return there.slice(0, 1)
      }
      const byName = files.filter((f) => f.key.endsWith(`/${want}`) || plain(f.key).endsWith(`/${want}`))
      // A link means the nearest to the top, as it does in Obsidian.
      if (byName.length) return from === null ? byName : [byName.toSorted((a, b) => a.path.split('/').length - b.path.split('/').length)[0]!]
    }
    return []
  }
  async read(name: string, signal?: AbortSignal): Promise<Read & { files: FileRow[] }> {
    const root = await this.root(), { files } = await this.list(signal), under = name.startsWith(`${root}/`) ? name.slice(root.length + 1) : name, all = Folder.find(files, under)
    if (!all.length) throw new MenoError('NOT_FOUND', `There is no file “${name.slice(0, 200)}” in their folder. search_folder and list_folder give the ones that are there.`)
    if (all.length > 1) throw new MenoError('CONFLICT', `More than one file has that name. Give the whole path: ${all.slice(0, 20).map((f) => f.path.replaceAll('<', '‹')).join('; ')}`)
    const f = all[0]!, got = await within(this.words(root, f.path, true), LIMIT.readMs, () => 'away' as const)
    if (typeof got === 'string') throw new MenoError('NOT_FOUND', { away: `“${f.name}” is in iCloud and did not arrive on this Mac in time. Try again in a moment.`, big: `“${f.name}” is too large to read.`, other: `“${f.name}” does not hold text.`, gone: `“${f.name}” is not there any more.`, shut: `macOS does not let Meno read “${f.name}”.` }[got])
    return { ...f, changed: new Date(got.changed).toISOString(), text: got.text, files }
  }
  /** When each of these was last changed. */
  async times(files: { path: string }[]): Promise<Map<string, number>> {
    const root = await this.root(), out = new Map<string, number>()
    let i = 0
    await Promise.all(Array.from({ length: LIMIT.at }, async () => { while (i < files.length) { const f = files[i++]!; const s = await fs.lstat(path.join(root, f.path)).catch(() => null); if (s?.isFile()) out.set(f.path, s.mtimeMs) } }))
    return out
  }
}

/** What the links in a file lead to, and what is in it that is not text. */
export function linksIn(text: string, from: string, files: FileRow[]): { to: { says: string; path: string }[]; other: string[] } {
  const to = new Map<string, string>(), other = new Set<string>()
  const take = (raw: string, embedded: boolean) => {
    if (to.size + other.size >= 60) return
    const target = raw.replace(/\\?\|.*$/, '').trim(), bare = target.replace(/#.*$/, '').trim()
    if (!bare || /^[a-z][a-z0-9+.-]*:/i.test(bare)) return
    const it = Folder.find(files, target, from)[0]
    if (it) { if (it.path !== from && !to.has(it.path)) to.set(it.path, target) } else if (embedded || (/\.[a-z0-9]{2,5}$/i.test(bare) && !OURS.test(bare))) other.add(bare)
  }
  for (const m of text.matchAll(/(!?)\[\[([^\]\n]+)\]\]/g)) take(m[2]!, !!m[1])
  for (const m of text.matchAll(/(!?)\[[^\]\n]*\]\(\s*<?([^)\n>]+?)>?(?:\s+"[^"\n]*")?\s*\)/g)) { let at = m[2]!; try { at = decodeURIComponent(at) } catch { /* As it stands. */ } take(at, !!m[1]) }
  return { to: [...to].map(([p, says]) => ({ says, path: p })), other: [...other] }
}
