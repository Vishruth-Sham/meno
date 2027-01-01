/**
 * Operations on a named place in a page. The same pure functions run on the server, against the
 * file, and in the browser, against text that is still being typed. Each returns small changes, never a new document,
 * so the learner's cursor and undo history survive.
 */
import { diffIndices } from 'node-diff3'
import { fences } from './plot.ts'

export type PageOp =
  /** Put the lesson region in place. `previous` is what Meno last published, so the learner's own edits can be told apart. */
  | { kind: 'publish_lesson'; version: number; markdown: string; previous: string | null }
  /** Add paragraphs under "Your notes" on a topic page, or at the end of any other page. */
  | { kind: 'append_note'; text: string }
  /** Take out one exact passage. Its inverse is `insert_block`. */
  | { kind: 'remove_block'; block: string }
  /** Put a block back after another one. With `after` null, or gone, it goes to the end. */
  | { kind: 'insert_block'; block: string; after: string | null }
  /** Put one whole line in the place of another. With `to` null the line goes. Both may be several lines, which is how one that went is put back. */
  /** `back`: a line that returns. It goes at the end when the one it stood beside reads differently now. */
  | { kind: 'set_line'; line: string; to: string | null; back?: string }

export type Change = { from: number; to: number; insert: string }
export class OpError extends Error {}

const START = /^<!-- meno:lesson v=(\d+) -->$/m
const END = '<!-- /meno:lesson -->'
export const NOTES = '## Your notes'

/** Blocks are runs of text separated by blank lines. A fenced code block is one block, blank lines included. */
export function blocks(text: string): { from: number; to: number; text: string }[] {
  const out: { from: number; to: number; text: string }[] = []
  let at = 0
  let open: { from: number; to: number } | null = null
  let fence: string | null = null
  for (const line of text.split('\n')) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (line.trim() || fence) {
      open ??= { from: at, to: at }
      open.to = at + line.length
    } else if (open) {
      out.push({ ...open, text: text.slice(open.from, open.to) })
      open = null
    }
    if (mark && !fence) fence = mark
    else if (mark && fence && mark[0] === fence[0] && mark.length >= fence.length && line.trim() === mark) fence = null
    at += line.length + 1
  }
  if (open) out.push({ ...open, text: text.slice(open.from, open.to) })
  return out
}

export type Region = { from: number; to: number; version: number; inner: string }
/** The part of a topic page that Meno wrote. Null when there is none, or when its marks are broken. */
export function lessonRegion(text: string): Region | null {
  const start = START.exec(text)
  if (!start) return null
  const innerFrom = start.index + start[0].length
  const end = text.indexOf('\n' + END, innerFrom)
  if (end < 0) return null
  return { from: start.index, to: end + 1 + END.length, version: Number(start[1]), inner: text.slice(innerFrom, end).trim() }
}

/** One page of a lesson. They follow each other without a gap, so all of them together are the whole text. */
export type Section = { from: number; to: number; title: string }
/** A lesson is read one section at a time. Anything else, and a lesson with a single section, is one page: then there are none. */
export function sectionsOf(text: string): Section[] {
  if (!lessonRegion(text)) return []
  const code = /^(```|~~~)/m.test(text) ? fences(text) : []
  const heads = [...text.matchAll(/^##(?:[ \t]+(.*))?$/gm)].filter((m) => !code.some((f) => m.index > f.from && m.index < f.to))
  if (heads.length < 2) return []
  return heads.map((m, i) => ({ from: i ? m.index : 0, to: heads[i + 1]?.index ?? text.length, title: (m[1] ?? '').replace(/[ \t]+#+[ \t]*$/, '').replace(/\*\*|[*`$]/g, '').trim() }))
}

/**
 * What stands in a lesson and was not written by Meno, given what Meno wrote. In a paragraph of Meno's that was changed
 * it is only the part that was put in.
 */
export function theirsIn(text: string, written: string): { from: number; to: number }[] {
  const region = lessonRegion(text)
  if (!region) return []
  const start = text.indexOf('\n', region.from) + 1
  const here = blocks(text.slice(start, region.to - END.length - 1))
  if (had?.written !== written) { const wrote = blocks(written).map((b) => b.text); had = { written, known: new Set(wrote), gone: '', found: new Map() } }
  const { known } = had
  const now = new Set(here.map((b) => b.text)), gone = [...known].filter((b) => !now.has(b))
  // Most keys pressed change one paragraph, and what was found in the others still holds.
  if (had.gone !== gone.join('\n\n')) { had.gone = gone.join('\n\n'); had.found.clear() }
  const { found } = had
  const out = here.filter((b) => !known.has(b.text)).flatMap((b) => {
    const parts = found.get(b.text) ?? putIn(b.text, gone)
    found.set(b.text, parts)
    return parts.map((x) => ({ from: start + b.from + x.from, to: start + b.from + x.to }))
  })
  // What is typed after the last words of a lesson stands on its last page, before the next heading.
  const heads = sectionsOf(text), next = heads.length ? heads.find((x) => x.from > region.to)?.from ?? text.length : region.to
  return [...out, ...blocks(text.slice(region.to, next)).map((b) => ({ from: region.to + b.from, to: region.to + b.to }))]
}
let had: { written: string; known: Set<string>; gone: string; found: Map<string, { from: number; to: number }[]> } | null = null

const words = (t: string): { text: string; from: number }[] => [...t.matchAll(/\S+/g)].map((m) => ({ text: m[0], from: m.index }))
/** What was put into a paragraph, given the paragraphs of Meno's that it may have been made from. */
function putIn(text: string, gone: string[]): { from: number; to: number }[] {
  const is = words(text), own = new Set(is.map((w) => w.text))
  const from = gone.map((g) => { const all = new Set(words(g).map((w) => w.text)); const same = [...all].filter((w) => own.has(w)).length; return { g, same, all: same / all.size, of: same / own.size } }).filter((x) => x.all >= 0.5 || x.of >= 0.8)
  // Most of Meno's paragraph is still there, or hardly anything but Meno's is. A few words in common are not enough.
  if (!from.length) return [{ from: 0, to: text.length }]
  // Two of Meno's may have been joined into one. Otherwise it is the one with the most words in common.
  const best = from.reduce((a, b) => (b.same > a.same ? b : a))
  const was = words(from.filter((x) => x === best || x.all >= 0.8).map((x) => x.g).join('\n'))
  return diffIndices(was.map((w) => w.text), is.map((w) => w.text)).flatMap(({ buffer1: [i, n], buffer2: [j, m] }) => {
    if (!m) return []
    const last = is[j + m - 1]!
    let a = is[j]!.from, z = last.from + last.text.length
    // Of a word that was only changed, it is the letters that are new.
    if (n) {
      const old = was.slice(i, i + n).map((w) => w.text).join(' ')
      let k = 0
      while (k < old.length && a < z && old[k] === text[a]) { k++; a++ }
      let e = old.length
      while (e > k && z > a && old[e - 1] === text[z - 1]) { e--; z-- }
    }
    return a < z ? [{ from: a, to: z }] : []
  })
}

/** What a page of a lesson goes by when something is said on it: its heading, and which one it is if there are more of the same. */
export const sectionName = (titles: string[], n: number): string | null => {
  if (titles[n] === undefined) return null
  const nth = titles.slice(0, n + 1).filter((t) => t === titles[n]).length
  return titles[n].slice(0, 300) + (nth > 1 ? ` (${nth})` : '')
}
/** The page something was said on. What was said on none, or on one that is gone, is at the end of the lesson, before their notes. */
export const sectionAt = (titles: string[], section: string | null | undefined): number => {
  const n = section == null ? -1 : titles.findIndex((_, i) => sectionName(titles, i) === section)
  if (n >= 0) return n
  const notes = titles.findIndex((t) => `## ${t}` === NOTES)
  return notes > 0 ? notes - 1 : titles.length - 1
}

/** One page of a lesson, with the names of all. A lesson that is one page is all of it. Without a page that is known, it is the first. */
export const partOf = (text: string, section?: string | null): { text: string; titles: string[]; n: number } => {
  const all = sectionsOf(text), titles = all.map((s) => s.title), n = Math.max(0, section == null ? 0 : titles.findIndex((_, i) => sectionName(titles, i) === section)), at = all[n]
  return { text: (at ? text.slice(at.from, at.to) : text).replace(/<!-- \/?meno:.*?-->/g, '').trim(), titles, n }
}

const pad = (text: string, at: number): string => {
  const before = text.slice(0, at)
  return !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n'
}
/** Insert a block at a position, keeping a blank line on each side of it. */
function insertAt(text: string, at: number, block: string): Change {
  const rest = text.slice(at)
  const tail = !rest ? '' : rest.startsWith('\n\n') ? '' : rest.startsWith('\n') ? '\n' : '\n\n'
  return { from: at, to: at, insert: pad(text, at) + block + tail }
}
/** Where a note goes: the end of "Your notes" if there is such a section, otherwise the end of the page. */
function notesEnd(text: string): { at: number; heading: boolean } {
  const all = blocks(text)
  const region = lessonRegion(text)
  const i = all.findIndex((b) => b.text.split('\n')[0]!.trim() === NOTES && !(region && b.from >= region.from && b.from < region.to))
  if (i < 0) return { at: all.at(-1)?.to ?? 0, heading: false }
  let last = all[i]!
  for (const b of all.slice(i + 1)) {
    if (/^#{1,2} /.test(b.text)) break
    last = b
  }
  return { at: last.to, heading: true }
}
function appendNote(text: string, note: string): Change {
  const { at, heading } = notesEnd(text)
  return insertAt(text, at, !heading && lessonRegion(text) ? `${NOTES}\n\n${note}` : note)
}

/** Where a passage of one or more blocks sits. The last match wins: a note is always added at the end. */
function findRun(all: { text: string }[], passage: string): { i: number; n: number } {
  const want = blocks(passage).map((b) => b.text)
  for (let i = all.length - want.length; want.length && i >= 0; i--) if (want.every((t, k) => all[i + k]!.text === t)) return { i, n: want.length }
  return { i: -1, n: 0 }
}

export function changesFor(text: string, op: PageOp): Change[] {
  switch (op.kind) {
    case 'append_note':
      return op.text.trim() ? [appendNote(text, op.text.trim())] : []
    case 'publish_lesson': {
      const body = `<!-- meno:lesson v=${op.version} -->\n${op.markdown.trim()}\n${END}`
      const region = lessonRegion(text)
      if (!region) return [insertAt(text, 0, body)]
      const known = new Set(blocks(op.previous ?? region.inner).map((b) => b.text))
      const theirs = blocks(region.inner).filter((b) => !known.has(b.text)).map((b) => b.text)
      const swap: Change = { from: region.from, to: region.to, insert: body }
      if (!theirs.length) return [swap]
      const note = appendNote(text, theirs.join('\n\n'))
      // With nothing after the region yet, both changes touch the same place, so they become one.
      if (note.from <= region.to) return [{ ...swap, insert: `${body}\n\n${NOTES}\n\n${theirs.join('\n\n')}` }]
      return [swap, note]
    }
    case 'remove_block': {
      const all = blocks(text)
      const { i, n } = findRun(all, op.block)
      if (i < 0) throw new OpError('That passage has changed since.')
      const next = all[i + n]
      return [next ? { from: all[i]!.from, to: next.from, insert: '' } : { from: all[i - 1]?.to ?? 0, to: all[i + n - 1]!.to, insert: '' }]
    }
    case 'insert_block': {
      const all = blocks(text)
      const after = op.after === null ? undefined : all.find((b) => b.text === op.after)
      return [insertAt(text, after?.to ?? all.at(-1)?.to ?? 0, op.block)]
    }
    case 'set_line': {
      const from = lineAt(text, op.line), to = from + op.line.length
      if (from < 0 && op.back) return [insertAt(text, blocks(text).at(-1)?.to ?? 0, op.back)]
      if (from < 0) throw new OpError('That line has changed since.')
      if (op.to !== null) return [{ from, to, insert: op.to }]
      // The blank line that kept it apart from the next one goes with it.
      const rest = /^\n+/.exec(text.slice(to))?.[0].length ?? 0
      // The last one takes the blank line above it along.
      const above = to + rest === text.length ? /\n*$/.exec(text.slice(0, from))![0].length : 0
      return [{ from: from - above, to: to + rest, insert: '' }]
    }
  }
}

/** Where a whole line stands, the last one if there are several. -1 when there is none. */
export function lineAt(text: string, line: string): number {
  if (!line) return -1
  for (let i = text.lastIndexOf(line); i >= 0; i = i ? text.lastIndexOf(line, i - 1) : -1) if ((!i || text[i - 1] === '\n') && (i + line.length === text.length || text[i + line.length] === '\n')) return i
  return -1
}

export function applyChanges(text: string, changes: Change[]): string {
  let out = text
  for (const c of [...changes].sort((a, b) => b.from - a.from)) out = out.slice(0, c.from) + c.insert + out.slice(c.to)
  return out
}
export const applyOp = (text: string, op: PageOp): string => applyChanges(text, changesFor(text, op))

/** The operation that takes `op` back, worked out against the text it is about to change. Null: it cannot be taken back. */
export function inverseOf(text: string, op: PageOp): PageOp | null {
  if (op.kind === 'append_note') return { kind: 'remove_block', block: op.text.trim() }
  if (op.kind === 'insert_block') return { kind: 'remove_block', block: op.block }
  if (op.kind === 'set_line') {
    if (op.back) return { kind: 'set_line', line: op.back, to: null }
    if (op.to !== null) return { kind: 'set_line', line: op.to, to: op.line }
    // It goes back beside the line it stood under, or over when it was the first.
    const from = lineAt(text, op.line)
    const over = /([^\n]+)(\n+)$/.exec(text.slice(0, Math.max(from, 0))), under = /^(\n+)([^\n]+)/.exec(text.slice(from + op.line.length))
    if (over) return { kind: 'set_line', line: over[1]!, to: over[1]! + over[2]! + op.line, back: op.line }
    return under ? { kind: 'set_line', line: under[2]!, to: op.line + under[1]! + under[2]!, back: op.line } : { kind: 'append_note', text: op.line }
  }
  if (op.kind === 'remove_block') {
    const all = blocks(text)
    const { i } = findRun(all, op.block)
    return { kind: 'insert_block', block: op.block, after: all[i - 1]?.text ?? null }
  }
  return null
}
