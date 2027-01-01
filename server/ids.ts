import { createHash, randomBytes } from 'node:crypto'

let last = 0
/** A prefix and a short random string that sorts by time. */
export function newId(prefix: string): string {
  last = Math.max(Date.now(), last + 1)
  return `${prefix}_${last.toString(36).padStart(9, '0')}${(randomBytes(3).readUIntBE(0, 3) % 46656).toString(36).padStart(3, '0')}`
}
export const hashOf = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 24)
