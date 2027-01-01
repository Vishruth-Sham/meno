/** What Chat can do with the files about them and with the folder they chose. It reads, and brings copies in. It never changes a file. */
import { z } from 'zod'
import { LIMITS, type Bit } from '../../shared/api.ts'
import type { AboutThem } from '../about/files.ts'
import { MenoError } from '../errors.ts'
import { bareName, linksIn, within, type Folder } from '../folder.ts'
import { copyIn } from '../import.ts'
import { quoted } from '../learn/prompts.ts'
import type { Store } from '../store.ts'
import { prompt } from '../prompts.ts'
import { CHAT } from '../settings.ts'

const T = prompt('chat/file-tools'), Message = prompt('chat/message')

/** Kept with a reply: which files were read for it, in which folder, and when each had last been changed. */
export type FilesRead = { kind: 'files'; root: string; files: string[]; was?: number[] }
/** Stands for the folder where it was one of the files about them. Those go by their id, and `was` is the version of each. */
export const ABOUT = 'about'
/** Before the name of one of them, so that it is told from what is in the folder. */
const AT = 'Files about them/'
/** Of the files that were read for earlier replies, those that are not as they were then. */
export async function changedSince(folder: Folder, theirs: AboutThem, read: FilesRead[]): Promise<(b: FilesRead, file: string) => boolean> {
  const root = folder.chosen()?.path, mine = read.filter((b) => b.root === root && b.was)
  const now = mine.length ? await within(folder.times([...new Set(mine.flatMap((b) => b.files))].map((path) => ({ path }))), 2000, () => new Map<string, number>()).catch(() => new Map<string, number>()) : new Map<string, number>()
  return (b, file) => { const was = b.was?.[b.files.indexOf(file)]; if (b.root === ABOUT) return theirs.version(file) !== was; return b.root === root && was !== undefined && Math.floor(now.get(file) ?? -1) !== was }
}
/** What they were called when they were read is not kept, so one that is gone is not named. */
export const nameOf = (b: FilesRead, file: string, theirs: AboutThem): string => (b.root === ABOUT ? `${AT}${theirs.named(file)?.name ?? '(a file that is gone)'}` : file)
export const filesBit = (b: FilesRead, now: string | undefined, theirs: AboutThem): Bit => (b.root === ABOUT ? { kind: 'files', on: true, files: b.files.flatMap((f) => { const x = theirs.named(f); return x ? [{ path: x.name, name: x.name, in: '', about: x.id }] : [] }) } : { kind: 'files', on: b.root === now, files: b.files.map((f) => ({ path: f, name: bareName(f), in: f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '' })) })
export const readIn = (read: Map<string, Map<string, number>>): FilesRead[] => [...read].map(([root, all]) => ({ kind: 'files', root, files: [...all.keys()], was: [...all.values()] }))
/** How many of them there are. Their names are only given when they are looked up. */
export const aboutWords = (t: AboutThem): string => { const n = t.count(); return n ? Message('files about them', { count: n }) : Message('no files about them') }

/** What is known of the folder before anything is looked up. */
export const folderWords = (f: Folder): string => { const at = f.chosen(); return at ? Message('their folder', { name: quoted('name', at.name) }) : Message('no folder') }

type Now = { signal: AbortSignal; entry: string; read: Map<string, Map<string, number>>; did: (what: string) => void; had: (what: string) => void }
type Add = <S extends z.ZodRawShape>(name: string, says: string, shape: S, run: (a: z.infer<z.ZodObject<S>>) => Promise<string>) => void
const day = (t: string | number | undefined) => (t ? new Date(t).toLocaleDateString('sv') : 'not known')
const PART = CHAT.part, MANY = CHAT.files

/** `subject`: one of theirs by its id or name, and what puts pages in it. */
export function folderTools(add: Add, folder: Folder, theirs: AboutThem, store: Store, now: () => Now, subject: (x: string) => { name: string; put: (pages: string[]) => Promise<void> }): void {
  /** One of the files about them, if that is what is meant. In the folder there may be one with the same name, so there it goes first. */
  const about = (x: string) => theirs.byName(x.startsWith(AT) ? x.slice(AT.length) : x)
  const readOne = async (x: string): Promise<{ about: string; name: string; text: string } | Awaited<ReturnType<Folder['read']>>> => {
    const mine = () => { const f = about(x); return f && { about: f.id, name: f.name.replace(/\.[^.]+$/, ''), text: theirs.whole(f.id) } }
    if (x.startsWith(AT) || !folder.chosen()) { const f = mine(); if (f) return f; if (x.startsWith(AT) || theirs.count()) throw new MenoError('NOT_FOUND', T('no such file')) }
    try { return await folder.read(x, now().signal) } catch (e) { const f = mine(); if (f) return f; throw e }
  }
  /** What the folder has to say. When it cannot be read, the files about them still can. */
  const inFolder = async (look: () => Promise<string>): Promise<string> => { if (!folder.chosen() && theirs.count()) return ''; try { return await look() } catch (e) { if (theirs.count() && e instanceof MenoError) return e.message; throw e } }
  const kinds = { pdf: 'PDF', word: 'Word', markdown: 'Markdown', text: 'text' }
  add('search_folder', T('search_folder'), { query: z.string().max(300).describe(T('search_folder: query')) }, async ({ query }) => [theirs.find(query).slice(0, 12).map((h) => `${quoted('file', AT + h.title)}${h.file!.page > 1 ? `, page ${h.file!.page}` : ''}: ${h.text ? quoted('passage', h.text.slice(0, 500)) : '(only its name is known)'}`).join('\n') || (theirs.count() ? T('nothing in the files about them', { count: theirs.count() }) : ''), await inFolder(async () => {
    const { found, all, left, late, of, more } = await folder.search(query, now().signal)
    const rest = [all > found.length ? T('more than are given', { all, given: found.length }) : '', late ? T('no time for some', { count: late }) : '', left ? T('some cannot be looked into', { count: left }) : '', more ? T('too many to go through') : ''].filter(Boolean).join(' ')
    return `${found.map((f) => `${quoted('file', f.path)}, changed ${day(f.changed)}: ${f.text ? quoted('passage', f.text) : '(only its name is known)'}`).join('\n') || `Nothing was found in ${of} files of the folder.`}${rest ? `\n${rest}` : ''}`
  })].filter(Boolean).join('\n\n'))
  add('list_folder', T('list_folder'), { in: z.string().max(1000).optional().describe(T('list_folder: in')) }, async (a) => [a.in ? '' : `FILES ABOUT THEM, ${theirs.count()}:\n${theirs.list().files.map((f) => `- ${quoted('file', AT + f.name)}, ${kinds[f.kind]}${f.pages ? `, ${f.pages} pages` : ''}, from ${day(f.at)}${f.words ? '' : ', a scan with no words that can be read yet'}`).join('\n') || '(none)'}`, await inFolder(async () => {
    const { files, more } = await folder.list(now().signal), under = a.in?.normalize('NFC').toLowerCase().replace(/^\/+|\/+$/g, ''), some = under ? files.filter((f) => f.key.startsWith(`${under}/`)) : files
    const times = await folder.times(some), rows = some.toSorted((x, y) => (times.get(y.path) ?? 0) - (times.get(x.path) ?? 0))
    return `THEIR FOLDER, ${rows.length} files${more ? ' or more' : ''}.\n${rows.slice(0, MANY).map((f) => `- ${quoted('file', f.path)}, changed ${day(times.get(f.path))}`).join('\n')}${rows.length > MANY ? `\n${T('only the newest')}` : ''}`
  })].filter(Boolean).join('\n\n'))
  add('read_file', T('read_file'), { file: z.string().max(1000).describe(T('read_file: file')), from: z.number().int().min(0).optional().describe(T('read_file: from')) }, async (a) => {
    const f = await readOne(a.file), from = a.from ?? 0, part = f.text.slice(from, from + PART), more = f.text.length > from + PART ? T('there is more of it', { from: from + PART }) : '', { read } = now()
    if ('about' in f) {
      read.set(ABOUT, (read.get(ABOUT) ?? new Map<string, number>()).set(f.about, theirs.version(f.about)!))
      return [`${quoted('file', AT + theirs.named(f.about)!.name)}:\n${quoted('text', part || T('a scan without words'))}`, more].filter(Boolean).join('\n')
    }
    const root = folder.chosen()?.path ?? '', { to, other } = linksIn(part, f.path, f.files)
    read.set(root, (read.get(root) ?? new Map<string, number>()).set(f.path, Date.parse(f.changed)))
    return [
      `${quoted('file', f.path)}, changed ${day(f.changed)}:\n${quoted('text', part || '(empty)')}`,
      more,
      to.length ? `It links to: ${to.map((l) => `${quoted('link', l.says)} is ${quoted('file', l.path)}`).join('; ')}` : '',
      other.length ? `In it, and not to be seen by you: ${other.map((o) => quoted('link', o)).join('; ')}` : '',
    ].filter(Boolean).join('\n')
  })
  add('bring_in', T('bring_in'), { files: z.array(z.string().max(1000)).min(1).max(50).describe(T('bring_in: files')), subject: z.string().max(LIMITS.title).optional().describe(T('bring_in: subject')) }, async (a) => {
    const to = a.subject ? subject(a.subject) : null, got = []
    for (const f of a.files) got.push(await readOne(f))
    const { pages } = await copyIn(store, [...new Map(got.map((g) => ['about' in g ? g.about : g.path, g])).values()], now().entry), made = pages.filter((p) => !p.had), had = pages.filter((p) => p.had)
    if (to) await to.put(made.map((p) => p.id))
    const said = [made.length ? `Brought in ${made.map((p) => p.title).join(', ')}${to ? ` and put ${made.length === 1 ? 'it' : 'them'} in ${to.name}` : ''}.` : '', had.length ? `In Meno already, with the same text: ${had.map((p) => p.title).join(', ')}.` : ''].filter(Boolean).join(' ')
    if (!made.length) now().had(`${had.length > 3 ? `${had.length} pages` : had.map((p) => p.title).join(', ')} in Meno already`)
    now().did(said)
    return made.some((p) => p.cut) ? `${said} The block at the top, such as tags, was left out.` : said
  })
}
