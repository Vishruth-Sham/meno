/** What the log says about each idea. Pure: the same lines always give the same answer. */
import type { Event, IdeaEvent, State, StepEvent } from './types.ts'
import { TEACHER } from '../settings.ts'

const HANDED_MS = 12 * 3600_000
/**
 * Lines that still stand, one per entry, exercise and idea. "That was a note" takes back how a reply was graded. It does not
 * take back what was read: an answer that was handed over, a hint, or the question that is on the screen now.
 */
export function standing(events: Event[]): Event[] {
  const gone = new Set(events.flatMap((e) => (e.type === 'void' ? [e.entry] : [])))
  const off = new Set(events.flatMap((e) => (e.type === 'result_void' ? [e.result] : [])))
  const seen = new Set<string>()
  return events.filter((e) => {
    if (e.type !== undefined) return true
    if (off.has(e.id)) return false
    if (e.label !== 'told' && gone.has(e.entry)) return false
    const key = `${e.entry} ${e.exercise} ${e.idea}`
    return !seen.has(key) && !!seen.add(key)
  })
}
export const ideaLines = (events: Event[]): IdeaEvent[] => standing(events).filter((e): e is IdeaEvent => e.type === undefined)
/** Whether an idea's answer was handed over in the last 12 hours, which keeps a right answer from counting as known. */
export const handedLately = (events: Event[], idea: string, now: number): boolean => ideaLines(events).some((e) => e.idea === idea && e.label === 'told' && now - Date.parse(e.at) < HANDED_MS)

export type Status = 'shown' | 'slipped' | 'told' | 'tried' | 'led' | 'none'
export type Known = { status: Status; slips: { text: string; at: string }[]; newest: IdeaEvent | null; lastPass: IdeaEvent | null
  /** How many days it holds after its last pass, and how many different tests were passed. */
  step: number; coldRights: number
  /** Asked for again since it was last tested. */
  recheck: boolean }

export function deriveRecord(events: Event[]): Map<string, Known> {
  const by = new Map<string, IdeaEvent[]>()
  for (const e of ideaLines(events)) by.set(e.idea, [...(by.get(e.idea) ?? []), e])
  const again = new Map(events.flatMap((e) => (e.type === 'recheck' ? [[e.idea, e.at] as const] : [])))
  for (const i of again.keys()) if (!by.has(i)) by.set(i, [])
  return new Map([...by].map(([idea, lines]) => [idea, known(lines, again.get(idea) ?? null)]))
}
function known(lines: IdeaEvent[], again: string | null): Known {
  const last = (is: (e: IdeaEvent) => boolean) => lines.findLastIndex(is)
  const tested = (e: IdeaEvent) => e.checked && e.test
  const pass = last((e) => tested(e) && e.label === 'right' && e.cold)
  // Right, but after the answer was handed over: it settles nothing either way.
  const miss = last((e) => tested(e) && e.label !== 'right')
  const right = last((e) => e.label === 'right')
  const told = last((e) => e.label === 'told')
  const tried = lines.some((e) => e.label === 'wrong' || e.label === 'partial')
  const status: Status = pass > miss ? 'shown' : miss > pass && pass >= 0 ? 'slipped' : told > right ? 'told' : miss >= 0 && miss > right ? 'tried' : right >= 0 ? 'led' : tried || miss >= 0 ? 'tried' : 'none'
  return { status, slips: lines.flatMap((e) => (e.slip ? [{ text: e.slip, at: e.at }] : [])).reverse(), newest: lines.at(-1) ?? null, lastPass: lines[pass] ?? null, step: ladder(lines.filter(tested)), coldRights: new Set(lines.filter((e) => tested(e) && e.label === 'right' && e.cold).map((e) => e.exercise?.split('/').at(-1))).size, recheck: !!again && !lines.some((e) => tested(e) && e.at > again) }
}

const DAY = 86_400_000
/** Days between two moments by the calendar on this Mac: 9 pm to 8 am the next morning is one day. */
export const daysBetween = (from: number, to: number): number => {
  const day = (t: number) => { const d = new Date(t); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY }
  return day(to) - day(from)
}
/** How long a shown idea holds, in days. A pass that comes on time moves it one up. */
export const LADDER: readonly number[] = TEACHER.again
/** The step after these tests. Only the first test of an idea in a session moves it. A miss starts it over. */
function ladder(tests: IdeaEvent[]): number {
  let step = 0, last = 0
  const seen = new Set<string>()
  for (const e of tests) {
    // Right, but after the answer was handed over, settles nothing.
    if (e.label === 'right' && !e.cold) continue
    const again = !!e.session && seen.has(`${e.session}`)
    if (e.session) seen.add(e.session)
    if (e.label !== 'right') { step = 0; continue }
    const at = Date.parse(e.at), gap = daysBetween(last, at)
    if (!step) step = 1
    else if (!again && gap >= step / 2) step = LADDER.find((x) => x > step && x > gap) ?? LADDER.at(-1)!
    last = at
  }
  return step
}
export type Hold = 'fresh' | 'fading' | 'faded'
/** How well a shown idea still holds on a day. Null for one that is not shown. Nothing is written when it fades. */
export function holdOf(k: Known | undefined, on: number): Hold | null {
  if (k?.status !== 'shown') return null
  const gone = daysBetween(Date.parse(k.lastPass!.at), on)
  return gone > 3 * k.step ? 'faded' : gone > k.step || k.recheck ? 'fading' : 'fresh'
}

const WEEK = 7 * 86_400_000
/** The session open on a page, rebuilt from the log. Null when the last one ended, was closed, or is a week old. */
export function sessionOn(page: string, events: Event[], now: number): State | null {
  const live = standing(events)
  const last = live.findLast((e): e is StepEvent | Extract<Event, { type: 'session' }> => (e.type === 'step' || e.type === 'session') && e.next.page === page)
  // An old kind of session that is no longer made, so one that was left open is over.
  if (!last || !last.next.now || last.next.mode === 'mock' || now - Date.parse(last.at) > WEEK) return null
  return live.some((e) => e.type === 'closed' && e.session === last.next.id) ? null : last.next
}

/** "today", "on Tuesday", "on 4 December", by the days on this Mac's calendar. */
export function dayWords(at: string, now: number): string {
  const gone = daysBetween(Date.parse(at), now)
  const d = new Date(at)
  return gone <= 0 ? 'today' : gone === 1 ? 'yesterday' : gone < 7 ? `on ${d.toLocaleDateString('en-GB', { weekday: 'long' })}` : `on ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`
}
/** The words on a "Tested" row. There is no row for an idea nothing has happened to. */
export function resultWords(k: Known & { newest: IdeaEvent }, now: number): string {
  const e = k.newest
  switch (k.status) {
    case 'shown': return `shown ${dayWords(k.lastPass!.at, now)}, no hint`
    case 'slipped': return `missed ${dayWords(e.at, now)}`
    case 'told': return `told ${dayWords(e.at, now)}`
    case 'led': return e.label !== 'right' || e.hints === 0 ? `led ${dayWords(e.at, now)}` : `led, with ${e.hints === 1 ? 'one hint' : 'two hints'}`
    default: return `${e.test ? 'missed' : 'tried'} ${dayWords(e.at, now)}`
  }
}
