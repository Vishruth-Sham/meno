import type { Span, TraceCall } from './traces.ts'
import type { BoardAct, Profile } from './board/ask.ts'
import type { LiveOp, MarkOp, PartialStroke } from './board/ops.ts'
import type { Board } from './board/types.ts'
import type { PageOp } from './pageOps.ts'

/** `board` is there for a page that is a whiteboard. */
export type TreeNode = { id: string; title: string; children: TreeNode[]; board?: string; /** The chat it was made in. */ chat?: string; /** Only Meno writes in it. */ lesson?: true; /** The page with what Meno goes by about them. */ about?: true; /** A new note that nothing is on yet. */ blank?: true; /** A lesson that nothing is on yet. It stands in its outline. */ ahead?: true }
export type PageData = { id: string; title: string; text: string; hash: string; saved?: string | null; /** A lesson, which nobody types in. */ locked?: true }
export type PendingOp = { id: string; page: string; op: PageOp }
/** `at` is where the paragraph starts in the page's text. `entry` is set for something said beside the page, `when` too. */
export type Hit = { page: string; title: string; text: string; at: number; by: 'me' | 'meno'; entry: string | null; when: string | null; score: number; /** It stands in a file about them, on that page of it. */ file?: { id: string; page: number } }
/** Something they wrote, newest first. `spot` is its first words, to find it on the page. */
export type RecentRow = { at: string; text: string; page: string; title: string; entry: string | null }
/** The sidebar in groups. Pages in no group come first, without a name over them. */
export type Folders = { groups: { id: string; name: string; pages: TreeNode[]; /** The folder it is in. */ inside?: string }[]; rest: TreeNode[] }
export type TrashItem = { id: string; title: string; at: string; folder?: true; file?: true }
export const THEMES = ['white', 'grey', 'dark'] as const
export type Theme = (typeof THEMES)[number]
/** What has a model of its own that they can pick. */
export const PARTS = ['chat', 'board', 'outline', 'write', 'review', 'practice', 'notes', 'pdf', 'you'] as const
export type Part = (typeof PARTS)[number]
/** The strongest first. `id` is a size and not a model, so that a pick goes on when a newer one comes out. */
export const SIZES = ['top', 'big', 'mid', 'small'] as const
/** `now`: the one it goes by. `own`: the one it has when they pick none. */
export type Models = { all: { id: (typeof SIZES)[number]; name: string }[]; parts: { id: Part; name: string; now: (typeof SIZES)[number]; own: (typeof SIZES)[number] }[] }
/** `first`: a new notebook in which nobody has said anything about themselves, or skipped that. */
/** `traces`: the calls to the models are recorded, and can be looked at. Only while that flag is on. */
export type AppState = { lastPage: string | null; theme: Theme; first?: boolean; traces?: true }
/** Where they say they stand on a subject. */
export const LEVELS = ['new', 'some', 'rusty', 'solid'] as const
export type Level = (typeof LEVELS)[number]
/** One thing Meno goes by about them. `from`: they said it, another AI did, or Meno guessed it. */
export type AboutRow = { id: string; group: 'you' | 'towards' | 'subjects'; what: 'line' | 'goal' | 'by' | 'time' | 'subject'; text: string; level?: Level | null; /** What they said about it, word for word. */ words?: string | null; from: 'said' | 'import' | 'guess'; /** The file about them that it came from. */ file?: { id: string; name: string } }
/** A file about them, such as a write-up of a project. `pages`: 0 for one that has none. `at`: when it was added, or replaced. `words`: false for a scan nobody has read yet. */
export type FileKind = 'pdf' | 'word' | 'markdown' | 'text'
export type AboutFile = { id: string; name: string; kind: FileKind; pages: number; at: string; replaced: boolean; words: boolean; reading: boolean }
/** `said`: what became of the last one. */
export type AboutFiles = { files: AboutFile[]; said: string | null }
export type FileText = AboutFile & { text: { n: number; text: string }[] }
/** The plan for what to learn, in order. */
export type StudyPlan = { /** Whose it is. */ id: string; name: string; on: boolean; goal: string; /** What they can do once it is done. */ end: string; rows: { id: string; name: string; /** Why it is there. */ reason: string; learn: { id: string; text: string }[]; /** What they can do after it. */ able: string; /** What it builds on, by name. */ on: string[]; /** They say they know it, so it is passed over. */ known: boolean }[] }
export type AboutYou = { page: string | null; rows: AboutRow[]; /** One for each goal that has one and is not put away. */ plans: StudyPlan[] }
/** Something they work towards. `by`: the date, or their words for it. `short`: only a date. */
export type GoalRow = { id: string; name: string; by: string; short: string; away: boolean }
/** The folder of files Chat may read in. `path` is as they would write it. `trouble`: it cannot be found, or macOS keeps Meno out. */
export type FolderState = { name: string; path: string; trouble: 'gone' | 'shut' | null }
/** The folders in a folder of this Mac, to choose one from. */
export type FolderList = { path: string; up: string | null; folders: { name: string; path: string }[] }
/** What stands with a reply besides its words. */
export type Bit =
  /** Something was changed. `undo` is what the button asks for, and is null when there is nothing to take back any more. */
  | { kind: 'did'; text: string; undo: { action: string } | { step: number } | null; done: boolean; open?: 'about' | 'map' }
  /** The plan as it is now. It stands with the newest reply that is about it. */
  | { kind: 'plan'; plan: StudyPlan }
  /** What another goal would do to the plan. Nothing is changed yet. */
  | { kind: 'would'; goal: string; rows: { do: 'add' | 'up' | 'off'; name: string; reason: string }[] }
  /** What Meno has understood about them so far. Nothing is kept yet. */
  | { kind: 'set'; rows: AboutRow[] }
  /** What to ask another AI. */
  | { kind: 'prompt'; text: string }
  /** What was taken from another AI's answer. `out`: what was not, because they had removed it from About you before. */
  | { kind: 'took'; rows: string[]; out: { id: string; text: string }[] }
  /** What they can press to answer the question above it. Pressing one says it. */
  | { kind: 'choose'; options: string[] }
  /** A page that was made, or that this reply led to, to go back to. It can be a sheet, or the Practice page. */
  | { kind: 'page'; page: string; title: string; /** It was made for this reply, so it is shown as a card: a whiteboard with its picture, a page with how it begins. */ made?: true; board?: string; begins?: string; /** A quiz: how far it is, in a few words. */ quiz?: string; /** An outline: how much is in it, such as “10 exercises”. */ outline?: string; /** It is in the trash. */ gone?: true }
  /** Theirs: what they highlighted in a PDF in Preview. `page` is null when it could not be told for certain. */
  | { kind: 'pdf'; quote: string; name: string; path: string; page: number | null }
  /** What this answer went by of the notes on the PDF. Each goes to that place in Preview. */
  | { kind: 'used'; notes: { id: string; label: string }[] }
  /** They highlighted something on that spot before, in that chat. `saved`: it was the very same, so this is the answer of then. */
  | { kind: 'before'; chat: string; at: string; line: string; saved?: true }
  /** The files of theirs that were read for it. `on`: that folder is still the chosen one. */
  | { kind: 'files'; files: { path: string; name: string; in: string; /** It is one of the files about them, and opens. */ about?: string }[]; on: boolean }
/** What `/api/events` sends. Nothing here is ever shown as a message from Meno. */
export type ServerEvent =
  | { type: 'hello'; boot: string }
  /** The trace that this tab has open goes on. Only the steps that changed. */
  | { type: 'trace'; id: string; call: Omit<TraceCall, 'spans'>; spans: Span[] }
  | { type: 'tree' }
  /** What came out of their chats has changed. */
  | { type: 'lines' }
  /** Another model was picked for something. */
  | { type: 'models' }
  /** So have the notes on a PDF. */
  | { type: 'books' }
  /** Something on this sheet has changed. */
  | { type: 'practice'; sheet: string }
  /** So has this outline. */
  | { type: 'outline'; outline: string }
  | { type: 'page'; id: string; hash: string; tab: string | null }
  | { type: 'op'; op: PendingOp }
  | { type: 'save_now'; pages: string[] }
  | { type: 'talk'; page: string }
  | { type: 'board'; id: string; revision: number; tab: string | null }
  | { type: 'chats' }
  /** The personas for whiteboards, or which of them a board has. */
  | { type: 'personas' }
  | { type: 'making'; pages: { page: string; done: number; of: number }[]; /** The lesson that has just been finished. */ ready?: string }
/** What is shown under a page: the conversations, and what was tested. */
export type Talk = {
  threads: { id: string; turns: { id: string; /** The page of the lesson it was said on, by its heading. */ section: string | null; by: 'me' | 'meno'; entry: string | null; text: string[]; /** In a chat: a thought that is kept, and the page it is on once it has one. */ kept?: string | null; /** In a chat: this did something. */ undo?: 'can' | 'done'; /** There is a trace of it. */ traced?: true; bits?: Bit[]; steps?: Step[]; /** How many lines were pasted. The words are not kept. */ pasted?: number; /** What Meno marked on a board to help this answer. It is not on the board. */ marks: { board: string; ops: MarkOp[] } | null }[] }[]
  /** Only in a chat. */
  going?: Going[]
  /** Meno's newest reply, which "Wait, what?" is about. */
  waitable: string | null
  tested: { idea: string; label: string; result: string; turn: string | null }[]
  open: boolean
  making: Making | null
  /** A lesson whose outline can be looked at. */
  outline?: boolean
  /** Only on the page about them: what their answers have shown, and what they say they know. */
  sees: { label: string; result: string }[]
  /** Meno is getting to know them here, and nothing of it is kept yet. */
  meet?: { first: boolean; begun: boolean; set: boolean }
}
/** A lesson on its way. With `of` at 0 it stands still, and `step` says why. */
export type Making = { step: string; done: number; of: number; /** What can be pressed: stop it, or have it go on. */ can?: 'stop' | 'go' | 'write'; /** How many lessons are on their way, this one with them. */ all?: number }
/** What a lesson states, and the words of the page it rests on. For a usual wrong answer they are the words that rule it out. */
export type Proofs = { in: string; text: string; source: string; quotes: string[]; step: string; wrong: boolean }[]
export type Sources = { status: string; /** What no page says was checked by a model that did not write it. */ known: boolean; /** What is missing from it or could not be shown to be right. */ open: string[]; sources: { url: string; title: string; primary: boolean }[]; proofs: Proofs }
/** Something Meno does on the way to a reply, in words. `at`: how many paragraphs of the reply stand before it. */
export type Step = { text: string; state: 'on' | 'done' | 'failed' | 'stopped'; at: number }
/** One line of what came out of a chat. `until`: it gave way to a newer one then. `by`: they have put it in their own words. */
export type RememberedLine = { id: string; kind: 'covered' | 'clicked' | 'stuck' | 'example' | 'building' | 'said'; line: string; at: string; until: string | null; by: 'me' | 'meno'; chat: { id: string; name: string } }
/** `use`: whether Meno looks at any of it. `search`: how far the search by meaning is, which runs on this Mac. `subject`: what the topic is a part of, once that was looked at. `on`: what it belongs to on the Map. `old`: chats from before there were such lines. */
export type Remembered = { use: boolean; search: 'off' | 'getting' | 'ready' | 'failed'; topics: { id: string; name: string; subject: string | null; on: string | null; lines: RememberedLine[] }[]; old: { left: number; reading: boolean } }
/** A reply in a chat that is still being written. */
export type Going = { entry: string; thread: string; writing: boolean; parts: string[]; steps: Step[] }
/** What the box streams back, one JSON object per line. */
export type BoxEvent =
  /** The chat it goes in, when whoever asked did not know that. */
  | { type: 'chat'; page: string }
  | { type: 'entry'; entry: string; thread: string; turn: string | null }
  /** Everything of the reply that may be shown so far. */
  | { type: 'text'; parts: string[] }
  /** The reply has been read and the answer is being written. */
  | { type: 'writing' }
  /** Everything Meno has done and is doing for this reply. */
  | { type: 'steps'; steps: Step[] }
  | { type: 'reply'; parts: string[]; steps?: Step[] }
  /** They highlighted something on the same spot before. */
  | { type: 'before'; chat: string; at: string; line: string }
  /** A line from the app, not a reply from Meno. */
  | { type: 'line'; text: string; /** Claude could not be reached. */ offline?: true }
  /** `made`: it has just been made here, and nobody asked to go to it. */
  | { type: 'open'; page: string; made?: true }
  /** Meno draws on the board that was asked about. The browser checks each operation against the profile again. */
  | { type: 'draw'; profile: Profile; op: LiveOp }
  | { type: 'stroke'; profile: Profile; stroke: PartialStroke }
  /** A drawing has been put in this page and is opened: Meno is about to draw on it. */
  | { type: 'drawing'; page: string; board: string; /** There is something on it already. */ more?: true }
  /** Something the browser does to the board by itself. */
  | { type: 'act'; act: BoardAct }
  | { type: 'search'; words: string }
  /** Show what this page's lesson rests on. */
  | { type: 'sources' }
  | { type: 'done' }
export type MapNode = { key: string; page: string | null; title: string; area: string; look: 'shown' | 'fading' | 'faded' | 'claimed' | 'part' | 'none'; next: boolean; /** Something in it was shown before and is worth asking again. */ due: boolean; /** One of many: drawn as a dot. */ dot: boolean; x: number; y: number }
/** `talk` is the page that holds what is said there, or null while nothing has been. */
export type MapData = { nodes: MapNode[]; route: string[]; edges: [string, string][]; talk: string | null; goals: GoalRow[]; /** The goal it shows, or null for everything. */ shown: string | null }
/** Null when nothing has been drawn on it yet. `page` is the page it belongs to. */
export type BoardData = { page: string; board: Board } | null
export type SaveReply = { hash: string }
export type StaleReply = { code: 'STALE'; message: string; text: string; hash: string; applied: string[]; saved: string | null }
export type UndoReply = { what: string; page: string | null; failed: string[] } | { nothing: true }
export type ErrorReply = { code: string; message: string }
/** A chat, by the name Meno gave it. `at` is when something was last said in it. */
export type ChatRow = { id: string; name: string; at: string; /** The lesson it is beside. */ lesson?: string; /** The PDF it is about, while Meno keeps reading notes. `book`: there are some on it. */ pdf?: { name: string; book?: string } }
/** A PDF there are reading notes on. */
export type BookRow = { id: string; name: string; pages: number }
export type NoteLine = { id: string; kind: 'book' | 'term' | 'asked' | 'stuck' | 'clicked'; line: string; page: number | null; at: string; /** Where it was said. */ chat?: { id: string; name: string } }
export type BookNotes = BookRow & { on: boolean; /** In the order of the PDF, and last what stands on no page that is known. */ lines: NoteLine[] }
/** Who can answer on a whiteboard, and who does on this one. Null is Meno itself. */
export type Personas = { all: { id: string; name: string }[]; on: string | null }
export const LIMITS = { entry: 200_000, page: 2_000_000, title: 300, body: 2_500_000 }
