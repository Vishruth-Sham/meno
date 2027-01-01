/** Stands in for the model that sorts what is said at a board, in the tests alone. */
import type { BoardAct, Profile } from '../shared/board/ask.ts'
import { plain } from './pretendReader.ts'

export type Asked = { act: BoardAct } | { profile: Profile } | { notes: true }
const POLITE = /^((ok(ay)?|so|now|hey|and)[,.!]? )*((can|could|would|will) (you|u) )?(please )?(just )?/
const THIS = '(this|that|it|these|the board|the drawing|the diagram|my (drawing|diagram|board)|everything|here)'
const RULES: [RegExp, Asked][] = [
  [/^(erase|remove|delete|clear|wipe|rub out)( all)?( of)? (your|meno'?s) (marks?|drawings?|stuff|notes|scribbles)( please)?$/, { act: 'erase' }],
  [new RegExp(`^(clean|tidy|straighten|neaten)( up)?( ${THIS})?( up| out)?( please)?$`), { act: 'clean' }],
  [/^undo( that)?$/, { act: 'undo' }], [/^redo( that)?$/, { act: 'redo' }],
  [/^(keep (that|this|it|those|these|them|(the|your|that|this|those|these) (marks?|circles?|numbers?))( (there|here|on (the|this|my) (board|whiteboard)))?|leave (that|it|those|them|the (marks?|circles?|numbers?)) (there|on (the|this|my) (board|whiteboard)))( please)?$/, { act: 'keep' }],
  [/^(put|write|add|stick|pin) (that|this|it|your (answer|reply|words))( down| up)? (on|onto|to) (the|this|my) (board|whiteboard)( please)?$/, { act: 'note' }],
  [new RegExp(`^(poke|find|pick) (some |any |the )?holes in ${THIS}( please)?$`), { profile: 'holes' }],
  [new RegExp(`^(walk|run|trace|take|follow) (a|an|one|the|this|my|some) .{1,60} through( ${THIS})?( please)?$`), { profile: 'trace' }],
  [new RegExp(`^(walk me|go) through ${THIS}( please)?$`), { profile: 'trace' }],
  [new RegExp(`^(turn|make) ${THIS} into (a )?(notes?|page)( please)?$`), { notes: true }],
  [/^(draw|sketch|plot|diagram|add|continue|extend|finish)\b/, { profile: 'draw' }],
  [/^show (me )?(a|the|another) (picture|diagram|sketch|graph|plot|drawing|table)\b/, { profile: 'draw' }],
  [/^(what if|what happens if|then what|and then|what (comes|happens) next)\b/, { profile: 'draw' }],
  [/^(fix|correct|rename|relabel|change|move|swap|delete|remove|replace|reword|resize)\b/, { profile: 'edit' }],
  [/^what('?s| is| goes| should go| belongs| would go)?( missing)?( in)? (here|there|this|that|in (here|there|this (box|one|gap|spot)))$/, { profile: 'answer' }],
  [/^(is|does|are) (this|that|it|these)\b.{0,60}$/, { profile: 'answer' }],
]
export function askedOnBoard(text: string): Asked | null {
  const said = plain(text).replace(POLITE, '')
  // "Move Scaling under Features" is about pages.
  if (/^(move|merge|put) .+ (under|into|inside) /.test(said)) return null
  return RULES.find(([re]) => re.test(said))?.[1] ?? null
}
/** Ends the holes, whichever one is open. */
export const ENOUGH = /^((ok(ay)?|that'?s|thanks?|no)[,.!]? )*(stop|enough|that'?s enough|no more|done|i'?m done|leave it|thanks?( you)?)( now| please)?$/
export const NEXT = /^((ok(ay)?|so|and)[,.!]? )*(next( one)?|another( one)?|what else|anything else|more|go on|continue|skip( it| this)?|pass)( please)?$/
const ORDER = /^((ok(ay)?|so|now)[,.!]? )*((can|could|would|will) you )?(please )?(draw|sketch|plot|diagram|show me|erase|clean|tidy|straighten|undo|redo|poke|turn this|make this|walk|trace|run)\b/
const WONDERS = /^((ok(ay)?|so|and|but)[,.!]? )*(what|why|how|when|where|which|who|then|does|do|is|are|would|will)\b/
const DRAWS = /\b(draw|sketch|plot|diagram|picture|graph)\b/
const NAMES: Record<string, string> = { note: 'pin' }
export const wonders = (text: string): boolean => { const said = plain(text); return !ORDER.test(said) && !DRAWS.test(said) && WONDERS.test(said) }
export function sortLine(text: string): string | null {
  const a = askedOnBoard(text)
  if (!a) return null
  const as = 'act' in a ? a.act : 'notes' in a ? 'notes' : a.profile
  return NAMES[as] ?? as
}
/** What they want with an open hole. */
export const withHole = (text: string): string => { const said = plain(text), as = sortLine(text); return NEXT.test(said) ? 'next' : ENOUGH.test(said) ? 'stop' : ORDER.test(said) || as === 'keep' || as === 'pin' ? 'else' : 'reply' }
