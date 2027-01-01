/**
 * What becomes of everything that a review found. Each finding has an id, the final version says what it did with each one, and
 * code holds that against what really changed. What is not put right stays on record, and a wrong statement gets its mark.
 * Code can see that a line went or a block changed. Whether the new words are true it cannot see, and nothing here says so.
 */
import { cut, flat, holds, type Issue, type Part } from './chapter.ts'

export type Finding = { id: string; section: number; kind: 'wrong' | 'missing' | 'unclear' | 'outside' | 'repeats' | 'other'; line: string; what: string; /** The page that it goes against, and the words there. */ source: string; quote: string }
type Page = { id: string; title: string; text: string }
/** `at`: the changes that are named for it. */
export type Answer = { did: 'fixed' | 'mistaken' | 'open'; at: string[]; why: string }
/** Where the blocks of the chapter went: the changes that made a difference, what each block became, and where its section stands now. */
export type Went = { changed: ReadonlySet<string>; became: (section: number, block: number) => string[]; now: (section: number) => number }

const NAMED = /(?:(NEW AFTER) (\d+))|(?:(REPLACE|AFTER) (?:BLOCK )?)?(\d+)\.(\d+)(?:\s*[-–]\s*(?:\4\.)?(\d+)(?![\d.]))?/gi
/** The changes that are named in it. `bare`: numbers alone count too, which elsewhere are numbers of the subject. */
const namedIn = (t: string, bare: boolean): string[] => [...t.matchAll(NAMED)].flatMap((m) => {
  if (m[1]) return [`NEW AFTER ${m[2]!}`]
  if (!m[3] && !bare) return []
  const from = Number(m[5]), to = Math.max(from, Math.min(Number(m[6] ?? from), from + 50))
  return Array.from({ length: to - from + 1 }, (_, i) => `${m[3] ? `${m[3].toUpperCase()} ` : ''}${m[4]!}.${from + i}`)
})
/** One to a line: id | what was done | the changes | why. Read however it is set: as a table, as a list, without the lines between, or several ids in one. */
export function answersIn(text: string): Map<string, Answer> {
  return new Map(text.split('\n').flatMap((l): [string, Answer][] => {
    const m = /^[\s|*\-•[(]*(F\d+(?:[\s*,&/+–-]*(?:(?:and|to)\s+)?F?\d+)*)[\])*]*(?=[\s|:.,–—-])([\s\S]*)$/i.exec(l.replace(/\|\s*$/, ''))
    const how = m && /^\W*(?:(?:is|was|left|still|now)\s+)*(?:(not|partly|partially|mostly|half|never)\W+(?:yet\s+)?)?(fixed|mistaken|open)\b/i.exec(m[2]!)
    if (!m || !how) return []
    const ids = [...m[1]!.matchAll(/F?(\d+)(?:\s*(?:-|–|to)\s*F?(\d+))?/gi)].flatMap((x) => { const from = Number(x[1]), to = Math.min(Number(x[2] ?? from), from + 99); return Array.from({ length: Math.max(1, to - from + 1) }, (_, i) => `F${from + i}`) })
    const did = how[1] ? 'open' : how[2]!.toLowerCase() as Answer['did'], [first = '', ...rest] = m[2]!.slice(how[0].length).split('|').map((x) => x.trim())
    // The changes have a place of their own when it is set as it was asked for.
    const [at, why] = rest.length > 1 ? [`${first} ${rest[0]!}`, rest.slice(1).join('|')] : [first, rest.length ? rest[0]! : first.replace(/^\W+/, '')], own = namedIn(at, rest.length > 1)
    return ids.map((id) => [id, { did, at: own.length ? own : namedIn(m[2]!, false), why }])
  }))
}

/** The same words, however they are set. A line that was copied without its stars or its links is still that line. */
const plain = (t: string): string => flat(t.replace(/\[([^\]]*)\]\([^)\s]*\)/g, '$1'))
const says = (t: string, line: string): boolean => holds(t, line) || (LONG(line) && !!plain(line) && holds(plain(t), plain(line)))
/** The block of the draft that a finding is about, from 0. In its own section before all others. */
export function homeOf(f: Finding, was: Part[]): { section: number; block: number } | null {
  if (!f.line.trim()) return null
  const order = [f.section - 1, ...was.keys()].filter((i, n, all) => was[i] && all.indexOf(i) === n)
  for (const section of order) { const block = cut(was[section]!).findIndex((t) => says(t, f.line)); if (block >= 0) return { section, block } }
  return null
}

const LONG = (t: string): boolean => t.trim().split(/\s+/).length > 2
/** What is not put right, by the place of its section in the lesson as it is now. `said` is null for one that was made before anything had to be said of it. */
export function unresolved(found: Finding[], said: string | null, was: Part[], now: Part[], went: Went): Map<number, Issue[]> {
  const answers = answersIn(said ?? ''), out = new Map<number, Issue[]>()
  for (const f of found) {
    const a = answers.get(f.id), home = homeOf(f, was), became = home && went.became(home.section, home.block), named = (a?.at ?? []).flatMap((x) => [x, `REPLACE ${x}`, `AFTER ${x}`].filter((n) => went.changed.has(n)))
    // Whatever is said of it, a block that went out says nothing wrong any more, unless its words stand somewhere else.
    const near = home ? went.now(home.section) : went.now(Math.min(Math.max(f.section, 1), was.length) - 1)
    const spot = (ok: (t: string, part: number) => boolean) => { for (const i of [near, ...now.keys()]) { const block = now[i] ? cut(now[i]).findIndex((t) => ok(t, i)) : -1; if (block >= 0) return { part: i, block } } return null }
    const stands = f.line.trim() ? spot((t, i) => says(t, f.line) && (LONG(f.line) || !home || (i === near && became!.includes(t)))) : null
    if (said === null && !(f.kind === 'wrong' && stands)) continue
    // It is about a line that is nowhere, so nothing shows whether that was put right.
    const lost = f.kind === 'wrong' && !!f.line.trim() && !home && !stands
    const out_ = !!became && !became.length && !stands
    if (out_ && ['wrong', 'outside', 'repeats'].includes(f.kind)) continue
    if (a?.did === 'fixed' && named.length && !lost && !(f.kind === 'wrong' && stands) && (!['outside', 'repeats'].includes(f.kind) || named.some((n) => n.startsWith('REPLACE')))) continue
    const end = a?.why ? ` ${a.why}` : ''
    const why = said === null ? '' : !a ? 'Nothing was said of whether this was put right.' : a.did === 'mistaken' ? `The writer did not agree:${end || ' no reason was given.'}` : a.did === 'open' ? `This was left open.${end}` : !named.length ? 'It was called put right, but nothing was changed for it.' : lost ? `The line it names is not in the lesson word for word, so look at it yourself.${end}` : f.kind === 'wrong' ? `The line still stands as it was.${end}` : 'It was called put right, but nothing was taken out.'
    // Its mark stands at the line, or under what its block became.
    // A writer who had the finding before them and gives a reason why it is mistaken is listed with that, and no mark is put on the line, unless a page speaks against it.
    const denied = a?.did === 'mistaken' && !!a.why && !f.quote.trim()
    const at = f.kind !== 'wrong' || denied || lost ? null : stands ?? (became?.length ? spot((t, i) => i === near && became.includes(t)) : null)
    const part = at?.part ?? near
    out.set(part, [...(out.get(part) ?? []), { block: at?.block ?? -1, line: f.line, kind: at ? 'wrong' : 'open', why: `${f.what} ${why}`.trim() }])
  }
  return out
}

const AROUND = 1500
const COMMON = new Set('about above after again against along among because been before being below between both could does doing down during each every from further have having here into itself more most only other over same should some such than that their them then there these they this those through under until very what when where which while whose will with would your often also must many much never always'.split(' '))
const wordsOf = (t: string): Set<string> => new Set((flat(t).match(/[\p{L}\p{N}][\p{L}\p{N}.,%-]*/gu) ?? []).map((w) => w.replace(/[.,-]+$/, '')).filter((w) => (w.length > 3 || /\d/.test(w)) && !COMMON.has(w)))
/** What the pages say on a finding: around the words that the review quotes, or else where most of its own words stand. */
export function passages(f: Finding, sources: Page[]): { page: string; text: string; named: boolean }[] {
  const around = (lines: string[], at: number) => { let a = at, b = at, n = lines[at]!.length; while (n < AROUND && (a > 0 || b < lines.length - 1)) { if (a > 0) n += lines[--a]!.length; if (b < lines.length - 1) n += lines[++b]!.length } return lines.slice(a, b + 1).join('\n').slice(0, 2 * AROUND) }
  const id = /s\d+/i.exec(f.source)?.[0].toLowerCase(), on = sources.find((s) => s.id === id), whole = flat(f.quote).replace(/^["'.…\s]+|["'.…\s]+$/g, '')
  // One that was shortened or changed at its end is known by how it begins.
  const begins = whole.split(/\s*(?:…|\.\.\.)\s*/)[0]!.split(' ').slice(0, 8).join(' '), quote = on && holds(flat(on.text), whole) ? whole : begins
  if (on && quote.split(' ').length > 3) {
    const lines = on.text.split('\n'), at = lines.findIndex((l, i) => holds(flat(lines.slice(i, i + 3).join(' ')), quote) && !holds(flat(lines.slice(i + 1, i + 3).join(' ')), quote))
    if (at >= 0) {
      // A page can be one long line.
      const l = lines[at]!, k = l.length > 2 * AROUND ? Math.max(0, l.toLowerCase().indexOf(quote.slice(0, 30)) - AROUND / 2) : -1
      return [{ page: on.id, text: k >= 0 ? l.slice(k, k + 2 * AROUND) : around(lines, at), named: true }]
    }
  }
  if (f.kind !== 'wrong') return []
  const asked = wordsOf(`${f.line} ${f.what}`), weight = (w: string) => (/\d/.test(w) ? 2 : 1)
  const lines = sources.flatMap((s) => s.text.split('\n').flatMap((l) => {
    if (l.length < 40) return []
    const has = wordsOf(l.slice(0, 4 * AROUND)), n = [...asked].reduce((k, w) => k + (has.has(w) ? weight(w) : 0), 0)
    // A long paragraph has many words, so it has to have more of these.
    return n >= 4 ? [{ n: n / Math.log2(8 + has.size), page: s.id, text: l.slice(0, AROUND), named: false }] : []
  }))
  return lines.filter((x, i) => lines.findIndex((y) => y.text === x.text) === i).sort((a, b) => b.n - a.n).slice(0, 2).map(({ page, text, named }) => ({ page, text, named }))
}
