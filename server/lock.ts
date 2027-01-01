/** One program at a time on a notebook. */
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { MenoError } from './errors.ts'

/** Whether a process is running, as far as can be told. */
export function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM' }
}
/** Null when there is no lock, and 0 when no number is in it. */
const holder = (file: string): number | null => { try { return Number(fs.readFileSync(file, 'utf8')) || 0 } catch { return null } }

/**
 * The lock appears with its number in it, or not at all. One left by a program that died is taken away first. Only one program
 * at a time does that, and it looks again before it does: until then somebody quicker may have put a new one there. The Mac
 * itself keeps the others out meanwhile, so nothing is left closed when a program dies in the middle of it.
 */
export function lock(root: string, again = true): void {
  const file = path.join(root, 'lock'), mine = `${file}.${process.pid}`
  fs.writeFileSync(mine, String(process.pid))
  try {
    for (let tries = 0; tries < 20; tries++) {
      try { fs.linkSync(mine, file); return } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e }
      const pid = holder(file)
      if (pid === null) continue
      if (pid === process.pid && again) return
      if (pid && alive(pid)) throw new MenoError('REFUSED', `Meno is already open on this notebook (process ${pid}).`)
      const alone = new DatabaseSync(`${file}.take`, { timeout: 5000 })
      try {
        alone.exec('begin exclusive')
        const now = holder(file)
        if (now !== null && !(now && alive(now))) fs.rmSync(file, { force: true })
      } finally { alone.close() }
    }
    throw new MenoError('REFUSED', 'Meno is already open on this notebook.')
  } finally { fs.rmSync(mine, { force: true }) }
}
export function unlock(root: string): void { const file = path.join(root, 'lock'); if (holder(file) === process.pid) fs.rmSync(file, { force: true }) }
