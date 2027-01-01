/** What Meno is told when it is asked something on a whiteboard. */
import { joined, named, type Named } from '../traces/record.ts'
import type { Profile, Scene } from '../../shared/board/ask.ts'
import { quoted } from '../learn/prompts.ts'
import { prompt } from '../prompts.ts'

const Board = prompt('whiteboard/whiteboard'), Words = prompt('whiteboard/the-board-in-words')
export const BOARD = Board('instructions')

const r = (b: { x: number; y: number; w: number; h: number }) => [b.x, b.y, b.w, b.h].map(Math.round)
/** The board as it stands, in as few words as it takes: every one of them delays the first mark. */
export function sceneText(s: Scene): string {
  return [
    Words('view', { view: JSON.stringify(r(s.view)) }),
    Words('pointed', { sure: s.meant ? '' : ` ${Words('only the cursor')}`, pointed: JSON.stringify(s.pointed) }),
    Words('pointer', { pointer: s.pointer ? JSON.stringify([Math.round(s.pointer.x), Math.round(s.pointer.y)]) : 'none' }),
    s.ring ? Words('ring', { ring: JSON.stringify(r(s.ring)) }) : '',
    s.marks?.length ? Words('your marks', { marks: JSON.stringify(s.marks.map((m) => (m.op === 'number' ? { number: m.n, on: m.id } : { circle: m.ids }))) }) : '',
    Words('recent', { recent: JSON.stringify(s.recent) }),
    Words('items', { omitted: s.omitted ? ` ${Words('more left out', { count: s.omitted })}` : '' }),
    ...s.items.map((i) => JSON.stringify(i).replaceAll('<', '‹')),
    Words('free', { free: JSON.stringify(s.free.map(r)) }),
    s.image ? Words('picture', { world: JSON.stringify(r(s.image.world)), width: s.image.width, height: s.image.height }) : '',
  ].filter(Boolean).join('\n')
}
export const boardParts = (mode: Profile, said: string, s: Scene, notes: string, before: string | null, them = '', files = '', time = ''): Named =>
  named([['mode', Board('mode', { mode })], ['time', time], ['about_you', them], ['files', files], ['page', notes && Board('notes', { notes: quoted('notes', notes) })], ['said_before', before && Board('so far', { before: quoted('before', before) })], ['board', sceneText(s)], ['user_message', quoted('said', said)]], '\n')
export const boardMsg = (...a: Parameters<typeof boardParts>): string => joined(boardParts(...a))

const Sort = prompt('whiteboard/what-a-line-wants')
export const SORT = Sort('instructions')
export const sortMsg = (entry: string, digest: string, ideas: { id: string; statement: string }[], before: string | null, open: string | null = null) =>
  Sort('message', { board: quoted('board', digest || '(empty)'), ideas: ideas.map((i) => `- ${i.id}: ${i.statement}`).join('\n') || '(none)', open: open ? `${Sort('open question', { question: open })}\n` : '', before: before ? `${Sort('just before', { words: quoted('before', before) })}\n` : '', entry: quoted('entry', entry) })

const Persona = prompt('whiteboard/persona')
/** What the one who answers is told, and whoever sorts the lines, on a board that has a persona. */
export const boardAs = (persona: string): string => `${BOARD}\n\n${Persona('who answers', { persona: persona.replace(/<(?=\s*\/?\s*persona)/gi, '‹') })}`
export const SORT_AS = Persona('sorting')
export type Line = { me: boolean; at: number; words: string }
/** All that was said with a persona, up to `most` letters of it, the newest ones. */
export function sessionText(lines: Line[], most: number): string | null {
  const out: string[] = [], first = lines[0]?.at ?? 0
  let left = most
  for (const l of [...lines].reverse()) {
    const row = Persona('a line before', { at: Math.floor((l.at - first) / 60_000), who: Persona(l.me ? 'them' : 'you'), words: l.words })
    if ((left -= row.length) < 0) { out.push(Persona('earlier is left out')); break }
    out.push(row)
  }
  return out.reverse().join('\n') || null
}
export const timeText = (minutes: number): string => Persona('time', { minutes })

const Holes = prompt('whiteboard/holes')
export const HOLES = Holes('instructions')
export const findMsg = (s: Scene, notes: string, them = '') => [them, notes && Holes('notes', { notes: quoted('notes', notes) }), sceneText(s), Holes('find')].filter(Boolean).join('\n')
export const replyMsg = (s: Scene, hole: string, talk: string[], reply: string, them = '') => `${them && `${them}\n`}${sceneText(s)}\n${Holes('hole', { hole })}\n${talk.length ? `${Holes('said about it', { talk: quoted('before', talk.join('\n')) })}\n` : ''}${Holes('reply', { reply: quoted('reply', reply) })}`
