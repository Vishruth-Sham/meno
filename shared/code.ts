import type { Block } from './plot.ts'

/** The parts of a block of code that are shown in another colour: what is said about it, what is quoted, and the words of the language. */
export type Ink = { from: number; to: number; as: 'note' | 'text' | 'word' }
const split = (s: string) => new Set(s.split(' '))
const C = 'break case catch class const continue default do else enum extends final finally for if implements import in instanceof interface let new null of package private protected public return static struct super switch this throw throws true false try type typeof var void while yield async await function export from as'
const KINDS: { names: Set<string>; note: string; quote: string; words: Set<string>; anyCase?: true }[] = [
  { names: split('python py python3'), note: '#[^\\n]*', quote: '"""[\\s\\S]*?(?:"""|$)|\'\'\'[\\s\\S]*?(?:\'\'\'|$)|"(?:\\\\.|[^"\\\\\\n])*"?|\'(?:\\\\.|[^\'\\\\\\n])*\'?', words: split('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield') },
  { names: split('js javascript ts typescript jsx tsx java c cpp c++ cs go rust rs kotlin swift'), note: '//[^\\n]*|/\\*[\\s\\S]*?(?:\\*/|$)', quote: '"(?:\\\\.|[^"\\\\\\n])*"?|`(?:\\\\.|[^`\\\\])*`?|(?<!\\w)\'(?:\\\\.|[^\'\\\\\\n])*\'', words: split(`${C} func defer range map chan go select fn mut impl pub use mod match loop where trait int long float double char bool boolean string unsigned`) },
  { names: split('sql postgresql mysql sqlite'), note: '--[^\\n]*|/\\*[\\s\\S]*?(?:\\*/|$)', quote: "'(?:''|[^'])*'?|\"[^\"\\n]*\"?", anyCase: true, words: split('add all alter and any as asc begin between by cascade case check commit conflict constraint create default delete desc distinct do drop else end exists explain foreign from full group having if in index inner insert into is join key left like limit not nothing null offset on or order outer primary references returning right rollback select set table then transaction union unique update using values view when where with') },
  { names: split('sh bash zsh shell'), note: '(?<![^\\s;])#[^\\n]*', quote: '"(?:\\\\.|[^"\\\\])*"?|\'[^\']*\'?', words: split('case do done elif else esac export fi for function if in local return then until while') },
  { names: split('json'), note: '(?!)', quote: '"(?:\\\\.|[^"\\\\\\n])*"?', words: split('true false null') },
  { names: split('yaml yml toml'), note: '(?<!\\S)#[^\\n]*', quote: '"(?:\\\\.|[^"\\\\\\n])*"|(?<!\\w)\'[^\'\\n]*\'', words: split('true false null') },
]
/** Nothing is coloured in a language that is not known here. */
export function inksOf(text: string, kind: string): Ink[] {
  const name = kind.toLowerCase().split(/[\s{,]/)[0]!, k = KINDS.find((x) => x.names.has(name))
  if (!k) return []
  const out: Ink[] = []
  for (const m of text.matchAll(new RegExp(`(${k.note})|(${k.quote})|(?<![\\w.$])[A-Za-z_]\\w*`, 'g'))) {
    const as = m[1] ? 'note' : m[2] ? 'text' : k.words.has(k.anyCase ? m[0].toLowerCase() : m[0]) ? 'word' : null
    if (as) out.push({ from: m.index, to: m.index + m[0].length, as })
  }
  return out
}
const NAMES: Record<string, string> = { py: 'Python', python3: 'Python', js: 'JavaScript', javascript: 'JavaScript', ts: 'TypeScript', typescript: 'TypeScript', cpp: 'C++', cs: 'C#', rs: 'Rust', sh: 'Shell', bash: 'Shell', zsh: 'Shell', shell: 'Shell', yml: 'YAML', postgresql: 'PostgreSQL', mysql: 'MySQL', sqlite: 'SQLite', text: '', txt: '', plain: '', plaintext: '' }
/** What a block of code is called above it. */
export const nameOf = (kind: string): string => { const k = kind.toLowerCase().split(/[\s{,]/)[0]!; return NAMES[k] ?? (/^(json|sql|yaml|toml|html|css|xml|http|csv|php|jsx|tsx)$/.test(k) ? k.toUpperCase() : k.charAt(0).toUpperCase() + k.slice(1)) }

/** How far in a line begins. A tab goes on to the next fourth place. */
export const blanks = (t: string): number => { let n = 0; for (const c of t) { if (c === '\t') n += 4 - (n % 4); else if (c === ' ') n++; else break } return n }
/** How many characters at the beginning of a line make up so many blanks, or fewer where there are fewer. */
const taken = (t: string, n: number): number => { let i = 0; while (i < t.length && /[ \t]/.test(t[i]!) && blanks(t.slice(0, i + 1)) <= n) i++; return i }
/**
 * A block of code that stands in a list or a quote. `leads` is how much of each of its lines, the marks included, is the place it
 * stands in and not the code. `cut` is where its own marks begin on the first line, and `marked` says that a mark of a list is before them.
 */
export type SetIn = Block & { deep: number; quote: boolean; leads: number[]; cut: number; marked: boolean }
/** The blocks of code that do not begin at the edge of the page. `whole` are the ones that do, in order. */
export function setIn(text: string, whole: readonly Block[]): SetIn[] {
  const out: SetIn[] = [], items: number[] = []
  let at = 0, quotes = 0, w = 0, open: (SetIn & { mark: string; base: number; col: number; quotes: number; lines: string[] }) | null = null
  for (const l of text.split('\n')) {
    const from = at, to = at + l.length
    at = to + 1
    while (w < whole.length && whole[w]!.to < from) w++
    if (whole[w] && whole[w]!.from <= from) { open = null; items.length = 0; continue }
    const q = /^(?: {0,3}> ?)*/.exec(l)![0], rest = l.slice(q.length), deep = q.split('>').length - 1, own = blanks(rest)
    if (open) {
      // Words that stand further out end the list or the quote, and the code was never closed.
      if (deep < open.quotes || (rest.trim() && own < open.base)) open = null
      else {
        const lead = q.length + taken(rest, open.col), end = /^\s*(`{3,}|~{3,})\s*$/.exec(rest)
        open.leads.push(lead)
        if (end?.[1]!.startsWith(open.mark) && own - open.base <= 3) {
          const { mark: _m, base: _b, col: _c, quotes: _q, lines, ...block } = open
          out.push({ ...block, to, text: lines.join('\n') })
          open = null
        } else open.lines.push(l.slice(lead))
        continue
      }
    }
    if (deep !== quotes) { items.length = 0; quotes = deep }
    if (!rest.trim()) continue
    while (items.length && own < items.at(-1)!) items.pop()
    let i = taken(rest, own), col = own, cut = q.length, marked = false
    for (let m; col - (items.at(-1) ?? 0) <= 3 && (m = /^([-*+]|\d{1,9}[.)])([ \t]+)(?=\S)/.exec(rest.slice(i)));) {
      cut = q.length + i + m[1]!.length
      col += m[1]!.length + (m[2]!.length > 4 ? 1 : m[2]!.length)
      items.push(col)
      i += m[0].length
      marked = true
    }
    const base = items.at(-1) ?? 0, m = /^(`{3,}|~{3,})([^`]*)$/.exec(rest.slice(i))
    if (!m || col - base > 3) continue
    // One at the edge that is not among the whole ones was never closed, and all after it is in it.
    if (!deep && !marked && !col) break
    open = { from, to, kind: m[2]!.trim(), text: '', deep: items.length, quote: deep > 0, leads: [q.length + i], cut, marked, mark: m[1]!, base, col, quotes: deep, lines: [] }
  }
  return out
}
