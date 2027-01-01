/** Where the notebook is, and the places it may never be. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Db, firstGoal } from './db.ts'
import { MenoError } from './errors.ts'
import { convert, type Converted } from './old/convert.ts'
import { isOld } from './old/folder.ts'
import { FILE } from './store.ts'

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SUPPORT = path.join(os.homedir(), 'Library', 'Application Support')

/** The real path, following links for the part that exists. */
function real(p: string): string {
  let at = path.resolve(p)
  const rest: string[] = []
  while (!fs.existsSync(at)) { rest.unshift(path.basename(at)); at = path.dirname(at) }
  return path.join(fs.realpathSync(at), ...rest)
}
export function chooseWorkspace(asked = process.env.MENO_WORKSPACE): string {
  const at = real(asked?.trim() || path.join(SUPPORT, 'Meno', 'notebook'))
  const projects = path.dirname(APP)
  // Itself, a project that stands beside it, and what another app keeps in Application Support.
  const first = (dir: string): string | null => { const to = path.relative(real(dir), at); return to && !to.startsWith('..') && !path.isAbsolute(to) ? path.join(dir, to.split(path.sep)[0]!) : null }
  const near = first(projects), kept = first(SUPPORT)
  const off = [APP, ...(near && fs.existsSync(path.join(near, '.git')) ? [near] : []), ...(kept && path.basename(kept).toLowerCase() !== 'meno' ? [kept] : []), SUPPORT].map(real)
  const low = (p: string) => p.toLowerCase() + path.sep
  for (const o of off) if ((o !== off.at(-1) && low(at).startsWith(low(o))) || low(o).startsWith(low(at))) {
    const own = o === off[0], why = low(at).startsWith(low(o)) ? (own ? 'that is inside the folder of the app itself, which an update replaces' : `${o} belongs to another app`) : own ? 'the app itself is in it' : `${o} is in it, which belongs to another app`
    throw new MenoError('REFUSED', `Meno cannot keep its pages in ${at}: ${why}.`)
  }
  if (at === real(os.homedir())) throw new MenoError('REFUSED', 'Meno needs a folder of its own.')
  return at
}

/** The first time this Meno starts, the folder of files that was used before is brought over. It stays as it is. */
export async function bringOver(root: string, asked = !!process.env.MENO_WORKSPACE?.trim(), old = path.join(path.dirname(root), 'workspace')): Promise<Converted | null> {
  if (fs.existsSync(path.join(root, FILE))) return null
  // It had one, so an older one must not take its place.
  if (fs.existsSync(root) && fs.readdirSync(root).some((n) => n === 'snapshots' || n.startsWith(`${FILE}.before-`) || n === `${FILE}.back`)) throw new MenoError('REFUSED', `The notebook ${path.join(root, FILE)} is missing. What is beside it was left alone. See the copies with: npm run notebook -- copies "${root}"`)
  if (isOld(root)) throw new MenoError('REFUSED', `${root} is a notebook from before the database. Make a new one from it with: npm run notebook -- convert "${root}" <new folder>`)
  if (asked || !isOld(old)) return null
  return convertAll(old, root)
}
/** With what they work towards as their first goal, as it is in a notebook that was a database already. */
export async function convertAll(old: string, root: string): Promise<Converted> {
  const brought = await convert(old, root), db = new Db(path.join(root, FILE))
  try { db.tx(() => firstGoal(db)) } finally { db.close() }
  return brought
}
