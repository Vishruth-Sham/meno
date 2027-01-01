/** The words in a file of theirs, read out on this Mac. A file is only ever looked at here, and never changed. */
import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { FileKind } from '../../shared/api.ts'
import { MenoError } from '../errors.ts'
import { decode } from '../folder.ts'

const KINDS: Record<string, FileKind> = { pdf: 'pdf', docx: 'word', doc: 'word', rtf: 'word', md: 'markdown', markdown: 'markdown', txt: 'text' }
const endOf = (name: string): string => /\.([^./]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''
export const kindOf = (name: string): FileKind | null => KINDS[endOf(name)] ?? null
/** More words than anybody has about themselves. */
const MOST = 5_000_000
const PDF = path.join(path.dirname(fileURLToPath(import.meta.url)), 'pdf.mjs')
const refuse = (why: string): never => { throw new MenoError('BAD_REQUEST', why) }

const run = (what: string, args: string[], ms: number): Promise<string> => new Promise((ok, no) => {
  execFile(what, args, { timeout: ms, maxBuffer: 80_000_000, encoding: 'utf8', env: { PATH: '/usr/bin:/bin', ...(process.env.HOME && { HOME: process.env.HOME }) } }, (e, got) => { if (e) no(e); else ok(got) })
})
async function pdf(args: string[], name: string): Promise<{ pages?: string[]; png?: string }> {
  const got = await run(process.execPath, ['--max-old-space-size=1500', PDF, ...args], 60_000).then((t) => JSON.parse(t) as { pages?: string[]; png?: string; wrong?: string }, () => ({ wrong: 'broken' }))
  if ('wrong' in got && got.wrong) refuse(got.wrong === 'locked' ? `${name} is locked with a password. Add a copy without one.` : `${name} could not be read.`)
  return got as { pages?: string[]; png?: string }
}
/** Page by page for a PDF. Anything else is one long page. No words at all: it is a scan, or empty. */
export async function textIn(file: string, name: string): Promise<string[]> {
  const kind = kindOf(name) ?? refuse('Meno can read PDF, Word, Markdown and text files.')
  let pages: string[]
  if (kind === 'pdf') pages = (await pdf(['text', file], name)).pages!
  else if (kind === 'word') pages = [await run('/usr/bin/textutil', ['-convert', 'txt', '-format', endOf(name), '-encoding', 'UTF-8', '-stdout', '--', file], 60_000).catch(() => refuse(`${name} could not be read.`))]
  else pages = [decode(await fs.readFile(file)) ?? refuse(`${name} is not a text file.`)]
  const clean = pages.map((p) => p.replace(/\r\n?|[\u2028\u2029\f]/g, '\n').replace(/[^\P{Cc}\n\t]/gu, '').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '�').trim())
  if (clean.reduce((n, p) => n + p.length, 0) > MOST) refuse(`${name} has too many words in it.`)
  return clean
}
/** What one page of a PDF looks like, for one that has no words in it. */
export const pictureOf = async (file: string, name: string, page: number): Promise<string> => (await pdf(['image', file, String(page)], name)).png!
