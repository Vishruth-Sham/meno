/** What the models that read files about them are told. */
import { quoted } from '../learn/prompts.ts'
import { prompt } from '../prompts.ts'
import { ABOUT_THEM } from '../settings.ts'

/** So many lines from one file, and no more. */
export const MOST = ABOUT_THEM.file
const File = prompt('files/read-a-file')
export const FILE = File('instructions', { most: MOST })
export const fileMsg = (mine: string[], others: string[], text: string, removed: string[] = []): string => {
  const rows = (l: string[]) => l.map((x, i) => `${i + 1}. ${quoted('line', x)}`).join('\n') || '(none)'
  return File('message', { mine: rows(mine), others: others.map((x) => `- ${quoted('line', x)}`).join('\n') || '(none)', removed: removed.length ? `\n${File('removed', { rows: removed.map((x) => `- ${quoted('line', x)}`).join('\n') })}` : '', file: quoted('file', text) })
}
const Scan = prompt('files/read-a-scan')
export const SCAN = Scan('instructions')
export const scanMsg = (n: number): string => Scan('message', { page: n })
