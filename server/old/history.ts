/** The earlier versions of pages and drawings, out of the git repository the old notebook kept. It is only read. */
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { MenoError } from '../errors.ts'
import { parseBoard } from '../../shared/board/types.ts'
import { rawBoard } from '../boards/rows.ts'
import type { Db } from '../db.ts'
import { getKey, parsePage } from '../frontMatter.ts'
import { boardChanged, pageChanged, type Drawing } from '../history.ts'

function git(root: string, args: string[], input = ''): Promise<Buffer> {
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))), GIT_OPTIONAL_LOCKS: '0' }
  return new Promise((done, failed) => {
    const p = execFile('git', ['-C', root, '-c', 'core.quotepath=false', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', ...args], { env, encoding: 'buffer', maxBuffer: 2 ** 31 - 1 }, (e, out) => (e ? failed(e) : done(out)))
    p.stdin!.end(input)
  })
}
type State = { at: string; blob: string }
/** `lost` are pages and drawings that were in it once and are nowhere now. They stay in the old folder. */
export async function history(db: Db, root: string): Promise<{ lost: number }> {
  if (!fs.existsSync(path.join(root, '.git')) || !(await git(root, ['rev-parse', '-q', '--verify', 'HEAD']).catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') throw new MenoError('REFUSED', 'The old notebook has its history in git, and git is not on this computer.'); return null }))) return { lost: 0 }
  // One line for each commit, and one for each file it changed.
  const log = (await git(root, ['log', '--reverse', '--first-parent', '-m', '--root', '--raw', '--no-renames', '--no-abbrev', '-z', '--format=%x01%cI', 'HEAD'])).toString('utf8').split('\0')
  const changes: State[] = []
  let at = ''
  for (let i = 0; i < log.length; i++) {
    const t = log[i]!.replace(/^\n+/, '')
    if (t.startsWith('\x01')) { at = new Date(t.slice(1).trim()).toISOString(); continue }
    const m = /:\d+ (\d+) \w+ (\w+) [A-Z]/.exec(t)
    if (!m) continue
    const file = log[++i]!
    if (/^0+$/.test(m[2]!) || m[1] === '120000' || file.startsWith('.meno/') || !/\.(md|board\.json)$/.test(file)) continue
    changes.push({ at, blob: m[2]! })
  }
  const texts = await blobs(root, [...new Set(changes.map((c) => c.blob))])
  const pages = new Map<string, { at: string; text: string }[]>(), boards = new Map<string, { at: string; d: Drawing }[]>()
  for (const c of changes) {
    const raw = texts.get(c.blob) ?? ''
    if (raw.startsWith('{')) {
      const got = parseBoard((() => { try { return JSON.parse(raw) as unknown } catch { return null } })())
      if (got.ok) boards.set(got.board.id, [...(boards.get(got.board.id) ?? []), { at: c.at, d: got.board }])
    } else {
      const f = parsePage(raw), id = getKey(f.head, 'id')
      if (id) pages.set(id, [...(pages.get(id) ?? []), { at: c.at, text: f.body }])
    }
  }
  let lost = 0
  db.tx(() => {
    for (const [id, states] of pages) {
      const now = db.get<{ body: string; changed: string }>('select body, changed from page where id = ?', id)
      if (!now) { lost++; continue }
      each([...states, { at: now.changed, text: now.body }], (a, b) => a.text === b.text, (a, b) => pageChanged(db, id, a.text, b.text, { made: a.at, at: b.at, by: 'git' }))
    }
    for (const [id, states] of boards) {
      const now = rawBoard(db, id) as Drawing | null
      if (!now) { lost++; continue }
      const same = (a: Drawing, b: Drawing) => a.revision === b.revision && a.title === b.title && JSON.stringify(a.order.map((x) => a.items[x])) === JSON.stringify(b.order.map((x) => b.items[x]))
      each([...states, { at: states.at(-1)!.at, d: now }], (a, b) => same(a.d, b.d), (a, b) => boardChanged(db, id, a.d, b.d, { made: a.at, at: b.at, by: 'git' }))
    }
  })
  return { lost }
}
function each<T extends object>(list: T[], same: (a: T, b: T) => boolean, step: (a: T, b: T) => void): void {
  let was = list[0]!
  for (const x of list.slice(1)) if (!same(was, x)) { step(was, x); was = x }
}
async function blobs(root: string, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (!ids.length) return out
  const all = await git(root, ['cat-file', '--batch'], `${ids.join('\n')}\n`)
  for (let i = 0; i < all.length;) {
    const end = all.indexOf(10, i), [id, , size] = all.toString('utf8', i, end).split(' ')
    out.set(id!, all.toString('utf8', end + 1, end + 1 + Number(size)))
    i = end + 1 + Number(size) + 1
  }
  return out
}
