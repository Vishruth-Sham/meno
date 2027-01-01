/** What is recorded of the calls to a model, as the screen gets it. Only there while the flag `traces` is on. */

/** Tokens. `in` is all of the input, with what was read from the cache and written to it. */
export type Tokens = { in: number; read: number; write: number; out: number }
/** One step of a call. Times are in ms from when the call began. `to` is null while it goes on. */
export type Span = {
  n: number
  kind: 'build' | 'wait' | 'gen' | 'tool' | 'error' | 'backoff'
  name: string
  from: number
  to: number | null
  /** When the first token of a generation came. */
  first?: number
  use?: Tokens
  stop?: string | null
  /** A generation that thought first. Never what it thought. */
  thought?: true
  /** A tool that did not work, or a generation that broke off. */
  bad?: true
  /** What went wrong, in a word or a number. */
  note?: string
  /** How long what came out of it is, in characters. */
  chars?: number
  /** For an error: what was received. */
  raw?: unknown
}
/** A piece of what the model was given. Its text is asked for by its key. */
export type Part = { key: string; name: string; chars: number; fixed?: true }
export type Status = 'ok' | 'stopped' | 'timeout' | 'limit' | 'offline' | 'login' | 'failed'
export type TraceCall = {
  id: string; entry: string | null; page: string | null; job: string | null; role: string; model: string; behind: boolean
  /** When it began, in ms since 1970. */
  at: number
  /** How long it took. Null while it goes on. */
  ms: number | null
  /** `sdk`: through the Agent SDK. `api`: straight to the API. */
  via: 'sdk' | 'api'
  effort: string
  thinking: boolean
  /** How many earlier calls the process still remembered. */
  kept: number
  status: Status | null
  why: string | null
  parts: Part[]
  spans: Span[]
}
/** `progress`: of a lesson that is being made. */
export type Trace = { id: string; name: string; calls: TraceCall[]; progress?: { done: number; of: number } }
/** `original`: read again where it came from. `changed`: so too, and it is not what it was. `gone`: it is not there any more. `apart`: its text was not kept, and there is no one place to read it from. */
export type TraceText = { text: string; is: 'kept' | 'original' | 'changed' | 'gone' | 'apart'; chars: number; hash: string }
export const FILTERS = ['All', 'Chat', 'Background', 'Errors'] as const
export type Filter = (typeof FILTERS)[number]
export type TraceRow = { id: string; name: string; where: string; at: number; role: string; model: string; spans: number; in: number; out: number; first: number | null; ms: number; retries: number; status: Status; progress?: { done: number; of: number } }
export type TraceList = { rows: TraceRow[]; more: boolean; count: number; p50: number; p95: number; in: number; out: number; /** How often something could not be recorded since Meno was started. */ failed?: number }

export const gens = (c: Pick<TraceCall, 'spans'>): Span[] => c.spans.filter((s) => s.kind === 'gen')
export const tokens = (all: Span[]): Tokens => all.reduce((t, s) => ({ in: t.in + (s.use?.in ?? 0), read: t.read + (s.use?.read ?? 0), write: t.write + (s.use?.write ?? 0), out: t.out + (s.use?.out ?? 0) }), { in: 0, read: 0, write: 0, out: 0 })
export const retries = (c: Pick<TraceCall, 'spans'>): number => c.spans.filter((s) => s.kind === 'backoff').length
/** The first token of the last generation, which is the reply. */
export const firstOf = (c: Pick<TraceCall, 'spans'>): number | null => gens(c).at(-1)?.first ?? null
/** What a generation was given: what the call began with, and all that was said and found since. */
export function contextOf(c: Pick<TraceCall, 'spans' | 'parts'>, gen: Span): Part[] {
  return [...c.parts, ...c.spans.slice(0, c.spans.indexOf(gen)).flatMap((s): Part[] => (s.kind === 'gen' && s.chars ? [{ key: `g${s.n}`, name: `assistant: ${s.name}`, chars: s.chars }] : s.kind === 'tool' && s.to !== null ? [{ key: `o${s.n}`, name: `tool_result: ${s.name}`, chars: s.chars ?? 0 }] : []))]
}
