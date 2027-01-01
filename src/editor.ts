/**
 * The page editor: plain markdown underneath, drawn as a page. The marks of a line show only while the cursor is on it,
 * so the file is never rewritten into something the learner did not type.
 */
import { defaultKeymap, history, historyKeymap, indentLess, indentMore, isolateHistory } from '@codemirror/commands'
import type { SyntaxNode } from '@lezer/common'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { syntaxTree } from '@codemirror/language'
import { Annotation, Compartment, EditorState, Facet, StateEffect, StateField, Transaction, type Range, type Text } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType, keymap } from '@codemirror/view'
import { formulas } from '../shared/math.ts'
import { blanks, inksOf, nameOf, setIn, type Ink, type SetIn } from '../shared/code.ts'
import { fences, readPlot, type Block, type Plot } from '../shared/plot.ts'
import { readDiagram } from '../shared/diagram.ts'
import { tables, withCell, type Table } from '../shared/table.ts'
import { bookOf, notesOf, type Book, type Note, type Rest } from '../shared/book.ts'
import { api } from './api.ts'
import { captionIn, captionOf, diagramOf } from './diagram.ts'
import { plotOf } from './plot.ts'
import { gridOf, typeset } from './Words.tsx'
import { applyChanges, lessonRegion, sectionsOf, theirsIn, type Change, type Region, type Section } from '../shared/pageOps.ts'

/** Marks a change that came from outside the learner's keyboard. */
const fromOutside = Annotation.define<boolean>()
/** What following a link, or opening a drawing, does. */
const opener = Facet.define<(href: string) => void, (href: string) => void>({ combine: (all) => all[0] ?? (() => {}) })

class Dot extends WidgetType {
  override eq() { return true }
  toDOM() { const s = document.createElement('span'); s.className = 'md-dot'; s.textContent = '•'; return s }
}
class Check extends WidgetType {
  constructor(readonly on: boolean, readonly at: number) { super() }
  override eq(o: Check) { return o.on === this.on && o.at === this.at }
  toDOM(view: EditorView) {
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.checked = this.on
    box.className = 'md-check'
    box.setAttribute('aria-label', 'Done')
    box.onmousedown = (e) => e.preventDefault()
    box.onclick = (e) => { e.preventDefault(); view.dispatch({ changes: { from: this.at + 1, to: this.at + 2, insert: this.on ? ' ' : 'x' } }) }
    return box
  }
  override ignoreEvent() { return true }
}
class Rule extends WidgetType {
  override eq() { return true }
  toDOM() { const s = document.createElement('span'); s.className = 'md-rule'; return s }
}
/** The date behind a line about them. What Meno made of the line stands in the same mark, and is not shown. */
class Said extends WidgetType {
  constructor(readonly on: string) { super() }
  override eq(o: Said) { return o.on === this.on }
  toDOM() {
    const s = document.createElement('span'), d = new Date(`${this.on}T12:00`)
    s.className = 'md-date'
    s.textContent = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) })
    return s
  }
}
const SAID = /[ \t]*<!-- meno:said (\d{4}-\d\d-\d\d)[^\n]*? -->/g
class Formula extends WidgetType {
  constructor(readonly tex: string, readonly display: boolean) { super() }
  override eq(o: Formula) { return o.tex === this.tex && o.display === this.display }
  toDOM() {
    const s = document.createElement('span')
    s.className = this.display ? 'md-math md-display' : 'md-math'
    s.innerHTML = typeset(this.tex, this.display)
    return s
  }
  // A click puts the cursor there, which shows the formula as it is written.
  override ignoreEvent() { return false }
}
/** Row 0 is the head. */
const inRow = (t: Table, r: number): string[] => (r ? t.rows[r - 1] ?? [] : t.head)
const cellAt = (d: Element, r: number, c: number): HTMLElement | null => d.querySelectorAll('tr')[r]?.children[c] as HTMLElement ?? null
class Grid extends WidgetType {
  constructor(readonly table: Table, readonly source: string, readonly meno: boolean) { super() }
  override eq(o: Grid) { return o.source === this.source && o.meno === this.meno }
  toDOM(view: EditorView) {
    const d = document.createElement('div')
    d.className = this.meno ? 'md-table md-meno' : 'md-table'
    d.append(gridOf(this.table))
    if (view.state.readOnly) return d
    d.addEventListener('mousedown', (e) => {
      const el = e.target instanceof Element ? e.target.closest<HTMLElement>('th, td') : null
      if (e.button || !el || el.isContentEditable) return
      e.preventDefault()
      typeIn(view, d, (el.parentElement!.closest('thead') ? 0 : (el.parentElement as HTMLTableRowElement).rowIndex), (el as HTMLTableCellElement).cellIndex)
    })
    return d
  }
  /** While a cell is typed in it stays where it is, with the cursor in it. */
  override updateDOM(d: HTMLElement) {
    const on = d.querySelector('[contenteditable]'), rows = d.querySelectorAll('tr')
    return !!on && !d.querySelector('.md-meno') && rows.length === this.table.rows.length + 1 && rows[0]!.children.length === this.table.head.length
  }
  /** About as high as it will be, until it is drawn. */
  override get estimatedHeight() { return 13 + 38 * (this.table.rows.length + 1) }
  override ignoreEvent() { return true }
}
/** One cell is typed in as it is written. Each change goes into the page at once. Tab goes on to the next, and past the last one makes a row. */
function typeIn(view: EditorView, d: HTMLElement, r: number, c: number): void {
  const el = cellAt(d, r, c)
  if (!el) return
  const table = (): Table | undefined => { if (!d.isConnected) return undefined; const at = view.posAtDOM(d); return look(view.state.doc).tables.find((t) => t.from <= at && t.to >= at) }
  const was = table()
  if (!was) return
  const words = () => (el.textContent ?? '').replace(/\s+/g, ' ').trim()
  const lineOf = (t: Table, row: number) => view.state.doc.line(view.state.doc.lineAt(t.from).number + (row ? row + 1 : 0))
  const write = () => {
    const t = table()
    if (!t || words() === (inRow(t, r)[c] ?? '').trim()) return
    const line = lineOf(t, r)
    view.dispatch({ changes: { from: line.from, to: line.to, insert: withCell(line.text, c, words()) }, userEvent: 'input.type' })
  }
  /** The one that was made anew when there is another row. */
  const again = (from: number) => [...view.contentDOM.querySelectorAll<HTMLElement>('.md-table')].find((x) => view.posAtDOM(x) === from)
  const go = (to: number, at: number) => {
    const from = table()?.from
    if (from === undefined) return
    // Done with this cell before the table is drawn again.
    el.blur()
    const t = look(view.state.doc).tables.find((x) => x.from === from)
    if (!t) return
    if (to > t.rows.length) view.dispatch({ changes: { from: t.to, insert: `\n${/^\s*/.exec(lineOf(t, 0).text)![0]}|${'  |'.repeat(t.head.length)}` }, userEvent: 'input' })
    const next = again(from)
    if (next) typeIn(view, next, to, at)
  }
  /** On the line under the table, with an empty one between, or it would be read as a part of it. */
  const below = () => {
    const t = table()
    el.blur()
    if (!t) return
    const { doc } = view.state, end = look(doc).tables.find((x) => x.from === t.from)?.to ?? t.to, gap = /^\n*/.exec(doc.sliceString(end, end + 2))![0].length
    view.dispatch({ ...(gap < 2 && { changes: { from: end + gap, insert: '\n'.repeat(2 - gap) } }), selection: { anchor: end + 2 } })
    view.focus()
  }
  /** A row with nothing left in it goes with one more Backspace, as an empty line does. */
  const without = () => {
    const t = table()
    if (!t || !r || words() || inRow(t, r).some((x) => x.trim())) return false
    const line = lineOf(t, r), { from } = t
    el.onblur = null
    view.dispatch({ changes: { from: line.from - 1, to: line.to }, userEvent: 'delete' })
    const next = again(from)
    if (next) typeIn(view, next, r - 1, t.head.length - 1)
    return true
  }
  el.textContent = inRow(was, r)[c] ?? ''
  el.contentEditable = 'plaintext-only'
  el.spellcheck = true
  el.focus()
  getSelection()?.selectAllChildren(el)
  getSelection()?.collapseToEnd()
  el.oninput = (e) => { if (!(e as InputEvent).isComposing) write() }
  el.onkeydown = (e) => {
    if (e.isComposing) return
    if (e.key === 'Tab') { e.preventDefault(); const n = r * was.head.length + c + (e.shiftKey ? -1 : 1); if (n >= 0) go(Math.floor(n / was.head.length), n % was.head.length) }
    else if (e.key === 'Enter') { e.preventDefault(); if (r < (table()?.rows.length ?? 0)) go(r + 1, c); else below() }
    else if (e.key === 'Backspace') { if (without()) e.preventDefault() }
    // What was typed can be taken back from there.
    else if (e.key === 'Escape') { e.preventDefault(); el.blur(); view.focus() }
    e.stopPropagation()
  }
  el.onblur = () => {
    write()
    el.oninput = el.onkeydown = el.onblur = null
    el.removeAttribute('contenteditable')
    const t = table()
    // Drawn again as it reads: a formula, or words that are strong.
    if (t) { const fresh = cellAt(gridOf({ ...t }), r, c); if (fresh) el.replaceChildren(...fresh.childNodes) }
  }
}
class Figure extends WidgetType {
  /** `n`: its number in a lesson, where it is drawn by hand. Null in a note. */
  constructor(readonly plot: Plot, readonly source: string, readonly n: string | null) { super() }
  override eq(o: Figure) { return o.source === this.source && o.n === this.n }
  toDOM(view: EditorView) { const d = document.createElement('div'); d.className = 'md-plot'; d.append(plotOf(this.plot, this.n !== null, view.contentDOM.clientWidth, () => view.requestMeasure())); if (this.n) d.append(captionOf(this.n, [this.plot.title, this.plot.notes])); d.addEventListener('mousedown', (e) => e.preventDefault()); return d }
  override get estimatedHeight() { return this.plot.bars.length ? 420 : 460 }
  // The numbers behind it are not for reading, so a click changes nothing.
  override ignoreEvent() { return true }
}
class Diagram extends WidgetType {
  constructor(readonly source: string, readonly n: string | null) { super() }
  override eq(o: Diagram) { return o.source === this.source && o.n === this.n }
  override get estimatedHeight() { return 320 }
  toDOM(view: EditorView) {
    const d = document.createElement('div')
    d.className = 'md-diagram'
    d.append(diagramOf(this.source, () => view.requestMeasure(), view.contentDOM.clientWidth, this.n !== null))
    if (this.n) d.append(captionOf(this.n, [captionIn(this.source)]))
    d.addEventListener('mousedown', (e) => e.preventDefault())
    const x = document.createElement('button')
    x.className = 'icon dg-remove'
    x.title = 'Remove'
    x.setAttribute('aria-label', 'Remove diagram')
    x.innerHTML = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>'
    x.onclick = () => {
      const at = view.posAtDOM(d), { doc } = view.state, f = look(doc).diagrams.find((y) => y.from <= at && y.to >= at)
      // With the empty line under it, so that no gap is left.
      if (f) view.dispatch({ changes: { from: f.from, to: Math.min(doc.length, f.to + (/^\n*/.exec(doc.sliceString(f.to, f.to + 2))?.[0].length ?? 0)) }, userEvent: 'delete', annotations: isolateHistory.of('full') })
    }
    d.append(x)
    return d
  }
  override ignoreEvent() { return true }
}
/** Stands in the place of the marks above a block of code: what it is written in, and a press that takes all of it. */
class CodeHead extends WidgetType {
  constructor(readonly name: string, readonly code: string) { super() }
  override eq(o: CodeHead) { return o.name === this.name && o.code === this.code }
  toDOM() {
    const s = document.createElement('span'), name = document.createElement('span'), b = document.createElement('button')
    s.className = 'md-code-head'
    name.textContent = this.name
    b.type = 'button'
    b.textContent = 'Copy'
    b.setAttribute('aria-label', 'Copy code')
    b.onmousedown = (e) => e.preventDefault()
    let back = 0
    const say = (t: string) => { b.textContent = t; clearTimeout(back); back = window.setTimeout(() => { b.textContent = 'Copy' }, 1500) }
    b.onclick = () => void navigator.clipboard.writeText(this.code).then(() => say('Copied'), () => say('Not copied'))
    s.append(name, b)
    return s
  }
  override ignoreEvent(e: Event) { return e.target instanceof Element && !!e.target.closest('button') }
}
/** Stands between two sentences of a long paragraph of a lesson, which are two paragraphs to the eye. */
class Apart extends WidgetType {
  override eq() { return true }
  toDOM() { const s = document.createElement('span'); s.className = 'md-apart'; return s }
  override get lineBreaks() { return 1 }
}
/** The number of a note, after the sentence that rests on it. A press opens the page it names. */
class Mark extends WidgetType {
  constructor(readonly note: Note) { super() }
  override eq(o: Mark) { return o.note.n === this.note.n && o.note.url === this.note.url && o.note.title === this.note.title }
  toDOM(view: EditorView) {
    const s = document.createElement('sup'), a = document.createElement('a')
    s.className = 'md-note'
    a.textContent = String(this.note.n)
    a.title = this.note.title
    a.setAttribute('aria-label', `Source ${this.note.n}: ${this.note.title}`)
    if (/^https?:\/\//i.test(this.note.url)) { a.href = this.note.url; a.onclick = (e) => { e.preventDefault(); view.state.facet(opener)(this.note.url) } }
    s.append(a)
    return s
  }
  override ignoreEvent() { return true }
}
/** A drawing in the page. It is a picture here; it is drawn on at full size. */
class Drawing extends WidgetType {
  constructor(readonly label: string, readonly board: string, readonly height: number | null) { super() }
  override eq(o: Drawing) { return o.label === this.label && o.board === this.board && o.height === this.height }
  toDOM(view: EditorView) {
    const d = document.createElement('div')
    d.className = 'md-drawing'
    d.tabIndex = 0
    d.dataset.board = this.board
    d.onclick = () => view.state.facet(opener)(`board:${this.board}`)
    d.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); d.click() } }
    d.style.height = `${this.height ?? 260}px`
    if (this.height === null) d.dataset.free = ''
    void redraw(d).then(() => view.requestMeasure())
    d.setAttribute('role', 'button')
    d.setAttribute('aria-label', this.label ? `Open drawing ${this.label}` : 'Open drawing')
    return d
  }
  override ignoreEvent() { return true }
}
/** Draw what is on a board into its place on the page, again whenever it has changed. */
async function redraw(d: HTMLElement): Promise<void> {
  const [{ still }, { onFontsChanged }, got] = await Promise.all([import('./board/still.ts'), import('./board/measure.ts'), api.board(d.dataset.board!).catch(() => null)])
  const draw = () => still(d, got?.board ?? null, d.dataset.free !== undefined)
  draw()
  const off = onFontsChanged(() => { if (d.isConnected) draw(); else off() })
}
export const drawingChanged = (board: string): void => { for (const d of document.querySelectorAll<HTMLElement>(`.md-drawing[data-board="${board}"]`)) void redraw(d) }
const DRAWING = /^!\[([^\]]*)\]\(board:(b_\w+)\)(?:\{height=(\d{2,4})\})?$/

/** What has to be read from the whole text, kept until the text changes. */
type Look = { sections: Section[]; region: Region | null; drawings: { from: number; to: number; label: string; board: string; height: number | null }[]; said: { from: number; to: number; on: string }[]; maths: ReturnType<typeof formulas>; tables: Table[]; plots: { from: number; to: number; plot: Plot; source: string }[]; diagrams: Block[]; code: (Block & Partial<SetIn>)[] }
const looked = new WeakMap<Text, Look>()
function look(doc: Text): Look {
  const had = looked.get(doc)
  if (had) return had
  const text = doc.toString()
  const whole = /^(```|~~~)/m.test(text) ? fences(text) : [], inside = /^[ \t>].*(```|~~~)|^([-*+]|\d+[.)])[ \t].*(```|~~~)/m.test(text) ? setIn(text, whole) : []
  const all: Look['code'] = [...whole, ...inside].sort((a, b) => a.from - b.from), drawable = all.filter((f) => !f.marked && !f.quote)
  const diagrams = drawable.filter((f) => f.kind === 'diagram' && readDiagram(f.text).ops.length)
  const now: Look = { diagrams, code: all.filter((f) => (f.kind !== 'plot' || f.leads) && !diagrams.includes(f)), plots: drawable.flatMap((f) => { const plot = f.kind === 'plot' ? readPlot(f.text) : null; return plot ? [{ from: f.from, to: f.to, plot, source: f.text }] : [] }), region: lessonRegion(text), sections: sectionsOf(text), drawings: [], said: [...text.matchAll(SAID)].map((m) => ({ from: m.index, to: m.index + m[0].length, on: m[1]! })), maths: /[$\\]/.test(text) ? formulas(text) : [], tables: text.includes('|') ? tables(text).filter((t) => !inside.some((f) => t.from <= f.to && t.to >= f.from)) : [] }
  now.code = now.code.filter((f) => !now.plots.some((x) => x.from === f.from))
  for (let at = text.indexOf('](board:'); at >= 0; at = text.indexOf('](board:', at + 1)) {
    const line = doc.lineAt(at)
    const m = DRAWING.exec(line.text)
    if (m) now.drawings.push({ from: line.from, to: line.to, label: m[1]!, board: m[2]!, height: m[3] ? Math.min(Number(m[3]), 1200) : null })
  }
  looked.set(doc, now)
  return now
}

/** Shows the section of a lesson that a place in the text is in. */
const turning = StateEffect.define<number>()
type Part = { from: number; to: number; title: string; n: number }
const partAt = (doc: Text, at: number): Part => {
  const { sections } = look(doc), n = Math.max(0, sections.findLastIndex((s) => s.from <= at)), s = sections[n]
  // The last line break belongs to neither page.
  return s ? { ...s, to: n < sections.length - 1 ? s.to - 1 : s.to, n } : { from: 0, to: doc.length, title: '', n: 0 }
}
const nowAt = (was: Part, tr: Transaction): Part => {
  const to = tr.effects.find((e) => e.is(turning))
  if (to) return partAt(tr.newDoc, to.value as number)
  if (!tr.docChanged) return was
  // What is taken back is shown, on whichever page it was.
  if (tr.isUserEvent('undo') || tr.isUserEvent('redo')) { let at = -1; tr.changes.iterChangedRanges((_a, _b, from) => { if (at < 0) at = from }); return partAt(tr.newDoc, at) }
  // A lesson that has just arrived is opened at its beginning.
  if (tr.annotation(fromOutside) && !look(tr.startState.doc).sections.length) return partAt(tr.newDoc, 0)
  const now = partAt(tr.newDoc, tr.changes.mapPos(was.from, 1))
  if (now.title === was.title || !tr.annotation(fromOutside)) return now
  // Meno may have put a new text in the place of the whole lesson.
  const same = look(tr.newDoc).sections.filter((s) => s.title === was.title)
  return same[0] ? partAt(tr.newDoc, same[0].from) : now
}
/** The page of the lesson that is in view. All of the text stays in the editor, so saving and changing it know nothing of pages. */
const part = StateField.define<Part>({ create: (s) => partAt(s.doc, 0), update: nowAt })
const hidden = (doc: Text, p: Part): { from: number; to: number }[] => [...(p.from > 0 ? [{ from: 0, to: p.from - 1 }] : []), ...(p.to < doc.length ? [{ from: p.to + 1, to: doc.length }] : [])]
/** Nothing that is typed or deleted reaches a page that is not in view. */
const within = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || tr.annotation(fromOutside) || tr.isUserEvent('undo') || tr.isUserEvent('redo')) return tr
  const p = tr.startState.field(part), changes: Change[] = []
  let over = false
  tr.changes.iterChanges((from, to, _a, _b, text) => {
    const a = Math.max(from, p.from), b = Math.min(to, p.to), insert = text.toString()
    if (a !== from || b !== to) over = true
    if (a <= b && (a < b || insert)) changes.push({ from: a, to: b, insert })
  })
  if (!over) return tr
  const first = changes[0]
  return first ? { changes, selection: { anchor: first.from + first.insert.length }, scrollIntoView: true, userEvent: 'input' } : []
})
const stay = EditorState.transactionFilter.of((tr) => {
  const p = nowAt(tr.startState.field(part), tr), { main } = tr.newSelection
  const fit = (at: number) => Math.min(p.to, Math.max(p.from, at))
  return main.from >= p.from && main.to <= p.to ? tr : [tr, { selection: { anchor: fit(main.anchor), head: fit(main.head) }, sequential: true }]
})
const outOfView = EditorView.atomicRanges.of((v) => Decoration.set(hidden(v.state.doc, v.state.field(part)).map((h) => hide.range(h.from, h.to))))
export type Pages = { titles: string[]; n: number }
export const pagesOf = (state: EditorState): Pages => ({ titles: look(state.doc).sections.map((s) => s.title), n: state.field(part).n })
export const turnTo = (at: number): StateEffect<number> => turning.of(at)
/** Opens a page of the lesson at its beginning. */
export function turn(view: EditorView, n: number): void {
  const s = look(view.state.doc).sections[n]
  if (s) view.dispatch({ effects: turning.of(s.from), selection: { anchor: s.from } })
}

const focusing = StateEffect.define<boolean>()
/** Nobody types in a lesson, so nothing in it ever turns into the marks it is written with. */
const focused = StateField.define<boolean>({ create: () => false, update: (v, tr) => !tr.startState.readOnly && tr.effects.reduce((x, e) => (e.is(focusing) ? e.value : x), v) })
const cursorOf = (state: EditorState): number => (state.readOnly ? -1 : state.selection.main.head)
/** Every table but the one the cursor is in. */
const drawn = (state: EditorState): Table[] => { const { from, to } = state.selection.main; return look(state.doc).tables.filter((t) => !state.field(focused) || to < t.from || from > t.to) }

/** How a lesson is set, which is like a book. Null for a note. */
const books = new WeakMap<Text, Book>()
function book(state: EditorState): Book | null {
  const { region, plots, diagrams } = look(state.doc)
  if (!state.readOnly || !region) return null
  const had = books.get(state.doc)
  if (had) return had
  // One with nothing to say under it has no number, or the number would stand there alone.
  const now = bookOf(state.doc.toString(), [...plots.filter((f) => f.plot.title.trim() || f.plot.notes.trim()), ...diagrams.filter((f) => captionIn(f.text))].map((f) => f.from))
  books.set(state.doc, now)
  return now
}
/** The pages its sentences rest on. */
const resting = StateEffect.define<Rest[]>()
const rested = StateField.define<{ rests: Rest[]; notes: ReturnType<typeof notesOf> }>({
  create: () => ({ rests: [], notes: { marks: [], pages: [] } }),
  update: (v, tr) => {
    const rests = tr.effects.reduce((x, e) => (e.is(resting) ? e.value : x), v.rests)
    return rests === v.rests && (!tr.docChanged || !rests.length) ? v : { rests, notes: notesOf(tr.newDoc.toString(), rests) }
  },
})
export const restsOn = (view: EditorView, rests: Rest[]): void => view.dispatch({ effects: resting.of(rests) })
const NONE: Note[] = []
/** The notes at the foot of the page that is open. */
export const footOf = (state: EditorState): Note[] => (state.readOnly ? state.field(rested).notes.pages[state.field(part).n] ?? NONE : NONE)

/** What Meno wrote of the lesson on this page. Without it, all of the lesson counts as Meno's. */
const writing = StateEffect.define<string | null>()
const written = StateField.define<string | null>({ create: () => null, update: (v, tr) => tr.effects.reduce<string | null>((x, e) => (e.is(writing) ? e.value : x), v) })
export const wroteThis = (view: EditorView, markdown: string | null): void => view.dispatch({ effects: writing.of(markdown) })
const theirs = new WeakMap<Text, { by: string; parts: { from: number; to: number }[] }>()
function theirParts(state: EditorState): { from: number; to: number }[] {
  const by = state.field(written)
  if (by === null) return []
  const had = theirs.get(state.doc)
  if (had?.by === by) return had.parts
  const parts = theirsIn(state.doc.toString(), by)
  theirs.set(state.doc, { by, parts })
  return parts
}

/** Line-level parts need the whole document: the lesson region, and drawings, which are blocks. */
function blockParts(state: EditorState): DecorationSet {
  const out: Range<Decoration>[] = []
  const { doc } = state
  const { region, drawings, said, maths } = look(doc)
  const head = cursorOf(state)
  const mine = theirParts(state), isMine = (from: number, to: number) => mine.some((m) => m.from <= from && m.to >= to)
  if (region) {
    let above: 'theirs' | 'menos' | null = null
    for (let n = doc.lineAt(region.from).number; n <= doc.lineAt(region.to).number; n++) {
      const line = doc.line(n)
      const edge = line.from === region.from || line.to === region.to
      const own = !edge && !!line.text.trim() && isMine(line.from, line.to)
      const who = edge || !line.text.trim() ? null : own ? 'theirs' : 'menos'
      // Two paragraphs with no empty line between them still stand apart when one is Meno's and one is not.
      const near = who && above && who !== above ? ' md-near' : ''
      above = who
      out.push(Decoration.line({ class: edge ? 'md-gone' : (own ? 'md-mine' : 'md-meno') + near }).range(line.from))
      if (near) out.push(ownHeight.range(line.from, line.to))
      if (who === 'menos') for (const m of mine) { const a = Math.max(m.from, line.from), b = Math.min(m.to, line.to); if (a < b) out.push(Decoration.mark({ class: 'md-mine-part' }).range(a, b)) }
      if (edge) out.push(Decoration.replace({}).range(line.from, line.to))
    }
    for (const m of mine) for (let at = m.from; m.from > region.to && at <= m.to;) { const line = doc.lineAt(at); out.push(Decoration.line({ class: 'md-mine' }).range(line.from)); at = line.to + 1 }
  }
  const set = book(state)
  if (set) {
    // The number stands before the words, and lines after the first under the words.
    for (const [from, n] of set.heads) out.push(Decoration.line({ class: 'md-numbered', attributes: { 'data-n': n, style: `--w:${(n.length * 0.52 + 0.55).toFixed(2)}em` } }).range(from))
    for (const b of set.breaks) out.push(Decoration.replace({ widget: new Apart() }).range(b.from, b.to))
    for (const m of state.field(rested).notes.marks) out.push(Decoration.widget({ widget: new Mark(m.note), side: -1 }).range(m.at))
  }
  const numbered = (from: number) => (set ? set.figures.get(from) ?? '' : null)
  for (const d of drawings) out.push(Decoration.replace({ widget: new Drawing(d.label, d.board, d.height), block: true }).range(d.from, d.to))
  for (const s of said) out.push(Decoration.replace({ widget: new Said(s.on) }).range(s.from, s.to))
  const { from, to } = state.selection.main
  const at = (f: { from: number; to: number }) => state.field(focused) && to >= f.from && from <= f.to
  for (const f of look(doc).plots) if (!at(f)) out.push(Decoration.replace({ widget: new Figure(f.plot, f.source, numbered(f.from)), block: true }).range(f.from, f.to))
  for (const f of look(doc).diagrams) if (!at(f)) out.push(Decoration.replace({ widget: new Diagram(f.text, numbered(f.from)), block: true }).range(f.from, f.to))
  for (const f of look(doc).code) {
    const first = doc.lineAt(f.from).number
    /** Whether words are right above or below, with no empty line between. */
    const beside = (n: number) => n > 0 && n <= doc.lines && /[^\s>]/.test(doc.line(n).text)
    for (let n = first; n <= doc.lineAt(f.to).number; n++) {
      const line = doc.line(n), top = line.from === f.from, end = line.to === f.to, code = f.kind !== 'output', shut = (top || end) && !at(f), lead = f.leads?.[n - first] ?? 0
      // The marks around a block of code show only while the cursor is in it.
      const cls = shut ? (code ? (top ? 'md-code-top' : 'md-code-end') : 'md-gone') : `${code ? 'md-fence' : 'md-output'}${top ? ' md-first' : end ? ' md-last' : ''}`
      // What does not fit on a line goes on further in than the line begins.
      out.push(Decoration.line({ class: cls, ...(!shut && { attributes: { style: `--in:${Math.min(24, blanks(line.text.slice(lead)) + 4)}ch` } }) }).range(line.from))
      // In a list or a quote it stands under the words there.
      if (f.leads && (f.deep || f.quote)) out.push(Decoration.line({ class: `md-set${f.deep ? ` md-in${Math.min(f.deep, 5)}` : ''}${f.quote ? ' md-quote' : ''}${code && top && beside(n - 1) ? ' md-over' : code && end && beside(n + 1) ? ' md-under' : ''}` }).range(line.from))
      if (!line.length) continue
      const cut = line.from + (top ? f.cut ?? 0 : 0), words = line.from + lead
      if (shut) { if (cut < line.to) out.push(Decoration.replace(top && code ? { widget: new CodeHead(nameOf(f.kind), f.text) } : {}).range(cut, line.to)) }
      else {
        out.push(ownHeight.range(line.from, line.to))
        // The blanks and marks of the place it stands in are not a part of the code. They are there while the cursor is.
        if (cut < words) out.push((at(f) ? Decoration.mark({ class: 'md-lead', attributes: { style: `--n:${blanks(' '.repeat(words - cut))}` } }) : hide).range(cut, words))
      }
    }
  }
  for (const t of drawn(state)) out.push(Decoration.replace({ widget: new Grid(t, doc.sliceString(t.from, t.to), !!region && t.from > region.from && t.to < region.to && !isMine(t.from, t.to)), block: true }).range(t.from, t.to))
  // One written over several lines. The others are drawn with the marks of their line.
  for (const m of maths) if ((head < m.from || head > m.to) && doc.lineAt(m.from).to < m.to) out.push(Decoration.replace({ widget: new Formula(m.tex, true) }).range(m.from, m.to))
  const p = state.field(part), gone = hidden(doc, p)
  if (!gone.length) return Decoration.set(out, true)
  return Decoration.set([...out.filter((r) => r.from >= p.from && r.to <= p.to), ...gone.map((h) => Decoration.replace({ block: true }).range(h.from, h.to))], true)
}
const blockField = StateField.define<DecorationSet>({
  create: blockParts,
  update: (v, tr) => (tr.docChanged || tr.selection || tr.effects.some((e) => e.is(focusing) || e.is(turning) || e.is(writing) || e.is(resting)) || tr.startState.readOnly !== tr.state.readOnly ? blockParts(tr.state) : v),
  provide: (f) => EditorView.decorations.from(f),
})

/** A drawing is one thing to the cursor: it steps over it, and a delete takes it whole. */
const whole = EditorView.atomicRanges.of((v) => Decoration.set(look(v.state.doc).drawings.map((d) => hide.range(d.from, d.to))))
const byDrawing = (s: EditorState): 'before' | 'after' | null => {
  const { main } = s.selection
  const d = main.empty && look(s.doc).drawings.find((x) => x.from === main.head || x.to === main.head)
  return !d ? null : d.to === main.head ? 'after' : 'before'
}
/** What is typed right beside a drawing goes on a line of its own, or the drawing would turn into its text. */
const beside = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || (!tr.isUserEvent('input') && !tr.isUserEvent('delete'))) return tr
  const { drawings } = look(tr.startState.doc)
  if (!drawings.length) return tr
  if (tr.isUserEvent('delete')) {
    // Nor may the line below or above be drawn up against it. Deleting the drawing itself is fine.
    const taken = drawings.filter((d) => { let gone = false; tr.changes.iterChangedRanges((from, to) => { if (from <= d.from && to >= d.to) gone = true }); return gone }).length
    return look(tr.newDoc).drawings.length < drawings.length - taken ? [] : tr
  }
  let more: { at: number; before: boolean } | null = null
  tr.changes.iterChanges((from, to, _f, _t, put) => {
    if (from !== to || !put.length) return
    const first = put.line(1).text, last = put.line(put.lines).text
    if (first && drawings.some((d) => d.to === from)) more = { at: from, before: true }
    else if (last && drawings.some((d) => d.from === from)) more = { at: from, before: false }
  })
  if (!more) return tr
  const { at, before } = more as { at: number; before: boolean }
  let put = ''
  tr.changes.iterChanges((_a, _b, _c, _d, t) => { put += t.toString() })
  const text = before ? `\n${put}` : `${put}\n`
  return [{ changes: { from: at, insert: text }, selection: { anchor: at + (before ? text.length : put.length) }, scrollIntoView: true, userEvent: 'input' }]
})
/** The block of code in a list or a quote that a place is in, under its first line, with the blanks and marks each of its lines begins with. */
function placeAt(doc: Text, at: number): { line: ReturnType<Text['lineAt']>; lead: number; place: string } | null {
  const f = look(doc).code.find((x) => x.leads && x.from <= at && x.to >= at), line = doc.lineAt(at)
  if (!f?.leads || line.from <= f.from) return null
  const last = doc.lineAt(f.to)
  return { line, lead: f.leads[line.number - doc.lineAt(f.from).number]!, place: last.text.slice(0, f.leads.at(-1)) }
}
/** Code in a list stays in it: what is typed or pasted there begins where the code does, and the mark that ends a block goes where the one that began it is. */
const inPlace = EditorState.transactionFilter.of((tr) => {
  if (!tr.isUserEvent('input.type') && !tr.isUserEvent('input.paste')) return tr
  const { main, ranges } = tr.startState.selection, { doc } = tr.startState
  let put = '', from = -1, to = -1, n = 0
  tr.changes.iterChanges((a, b, _c, _d, t) => { from = a; to = b; put = t.toString(); n++ })
  if (n !== 1 || ranges.length > 1 || !put || from !== main.from || to !== main.to) return tr
  const line = doc.lineAt(from), before = line.text.slice(0, from - line.from)
  if (/[`~]$/.test(put) && /^[ \t]+(`{3}|~{3})$/.test(before + put) && from === to && to === line.to) {
    let node: SyntaxNode | null = syntaxTree(tr.startState).resolveInner(line.from, 1)
    while (node && node.name !== 'FencedCode') node = node.parent
    const top = node && doc.lineAt(node.from), own = top ? top.text.slice(0, node!.from - top.from).replace(/[^\s>]/g, ' ') : ''
    if (top && top.from < line.from && !own.includes('>') && blanks(before) > blanks(own)) { const mark = (before + put).trim(); return [{ changes: { from: line.from, to: line.to, insert: own + mark }, selection: { anchor: line.from + own.length + mark.length }, scrollIntoView: true, userEvent: 'input.type' }] }
  }
  const at = placeAt(doc, from)
  if (!at || put.startsWith('\n')) return tr
  const short = from - line.from < at.lead || !line.text.startsWith(at.place)
  if (!short && !put.includes('\n')) return tr
  const text = put.replace(/\n(?=[^\n])/g, `\n${at.place}`)
  // Before the code, or on an empty line that has none of the blanks.
  const start = short ? line.from : from, insert = (short ? at.place : '') + text, end = short ? Math.max(to, line.from + at.lead) : to
  return [{ changes: { from: start, to: end, insert }, selection: { anchor: start + insert.length }, scrollIntoView: true, userEvent: tr.isUserEvent('input.paste') ? 'input.paste' : 'input.type' }]
})
/** Backspace before the first letter of such a line takes the place it stands in with it, and never a part of it. */
const backInPlace = (v: EditorView): boolean => {
  const { state } = v, { main } = state.selection
  if (!main.empty || state.readOnly) return false
  const at = placeAt(state.doc, main.head)
  if (!at?.lead) return false
  const { line, lead } = at, col = main.head - line.from, between = line.text.slice(lead, col)
  if (col > lead && between.trim()) return false
  const from = col > lead ? main.head - (between.endsWith('\t') ? 1 : between.length % 2 || 2) : line.from - 1
  v.dispatch({ changes: { from, to: Math.max(main.head, line.from + lead) }, scrollIntoView: true, userEvent: 'delete.backward' })
  return true
}
const hide = Decoration.replace({})
/**
 * Around the words of a line that is not as high as a line of text: a heading, code. The editor measures one short line
 * without any marks and takes all it has not drawn to be as high as that. Were it a line of code, the whole page would be
 * taken for shorter, and what they read would jump away.
 */
const ownHeight = Decoration.mark({ class: 'md-own' })
/** Colours of code, kept as long as its text. */
const inks = new WeakMap<Block, Ink[]>()
type Span = { from: number; to: number }
const MARKS: Record<string, string> = { StrongEmphasis: 'md-strong', Emphasis: 'md-em', InlineCode: 'md-code', Strikethrough: 'md-strike' }
function inlineParts(view: EditorView, seen: readonly Span[]): DecorationSet {
  const out: Range<Decoration>[] = []
  const { state } = view
  const focused = view.hasFocus && !state.readOnly
  const onLine = (from: number, to: number) => focused && state.selection.ranges.some((r) => r.to >= state.doc.lineAt(from).from && r.from <= state.doc.lineAt(to).to)
  const lines = (from: number, to: number, cls: string, own = false) => {
    for (let at = from; at <= to;) { const l = state.doc.lineAt(at); out.push(Decoration.line({ class: cls }).range(l.from)); if (own && l.length) out.push(ownHeight.range(l.from, l.to)); at = l.to + 1 }
  }
  const p = state.field(part), set = book(state)
  /** Whether a heading has something above it to stand apart from. */
  const under = (at: number) => { for (let n = state.doc.lineAt(at).number - 1; n > 0; n--) { const l = state.doc.line(n); if (l.from < p.from) return false; if (l.text.trim()) return !/^(#{1,6} |<!-- meno:lesson)/.test(l.text) } return false }
  const deep = (n: SyntaxNode | null) => { let d = 0; for (; n; n = n.parent) if (n.name === 'ListItem') d++; return `md-in${Math.min(d, 5)}` }
  /** The blanks a line of a list begins with are drawn as its place. */
  const unindent = (l: { from: number; to: number; text: string }) => { const w = /^\s*/.exec(l.text)![0].length; if (w) out.push((onLine(l.from, l.to) ? Decoration.mark({ class: 'md-lead', attributes: { style: `--n:${blanks(l.text)}` } }) : hide).range(l.from, l.from + w)) }
  for (const { from, to } of seen) {
    for (let at = from; at <= to;) {
      const l = state.doc.lineAt(at)
      if (!l.text.trim()) out.push(Decoration.line({ class: 'md-blank' }).range(l.from))
      at = l.to + 1
    }
    syntaxTree(state).iterate({
      from, to,
      enter(n) {
        const head = /^ATXHeading(\d)$/.exec(n.name)
        if (head) { lines(n.from, n.from, `md-h md-h${Math.min(Number(head[1]), 4)}${under(n.from) ? ' md-h-apart' : ''}`, true); return }
        if (n.name === 'HeaderMark' && !onLine(n.from, n.to) && n.node.parent?.name.startsWith('ATX')) {
          const end = state.sliceDoc(n.to, n.to + 1) === ' ' ? n.to + 1 : n.to
          out.push(hide.range(n.from, end))
          return
        }
        // A term, where it is explained. Words that lead a line, or are the whole of it, stay strong.
        if (set && n.name === 'StrongEmphasis') { const l = state.doc.lineAt(n.from), t = state.sliceDoc(n.from, n.to); if (!/:\**$/.test(t) && state.sliceDoc(n.to, n.to + 1) !== ':' && l.text.trim() !== t) { out.push(Decoration.mark({ class: 'md-term' }).range(n.from, n.to)); return } }
        if (MARKS[n.name]) { out.push(Decoration.mark({ class: MARKS[n.name]! }).range(n.from, n.to)); return }
        if (['EmphasisMark', 'StrikethroughMark'].includes(n.name) || (n.name === 'CodeMark' && n.node.parent?.name === 'InlineCode')) { if (!onLine(n.from, n.to)) out.push(hide.range(n.from, n.to)); return }
        if (n.name === 'Table') { lines(n.from, n.to, 'md-block', true); return false }
        if (n.name === 'FencedCode' || n.name === 'CodeBlock') { lines(n.from, n.to, 'md-block', !look(state.doc).code.some((f) => f.from <= n.from && f.to >= n.to)); return false }
        if (n.name === 'Escape') { if (!onLine(n.from, n.to)) out.push(hide.range(n.from, n.from + 1)); return }
        if (n.name === 'Blockquote') { lines(n.from, n.to, 'md-quote'); return }
        if (n.name === 'QuoteMark') { if (!onLine(n.from, n.to)) out.push(hide.range(n.from, Math.min(n.to + 1, state.doc.lineAt(n.from).to))); return }
        if (n.name === 'HorizontalRule') { if (!onLine(n.from, n.to)) out.push(Decoration.replace({ widget: new Rule() }).range(n.from, n.to)); return }
        if (n.name === 'TaskMarker') { if (!onLine(n.from, n.to)) out.push(Decoration.replace({ widget: new Check(/x/i.test(state.sliceDoc(n.from, n.to)), n.from) }).range(n.from, n.to)); return }
        if ((n.name === 'Paragraph' || n.name === 'Task') && n.node.parent?.name === 'ListItem') {
          // The lines of an item after its first stand under its words. One that is not set in may be the next paragraph, on its way.
          const first = state.doc.lineAt(n.node.parent.from).to
          for (let at = n.from; at <= n.to;) { const l = state.doc.lineAt(at); if (l.from > first && /^\s/.test(l.text)) { out.push(Decoration.line({ class: `md-more ${deep(n.node)}` }).range(l.from)); unindent(l) } at = l.to + 1 }
          return
        }
        if (n.name === 'ListMark') {
          const l = state.doc.lineAt(n.from)
          lines(n.from, n.from, `md-item ${deep(n.node)}`)
          if (!l.text.slice(0, n.from - l.from).trim()) unindent(l)
          if (onLine(n.from, n.to) || /\d/.test(state.sliceDoc(n.from, n.to))) { out.push(Decoration.mark({ class: /\d/.test(state.sliceDoc(n.from, n.to)) ? 'md-num' : 'md-dash' }).range(n.from, n.to)); return }
          const task = /^ \[[ xX]\] /.test(state.sliceDoc(n.to, n.to + 5))
          out.push(task ? hide.range(n.from, n.to + 1) : Decoration.replace({ widget: new Dot() }).range(n.from, n.to))
          return
        }
        if (n.name === 'Link') {
          const url = n.node.getChild('URL')
          const marks = n.node.getChildren('LinkMark')
          if (!url || marks.length < 2) return
          out.push(Decoration.mark({ class: 'md-link', attributes: { 'data-href': state.sliceDoc(url.from, url.to) } }).range(marks[0]!.to, marks[1]!.from))
          if (!onLine(n.from, n.to)) out.push(hide.range(n.from, marks[0]!.to), hide.range(marks[1]!.from, n.to))
          return false
        }
        return
      },
    })
  }
  for (const f of look(state.doc).code) {
    if (!seen.some((v) => f.from <= v.to && f.to >= v.from)) continue
    if (!inks.has(f)) inks.set(f, inksOf(f.text, f.kind))
    // Where each line of the code is in the page, and in the code by itself.
    let n = state.doc.lineAt(f.from).number + 1, own = 0
    const rows = f.text.split('\n').map((t, k) => { const row = { at: state.doc.line(n++).from + (f.leads?.[k + 1] ?? 0), own, end: own + t.length }; own += t.length + 1; return row })
    let k = 0
    for (const i of inks.get(f)!) {
      while (rows[k]!.end < i.from) k++
      for (let j = k; j < rows.length && rows[j]!.own < i.to; j++) { const w = rows[j]!, a = Math.max(i.from, w.own), b = Math.min(i.to, w.end); if (a < b) out.push(Decoration.mark({ class: `md-ink-${i.as}` }).range(w.at + a - w.own, w.at + b - w.own)) }
    }
  }
  // Inside a formula, * and _ mean something else.
  const grids = drawn(state), inGrid = (from: number, to: number) => grids.some((t) => from >= t.from && to <= t.to)
  const maths = look(state.doc).maths.filter((m) => !look(state.doc).tables.some((t) => m.from >= t.from && m.to <= t.to) && seen.some((v) => m.from <= v.to && m.to >= v.from))
  const apart = out.filter((r) => !inGrid(r.from, r.to)).filter((r) => r.from === r.to || !maths.some((m) => r.from < m.to && r.to > m.from && !(r.from <= m.from && r.to >= m.to && r.value.spec.class)))
  for (const m of maths) if (!onLine(m.from, m.to) && m.to <= state.doc.lineAt(m.from).to) apart.push(Decoration.replace({ widget: new Formula(m.tex, m.display) }).range(m.from, m.to))
  // A replaced range may not be empty or cross a line, and the two halves of a link can do both.
  return Decoration.set(apart.filter((r) => (r.from < r.to && (r.value.spec.class || r.to <= state.doc.lineAt(r.from).to)) || r.value.spec.class?.startsWith('md-') && !r.value.spec.attributes), true)
}
/** Two sets of places as one, in order, of what is on the page that is open. */
function joined(a: readonly Span[], b: readonly Span[], p: Part): Span[] {
  const out: Span[] = []
  for (const x of [...a, ...b].map((y) => ({ from: Math.max(y.from, p.from), to: Math.min(y.to, p.to) })).filter((y) => y.from <= y.to).sort((x, y) => x.from - y.from)) {
    const was = out.at(-1)
    if (was && x.from <= was.to + 1) was.to = Math.max(was.to, x.to); else out.push(x)
  }
  return out
}
/**
 * What has been in view keeps its looks once it is out of it. A line whose marks came back would be measured anew,
 * unseen, as a plain one, and everything under it would move.
 */
const inlinePlugin = ViewPlugin.fromClass(class {
  decorations: DecorationSet
  private seen: Span[]
  constructor(view: EditorView) { this.seen = joined(view.visibleRanges, [], view.state.field(part)); this.decorations = inlineParts(view, this.seen) }
  update(u: ViewUpdate) {
    // Nothing in a lesson looks different where the cursor is.
    if (!u.docChanged && !u.viewportChanged && !(u.selectionSet && !u.state.readOnly) && !u.focusChanged && syntaxTree(u.startState) === syntaxTree(u.state) && u.startState.readOnly === u.state.readOnly && u.startState.field(part) === u.state.field(part)) return
    this.seen = joined(u.docChanged ? this.seen.map((s) => ({ from: u.changes.mapPos(s.from, -1), to: u.changes.mapPos(s.to, 1) })) : this.seen, u.view.visibleRanges, u.state.field(part))
    this.decorations = inlineParts(u.view, this.seen)
  }
}, { decorations: (v) => v.decorations })

/** The two lines around a lesson are never seen, so the cursor steps over them. */
const overMarks = EditorView.atomicRanges.of((view) => {
  const { doc } = view.state
  const { region, said } = look(doc)
  const marks = said.map((s) => hide.range(s.from, s.to))
  if (!region) return Decoration.set(marks)
  return Decoration.set([...marks, hide.range(region.from, doc.lineAt(region.from).to + 1), hide.range(doc.lineAt(region.to).from - 1, region.to)], true)
})
/**
 * Typing next to one of those lines gets a line of its own, and deleting across one leaves it, so a lesson can still be
 * found and replaced later. Deleting the whole lesson is allowed.
 */
const keepMarks = EditorState.transactionFilter.of((tr) => {
  // An input method must not be interrupted. `apart` tidies up when it is done.
  if (!tr.docChanged || tr.annotation(fromOutside) || tr.isUserEvent('undo') || tr.isUserEvent('redo') || tr.isUserEvent('input.type.compose')) return tr
  const { doc } = tr.startState
  const { region } = look(doc)
  if (!region) return tr
  const top = doc.lineAt(region.from), end = doc.lineAt(region.to)
  const changes: Change[] = []
  let touched = false
  tr.changes.iterChanges((from, to, _a, _b, text) => {
    const raw = text.toString()
    // A pasted or moved mark would be a second one.
    let insert = raw.replace(MARK_LINES, '')
    if (insert !== raw) touched = true
    const near = [top, end].filter((l) => from <= l.to && to >= l.from)
    if (!near.length || (from <= region.from && to >= region.to)) { changes.push({ from, to, insert }); return }
    touched = true
    if (from === to) {
      if (from === top.from) changes.push({ from, to, insert: `${insert}\n\n` })
      else if (from === end.to) changes.push({ from, to, insert: `\n\n${insert}` })
      return
    }
    const count = changes.length
    let at = from
    for (const l of near) {
      if (at < l.from - 1) { changes.push({ from: at, to: l.from - 1, insert }); insert = '' }
      at = Math.max(at, l.to + 1)
    }
    if (at < to) changes.push({ from: at, to, insert })
    // Typing over nothing but a mark: the letters still have to go somewhere.
    else if (insert.trim() && changes.length === count) changes.push(near.includes(end) ? { from: end.to, to: end.to, insert: `\n\n${insert}` } : { from: top.from, to: top.from, insert: `${insert}\n\n` })
  })
  if (!touched) return tr
  const text = doc.toString()
  const after = applyChanges(text, changes)
  // Whatever the edit was, it may not leave half a lesson behind.
  if (after.includes('meno:lesson') && !lessonRegion(after)) return []
  const first = changes[0]
  return first ? { changes, selection: { anchor: first.from + (first.insert.startsWith('\n\n') ? first.insert.length : first.insert.replace(/\n\n$/, '').length) }, scrollIntoView: true, userEvent: 'input' } : []
})

const MARK_LINES = /\n?<!-- \/?meno:lesson(?: v=\d+)? -->/g
/** After an input method finishes, give the words it glued to a mark a line of their own. */
function apart(view: EditorView): void {
  const text = view.state.doc.toString()
  const changes: Change[] = []
  for (const m of text.matchAll(/([^\n])(?=<!-- meno:lesson v=\d+ -->)|<!-- \/meno:lesson -->(?=[^\n])/g)) { const at = m.index + m[0].length; changes.push({ from: at, to: at, insert: '\n\n' }) }
  if (changes.length) view.dispatch({ changes, annotations: Transaction.remote.of(true), filter: false })
}

/** Enter in a list starts the next item. Enter on an empty item ends the list. */
function nextItem(view: EditorView): boolean {
  const { state } = view
  const r = state.selection.main
  const line = state.doc.lineAt(r.head)
  const m = /^(\s*)([-*+]|(\d+)([.)]))( \[[ xX]\])? /.exec(line.text)
  if (!r.empty || !m || r.head < line.from + m[0].length) return false
  if (line.text.length === m[0].length) {
    view.dispatch({ changes: { from: line.from, to: line.to }, userEvent: 'input' })
    return true
  }
  const mark = m[3] ? `${Number(m[3]) + 1}${m[4]}` : m[2]
  const insert = `\n${m[1]}${mark}${m[5] ? ' [ ]' : ''} `
  view.dispatch({ changes: { from: r.head, insert }, selection: { anchor: r.head + insert.length }, scrollIntoView: true, userEvent: 'input' })
  return true
}

/** A page that is only read. What Meno puts there still arrives. */
const lock = new Compartment()
const locked = [
  EditorState.readOnly.of(true), EditorView.editable.of(false), EditorView.editorAttributes.of({ class: 'locked' }),
  EditorState.transactionFilter.of((tr) => (tr.docChanged && !tr.annotation(fromOutside) ? [] : tr)),
  // The words that were marked stay marked while something is asked about them.
  EditorView.decorations.compute(['selection'], (s) => { const { from, to } = s.selection.main; return from < to ? Decoration.set([Decoration.mark({ class: 'md-picked' }).range(from, to)]) : Decoration.none }),
]
export const setLocked = (view: EditorView, on: boolean): void => { if (view.state.readOnly !== on) view.dispatch({ effects: lock.reconfigure(on ? locked : []) }) }
/** The words somebody has marked in a lesson. */
export const picked = (view: EditorView): string => { const { from, to } = view.state.selection.main; return view.state.readOnly ? view.state.sliceDoc(from, to).replace(MARK_LINES, '').trim() : '' }
export const unpick = (view: EditorView): void => { if (view.state.readOnly && !view.state.selection.main.empty) view.dispatch({ selection: { anchor: view.state.selection.main.from } }) }

export type EditorHost = { typed(): void; toTitle(): void; open(href: string): void; /** The pages of the lesson are others now, or another one is in view. */ pages(p: Pages): void; /** The notes at the foot of its page are others now. */ foot?(notes: Note[]): void; }
export function createEditor(parent: HTMLElement, text: string, host: EditorHost, readOnly = false): EditorView {
  return new EditorView({
    parent,
    state: EditorState.create({
      doc: text,
      extensions: [
        lock.of(readOnly ? locked : []),
        // What is taken from a lesson is its words, not the marks around it.
        EditorView.clipboardOutputFilter.of((t) => t.replace(MARK_LINES, '')),
        opener.of((href) => host.open(href)),
        history(),
        markdown({ base: markdownLanguage, addKeymap: false }),
        part,
        written,
        rested,
        within,
        stay,
        outOfView,
        focused,
        EditorView.focusChangeEffect.of((_, on) => focusing.of(on)),
        blockField,
        whole,
        beside,
        inPlace,
        inlinePlugin,
        overMarks,
        keepMarks,
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ 'aria-label': 'Text', spellcheck: 'true', autocorrect: 'on', autocapitalize: 'sentences' }),
        EditorView.updateListener.of((u) => { if (u.docChanged && !u.transactions.every((t) => t.annotation(fromOutside))) host.typed(); if (JSON.stringify(pagesOf(u.startState)) !== JSON.stringify(pagesOf(u.state))) host.pages(pagesOf(u.state)); if (footOf(u.startState) !== footOf(u.state)) host.foot?.(footOf(u.state)) }),
        EditorView.domEventHandlers({
          // On a page that is nothing but a drawing the browser has no place for the cursor at all, so only the keys arrive.
          keydown(e, view) {
            if (e.ctrlKey || e.metaKey || e.isComposing || !byDrawing(view.state)) return false
            const { head } = view.state.selection.main
            if (e.key.length === 1) { view.dispatch({ ...view.state.replaceSelection(e.key), userEvent: 'input.type' }); e.preventDefault(); return true }
            // An accent, or a language that is composed: it needs a line to be written in.
            if (e.key === 'Dead' || e.key === 'Process' || e.keyCode === 229) { const after = byDrawing(view.state) === 'after'; view.dispatch({ changes: { from: head, insert: '\n' }, selection: { anchor: after ? head + 1 : head } }) }
            return false
          },
          // Right beside a drawing the browser has no text to write into, and the editor cannot read back what it does there.
          beforeinput(e, view) {
            if (e.inputType !== 'insertText' || !e.data || !byDrawing(view.state)) return false
            e.preventDefault()
            view.dispatch({ ...view.state.replaceSelection(e.data), userEvent: 'input.type' })
            return true
          },
          compositionstart(_e, view) {
            const side = byDrawing(view.state)
            if (side) { const { head } = view.state.selection.main; view.dispatch({ changes: { from: head, insert: '\n' }, selection: { anchor: side === 'after' ? head + 1 : head } }) }
            return false
          },
          compositionend(_e, view) { setTimeout(() => apart(view)); return false },
          mousedown(e) {
            const href = (e.target as HTMLElement).closest?.('[data-href]')?.getAttribute('data-href')
            if (!href || e.button !== 0) return false
            e.preventDefault()
            host.open(href)
            return true
          },
        }),
        keymap.of([
          { key: 'Enter', run: nextItem },
          { key: 'Backspace', run: backInPlace },
          { key: 'Tab', run: (v) => /^\s*([-*+]|\d+[.)]) /.test(v.state.doc.lineAt(v.state.selection.main.head).text) && indentMore(v), shift: indentLess },
          { key: 'ArrowUp', run: (v) => { const { doc } = v.state, first = doc.lineAt(v.state.field(part).from).number; const top = first === 1 && look(doc).region?.from === 0 ? 2 : first; if (doc.lineAt(v.state.selection.main.head).number > top || !v.state.selection.main.empty) return false; host.toTitle(); return true } },
          ...historyKeymap,
          // Those two are the browser's, to go back and forth.
          ...defaultKeymap.filter((k) => k.key !== 'Mod-[' && k.key !== 'Mod-]'),
        ]),
      ],
    }),
  })
}
/** Change the text without touching the cursor's place or what the learner's own undo takes back. */
export function changeFromOutside(view: EditorView, changes: Change[]): void {
  const keep = held(view)
  const tr = view.state.update({ changes, annotations: [fromOutside.of(true), Transaction.addToHistory.of(false), Transaction.remote.of(true)] })
  view.dispatch(tr)
  keep(tr)
}
/** What they are reading stays under their eyes when something above it changes. The editor sees to that by itself only while it is typed in or scrolled. */
function held(view: EditorView): (tr: Transaction) => void {
  const scroll = view.dom.closest('.scroll')
  // At the top nothing is above it.
  if (!scroll || view.documentTop >= scroll.getBoundingClientRect().top) return () => {}
  const line = view.lineBlockAtHeight(scroll.getBoundingClientRect().top - view.documentTop + 12), was = line.top + view.documentTop
  return (tr) => {
    if (tr.startState.field(part).title !== tr.state.field(part).title) return
    const at = tr.changes.mapPos(line.from, 1)
    for (let i = 0; i < 4; i++) {
      // Asked for because it measures what is new first.
      view.coordsAtPos(at)
      const off = view.lineBlockAt(at).top + view.documentTop - was
      if (Math.abs(off) < 1) return
      scroll.scrollTop += off
    }
  }
}
