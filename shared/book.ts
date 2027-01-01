/**
 * What a lesson is set with, like a book: numbers for its parts and figures, long paragraphs taken apart, and notes at the
 * foot of a page. All of it is worked out from the lesson as it stands. Nothing here changes a word of it.
 */
import { formulas } from './math.ts'
import { NOTES, sectionsOf } from './pageOps.ts'
import { readDiagram } from './diagram.ts'
import { fences, readPlot } from './plot.ts'

export type Book = {
  /** By where its line begins, the number of a heading. */
  heads: Map<number, string>
  /** By where its block begins, the number of a figure. */
  figures: Map<number, string>
  /** The blanks between two sentences where a long paragraph is taken apart. */
  breaks: { from: number; to: number }[]
}
/** `drawn`: where the figures that have something to say under them begin. */
export function bookOf(text: string, drawn: number[]): Book {
  const heads = new Map<number, string>(), figures = new Map<number, string>(), breaks: Book['breaks'] = []
  const sections = sectionsOf(text), code = /^(```|~~~)/m.test(text) ? fences(text) : [], marks = formulas(text)
  let at = 0, part = 0, small = 0, figure = 0, next = 0
  const shown = new Set(drawn), notes = NOTES.replace(/^## /, '')
  for (const line of text.split('\n')) {
    const from = at
    at += line.length + 1
    // A lesson that is a single page has no parts to number, so its figures are 1, 2, 3.
    const section = sections[next]
    if (section && (next ? section.from === from : /^##(?:[ \t]|$)/.test(line))) {
      next++; small = 0; figure = 0
      part = section.title === notes ? 0 : part + 1
      if (part && !OWN.test(section.title)) heads.set(from, String(part))
    }
    if (shown.has(from)) { figure++; figures.set(from, part ? `${part}.${figure}` : String(figure)) }
    if (code.some((f) => from >= f.from && from <= f.to)) continue
    const smaller = /^###[ \t]+(.*)$/.exec(line)
    if (smaller) { if (part && !OWN.test(smaller[1]!)) heads.set(from, `${part}.${++small}`); continue }
    if (line.length > LONG && !/^(?:\s|#|\||>|[-*+] |\d+[.)] |<!--|\$\$)/.test(line)) for (const b of apart(line, marks.filter((m) => m.from >= from && m.to <= from + line.length).map((m) => [m.from - from, m.to - from]))) breaks.push({ from: from + b.from, to: from + b.to })
  }
  return { heads, figures, breaks }
}

/** A title that has a number of its own: 1. or 2) or 2.1, and not "2 phase commit". */
const OWN = /^\d+(?:[.)]|\.\d+[.)]?)\s/
/** Longer than about six lines it is taken apart, into pieces of about four. */
const LONG = 460, PIECE = 300, LEAST = 130
/** A sentence that begins so leans on the one before it, and stays with it. */
const LEANS = /^(?:It|Its|This|That|These|Those|They|Their|Them|He|She|Such|So|Then|Here|There|However|Yet|Still|Which|Because|Since|Although|Though|Even|Not|Only|Next|Second|Third|Finally|Lastly|Again|Further|Furthermore|Moreover|Nevertheless|Conversely|Equally|Consequently|Accordingly|Hence|Unless|(?:For|In|As|At|On|By|From|With|After|Before|Under|Without|If|When|Once|Where|While|Doing|Of|To) (?:it|its|this|that|these|those|them|so|such|example|instance|a result|the same|contrast|other words|both|turn|addition|fact|practice|short|one|each|either)|Both|Each|Either|Neither|Otherwise|Instead|Therefore|Thus|But|And|Or|Also|Likewise|Similarly|Four|Three|Two|The (?:same|other|former|latter|second|first|last|result|rest))\b/
const SHORTENED = /(?:^|[\s("“])(?:e\.g|i\.e|vs|etc|cf|approx|no|fig|eq|sec|dr|mr|ms|mrs|prof|st|al|resp|ca|inc|ltd|co|corp|jr|sr|dept|est|[a-z]|[a-z]\.[a-z]|(?:[a-z]\.){2,}[a-z]|ph\.d)\.$/i
/** Where a paragraph that is long can be taken apart: between sentences, never in a formula, code, a link or brackets. */
export function apart(line: string, closed: [number, number][] = []): { from: number; to: number }[] {
  if (line.length <= LONG) return []
  const shut = [...closed]
  for (const m of line.matchAll(/`[^`]*`|\*\*[^*]+\*\*|\[[^\]]*\]\([^)]*\)|\([^()]*\)|“[^”]*”|"[^"]*"/g)) shut.push([m.index, m.index + m[0].length])
  const spots: { from: number; to: number }[] = []
  for (const m of line.matchAll(/[.!?][”"’)*]*( +)(?=[A-Z“"`$*[(])/g)) {
    const to = m.index + m[0].length, from = to - m[1]!.length
    if (shut.some(([a, b]) => from > a && from < b) || SHORTENED.test(line.slice(0, m.index + 1)) || LEANS.test(line.slice(to))) continue
    spots.push({ from, to })
  }
  const out: { from: number; to: number }[] = [], pieces = Math.round(line.length / PIECE)
  let last = 0
  for (let k = pieces; k > 1; k--) {
    // The one nearest to where an even share of what is left would end.
    const want = last + (line.length - last) / k, fit = spots.filter((s) => s.from - last >= LEAST && line.length - s.to >= LEAST)
    if (!fit.length) break
    const best = fit.reduce((a, b) => (Math.abs(b.from - want) < Math.abs(a.from - want) ? b : a))
    out.push(best)
    last = best.to
  }
  return out
}

/** What a sentence rests on. */
export type Rest = { in: string; text: string; url: string; title: string }
export type Note = { n: number; url: string; title: string }
/** The notes of each page of a lesson, and where in the text their numbers stand: after the sentence, and once in a paragraph for the same page. */
export function notesOf(text: string, rests: Rest[]): { marks: { at: number; note: Note }[]; pages: Note[][] } {
  const all = sectionsOf(text), sections = all.length ? all : [{ from: 0, to: text.length, title: '' }], code = fences(text), marks: { at: number; note: Note }[] = [], pages: Note[][] = []
  for (const s of sections) {
    const found: { at: number; line: number; rest: Rest }[] = []
    for (const r of rests) {
      if (all.length && r.in !== s.title) continue
      const from = r.text ? text.indexOf(r.text, s.from) : -1, at = from + r.text.length
      if (from < 0 || at > s.to || code.some((f) => from < f.to && at > f.from)) continue
      const line = text.lastIndexOf('\n', at - 1) + 1
      // A table has no room for them. What is no whole sentence, such as a formula or the words before one, has no end they could stand at.
      if (/^\s*\|/.test(text.slice(line, line + 8)) || !/[.!?]["”’)*]*$/.test(r.text)) continue
      found.push({ at, line, rest: r })
    }
    const own: Note[] = [], done = new Set<string>()
    for (const { at, line, rest } of found.sort((a, b) => a.at - b.at)) {
      let note = own.find((n) => n.url === rest.url)
      if (!note) own.push(note = { n: own.length + 1, url: rest.url, title: rest.title })
      if (!done.has(`${line} ${rest.url}`)) { done.add(`${line} ${rest.url}`); marks.push({ at, note }) }
    }
    pages.push(own)
  }
  return { marks, pages }
}

/** The parts and figures of one page as they are numbered on the screen, for a model that only sees its text. */
export function numbersOf(text: string, n: number): string {
  const says = (f: { kind: string; text: string }) => { if (f.kind === 'plot') { const p = readPlot(f.text); return p ? p.title.trim() || p.notes.trim() : '' } return f.kind === 'diagram' ? readDiagram(f.text).caption ?? '' : '' }
  const figures = (/^(```|~~~)/m.test(text) ? fences(text) : []).filter(says), book = bookOf(text, figures.map((f) => f.from)), s = sectionsOf(text)[n], here = (at: number) => !s || (at >= s.from && at < s.to)
  return [
    ...[...book.heads].filter(([at]) => here(at)).map(([at, no]) => `${no} ${text.slice(at, (text.indexOf('\n', at) + 1 || text.length + 1) - 1).replace(/^#+\s*/, '')}`),
    ...figures.filter((f) => here(f.from)).map((f) => `Figure ${book.figures.get(f.from)}: ${says(f)}`),
  ].join('\n')
}
