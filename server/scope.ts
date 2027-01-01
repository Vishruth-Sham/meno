/**
 * What each place where they can type may do. This is the only list of it. The models are told, and code checks it again right
 * before anything is done, so a model that reads a line wrongly still cannot reach what a place does not have.
 */

/** `map`: the box on the Map. `board`: a whiteboard, or a drawing that is open on a page. `about`: the page About you. */
export type Place = 'chat' | 'about' | 'map' | 'page' | 'lesson' | 'board'
export type Can =
  /** Teach a subject right there, by asking. Nothing is written for it. */
  | 'teach'
  /** Ask them test questions, and take a result off again. */
  | 'test'
  /** Have a new lesson written. */
  | 'lesson'
  /** Look after the lesson that is on this page: its sources, a wrong question, something added to it. */
  | 'upkeep'
  /** What they work towards, the study plan and the Map. A goal is made in Chat alone, and only when they ask for one. */
  | 'plan'
  /** Make, rename, move, merge and throw away pages. `this_page`: only the one it is on. */
  | 'organise' | 'this_page'
  | 'draw'
  /** Make a note of what they ask to have kept, put one of their notes elsewhere, and find what they wrote. */
  | 'notes'
  /** Read the files about them, and those in the folder they chose. */
  | 'files'
  /** Keep or forget what they say about themselves. */
  | 'you'

const EVERYWHERE: readonly Can[] = ['notes', 'you']
/** Chat and About you use tools, which are listed below. A whiteboard has a few as well, for what `files` says. */
export const PLACES: Record<Exclude<Place, 'chat' | 'about'>, ReadonlySet<Can>> = {
  map: new Set<Can>([...EVERYWHERE, 'teach', 'test', 'plan', 'organise']),
  page: new Set<Can>([...EVERYWHERE, 'teach', 'test', 'draw', 'organise']),
  lesson: new Set<Can>([...EVERYWHERE, 'teach', 'test', 'draw', 'upkeep']),
  board: new Set<Can>([...EVERYWHERE, 'teach', 'test', 'draw', 'files', 'this_page']),
}

/** Everything there is. A new tool does nothing until it is put here, and it goes to About you only when it is put there too. Tools for goals go here and nowhere else. */
export const CHAT_TOOLS = [
  'search_notebook', 'list_pages', 'read_page', 'recent', 'progress', 'about_them',
  'keep_note', 'write_page', 'change_page', 'save_answer', 'place_page', 'make_subject', 'rename', 'move_pages', 'trash', 'restore', 'merge_pages', 'move_note',
  'set_about', 'make_plan', 'detail_plan', 'edit_plan', 'suggest_change', 'show_plan', 'change_plan', 'change_goal', 'remember', 'forget',
  'teach', 'make_outline', 'change_outline', 'read_outline', 'write_outline', 'lesson_writing', 'start_test', 'read_quiz', 'quiz_answer', 'quiz_result', 'fix_result', 'draw', 'on_board', 'open_page', 'open_search', 'undo', 'ask_them',
  'search_folder', 'list_folder', 'read_file', 'bring_in', 'lesson_sources', 'extend_lesson', 'look_in_pdf',
] as const
/** What the chat beside a lesson leaves to the others: lessons and plans are made in a chat of their own. */
export const NOT_BESIDE_A_LESSON: ReadonlySet<string> = new Set<(typeof CHAT_TOOLS)[number]>(['make_outline', 'change_outline', 'read_outline', 'write_outline', 'make_plan', 'detail_plan', 'edit_plan', 'suggest_change', 'change_plan', 'change_goal'])
/** What is only there beside one. */
export const ONLY_BESIDE_A_LESSON: ReadonlySet<string> = new Set<(typeof CHAT_TOOLS)[number]>(['lesson_sources', 'extend_lesson'])
/** Only while they let Meno use what came out of earlier chats. */
export const MEMORY_TOOLS = ['read_chat', 'what_i_know'] as const
/** On the page about them nobody types. A goal that is changed there by hand while a plan runs is looked at with these, and nothing else. */
export const ABOUT_TOOLS = ['about_them', 'progress', 'set_about', 'suggest_change'] as const
/** A whiteboard only reads. */
export const BOARD_TOOLS = ['search_folder', 'list_folder', 'read_file'] as const
/**
 * These never wait for what is being done in another chat: they only read, or they work on an outline, which takes its changes one after
 * another by itself and has them written by a model for minutes. Everything else that Chat does is done one after another, whichever chat it is for.
 */
export const FREELY: ReadonlySet<string> = new Set<string>([
  'search_notebook', 'list_pages', 'read_page', 'recent', 'progress', 'about_them', 'read_quiz', 'search_folder', 'list_folder', 'read_file', 'read_chat', 'what_i_know', 'look_in_pdf',
  'make_outline', 'change_outline', 'read_outline',
] satisfies ((typeof CHAT_TOOLS)[number] | (typeof MEMORY_TOOLS)[number])[])
export const TOOLS: Record<'chat' | 'about' | 'board', ReadonlySet<string>> = { chat: new Set(CHAT_TOOLS), about: new Set(ABOUT_TOOLS), board: new Set(BOARD_TOOLS) }
export const may = (place: Place, what: Can): boolean => (place === 'chat' || place === 'about' ? false : PLACES[place].has(what))

/** Said once, when they ask for something where it cannot be done. */
export const ELSEWHERE: Partial<Record<Can, string>> = {
  lesson: 'Lessons are made in Chat, so ask me there.',
  plan: 'Your plan and what you work towards are changed in Chat, so tell me there.',
  organise: 'I can’t do that from here. Ask me in Chat.',
  draw: 'A drawing needs a page. Open one and ask me there.',
  upkeep: 'There is no lesson here to do that with.',
}

/** What the reader of a line can say they want done, and what a place must have for it. */
export const DOES = {
  test: 'test', next: 'test', fair: 'test', lucky: 'test', wrong_question: 'test',
  start: 'teach', more: 'teach', simpler: 'teach',
  draw: 'draw', blank: 'draw',
  sources: 'upkeep', approve: 'upkeep', anyway: 'upkeep', add: 'upkeep',
  plan: 'plan', organise: null, undo: null,
  search: 'notes', was_note: 'notes', ask_another: 'you', about_page: 'you',
} as const satisfies Record<string, Can | null>
export type Does = keyof typeof DOES
