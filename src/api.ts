import type { Filter, Trace, TraceList, TraceText } from '../shared/traces.ts'
import type { OutlineData } from '../shared/outline.ts'
import type { Place } from './Sidebar.tsx'
import type { SaveBody } from './sync.ts'
import { diffChange } from '../shared/merge.ts'
import type { Scene } from '../shared/board/ask.ts'
import type { Answer, OffWhy, PracticeData, Sheet } from '../shared/practice.ts'
import type { LiveOp } from '../shared/board/ops.ts'
import type { Board } from '../shared/board/types.ts'
import type { Models, Part, AboutFile, AboutFiles, FileText, AboutYou, Level, AppState, BookNotes, BookRow, ChatRow, BoardData, BoxEvent, FolderList, FolderState, Folders, Hit, Personas, ErrorReply, Talk, PageData, Remembered, SaveReply, ServerEvent, Sources, StaleReply, TrashItem, TreeNode, UndoReply, MapData } from '../shared/api.ts'

const secret = document.querySelector<HTMLMetaElement>('meta[name="meno-secret"]')!.content
export const TAB = `tab-${crypto.randomUUID()}`

export class ApiError extends Error {
  constructor(readonly code: string, message: string, readonly reply: unknown = null) { super(message) }
}
/** Whether Meno itself answered the last time it was asked. */
let reach: (ok: boolean) => void = () => {}
export const onReach = (on: (ok: boolean) => void): void => { reach = on }
async function call<T>(method: string, url: string, body?: unknown, keepalive = false, wait = 10_000): Promise<T> {
  let res: Response
  // Something that never answers must not look like something that is still being saved.
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), wait)
  try {
    res = await fetch(`/api/${url}`, { method, keepalive, signal: keepalive ? undefined : stop.signal, headers: { 'x-meno-secret': secret, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) })
    reach(true)
  } catch { reach(false); throw new ApiError('OFFLINE', stop.signal.aborted ? 'Meno is not answering.' : 'Meno is not running.') } finally { clearTimeout(timer) }
  const data: unknown = await res.json().catch(() => null)
  if (res.ok) return data as T
  const e = (data ?? { code: 'OFFLINE', message: 'Meno is not running.' }) as ErrorReply
  throw new ApiError(e.code, e.message, data)
}
/** A reply that arrives bit by bit. There is no time limit here: the server has its own, and Esc stops it. */
async function stream(url: string, body: unknown, on: (e: BoxEvent) => void): Promise<void> {
  const lost = () => { reach(false); return new ApiError('OFFLINE', 'Meno is not running.') }
  const res = await fetch(`/api/${url}`, { method: 'POST', headers: { 'x-meno-secret': secret, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => { throw lost() })
  if (!res.ok) { const e = (await res.json().catch(() => null)) as ErrorReply | null; throw e ? new ApiError(e.code, e.message, e) : lost() }
  const read = res.body!.pipeThrough(new TextDecoderStream()).getReader()
  reach(true)
  let rest = ''
  let ended = false
  for (;;) {
    const { value, done } = await read.read().catch(() => { throw lost() })
    if (done) break
    const rows = (rest + value).split('\n')
    rest = rows.pop()!
    for (const r of rows) { const e = JSON.parse(r) as BoxEvent; ended ||= e.type === 'done'; on(e) }
  }
  if (!ended) throw lost()
}
let known: () => void
let telling: Promise<unknown> = new Promise<void>((done) => { known = done })


export const api = {
  files: () => call<AboutFiles>('GET', 'files'),
  file: (id: string) => call<FileText>('GET', `files/${id}`),
  /** The file as it is, and not as JSON. With `instead`, it takes the place of that one. */
  addFile: async (f: File, instead: string | null): Promise<AboutFile> => {
    const res = await fetch('/api/files', { method: 'POST', headers: { 'x-meno-secret': secret, 'Content-Type': 'application/octet-stream', 'x-meno-name': encodeURIComponent(f.name), ...(instead && { 'x-meno-instead': instead }) }, body: f }).catch(() => { throw new ApiError('OFFLINE', `${f.name} could not be added.`) })
    const got = (await res.json().catch(() => null)) as (AboutFile & ErrorReply) | null
    if (!res.ok || !got) throw new ApiError(got?.code ?? 'OFFLINE', got?.message ?? `${f.name} could not be added.`)
    return got
  },
  openFile: (id: string, where: 'open' | 'finder') => call('POST', `files/${id}/${where}`),
  scanFile: (id: string) => call('POST', `files/${id}/scan`),
  trashFile: (id: string) => call<{ action: string }>('DELETE', `files/${id}`),
  restoreFile: (id: string) => call('POST', `files/${id}/restore`),
  /** The daily copies are gone through as well, which takes a moment. */
  deleteFile: (id: string) => call('DELETE', `files/${id}/forever`, undefined, false, 120_000),
  tree: () => call<TreeNode[]>('GET', 'tree'),
  /** With `tab`, also says which save of that tab was the last to reach the file. */
  page: (id: string, tab = '') => call<PageData>('GET', `pages/${id}${tab && `?tab=${encodeURIComponent(tab)}`}`),
  save: (id: string, { base, text, ...b }: SaveBody, leaving = false) => {
    // A browser lets a closing page send only 64 KB, so a long page sends just what changed.
    const part = leaving && text.length > 15_000 ? diffChange(base, text) : null
    return call<SaveReply>('PUT', `pages/${id}`, { ...b, tab: TAB, ...(part ? { part } : { text }) }, leaving)
  },
  create: (more: { title?: string; board?: string; folder?: string } = {}) => call<{ id: string }>('POST', 'pages', more),
  /** An empty note to write on: in this folder, or where the page is that they have open. */
  note: (at: { folder?: string; on?: string }) => call<{ id: string }>('POST', 'notes', { ...at, tab: TAB }),
  bringIn: (files: { path: string; text: string }[]) => call<{ pages: string[]; action: string }>('POST', 'import', { files }),
  board: (id: string) => call<BoardData>('GET', `boards/${id}`),
  undrawn: (id: string) => call<{ ops: LiveOp[]; run?: string; over: boolean } | { taken: true } | null>('POST', `boards/${id}/undrawn`, { tab: TAB }),
  drawn: (id: string) => call('DELETE', `boards/${id}/undrawn`),
  saveBoard: (id: string, page: string, board: Board, base: number, leaving = false) => call<{ revision: number }>('PUT', `boards/${id}`, { page, board, base, tab: TAB }, leaving),
  boardPicture: (id: string, png: string) => call('PUT', `boards/${id}/picture`, { png }),
  rename: (id: string, title: string, leaving = false, step = false) => call('PATCH', `pages/${id}`, { title, step }, leaving),
  trash: (id: string) => call<{ action: string }>('DELETE', `pages/${id}`),
  place: (id: string, to: Place) => call('PUT', `pages/${id}/place`, to),
  newFolder: (name: string, page: string | null, inside: string | null = null) => call<{ id: string }>('POST', 'folders', { name, page, inside }),
  changeFolder: (id: string, to: { name?: string; before?: string | null; inside?: string | null }) => call('PATCH', `folders/${id}`, to),
  trashFolder: (id: string) => call<{ action: string }>('DELETE', `folders/${id}`),
  restoreFolder: (id: string) => call('POST', `folders/${id}/restore`, {}),
  folders: () => call<Folders | null>('GET', 'folders'),
  search: (q: string) => call<Hit[]>('GET', `search?q=${encodeURIComponent(q)}`),
  restore: (id: string) => call('POST', `pages/${id}/restore`, {}),
  trashed: () => call<TrashItem[]>('GET', 'trash'),
  undo: (action?: string) => call<UndoReply>('POST', 'undo', action ? { action } : {}),
  /** The last thing Meno did there, and nothing they did by hand. */
  undoHere: (page: string, way: 'undo' | 'redo') => call<UndoReply>('POST', 'undo-here', { page, way }),
  undoFor: (entry: string) => call<UndoReply>('POST', 'undo', { entry }),
  words: (lesson: string, text: string) => call('POST', `words/${lesson}`, { text }),
  chats: () => call<ChatRow[]>('GET', 'chats'),
  /** `lesson`: the chat beside that one. */
  chat: (fresh = false, lesson?: string) => call<{ id: string }>('POST', 'chats', { fresh, ...(lesson && { lesson }) }),
  redo: () => call<UndoReply>('POST', 'redo', {}),
  talk: (page: string) => call<Talk>('GET', `talk/${page}`),
  making: () => call<Making[]>('GET', 'making'),
  /** A lesson that is being written is stopped, or one that stands still goes on. */
  writing: (page: string, what: 'stop' | 'go', all = false) => call('POST', `making/${page}`, { what, ...(all && { all }) }, false, 30_000),
  written: (page: string) => call<{ markdown: string | null; locked: boolean }>('GET', `written/${page}`),
  sources: (page: string) => call<Sources>('GET', `sources/${page}`),
  map: () => call<MapData>('GET', 'map'),
  /** What came out of their chats. */
  lines: () => call<Remembered>('GET', 'lines'),
  linesSet: (to: { use?: boolean; old?: boolean }) => call<Remembered>('POST', 'lines', to),
  lineFix: (id: string, text: string) => call<Changed>('PUT', `lines/${id}`, { text }),
  lineForget: (id: string) => call<Changed>('DELETE', `lines/${id}`),
  /** The PDFs there are reading notes on, and whether Meno keeps any. */
  books: () => call<{ on: boolean; books: BookRow[] }>('GET', 'books'),
  booksUse: (use: boolean) => call<{ on: boolean; books: BookRow[] }>('POST', 'books', { use }),
  book: (id: string) => call<BookNotes>('GET', `books/${id}`),
  bookForget: (id: string) => call<Changed>('DELETE', `books/${id}`),
  noteFix: (id: string, text: string) => call<Changed>('PUT', `book-lines/${id}`, { text }),
  noteForget: (id: string) => call<Changed>('DELETE', `book-lines/${id}`),
  /** Shows the place it is about in Preview. */
  noteOpen: (id: string) => call('POST', `book-lines/${id}/open`, {}, false, 60_000),
  practice: () => call<PracticeData>('GET', 'practice'),
  /** Whether there is something to review. */
  review: () => call<{ ready: boolean }>('GET', 'review'),
  outline: (id: string) => call<OutlineData>('GET', `outline/${id}`),
  /** That of the lesson on a page. */
  outlineOf: (page: string) => call<{ id: string }>('POST', 'outline', { page }),
  outlineDo: (id: string, what: 'out' | 'in' | 'write' | 'stop', row?: string) => call<OutlineData>('POST', `outline/${id}/${what}`, row ? { row } : {}, false, 30_000),
  practise: (of: { topic: string } | { name: string } | { review: true }) => call<{ id: string }>('POST', 'practice', of),
  practiceRemove: (topic: string) => call<Changed>('DELETE', 'practice', { topic }),
  sheet: (id: string) => call<Sheet>('GET', `practice/${id}`),
  practiceAnswer: (id: string, question: string, answer: Answer | null, leaving = false) => call('PUT', `practice/${id}`, { question, answer }, leaving),
  practiceCheck: (id: string, answers: Record<string, Answer | null>) => call<Sheet>('POST', `practice/${id}/check`, { answers }),
  practiceAgain: (id: string) => call<Sheet>('POST', `practice/${id}/again`, {}),
  practiceOff: (id: string, question: string, why: OffWhy | null) => call<Sheet>('POST', `practice/${id}/off`, { question, why }),
  warm: (page: string) => call('POST', `warm/${page}`, {}),
  box: (page: string, text: string, on: (e: BoxEvent) => void, more: { scene?: Scene; via?: 'voice'; section?: string; marked?: string; unseen?: boolean; beside?: string; over?: string } = {}) => stream('box', { page, text, ...more }, on),
  waitWhat: (page: string, turn: string, on: (e: BoxEvent) => void) => stream(`turns/${turn}/wait-what`, { page }, on),
  /** What was highlighted in a PDF, answered in a chat of its own. */
  pdf: (what: { quote: string; name: string; path: string; page: number | null; near: { n: number; text: string }[]; again?: boolean }, on: (e: BoxEvent) => void) => stream('pdf', what, on),
  pdfPages: (what: { chat: string; entry: string; page: number | null; near: { n: number; text: string }[] }) => call('POST', 'pdf/pages', what),
  pdfWarm: () => call('POST', 'pdf/warm', {}),
  pdfOpen: (page: string, turn: string) => call('POST', 'pdf/open', { page, turn }),
  cancel: (entry: string) => call('POST', 'box/cancel', { entry }),
  removeTurn: (page: string, turn: string) => call('POST', `turns/${turn}/remove`, { page }),
  state: () => call<AppState>('GET', 'state'),
  models: () => call<Models>('GET', 'models'),
  pickModel: (part: Part, to: Models['all'][number]['id']) => call<Models>('PUT', 'models', { part, to }),
  setState: (s: Partial<AppState>) => call('PUT', 'state', s),
  about: () => call<AboutYou>('GET', 'about'),
  /** Made when there is none yet, so that something can be said there. */
  aboutPage: () => call<AboutYou>('POST', 'about', {}),
  aboutEdit: (row: string, to: { text?: string; level?: Level | null } | null) => call<Changed>('PUT', 'about', { row, ...(to ?? { remove: true }) }),
  personas: (board: string) => call<Personas>('GET', `personas/${board}`),
  personaPick: (board: string, persona: string | null) => call<Personas>('PUT', `personas/${board}`, { persona }),
  /** It answers on that board from then on. */
  personaAdd: (board: string, name: string, text: string) => call<Personas>('POST', 'personas', { board, name, text }),
  personaRemove: (id: string) => call('DELETE', `personas/${id}`),
  /** The folder of theirs that Chat may read in. The first look into one can wait for macOS to ask them. */
  folder: () => call<FolderState | null>('GET', 'folder'),
  foldersIn: (path: string) => call<FolderList>('POST', 'folder/inside', { path }, false, 120_000),
  chooseFolder: (path: string) => call<FolderState | null>('POST', 'folder/choose', { path }, false, 120_000),
  removeFolder: () => call('DELETE', 'folder'),
  bringFile: (path: string) => call<{ page: string; action: string }>('POST', 'folder/bring', { path }, false, 30_000),
  meet: (bring: boolean) => call<{ id: string }>('POST', 'meet', { bring }),
  meetPress: (page: string, what: 'enough' | 'more' | 'save' | 'bring', on: (e: BoxEvent) => void) => stream('meet/press', { page, do: what }, on),
  meetEdit: (page: string, row: string, to: { text?: string; level?: Level | null } | null) => call('POST', 'meet/edit', { page, row, ...(to ?? { remove: true }) }),
  meetAgain: (page: string, row: string) => call('POST', 'meet/again', { page, row }),
  meetUndo: (page: string, step: number) => call('POST', 'meet/undo', { page, step }),
  /** `back`: what was said can be gone back to for a moment. */
  meetLeave: (page: string) => call<{ back: boolean }>('POST', 'meet/leave', { page }),
  meetBack: (page: string) => call('POST', 'meet/back', { page }),
  planOpen: (name: string) => call<{ id: string; had: boolean }>('POST', 'study/open', { name }),
  planGo: (page: string, name: string, on: (e: BoxEvent) => void) => stream('study/go', { page, name }, on),
  planStart: (page: string, on: (e: BoxEvent) => void) => stream('study/start', { page }, on),
  plan: (page: string | null, what: { do: 'aside' } | { do: 'remove'; row: string; idea?: string } | { do: 'apply' | 'not'; turn: string }) => call<Changed | null>('POST', 'study', { page, what }),
  goal: (what: { do: 'show'; id: string | null } | { do: 'rename'; id: string; name: string } | { do: 'away' | 'back' | 'delete'; id: string }) => call<(Changed & { rusty?: boolean }) | null>('POST', 'goals', what),
  /** What has gone rusty in one that was brought back. */
  goalCheck: (page: string, goal: string, on: (e: BoxEvent) => void) => stream('goals/check', { page, goal }, on),
  /** In order, and only once the server knows this tab: "typing" must never arrive after "saved". */
  /** The trace that is open in this tab, which it is told of as it goes on. */
  watch: (trace: string | null): Promise<unknown> => api.tab({ trace }),
  traces: (filter: Filter, q: string, from: number) => call<TraceList>('GET', `traces?${new URLSearchParams({ filter, q, from: String(from) })}`),
  trace: (id: string) => call<Trace>('GET', `traces/${id}`),
  traceText: (id: string, key: string) => call<TraceText>('GET', `traces/${id}/text?key=${encodeURIComponent(key)}`),
  traceRaw: (id: string) => call<unknown>('GET', `traces/${id}/raw`),
  tab: (now: { page?: string | null; dirty?: boolean; trace?: string | null }): Promise<unknown> => (telling = telling.catch(() => {}).then(() => call('POST', `tabs/${TAB}`, now))),
}
/** What was done by hand, in words, and what takes it back. */
export type Changed = { text: string; action: string }
export type Stale = StaleReply
export type Making = Extract<ServerEvent, { type: 'making' }>['pages'][number]

/** The one stream this tab listens to. `restarted` is called when the server is a new one, whose secret this tab lacks. */
export function listen(on: (e: ServerEvent) => void, restarted: () => void): () => void {
  let source: EventSource | null = null
  let timer = 0
  let boot = ''
  const again = (ms: number) => { if (!document.hidden) timer = window.setTimeout(open, ms) }
  const open = () => {
    clearTimeout(timer)
    source?.close()
    source = new EventSource(`/api/events?k=${secret}&tab=${TAB}`)
    source.onmessage = (m) => {
      const e = JSON.parse(m.data as string) as ServerEvent
      if (e.type === 'hello') { if (boot && boot !== e.boot) restarted(); boot = e.boot; known() }
      on(e)
    }
    source.onerror = () => {
      source?.close()
      // A refused stream and a server that is down look the same from here, so ask.
      call('GET', 'state').then(() => { again(300) }, (e: ApiError) => { if (e.code === 'SECRET') restarted(); else again(1000) })
    }
  }
  // A browser allows six connections to one address, and each of these holds one. A tab nobody is looking at lets go of
  // its own, and catches up from the first message when it is shown again.
  const shown = () => { if (document.hidden) { source?.close(); clearTimeout(timer) } else open() }
  document.addEventListener('visibilitychange', shown)
  open()
  return () => { document.removeEventListener('visibilitychange', shown); source?.close(); clearTimeout(timer) }
}
