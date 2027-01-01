/** What the models that look after the notes are told. */
import { quoted } from '../learn/prompts.ts'
import { prompt } from '../prompts.ts'

const numbered = (tag: string, lines: string[]) => lines.map((l, i) => `${i + 1}. ${quoted(tag, l)}`).join('\n')
const About = prompt('notes/line-about-them')
export const ABOUT = About('instructions')
export const aboutMsg = (lines: string[], text: string) => About('message', { lines: numbered('line', lines) || '(none)', text: quoted('new', text) })

/** Reads a message for what it tells about the person. */
const Memory = prompt('notes/what-they-said-about-themselves')
export const MEMORY = Memory('instructions')
export const memoryMsg = (lines: string[], text: string) => Memory('message', { lines: numbered('line', lines) || '(none)', text: quoted('said', text) })

/** Finds where something was told that is to be forgotten. */
const Traces = prompt('notes/forget-where-it-was-said')
export const TRACES = Traces('instructions')
export const tracesMsg = (fact: string, messages: string[]) => Traces('message', { fact: quoted('fact', fact), messages: numbered('message', messages) })

/** Finds what else tells of a thing that is to be forgotten, when it is not the same fact. */
const Sweep = prompt('notes/forget-what-goes-with-it')
export const SWEEP = Sweep('instructions')
export const sweepMsg = (thing: string, lines: string[], messages: string[]) => Sweep('message', { thing: quoted('thing', thing), lines: numbered('line', lines) || '(none)', messages: numbered('message', messages) || '(none)' })

/** Text a person wrote, in one line. */
const line = (t: string, most: number) => t.replace(/\s+/g, ' ').trim().slice(0, most)

const NewNote = prompt('notes/new-note')
export const NEW_NOTE = NewNote('instructions')
export const newNoteMsg = (subjects: { name: string; pages: string[] }[], fixes: { note: string; wrong: string | null; right: string }[], title: string, note: string) => [
  NewNote('subjects', { subjects: subjects.map((s, i) => `${i + 1}. ${quoted('name', line(s.name, 100))}: ${s.pages.slice(0, 40).map((p) => quoted('page', line(p, 80))).join(' ') || '(empty)'}`).join('\n') || '(none)' }),
  fixes.length ? NewNote('corrections', { fixes: fixes.map((f) => `- ${quoted('note', line(f.note, 300))} belongs in ${quoted('name', f.right)}${f.wrong ? ` and not in ${quoted('name', f.wrong)}` : ''}`).join('\n') }) : '',
  title ? NewNote('name', { title: quoted('title', line(title, 300)) }) : '', NewNote('note', { note: quoted('note', note.length > 6000 ? `${note.slice(0, 4500)}\n…\n${note.slice(-1500)}` : note || '(only the name)') }),
].filter(Boolean).join('\n\n')

export type Place = { n: number; title: string; words: string }

const Shelve = prompt('notes/where-a-lesson-goes')
export const SHELVE = Shelve('instructions')
export const shelveMsg = (subjects: { n: number; name: string; pages: string[] }[], topic: string) => Shelve('message', { subjects: subjects.map((s) => `${s.n}. ${quoted('name', line(s.name, 100))}: ${s.pages.slice(0, 40).map((p) => quoted('page', line(p, 80))).join(' ') || '(empty)'}`).join('\n') || '(none)', topic: quoted('topic', line(topic, 300)) })

const Order = prompt('notes/tidy-by-a-line')
export const ORDER = Order('instructions')
export const orderMsg = (pages: Place[], folders: { name: string; pages: number[] }[], lines: string[], on: number | null, text: string) => Order('message', {
  pages: pages.map((p) => `${p.n}. ${quoted('title', line(p.title, 200) || '(untitled)')} ${quoted('words', line(p.words, 140))}`).join('\n') || '(none)',
  folders: folders.map((f) => `- ${quoted('name', f.name)}: ${f.pages.join(', ')}`).join('\n') || '(none)',
  lines: numbered('line', lines) || '(none)', on: on ?? '(none)', text: quoted('order', text.slice(0, 2000)),
})

const Folders = prompt('notes/group-into-folders')
export const FOLDERS = Folders('instructions')
export const foldersMsg = (pages: Place[], full: { title: string; text: string }[], now: { name: string; pages: number[] }[], ask: string) => [
  Folders('pages', { pages: pages.map((p) => `${p.n}. ${quoted('title', line(p.title, 200) || '(untitled)')} ${quoted('words', line(p.words, 300))}`).join('\n') }),
  ...full.map((f) => Folders('a page in full', { title: quoted('title', f.title), text: quoted('page', f.text) })),
  Folders('folders', { folders: now.map((f) => `- ${quoted('name', f.name)}: ${f.pages.join(', ')}`).join('\n') || '(none)' }), Folders('ask', { ask: quoted('ask', ask.slice(0, 2000)) }),
].join('\n\n')

const Merge = prompt('notes/merge-pages')
export const MERGE = Merge('instructions')
export const mergeMsg = (pages: { title: string; pieces: { n: number; text: string }[] }[], loose: { n: number; text: string }[], ask: string) => [
  ...pages.map((p) => Merge('pieces of a page', { title: quoted('title', p.title || '(untitled)'), pieces: p.pieces.map((x) => `${x.n}. ${quoted('piece', x.text)}`).join('\n') || '(empty)' })),
  loose.length ? Merge('loose pieces', { pieces: loose.map((x) => `${x.n}. ${quoted('piece', x.text)}`).join('\n') }) : '', Merge('ask', { ask: quoted('ask', ask.slice(0, 2000)) }),
].filter(Boolean).join('\n\n')

export const TERMS = prompt('notes/other-words-to-look-for')('instructions')
export const termsMsg = (text: string) => quoted('question', text.slice(0, 1000))

const Quotes = prompt('notes/what-they-wrote')
export const QUOTES = Quotes('instructions')
export const quotesMsg = (question: string, passages: { n: number; title: string; text: string }[]) => Quotes('message', { passages: passages.map((p) => `${p.n}. ${quoted('title', p.title)} ${quoted('passage', p.text)}`).join('\n'), question: quoted('question', question.slice(0, 1000)) })

/** What to give another AI. The answer is pasted into the box. */
export const ASK_ANOTHER = prompt('notes/ask-another-ai')('text to copy')

const Profile = prompt('notes/from-another-ai')
export const PROFILE = Profile('instructions')
export const profileMsg = (lines: string[], paste: string, forgotten: string[] = []) => Profile('message', { lines: numbered('line', lines) || '(none)', forgotten: forgotten.length ? `\n${Profile('forgotten', { rows: forgotten.map((l) => `- ${quoted('line', l)}`).join('\n') })}` : '', paste: quoted('paste', paste.slice(0, 40_000)) })

const BoardNotes = prompt('notes/notes-from-a-whiteboard')
export const NOTES = BoardNotes('instructions')
export const notesMsg = (title: string, digest: string, talk: string) => BoardNotes('message', { title: quoted('title', title), board: quoted('board', digest.slice(0, 40_000)), talk: quoted('talk', talk.slice(0, 20_000)) })
