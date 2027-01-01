/**
 * Which model does what, and how much of everything. This is the one place for it: the words that Claude is given stand in
 * `prompts/`, and the numbers here. A change counts from the next start. What only keeps files, timers or the screen in order stays where it is used.
 */
import type { Part } from '../shared/api.ts'
import type { Role } from './learn/gateway.ts'

const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, DAY = 24 * HOUR
export type Effort = 'low' | 'medium' | 'high'
export type Size = 'small' | 'mid' | 'big' | 'top'

// ---------------------------------------------------------------- the models

/** The only place where a model is named. A new one also needs its price below, or lessons cannot be written with the API key. */
export const MODELS: Record<Size, string> = { small: 'claude-haiku-5-5', mid: 'claude-sonnet-5-6', big: 'claude-opus-5-6', top: 'claude-fable-5-2' }

/**
 * Every job there is: the model that does it, how long it may take, and how hard it thinks (low when nothing is said). The files in `prompts/` name the job they belong to.
 * Who reads what they want (router, sorter, grader, match) is the middle one: the small one goes by single words, such as "lesson".
 */
export const JOBS: Record<Role, { size: Size; ms: number; effort?: Effort }> = {
  // Chat
  /** It looks things up and does things on the way. It waits for an outline too, so it has longer than the outliner. */ talk: { size: 'mid', ms: 25 * MINUTE },
  namer: { size: 'small', ms: 10 * SECOND },
  /** About you in Settings. */ you: { size: 'mid', ms: 2 * MINUTE },
  // The teacher
  /** The likely hint, written while the answer is still being marked. */ draft: { size: 'mid', ms: 8 * SECOND },
  teacher: { size: 'mid', ms: 20 * SECOND }, explain: { size: 'mid', ms: MINUTE }, course: { size: 'mid', ms: MINUTE }, chain: { size: 'mid', ms: MINUTE },
  router: { size: 'mid', ms: 8 * SECOND }, grader: { size: 'mid', ms: 8 * SECOND },
  /** Reads an answer again when the first marking was in doubt. */ second: { size: 'mid', ms: 6 * SECOND },
  guard: { size: 'mid', ms: 4 * SECOND }, watch: { size: 'small', ms: 4 * SECOND }, proof: { size: 'mid', ms: 20 * SECOND }, identity: { size: 'small', ms: 6 * SECOND }, match: { size: 'mid', ms: 5 * SECOND },
  // Lessons. Who writes and reviews them stands further down.
  /** A whole course, point by point, in one answer. Every lesson of it is written from that, so the strong one does it and thinks hard. For 18 lessons that takes six to seven minutes and over 40,000 tokens, of the 128,000 it may write. */ outliner: { size: 'big', ms: 20 * MINUTE, effort: 'high' },
  reviser: { size: 'mid', ms: 8 * MINUTE },
  // Practice
  maker: { size: 'mid', ms: 2 * MINUTE }, checker: { size: 'mid', ms: MINUTE },
  // PDFs
  reader: { size: 'mid', ms: MINUTE }, sitting: { size: 'mid', ms: 2 * MINUTE },
  // Whiteboards
  /** Drawing takes as long as it takes to write, and is watched all the while. It may read some files first. */ board: { size: 'mid', ms: 3 * MINUTE },
  sorter: { size: 'mid', ms: 8 * SECOND }, holes: { size: 'mid', ms: 30 * SECOND },
  // Notes
  filer: { size: 'small', ms: 10 * SECOND }, shelf: { size: 'mid', ms: 15 * SECOND }, order: { size: 'mid', ms: 12 * SECOND }, folders: { size: 'mid', ms: MINUTE }, merge: { size: 'mid', ms: 2 * MINUTE },
  terms: { size: 'small', ms: 5 * SECOND }, quotes: { size: 'small', ms: 10 * SECOND }, write: { size: 'mid', ms: MINUTE },
  // What is kept about them
  meet: { size: 'mid', ms: 45 * SECOND }, about: { size: 'mid', ms: 10 * SECOND }, memory: { size: 'mid', ms: 20 * SECOND }, profile: { size: 'mid', ms: MINUTE }, file: { size: 'mid', ms: 90 * SECOND }, scan: { size: 'mid', ms: 90 * SECOND },
  traces: { size: 'small', ms: 20 * SECOND }, sweep: { size: 'mid', ms: MINUTE }, jotter: { size: 'mid', ms: 90 * SECOND }, gather: { size: 'mid', ms: MINUTE },
  // The plan
  planner: { size: 'mid', ms: 15 * SECOND },
}
/** These may think before they answer. Marking is worth a moment's thought. Everything else has to be quick, and checks itself in what it writes. */
export const THINKS: readonly Role[] = ['grader', 'second', 'chain', 'course', 'identity', 'proof', 'merge', 'folders', 'profile', 'holes', 'checker', 'outliner', 'reviser']

/** With a persona on a whiteboard, this model thinks before it answers, as hard as this. It has to weigh what it hears. The other models answer there as on any board. */
export const PERSONA: { size: Size; effort: Effort } = { size: 'big', effort: 'medium' }

/**
 * What they can pick a model for, in Settings and beside the box, and the jobs that go by it. A lesson has no jobs here: its steps stand below, and the final version goes with the writing.
 * What is in none of these has seconds to sort, mark, name or check something behind the scenes. It stays on the model it has, because on a slow one it would not be done in time.
 */
export const PICKS: Record<Part, { name: string; jobs: readonly Role[] }> = {
  chat: { name: 'Chat', jobs: ['talk', 'explain', 'teacher', 'course', 'chain'] },
  board: { name: 'Whiteboards', jobs: ['board', 'holes'] },
  outline: { name: 'Lesson outlines', jobs: ['outliner', 'reviser'] },
  write: { name: 'Lesson writing', jobs: [] },
  review: { name: 'Lesson review', jobs: [] },
  practice: { name: 'Practice', jobs: ['maker', 'checker'] },
  notes: { name: 'Notes', jobs: ['write', 'merge', 'folders'] },
  pdf: { name: 'Answers in Preview', jobs: ['reader'] },
  you: { name: 'About you and memory', jobs: ['you', 'meet', 'profile', 'file', 'scan', 'jotter', 'sweep', 'gather', 'sitting'] },
}
/** How much longer a job may take on a model than on a quick one. The times above are for the model that stands there. */
export const PATIENCE: Record<Size, number> = { small: 1, mid: 1, big: 2, top: 3 }

const { top: TOP, big: STRONG, mid: MID, small: SMALL } = MODELS
type By = { model: string; effort: Effort }
/** Who makes a lesson, step by step. The draft is always reviewed by somebody else than its writer. In `mixed` whoever reviewed it also makes the final version. `lessons.json` in Meno's folder says which of these is used, and can set one step by itself. */
export const WRITERS = {
  opus: { write: { model: STRONG, effort: 'medium' }, review: { model: MID, effort: 'high' }, final: { model: STRONG, effort: 'medium' } },
  sonnet: { write: { model: MID, effort: 'medium' }, review: { model: STRONG, effort: 'high' }, final: { model: MID, effort: 'medium' } },
  mixed: { write: { model: MID, effort: 'high' }, review: { model: STRONG, effort: 'high' }, final: { model: STRONG, effort: 'medium' } },
} as const satisfies Record<string, Record<'write' | 'review' | 'final', By>>
/** The one used when nothing else was chosen. */
export const WRITER = 'opus' satisfies keyof typeof WRITERS
/** The small call that only finds addresses for whoever writes. */
export const SEARCHER: By = { model: SMALL, effort: 'low' }
/** `out` is the most a call may write, in tokens, thinking included: a whole lesson, which takes minutes. */
export const LESSON_CALLS = { write: { out: 128_000, ms: HOUR }, review: { out: 64_000, ms: 30 * MINUTE }, final: { out: 128_000, ms: HOUR }, search: { out: 5000, ms: 3 * MINUTE } }

/** Dollars for a million tokens. `long`: prices once the whole prompt is over `over` tokens. */
type Rates = { in: number; write: number; /** Written to be kept for an hour and not for five minutes. */ hour: number; read: number; out: number }
/** From https://platform.claude.com/docs/en/about-claude/pricing. Only for lessons with the API key. */
export const PRICES: { checked: string; search: number; models: Record<string, Rates & { long?: Rates & { over: number } }> } = {
  checked: '2026-12-30',
  search: 0.01,
  models: {
    [TOP]: { in: 8, write: 10, hour: 16, read: 0.2, out: 40 },
    [STRONG]: { in: 4, write: 5, hour: 8, read: 0.2, out: 20 },
    [MID]: { in: 2, write: 2.5, hour: 4, read: 0.1, out: 10 },
    [SMALL]: { in: 0.1, write: 0.125, hour: 0.2, read: 0.01, out: 0.5, long: { over: 100_000, in: 0.5, write: 0.625, hour: 1, read: 0.05, out: 2.5 } },
  },
}
/** Dollars that one lesson may take from the API key before the Claude plan writes the rest of it, unless `credits.json` says otherwise. */
export const A_LESSON = 10

// ---------------------------------------------------------------- how much there is of everything. Sizes are in letters.

export const CHAT = {
  /** So many messages from before go along with a new one, and so much of each. The rest is found with a tool. */ messages: 24, message: 3000,
  /** The most of what they type that is read. */ typed: 20_000,
  /** How much is given of a page, a quiz and an outline that are open beside the chat, and of the words they marked. */ page: 12_000, quiz: 16_000, outline: 24_000, marked: 4000,
  /** The same for the page of a lesson that the chat is beside. */ lesson: 16_000,
  /** So many tools in one reply. After that it has to say how far it got. */ tools: 30,
  /** How much of a page or file one tool gives at once. */ part: 30_000,
  /** So many files of their folder are listed. */ files: 300,
  /** For so long a “yes” does what was asked before. */ yes: 12 * HOUR,
}
export const TEACHER = {
  /** So many steps are prepared at once for a subject that is taught by asking, and so many for a question of theirs. */ steps: 5, links: 4,
  /** A reply that holds something back has this long. After that the prepared words are shown. */ held: 8 * SECOND,
  /** How much is given of the whiteboard, of the page they are on, of what they marked and of what they typed. */ board: 6000, page: 12_000, marked: 4000, typed: 4000,
  /** When a shown idea is asked again, in days. A pass that comes on time moves it one up. */ again: [1, 3, 7, 14, 30],
}
/** How sure Claude has to be, from 0 to 1. */
export const SURE = {
  /** Below this a “right” gets a second opinion. */ right: 0.8,
  /** Below this a point somebody made is not remembered for their next reply. */ point: 0.7,
  /** Below this nothing is changed or kept because of what a line seemed to want. */ wants: 0.7,
  /** Below this, what a line is about is a guess, and nothing goes in the record on a guess. */ about: 0.6,
  /** Below this a new note or lesson is put in no folder. */ folder: 0.6,
}
export const LESSONS = {
  /** How often the writer may search, how many pages it may have, and how many it may ask for, because some cannot be read. */ searches: 5, pages: 8, tried: 14,
  /** The most of one page. */ page: 30_000,
  /** With fewer pages than these, one that broke off may look for more. */ few: 4,
  /** How much the next lesson is told of each one before it. */ covered: 2500,
  /** The most times one call may look something up before it has to write. */ turns: 22,
  /** How long the code of a lesson may run, and how much it may print. */ code: 90 * SECOND, printed: 12_000,
}
export const PRACTICE = {
  /** Questions on one quiz. */ questions: 5,
  /** Never more calls than this to make one quiz, whatever goes wrong. It takes three when nothing does. */ calls: 5,
  /** Ideas of theirs that the writer is shown, so that a part they have already is not made twice. */ shown: 120,
  /** Once an idea held for this many days, they have to come up with it themselves, and not pick it from a list. */ own: 14,
  /** A question they have had may be asked again after this many days, when no new one is left. */ again: 7,
}
export const GETTING_TO_KNOW = {
  /** So many questions, then the list. So many more when they go on. */ questions: 5, more: 3,
  /** The most lines on the list, the most taken from another AI (the prompt getting-to-know/first-questions says twelve too), and the most guesses among them. */ rows: 40, imported: 12, guesses: 4,
}
export const ABOUT_THEM = {
  /** So many lines from one file. */ file: 6,
  /** So many of each kind from what another AI knows. */ import: { teach: 6, background: 3, claim: 3 },
  /** How much of a file is read when it comes in, and how many pages of a scan. */ first: { pages: 20, letters: 100_000 }, scanned: 40,
}
export const PLAN = { /** The most subjects in a plan, and the most things to learn in one. */ subjects: 20, ideas: 12 }
export const MEMORY = {
  /** After so long without a word a chat is read for what came out of it. One beside a PDF waits longer, so that it is one call for a whole sitting. */ quiet: 10 * MINUTE, sitting: HOUR,
  /** The most lines from one chat (the prompt chat-memory/after-a-chat says six too), the most words in a line, and how much of a chat is read at once. */ lines: 6, words: 40, part: 24_000,
  /** How much of one message, of theirs and of Meno’s. */ message: { me: 4000, meno: 3000 },
  /** The most lines on one topic that go into a message. */ topic: 12,
  /** How alike two things have to be to be about the same, and how alike an earlier chat has to be to be named. */ near: 0.4, close: 0.46, behind: 0.08,
}
export const PDFS = {
  /** How much of the notes goes with a question. When notes are written: how much of each page, and of all of them. */ notes: 9000, page: 4000, pages: 60_000,
  /** How much one look into a PDF gives. */ look: 14_000,
}
export const WHITEBOARD = { /** The longest persona there can be, and how much of what was said with it goes along. A whole hour of talk fits. */ persona: 40_000, session: 80_000, /** How much of the page around a drawing goes along, on each side of it. */ around: 2000, /** How much of the lesson beside a drawing goes along. */ lesson: 6000, /** The most weak spots that are taken from one look. The prompt whiteboard/holes says up to five. */ holes: 8, /** A talk nobody has answered for this long is over. With a persona, a break this long does not count as time. */ over: 30 * MINUTE }
export const NOTES = {
  /** So many notes that they moved themselves are shown when a new one is placed. */ moved: 10,
  /** So many passages are read for “what did I write about”. */ passages: 40,
  /** More than this is not merged in one go. */ merge: 300_000,
}

// ---------------------------------------------------------------- how calls are made

export const CALLS = {
  /** The most conversations with Claude at one time. It only keeps something gone wrong from filling the Mac: each takes about 120 MB. */ together: 12,
  /** The same for lessons with the API key. */ api: 12,
  /** After each time in a row that there was no connection, so long nothing that nobody waits for is asked. */ offline: [1, 2, 5, 15, 30].map((m) => m * MINUTE),
  /** Claude Code tries ten times, over three minutes, before it says that there is no connection. Somebody who waits is told after this many, which is about ten seconds. */ lost: 5,
  /** While the login is at its limit, what they ask themselves is still tried this often. */ probe: 5 * MINUTE,
  /** For so long what was done in a chat can be taken back. */ undo: DAY,
}
