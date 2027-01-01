/**
 * The page about the learner. The page is the only copy: every line on it is read from its text, and
 * what Meno made of a line stands in a mark behind it that the page does not show. A line whose words have been changed no
 * longer fits its mark, so it is read again.
 */
import { LEVELS, type Level } from '../../shared/api.ts'
import { blocks, lessonRegion, type PageOp } from '../../shared/pageOps.ts'
import { hashOf } from '../ids.ts'
import { ABOUT_THEM } from '../settings.ts'

/** `subject`: something they learn, with where they say they stand on it. */
export type Kind = 'teach' | 'background' | 'claim' | 'subject' | 'other'
export type Line = { line: string; words: string; read: null | { on: string; kind: Kind; level: Level | null; own: string | null; pictures: 'off' | 'on' | null; subject: string | null; knows: boolean; from: string | null } }

const MARK = /\s*<!-- meno:said (\d{4}-\d\d-\d\d) (teach|background|claim|subject|other)((?: \w+=[^\s>]*)*) #(\w+) -->/
const seal = (words: string) => hashOf(words).slice(0, 8)
export const START = '## You said'
/** One line, and nothing in it that Meno would take for a mark. */
export const oneLine = (t: string): string => t.replace(/<!--|-->/g, ' ').replace(/\s+/g, ' ').trim()

export function marked(words: string, on: string, read: { kind: Kind; pictures?: 'off' | 'on' | null; subject?: string | null; knows?: boolean; from?: string | null; level?: Level | null; own?: string | null }): string {
  const more = [read.pictures && `pictures=${read.pictures}`, read.subject && `subject=${encodeURIComponent(read.subject)}`, read.kind === 'claim' && read.knows === false && 'knows=no', read.level && `level=${read.level}`, read.own && `own=${encodeURIComponent(read.own)}`, read.from && `from=${encodeURIComponent(read.from)}`].filter(Boolean)
  return `${words} <!-- meno:said ${on} ${[read.kind, ...more].join(' ')} #${seal(plainWords(words))} -->`
}
const plainWords = (l: string): string => l.replace(MARK, '').replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '').trim()
export function linesOf(text: string): Line[] {
  const region = lessonRegion(text)
  const own = region ? text.slice(0, region.from) + text.slice(region.to) : text
  return own.split('\n').flatMap((line): Line[] => {
    const words = plainWords(line)
    if (!/[\p{L}\p{N}]/u.test(words) || /^\s*#{1,6}\s/.test(line)) return []
    const m = MARK.exec(line)
    if (!m || m[4] !== seal(words)) return [{ line, words, read: null }]
    const more = new Map([...m[3]!.matchAll(/(\w+)=(\S*)/g)].map((x) => { try { return [x[1]!, decodeURIComponent(x[2]!)] as const } catch { return [x[1]!, ''] as const } }))
    const pictures = more.get('pictures')
    return [{ line, words, read: { on: m[1]!, kind: m[2] as Kind, level: LEVELS.find((x) => x === more.get('level')) ?? null, own: more.get('own') ?? null, pictures: pictures === 'off' || pictures === 'on' ? pictures : null, subject: more.get('subject') ?? null, knows: more.get('knows') !== 'no', from: more.get('from') ?? null } }]
  })
}
/** What a subject and where they stand on it look like as a line of text. */
export const subjectLine = (name: string, level: Level | null, own: string | null, on: string, from: string | null): string =>
  marked(`${name}${level ? `, ${level}` : ''}${own ? `: “${own}”` : ''}`, on, { kind: 'subject', subject: name, level, own, from })
/** A new line stands with the others Meno keeps, and not under a heading of their own further down. */
export function adding(page: string, line: string): PageOp {
  const all = blocks(page), top = all.findIndex((b) => b.text.split('\n')[0]!.trim() === START), next = top < 0 ? -1 : all.findIndex((b, i) => i > top && /^#{1,6}\s/.test(b.text))
  return next < 0 ? { kind: 'append_note', text: line } : { kind: 'insert_block', block: line, after: all[next - 1]!.text }
}
/** The line as it stands, with a new mark in place of the old one. */
export const remarked = (line: string, on: string, read: Parameters<typeof marked>[2]): string => {
  const bare = line.replace(MARK, '').trimEnd()
  return marked(bare, on, read)
}

// ---------------------------------------------------------------- a profile from another AI

/** Three lines that say SAID or GUESS: nothing else anybody types looks like that. */
export const looksLikeProfile = (text: string): boolean => (text.match(/^[\s>*\-+•\d.)]*(SAID|GUESS)\b/gm) ?? []).length >= 3

export type Item = { text: string; kind: 'teach' | 'background' | 'claim'; basis: 'said' | 'guess' | 'unmarked'; subject: string | null; knows: boolean; pictures: 'off' | 'on' | null
  /** The line from an earlier import that it cannot be true together with. */
  against: { words: string } | null }
const MOST = ABOUT_THEM.import
export const flat = (t: string) => t.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim()
const SMALL = /^(the|and|for|with|that|this|are|was|were|has|have|had|its|also|very|really|just)$/
const stem = (w: string): string => (w.length > 4 ? w.replace(/(ies|s|ing|ed|e)$/, '') : w)
/** The words of a line that carry it, without their endings. */
export const stems = (t: string): string[] => [...new Set((flat(t).match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => (w.length > 2 || /\d/.test(w)) && !SMALL.test(w)).map(stem))]
const NOT = /\b(no|not|never|without|stop|cannot|\w+n't|dont|doesnt)\b/
/** Whether two lines say the same in nearly the same words. `within`: the first is said somewhere in the second. */
export function alike(a: string, b: string, within = false): boolean {
  const x = stems(a), y = stems(b), both = x.filter((w) => y.some((z) => z === w || (Math.min(z.length, w.length) > 3 && (z.startsWith(w) || w.startsWith(z))))).length
  return both > 0 && both >= 0.8 * (within ? x.length : Math.max(x.length, y.length)) && (within || NOT.test(flat(a)) === NOT.test(flat(b)))
}
/** Words that have no business in a teacher's list, whatever the reader made of them. */
export const PRIVATE = /\b(wife|husband|girlfriend|boyfriend|partner|married|divorced|son|daughter|kids?|children|mother|father|mom|mum|dad|brother|sister|parents?|adhd|autis\w+|dyslexi\w+|depress\w+|anxiety|diagnos\w+|illness|disease|medication|therap(?:y|ist)|disabilit\w+|salary|income|debts?|savings|religio\w+|church|politic\w+)\b/i
/** What somebody else concluded about how clever or how lively they are. */
export const JUDGES = /\b(curious|intelligent|smart|clever|bright|talented|gifted|lazy|impatient|perfectionist|insecure|confident|overconfident|ambitious|motivated|disciplined|analytical|uneven|quick learner|slow learner|learns? (?:fast|quickly|slowly)|strong grasp|struggles?)\b/i
export type Raw = { text: string; kind: string; basis: string; quote: string | null; subject: string | null; knows: boolean | null; pictures: 'off' | 'on' | null; against: number | null; /** It says what they had Meno forget. */ forgot?: boolean }
/** What of the reader's list may be put to the learner. */
export function sorted(raw: Raw[], paste: string, lines: Line[], forgotten: (text: string, subject: string | null, knows: boolean | null) => boolean = () => false): { items: Item[]; goal: boolean; more: number; /** Left out, because they had it forgotten. */ forgot: string[]; /** Left out, because they told Meno otherwise themselves. */ own: string[] } {
  let more = 0
  const forgot: string[] = []
  const own: string[] = []
  const all = flat(paste), kept: Item[] = [], count = { teach: 0, background: 0, claim: 0 }
  const had = new Set(lines.map((l) => flat(l.words)))
  for (const r of raw) {
    const text = oneLine(r.text)
    if (!text || (r.kind !== 'teach' && r.kind !== 'background' && r.kind !== 'claim') || PRIVATE.test(text) || had.has(flat(text))) continue
    const quote = flat(r.quote ?? '').replace(/^["']|["']$/g, '')
    const basis = r.basis === 'said' && quote.length > 3 && all.includes(quote) ? 'said' : r.basis === 'guess' ? 'guess' : 'unmarked'
    if (basis !== 'said' && JUDGES.test(text)) continue
    if (r.forgot || forgotten(text, r.kind === 'claim' ? r.subject : null, r.kind === 'claim' ? r.knows !== false : null)) { if (!forgot.includes(text)) forgot.push(text); continue }
    const old = r.against ? lines[r.against - 1] : undefined
    // What they told Meno themselves holds against what another AI says.
    if (old && !old.read?.from) { own.push(old.words); continue }
    if (count[r.kind] >= MOST[r.kind]) { more++; continue }
    count[r.kind]++
    had.add(flat(text))
    kept.push({ text, kind: r.kind, basis, subject: r.kind === 'claim' ? oneLine(r.subject ?? '') || text : null, knows: r.knows !== false, pictures: r.pictures, against: old ? { words: old.words } : null })
  }
  return { items: kept, goal: raw.some((r) => r.kind === 'goal'), more, forgot, own: [...new Set(own)] }
}
const TAGS = { said: '', guess: ' (a guess)', unmarked: ' (not clear if you said this)' }
export const listed = (items: Item[]): string => items.map((x, i) => `${i + 1}. ${x.text}${TAGS[x.basis]}${x.against ? ` This takes the place of: “${x.against.words}”.` : ''}`).join('\n')

const YES = /^((yes|yep|yeah|yup|ok(ay)?|sure|fine|please|save|keep|add|do|go ahead|it|that|them|all|everything|of|those|looks good|good|correct|right)[,.! ]*)+$/
const NO = /^(no|nope|nah|none|cancel|stop|never ?mind|forget it|don'?t|do not|leave it|leave them)\b[,. ]*(thanks|thank you|of (them|those)|save (it|them|any( of (it|them))?)|do (it|that)|it|that|them|please)?$/
const NUMBERS = String.raw`(?:(?:numbers?|lines?|no\.?) )?\d+(?:(?:\s*,\s*(?:and )?|\s+and\s+|\s*&\s*|\s+)\d+)*`
export type Answer = { do: 'yes' } | { do: 'no' } | { do: 'some'; keep: number[] } | { do: 'say'; n: number; text: string } | null
/** A yes to something being done, and nothing else: "keep it" is a yes to saving a list, and a no to the trash. */
export const sure = (text: string): boolean => /^((yes|yep|yeah|yup|ok(ay)?|sure|fine|please|go ahead|do (it|that|them|all of (it|that|them)))[,.! ]*)+$/.test(text.trim().toLowerCase())
/** What a reply to the list, or to "shall I?", means. Null: it is about something else. */
export function answerTo(text: string, count: number): Answer {
  const said = text.trim().toLowerCase().replace(/[’‘]/g, "'").replace(/[.!]+$/, '')
    .replace(/\bthe last two( ones)?$/, `${count - 1} and ${count}`).replace(/\bthe last( one)?$/, String(count)).replace(/\bthe first two( ones)?$/, '1 and 2').replace(/\bthe first( one)?$/, '1')
  const nums = (t: string) => [...new Set([...t.matchAll(/\d+/g)].map((m) => Number(m[0])))]
  const fit = (n: number[]) => n.length > 0 && n.every((x) => x >= 1 && x <= count)
  if (NO.test(said)) return { do: 'no' }
  if (YES.test(said)) return { do: 'yes' }
  if (!count) return null
  const but = new RegExp(`^(?:yes,? )?(?:(?:save|keep|add) )?(?:all|everything|all of them|them all)?,? ?(?:but|except|without|not)(?: for)? (${NUMBERS})$`).exec(said)
  if (but && fit(nums(but[1]!))) { const out = nums(but[1]!); return { do: 'some', keep: Array.from({ length: count }, (_, i) => i + 1).filter((n) => !out.includes(n)) } }
  const only = new RegExp(`^(?:yes,? )?(?:(?:save|keep|add) )?(?:only |just )?(${NUMBERS})(?: only)?$`).exec(said)
  if (only && fit(nums(only[1]!))) return { do: 'some', keep: nums(only[1]!) }
  const say = /^(?:number |line )?(\d+) (?:should (?:say|be|read)|is)[:,]? (.+)$/is.exec(text.trim().replace(/[.!]+$/, ''))
  if (say && fit([Number(say[1])])) return { do: 'say', n: Number(say[1]), text: say[2]!.trim().replace(/^["“'](.*)["”']$/s, '$1') }
  return null
}
