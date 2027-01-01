/** What the teacher works with. Files are read through these, so a bad one is refused. */
import { z } from 'zod'

const Point = z.object({ id: z.string(), idea: z.string(), text: z.string() })
export type Point = z.infer<typeof Point>
/** Everything Meno asks is an exercise. `checked` says its rubric was held against sources when it was made. */
export const Exercise = z.object({
  id: z.string(),
  kind: z.enum(['question', 'case', 'check']),
  checked: z.boolean().default(false),
  level: z.number().int().min(1).max(3).default(1),
  prompt: z.string(),
  rubric: z.object({ essential: z.array(Point).min(1), extra: z.array(Point).default([]), wrong: z.array(Point).default([]) }),
  askBack: z.string(),
  hints: z.array(z.string()).min(1),
  answer: z.string(),
  /** False for one made on the spot until its hints were read for giving the answer away. `gives`: its question does, so it is skipped. */
  proofed: z.boolean().default(true),
  gives: z.boolean().default(false),
  /** Held against sources when the lesson was made. It becomes `checked` once a person has approved the lesson. */
  passed: z.boolean().default(false),
  /** Why the learner said this question is wrong. */
  disputed: z.string().nullable().default(null),
})
export type Exercise = z.infer<typeof Exercise>

export const Idea = z.looseObject({ id: z.string(), label: z.string(), statement: z.string(), home: z.string().nullable(), prereqs: z.array(z.string()).default([]), createdBy: z.string(), createdAt: z.string() })
export type Idea = z.infer<typeof Idea>

/** `adhoc` holds the small chains made on the spot for questions no lesson covers, by the session they belong to. */
export const Lesson = z.looseObject({
  v: z.literal(1),
  topic: z.string(),
  version: z.number().int().default(0),
  status: z.enum(['none', 'review', 'queued', 'making', 'partial', 'ready', 'unsourced', 'unverified', 'failed']).default('none'),
  ideas: z.array(z.string()).default([]),
  /** The line that opens the loop when a question starts it. */
  opening: z.string().default(''),
  chain: z.array(z.string()).default([]),
  exercises: z.record(z.string(), Exercise).default({}),
  cases: z.record(z.string(), z.array(z.string())).default({}),
  adhoc: z.record(z.string(), z.array(Exercise)).default({}),
  /** The new idea such a chain is about, by session. It joins the others once there is a reply to record. */
  adhocIdeas: z.record(z.string(), Idea).default({}),
  /** Written by the lesson maker, on a page of its own. */
  made: z.boolean().default(false),
  sources: z.array(z.object({ id: z.string(), url: z.string(), title: z.string(), kind: z.string(), fetched: z.string() })).default([]),
  /** Every statement that was held against a source, beside the sentences that carry it. */
  proofs: z.array(z.object({ in: z.string(), text: z.string(), source: z.string(), quotes: z.array(z.string()), step: z.string(), wrong: z.boolean() })).default([]),
  gaps: z.array(z.string()).default([]),
  /** What it covers, in short, for whoever writes the next lessons of its set. */
  summary: z.string().default(''),
})
export type Lesson = z.infer<typeof Lesson>
/** Lessons that are written. Of one that nobody has approved, the answers count as led at most. `failed`: written when a lesson still had to have questions, and too few of them were good enough. */
export const teaches = (l: Lesson): boolean => l.status === 'ready' || l.status === 'review' || l.status === 'unverified' || l.status === 'failed'

export type Mark = { id: string; mark: 'met' | 'partly' | 'not_met' | 'contradicted'; evidence: string }
export const Graded = z.object({
  kind: z.enum(['attempt', 'no_attempt', 'hint', 'tell_me', 'simpler', 'next', 'stop', 'explain', 'aside', 'off_topic']),
  points: z.array(z.object({ id: z.string(), mark: z.enum(['met', 'partly', 'not_met', 'contradicted']), evidence: z.string().nullish().transform((s) => s ?? '') })).nullish().transform((p) => p ?? []),
  wrong: z.string().nullish().transform((s) => s || null),
  assertive: z.boolean().nullish().transform((b) => !!b),
  false_claim: z.string().nullish().transform((s) => s ?? ''),
  misconception: z.string().nullish().transform((s) => s ?? ''),
  confidence: z.number().nullish().transform((n) => n ?? 0),
})
export type Graded = z.infer<typeof Graded>
export type Verdict = 'right' | 'partial' | 'wrong' | 'no_attempt' | 'hint' | 'tell_me' | 'aside' | 'off_topic'

/** `teach`: a subject taught in the conversation. `mock`: an old kind, no longer made. What was answered in one still counts. */
export type Mode = 'lesson' | 'adhoc' | 'teach' | 'retest' | 'mock'
/** Where a session stands. Every graded reply saves the state it led to, so a session is always rebuilt from the log. */
export type State = {
  id: string; page: string; thread: string; mode: Mode; version: number
  /** What the learner first asked, which "just tell me" answers. */
  opened: string
  chain: string[]
  /** The exercise being worked on, and one to come back to after a restart. */
  now: string | null
  returnTo: string | null
  hints: number; noAttempts: number; asked: boolean; asides: number
  /** Over the whole session: exercises that ran to the answer, and restarts. */
  gaveUp: number; restarts: number
  casesAdded: boolean
}
export type Move = 'tell' | 'ladder_tell' | 'restart' | 'smaller' | 'aside' | 'aside_fixed' | 'reroute' | 'confirm' | 'ask_back' | 'ask_reason' | 'hint_1' | 'hint_2' | 'unread'
  /** In a test, one step down to what the idea builds on. The other two are only in what was kept of an old kind of session. */
  | 'drop' | 'next' | 'debrief'

export type Label = 'no_attempt' | 'wrong' | 'partial' | 'right' | 'told'
/** One line per idea per graded moment. */
export type IdeaEvent = {
  id: string; type?: undefined; at: string; idea: string
  /** `practice`: on a sheet, where the session and the entry are the sheet, and the exercise is the question on it. */
  where: Mode | 'direct' | 'practice'
  exercise: string | null; checked: boolean
  /** The learner's first reply to a test, the only reply a test is judged on. */
  test: boolean
  page: string; thread: string; session: string | null; entry: string
  label: Label; hints: number; cold: boolean
  slip?: string; said?: string
  grader?: { model: string; prompt: string; confidence: number }
}
/** One line per reply that was dealt with. It holds the move and where the session went, so an owed answer can be written without grading again. */
export type StepEvent = {
  id: string; type: 'step'; at: string; page: string; thread: string; entry: string; exercise: string | null
  verdict: Verdict | null; move: Move; misconception: string; met: string[]; skipped: string[]; next: State
}
export type OtherEvent =
  | { id: string; type: 'session'; at: string; next: State; entry: string }
  | { id: string; type: 'closed'; at: string; session: string }
  | { id: string; type: 'wait_what'; at: string; page: string; exercise: string | null; lesson: number }
  /** What they say they know, or do not. It is never proof, and the teacher is never told it as a fact. `action` can be undone. */
  | { id: string; type: 'claim'; at: string; subject: string; knows: boolean; said: string; entry: string; action: string | null }
  | { id: string; type: 'claim_withdrawn'; at: string; claim: string; action?: string }
  /** They say it has gone rusty, or a miss on it was taken back. It is asked first until it is tested again. */
  | { id: string; type: 'recheck'; at: string; idea: string; reason: string; entry: string; action?: string }
  /** Takes one result off the record: "I misread the question", or "I got lucky". It never adds a pass. */
  | { id: string; type: 'result_void'; at: string; result: string; reason: string; entry: string; action?: string }
  /** Cancels every line one entry wrote. */
  | { id: string; type: 'void'; at: string; entry: string; reason: string }
export type Event = IdeaEvent | StepEvent | OtherEvent

export type Intent = 'answer' | 'chat' | 'question' | 'assertion' | 'command' | 'goal' | 'about_me' | 'profile_import' | 'note'
