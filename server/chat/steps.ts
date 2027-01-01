/** What Meno is doing while it replies, in words for the one who waits. Never what a tool was given or gave back as such. */
import type { Step } from '../../shared/api.ts'
import type { Did } from '../learn/gateway.ts'
import { bareName } from '../folder.ts'

type Names = { page: (x: string) => string | null; subject: (x: string) => string | null; folder?: () => string | null; chat?: (x: string) => string | null; /** The name of one of the files about them, or whether there are any. */ about?: (x?: string) => string | boolean | null }
type Given = Record<string, unknown>
type Verb = [on: string, done: string, not: string]
const MAKE: Verb = ['Making', 'Made', 'make'], SEARCH: Verb = ['Searching', 'Searched', 'search'], LOOK: Verb = ['Looking at', 'Looked at', 'look at'], CHANGE: Verb = ['Changing', 'Changed', 'change'], MOVE: Verb = ['Moving', 'Moved', 'move'], NOTE: Verb = ['Noting', 'Noted', 'note'], GET: Verb = ['Getting', 'Got', 'get'], OPEN: Verb = ['Opening', 'Opened', 'open']
const ABOUT: Record<string, string> = { goal: 'what you work towards', by: 'the date' }

const say = (x: unknown): string => { const t = typeof x === 'string' ? x.replace(/\s+/g, ' ').trim() : ''; return t.length > 80 ? `${t.slice(0, 80).replace(/\s\S*$/, '')}…` : t }
function what(name: string, a: Given, n: Names): [Verb, string] {
  const page = (x: unknown) => (typeof x === 'string' ? say(n.page(x) ?? (/^[a-z]+_\w+$/.test(x) ? '' : x)) : ''), subject = (x: unknown) => (typeof x === 'string' ? say(n.subject(x) ?? (/^[a-z]+_\w+$/.test(x) ? '' : x)) : '')
  const with_ = (before: string, x: string, otherwise = before) => (x ? `${before} ${x}` : otherwise)
  const pages = (x: unknown) => { const all = Array.isArray(x) ? x.map(page) : []; return !all.length || all.some((y) => !y) ? 'pages' : all.length > 3 ? `${all.length} pages` : all.join(', ') }
  // With files about them, both are looked through.
  const places = n.about?.() ? 'your files' : say(n.folder?.()) || 'your folder'
  switch (name) {
    case 'WebSearch': return [SEARCH, with_('the web for', say(a.query), 'the web')]
    case 'search_notebook': return [SEARCH, with_('your notebook for', say(a.query), 'your notebook')]
    case 'list_pages': return [LOOK, 'your list of pages']
    case 'read_page': return [['Reading', 'Read', 'read'], page(a.page) || 'a page']
    case 'search_folder': return [SEARCH, with_(`${places} for`, say(a.query), places)]
    case 'list_folder': return n.about?.() ? [['Looking through', 'Looked through', 'look through'], 'your files'] : [LOOK, `what is in ${places}`]
    case 'read_file': return [['Reading', 'Read', 'read'], typeof a.file === 'string' ? (typeof n.about?.(a.file) === 'string' && (a.file.startsWith('Files about them/') || !n.folder?.()) ? `${a.from ? 'further in ' : ''}${say(n.about(a.file))}` : `${say(bareName(/\.(md|markdown|txt)$/i.test(a.file) ? a.file : a.file.replace(/[|#].*$/, ''))) || 'a file'} in ${say(n.folder?.()) || 'your folder'}`) : 'a file']
    case 'look_in_pdf': return a.from ? [['Reading', 'Read', 'read'], Number(a.to) > Number(a.from) ? `pages ${Number(a.from)} to ${Number(a.to)} of the PDF` : `page ${Number(a.from)} of the PDF`] : [SEARCH, with_('the PDF for', say(a.query), 'the PDF')]
    case 'bring_in': return [['Bringing', 'Brought', 'bring'], `${Array.isArray(a.files) && a.files.length ? (a.files.length > 3 ? `${a.files.length} files` : a.files.map((f) => say(bareName(String(f)))).join(', ')) : 'a file'} into Meno`]
    case 'read_chat': return [LOOK, with_('your chat', typeof a.chat === 'string' ? (n.chat?.(a.chat) ? `“${say(n.chat(a.chat))}”` : '') : '', 'an earlier chat')]
    case 'what_i_know': return [['Using', 'Used', 'use'], with_('your notes on', say(a.topic), 'your notes')]
    case 'recent': return [LOOK, 'what you wrote lately']
    case 'progress': return [LOOK, 'your progress']
    case 'about_them': return [LOOK, 'what you said about yourself and your plan']
    case 'keep_note': return [['Keeping', 'Kept', 'keep'], with_('your note on', page(a.page), 'your note')]
    case 'write_page': return [MAKE, with_('the page', say(a.title), 'a page')]
    case 'save_answer': return [['Saving', 'Saved', 'save'], with_('the answer as', say(a.title), 'the answer')]
    case 'make_subject': return [MAKE, with_('the subject', say(a.name), 'a subject')]
    case 'rename': return [['Renaming', 'Renamed', 'rename'], a.name ? `${page(a.what) || subject(a.what) || 'a page'} to ${say(a.name)}` : 'a page']
    case 'move_pages': return [MOVE, `${pages(a.pages)}${a.subject && subject(a.subject) ? ` to ${subject(a.subject)}` : a.under && page(a.under) ? ` under ${page(a.under)}` : ''}`]
    // These wait for a yes, so nothing has been done yet.
    case 'trash': return [LOOK, Array.isArray(a.pages) && a.pages.length && !(Array.isArray(a.subjects) && a.subjects.length) ? pages(a.pages) : 'what could go in the trash']
    case 'merge_pages': return [LOOK, a.pages ? pages(a.pages) : 'the pages to merge']
    case 'make_outline': return [MAKE, 'the outline']
    case 'change_outline': return [CHANGE, 'the outline']
    case 'read_outline': return [LOOK, 'the outline']
    case 'write_outline': return [['Starting', 'Started', 'start'], 'to write']
    case 'lesson_writing': return a.do === 'go_on' ? [['Going on', 'Went on', 'go on'], Array.isArray(a.pages) && a.pages.length ? `with ${pages(a.pages)}` : 'with your lessons'] : [['Stopping', 'Stopped', 'stop'], Array.isArray(a.pages) && a.pages.length ? pages(a.pages) : 'the lessons that are being written']
    case 'restore': return [['Bringing back', 'Brought back', 'bring back'], say(a.name) || 'a page']
    case 'move_note': return [MOVE, with_('a note to', page(a.to) || subject(a.to), 'a note')]
    case 'set_about': return [NOTE, a.what === 'subject' ? with_('where you stand on', say(a.name), 'where you stand') : ABOUT[String(a.what)] ?? 'something about you']
    case 'remember': return [NOTE, 'something about you']
    case 'forget': return [['Forgetting', 'Forgot', 'forget'], 'something about you']
    case 'make_plan': return [MAKE, 'your study plan']
    case 'detail_plan': return [['Adding', 'Added', 'add'], 'detail to your study plan']
    case 'edit_plan': return [CHANGE, 'your study plan']
    case 'suggest_change': return [['Working out', 'Worked out', 'work out'], 'what that changes in your plan']
    case 'show_plan': return [GET, 'your study plan']
    case 'change_goal': return a.do === 'put_away' ? [['Putting', 'Put', 'put'], `${say(a.goal) || 'your goal'} away`] : a.do === 'bring_back' ? [['Bringing', 'Brought', 'bring'], `${say(a.goal) || 'your goal'} back`] : a.do === 'show' || a.do === 'show_all' ? [LOOK, a.do === 'show_all' ? 'the whole Map' : say(a.goal) || 'your goal'] : a.do === 'delete' ? [['Deleting', 'Deleted', 'delete'], say(a.goal) || 'your goal'] : [CHANGE, 'the name of your goal']
    case 'change_plan': return [CHANGE, 'your Map']
    case 'start_test': return [MAKE, with_('a quiz on', say(a.topic), 'a quiz')]
    case 'lesson_sources': return [LOOK, 'the sources of this lesson']
    case 'extend_lesson': return [['Adding', 'Added', 'add'], with_('to the lesson:', say(a.what), 'to the lesson')]
    case 'read_quiz': return [LOOK, 'the quiz']
    case 'quiz_answer': return [GET, `the answer to question ${Number(a.question) || ''}`.trim()]
    case 'quiz_result': return [CHANGE, 'what counts']
    case 'fix_result': return [CHANGE, 'what counts']
    case 'on_board': return [['Working on', 'Worked on', 'work on'], page(a.board) || 'the whiteboard']
    case 'change_page': return [CHANGE, page(a.page) || 'the page']
    case 'place_page': return [['Finding a place for', 'Found a place for', 'find a place for'], page(a.page) || 'the page']
    case 'draw': return say(a.what) ? [MAKE, 'a drawing'] : [GET, 'a whiteboard']
    case 'open_search': return [OPEN, 'Search']
    case 'ask_them': return [['Working out', 'Worked out', 'work out'], 'what to ask you']
    case 'open_page': return [OPEN, page(a.page) || 'a page']
    case 'teach': return [['Getting ready', 'Got ready', 'get ready'], a.further ? 'to go on' : with_('to teach you', say(a.topic))]
    case 'undo': return [['Taking back', 'Took back', 'take back'], 'the last change']
    default: return [['Doing', 'Did', 'do'], 'one step']
  }
}

const TOLD: ReadonlySet<string> = new Set(['set_about', 'make_plan', 'detail_plan', 'edit_plan', 'change_goal'])

/** The steps of one reply, as they come. */
export class Steps {
  private readonly all: { id: string; name: string; given: Given; what: [Verb, string]; state: Step['state']; at: number; held?: boolean }[] = []
  constructor(private readonly names: Names) {}
  /** `at`: how many paragraphs stand before it. */
  take(d: Did, at: number): void {
    const it = this.all.find((s) => s.id === d.id)
    if (!it) { if (d.name) this.all.push({ id: d.id, name: d.name, given: d.given ?? {}, what: what(d.name, d.given ?? {}, this.names), state: d.state, at }); return }
    // Named once, when it is known what it is about: a page that is renamed is called by its old name before and after.
    if (d.given && it.state === 'on') { it.given = d.given; it.what = what(it.name, d.given, this.names) }
    if (it.state === 'on' && !it.held) it.state = d.state
  }
  /** Said by the tool itself, also when nobody waits for the model any more. */
  ended(name: string, state: 'done' | 'failed'): void { const it = this.all.find((s) => s.name === name && s.state === 'on'); if (it) it.state = state }
  /** What it began goes on after the model is done, such as the first question when they want to be taught. Until that is there, it is not done. */
  hold(name: string): void { const it = this.all.findLast((s) => s.name === name && s.state !== 'failed'); if (it) { it.held = true; it.state = 'on' } }
  /** What still goes on then. It stands where the reply will be. */
  held(): Step[] { return this.all.filter((x) => x.held).map(({ what: [v, of] }) => ({ text: `${v[0]} ${of}`, state: 'on', at: 0 })) }
  /** What was asked for was there already, so nothing was done. */
  had(name: string, what: string): void { const it = this.all.find((s) => s.name === name && s.state === 'on'); if (it) { it.what = [['Finding', 'Found', 'find'], say(what)]; it.state = 'done' } }
  /** What was kept about them comes as a line of its own, once it is. `over`: nothing goes on any more, so this is what became of whatever had not ended. `told`: what was changed about them and their plan stands with the reply already. */
  list(over: 'stopped' | 'failed' | null = null, told = false): Step[] {
    return this.all.filter((x) => !(over === 'failed' && x.held) && !(x.state === 'done' && (x.name === 'remember' || (told && TOLD.has(x.name))))).map(({ what: [v, of], state: s, at }) => { const state = over && s === 'on' ? over : s; return { text: state === 'done' ? `${v[1]} ${of}` : state === 'failed' ? `Could not ${v[2]} ${of}` : `${v[0]} ${of}`, state, at } })
  }
}

/** So many words pass before the first sentence shows, because praise is taken out and is always there at the start. */
const HELD = 5
/** What opens something, how it ends, and how long it is waited for. After that it was only a character. */
const OPENS: { at: RegExp; whole: RegExp; open: RegExp; most: number }[] = [
  { at: /\\\[/y, whole: /\\\[[\s\S]+?\\\]/y, open: /[\s\S]*$/y, most: 1500 },
  { at: /\\\(/y, whole: /\\\([\s\S]+?\\\)/y, open: /[\s\S]*$/y, most: 300 },
  { at: /\$\$/y, whole: /\$\$[\s\S]+?\$\$/y, open: /[\s\S]*$/y, most: 1500 },
  { at: /`/y, whole: /`[^`\n]+`/y, open: /[^\n]*$/y, most: 80 },
  { at: /\*\*(?=\S|$)/y, whole: /\*\*[^*\n]+\*\*/y, open: /[^\n]*$/y, most: 120 },
  { at: /(?<![\w*])\*(?=[^\s*])/y, whole: /\*[^*\n]+\*/y, open: /[^\n]*$/y, most: 60 },
  // An address has no blank in it, so one that is being written is known by that.
  { at: /\[/y, whole: /\[[^\]\n]+\]\([^\s()]*(?:\([^\s()]*\)[^\s()]*)*\)/y, open: /\[(?:[\p{L}"“'`*][^\]\n]*|[^\]\n]+\](?:\([^\s]*)?)?$/uy, most: 400 },
]
const from = (re: RegExp, t: string, at: number): RegExpExecArray | null => { re.lastIndex = at; return re.exec(t) }
/** Where what can be shown ends: before the first thing that has been opened and may still be closed. */
function closed(t: string): { to: number; code: string | null } {
  for (let i = 0; i < t.length;) {
    if (i === 0 || t[i - 1] === '\n') {
      const fence = from(/([ \t]*)```([^\n]*)(\n?)/y, t, i)
      if (fence) {
        const inside = i + fence[0].length, end = from(/^[ \t]*```[ \t]*$/gm, t, inside)
        if (end) { i = end.index + end[0].length; continue }
        // Code is read as it comes. A diagram is drawn once it is whole.
        return fence[3] && fence[2]!.trim() !== 'diagram' && t.slice(inside).trim() ? { to: t.length, code: `${fence[1]}\`\`\`` } : { to: i, code: null }
      }
      // A table comes row by row, and begins with its head and the line under that.
      if (from(/[ \t]*\|/y, t, i)) {
        const rows = from(/(?:[ \t]*\|[^\n]*\n)+/y, t, i)?.[0] ?? '', lines = rows.split('\n').length - 1, after = i + rows.length
        if (after === t.length || from(/[ \t]*\|[^\n]*$/y, t, after)) return { to: lines > 1 ? after : i, code: null }
        i = Math.max(after, i + 1)
        continue
      }
    }
    const o = OPENS.find((x) => from(x.at, t, i))
    if (!o) { i++; continue }
    const all = from(o.whole, t, i)
    if (all) { i += all[0].length; continue }
    if (t.length - i <= o.most && from(o.open, t, i)) return { to: i, code: null }
    i += t[i] === '\\' || t.startsWith('**', i) || t.startsWith('$$', i) ? 2 : 1
  }
  return { to: t.length, code: null }
}
/** As much of a reply as can be shown while it is still being written: whole words, and no mark that has only been opened. `soon`: from the first word on. */
export function readable(all: string, soon = false): string {
  const t = all.slice(0, all.search(/\S*$/)), { to, code } = closed(t)
  if (code) return `${t.trimEnd()}\n${code}`
  // A number or a dash that begins a line, with nothing after it yet.
  const out = t.slice(0, to).replace(/(^|\n)[ \t]*(?:[-*+]|\d+[.)]|#{1,6})[ \t]*$/, '$1')
  return !soon && !/[.!?…:]["”’')\]]*\s|\n/.test(out) && out.trim().split(/\s+/).length < HELD ? '' : out
}
