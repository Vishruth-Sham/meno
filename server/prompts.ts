/**
 * Every word that Claude is given stands in `prompts/`, one text file for each prompt. Here they are read. A file has a head, for
 * people, and then its pieces, each under a line such as `---- instructions ----`. `{{topic}}` is a blank that the code fills in.
 *
 * Which pieces and blanks the code counts on is in promptShape.ts, which `npm run prompts` writes. A file that does not fit that, or
 * is not there, is not used: the copy that was made when the app was built is, and it is said so in the log. So a slip in a file does not stop a Meno that was built before.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { SHAPE } from './promptShape.ts'

type Shape = typeof SHAPE
export type PromptName = keyof Shape
type Blank<N extends PromptName, P extends keyof Shape[N]> = Shape[N][P] extends readonly (infer B extends string)[] ? B : never
type Given<N extends PromptName, P extends keyof Shape[N]> = [Blank<N, P>] extends [never] ? [] : [Record<Blank<N, P>, string | number>]
export type Pieces = Record<string, string>
export type PromptFile = { title: string; head: Record<'does' | 'when' | 'job', string>; /** What fills each blank, in words. */ blanks: Record<string, string>; pieces: Pieces }

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const PROMPTS = path.join(HERE, '../prompts')
const BUILT = path.join(HERE, '../dist/prompts.json')
const MARK = /^\s*---- +(.+?) +----\s*$/, BLANK = /\{\{ *([a-z_]+) *\}\}/g

export const blanksIn = (text: string): string[] => [...new Set([...text.matchAll(BLANK)].map((m) => m[1]!))]
export function readPrompt(raw: string): PromptFile {
  const rows = raw.replace(/\r\n?/g, '\n').split('\n'), at = rows.flatMap((l, i) => (MARK.test(l) ? [i] : [])), top = rows.slice(0, at[0] ?? rows.length)
  const of = (name: string) => top.find((l) => l.startsWith(`${name}: `))?.slice(name.length + 2).trim() ?? ''
  const pieces: Pieces = {}
  for (const [k, i] of at.entries()) {
    const name = MARK.exec(rows[i]!)![1]!
    if (name in pieces) throw new Error(`“${name}” stands in it twice`)
    pieces[name] = rows.slice(i + 1, at[k + 1]).join('\n').replace(/^\n+|\s+$/g, '')
  }
  return { title: top.find((l) => l.startsWith('# '))?.slice(2).trim() ?? '', head: { does: of('Does'), when: of('When'), job: of('Job') }, pieces, blanks: Object.fromEntries(top.flatMap((l) => { const m = /^- ([a-z_]+): (.+)$/.exec(l); return m ? [[m[1]!, m[2]!]] : [] })) }
}
/** Why these pieces cannot be used, or null. */
export function misfit(name: PromptName, pieces: Pieces): string | null {
  const want = SHAPE[name] as Record<string, readonly string[]>
  for (const [piece, blanks] of Object.entries(want)) {
    const text = pieces[piece]
    if (!text) return `the piece “${piece}” is missing`
    const has = blanksIn(text), odd = has.find((b) => !blanks.includes(b)), lost = blanks.find((b) => !has.includes(b))
    if (odd) return `nothing fills {{${odd}}} in “${piece}”`
    if (lost) return `{{${lost}}} is missing in “${piece}”`
    const left = text.replace(BLANK, '')
    if (/\{\{\s*\w|\w\s*\}\}(?![\]}])/.test(left) && /\{\{\s*[\w -]+\s*\}\}/.test(left)) return `a blank in “${piece}” is not written as {{small_letters}}`
  }
  const extra = Object.keys(pieces).find((p) => !(p in want))
  return extra ? `the piece “${extra}” is not used anywhere` : null
}
const built = (file = BUILT): Record<string, Pieces> => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, Pieces> } catch { return {} } }
/** The pieces of one file, or those of the built copy when it cannot be used. */
export function load(name: PromptName, dir = PROMPTS, copy = BUILT): Pieces {
  let why: string | null
  try { const { pieces } = readPrompt(fs.readFileSync(path.join(dir, `${name}.md`), 'utf8')); why = misfit(name, pieces); if (!why) return pieces } catch (e) { why = (e as Error).message }
  const had = built(copy)[name]
  if (!had || misfit(name, had)) throw new Error(`prompts/${name}.md cannot be used: ${why}.`)
  console.error(`prompts/${name}.md cannot be used, so the built copy of it is: ${why}.`)
  return had
}
/** For the build: every prompt as it is now, and for one that cannot be used the copy there was. */
export const copyOf = (): string => JSON.stringify(Object.fromEntries((Object.keys(SHAPE) as PromptName[]).map((n) => [n, load(n)])))

/** Put in once, so that nothing that a person wrote is ever taken for a blank. */
export const fill = (text: string, given: Record<string, string | number> = {}): string => text.replace(BLANK, (_, b: string) => { if (!(b in given)) throw new Error(`Nothing fills {{${b}}}.`); return String(given[b]) })
/** One prompt file. What it gives back is a piece of it, with its blanks filled in. */
export function prompt<N extends PromptName>(name: N) {
  const pieces = load(name)
  return <P extends keyof Shape[N] & string>(piece: P, ...given: Given<N, P>): string => fill(pieces[piece]!, given[0])
}
