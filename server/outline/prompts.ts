/** What the one is told who works out what lessons will cover, and who changes that. */
import { quoted } from '../learn/prompts.ts'
import { prompt } from '../prompts.ts'

const RULES = prompt('lessons/outline-rules')('rules')

const Outline = prompt('lessons/outline'), Change = prompt('lessons/outline-change')
const COVERS = Outline('what covers holds')

export const OUTLINE = Outline('instructions', { rules: RULES, covers: COVERS })

export const CHANGE = Change('instructions', { rules: RULES })

export const outlineMsg = (x: { what: string; count: number | null; who: string; past: string; chat: string; lessons: string }): string => [
  x.who && Outline('who it is for', { who: x.who }), x.past, x.lessons ? Outline('their lessons', { lessons: x.lessons }) : Outline('no lessons'),
  x.chat && Outline('the chat so far', { chat: quoted('chat', x.chat) }), Outline('what they want made', { what: quoted('what', x.what), count: x.count ? `\n${Outline('how many', { number: x.count })}` : '' }),
].filter(Boolean).join('\n\n')
export const changeMsg = (x: { outline: string; change: string; chat: string; lessons: string }): string => [
  x.lessons ? Outline('their lessons', { lessons: x.lessons }) : '', x.chat && Outline('the chat so far', { chat: quoted('chat', x.chat) }), Change('the outline now', { outline: quoted('outline', x.outline) }), Change('what they want different', { what: quoted('what', x.change) }),
].filter(Boolean).join('\n\n')
