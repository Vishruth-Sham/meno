/** What the teacher and those around it are told. The words stand in prompts/teacher/. Raise VERSION with any change of them: it is saved on every graded line. */
import { prompt } from '../prompts.ts'
import type { Exercise, Idea, Move } from './types.ts'

export const VERSION = 'phase12@1'
const list = (a: { id: string; text: string }[]) => (a.length ? a.map((p) => `- ${p.id}: ${p.text}`).join('\n') : '(none)')
const dashed = (a: string[]) => `- ${a.join('\n- ')}`
/** The learner's words, closed off so that nothing in them can end the block early. */
export const quoted = (tag: string, text: string) => `<${tag}>${text.replaceAll('<', '‹')}</${tag}>`

/** How a diagram is written. For whoever writes a lesson, and for the teacher where it explains. */
export const DIAGRAM = prompt('shared/diagram')('how a diagram is written')

const Grader = prompt('teacher/mark-an-answer')
export const GRADER = Grader('instructions')
export const graderMsg = (ex: Exercise, later: { id: string; text: string }[], before: string, reply: string) =>
  Grader('message', { question: ex.prompt, essential: list(ex.rubric.essential), extra: list([...ex.rubric.extra, ...later]), wrong: list(ex.rubric.wrong), before, reply: quoted('reply', reply) })

const Teacher = prompt('teacher/teacher')
export const TEACHER = Teacher('instructions')
export const MOVES: Record<Exclude<Move, 'aside_fixed' | 'reroute' | 'unread' | 'next' | 'debrief' | 'drop'> | 'direct' | 'chat' | 'again', string> = {
  ask_back: Teacher('move: ask_back'),
  ask_reason: Teacher('move: ask_reason'),
  hint_1: Teacher('move: hint_1'),
  hint_2: Teacher('move: hint_2'),
  smaller: Teacher('move: smaller'),
  restart: Teacher('move: restart'),
  again: Teacher('move: again'),
  aside: Teacher('move: aside'),
  confirm: Teacher('move: confirm'),
  ladder_tell: Teacher('move: ladder_tell'),
  tell: Teacher('move: tell'),
  direct: Teacher('move: direct'),
  chat: Teacher('move: chat'),
}

const Guard = prompt('teacher/check-a-held-reply')
export const GUARD = Guard('instructions')
export const guardMsg = (question: string, withheld: string[], said: string, reply: string) => Guard('message', { question, withheld: dashed(withheld), said: quoted('said', said), reply: quoted('reply', reply) })

/** An explanation is meant to explain, so it is only asked whether it states what a later question is about. */
const Watch = prompt('teacher/check-an-explanation')
export const WATCH = Watch('instructions')
export const watchMsg = (withheld: string[], text: string) => Watch('message', { withheld: dashed(withheld), text: quoted('text', text) })

const Router = prompt('teacher/what-a-line-wants')
export const ROUTER = Router('instructions')
export const routerMsg = (entry: string, page: string, ideas: Idea[], open: string | null, before: string | null = null) =>
  Router('message', { title: quoted('title', page.replace(/\s+/g, ' ') || '(untitled)'), ideas: ideas.map((i) => `- ${i.id}: ${i.statement}`).join('\n') || '(none)', open: open ? `${Router('open question', { question: open })}\n` : '', before: before ? `${Router('just before', { words: quoted('before', before) })}\n` : '', entry: quoted('entry', entry) })

const Same = prompt('teacher/same-idea')
export const IDENTITY = Same('instructions')
export const identityMsg = (statement: string, ideas: Idea[]) => Same('message', { statement, ideas: ideas.map((i) => `- ${i.id}: ${i.statement}`).join('\n') })

export const CHAIN = prompt('teacher/work-it-out')('instructions')

/** For a subject they want to be taught in the conversation. It has the form of a chain, and code takes them through it in the same way. */
/** “Teach me”: explained at once, for this person. COURSE is for who asks to be asked. */
const Explain = prompt('teacher/teach-me')
export const EXPLAIN = Explain('instructions')
export const explainMsg = (topic: string, said: string, o: { who: string[]; before: string; page?: string | null; small?: boolean; more?: string }) => [
  ...o.who, o.before ? Explain('so far', { before: o.before }) : '', o.page ? Explain('what is in front of them', { page: quoted('page', o.page) }) : '',
  o.small ? Explain('length above a whiteboard') : '', o.more ?? '',
  topic ? Explain('the subject', { topic: quoted('topic', topic) }) : Explain('no subject was named'), Explain('they say now', { words: quoted('learner', said) })].filter(Boolean).join('\n\n')

const Course = prompt('teacher/teach-me-by-asking')
export const COURSE = Course('instructions')
export const courseMsg = (topic: string, said: string, o: { before?: string | null; page?: string | null; had?: string[]; card?: string }) => [
  o.card ?? '', o.before ? Course('so far', { before: quoted('before', o.before) }) : '', o.page ? Course('what is in front of them', { page: quoted('page', o.page) }) : '',
  o.had?.length ? Course('steps they have had', { steps: quoted('had', o.had.map((x) => `- ${x}`).join('\n')) }) : '', topic ? Course('the subject', { topic: quoted('topic', topic) }) : Course('no subject was named'), quoted('learner', said)].filter(Boolean).join('\n\n')

const Match = prompt('teacher/is-there-a-lesson')
export const MATCH = Match('instructions')
export const matchMsg = (topic: string, lessons: { title: string; ideas: string[] }[]) => Match('message', { lessons: lessons.map((l, i) => `${i + 1}. ${quoted('title', l.title)}${l.ideas.length ? ` It teaches: ${l.ideas.slice(0, 12).join('; ')}` : ''}`).join('\n'), topic: quoted('topic', topic) })

/** The hints of a chain made on the spot are read once before one can be shown as it stands. */
const Proof = prompt('teacher/check-hints')
export const PROOF = Proof('instructions')
export const proofMsg = (points: string[], lines: string[]) => Proof('message', { points: dashed(points), lines: lines.map((l, i) => `${i + 1}. ${l}`).join('\n') })
/** What is asked when a prepared line may not be used. True of any question, and it gives nothing away. */
export const PLAIN = { ask_back: 'What do you already know about this?', hint_1: 'Which part of this can you already explain?', hint_2: 'Say it for one small example of your own. What happens there, step by step?', smaller: 'What is the first thing you are unsure of here?' }

export const PRAISE = /\b(great|good|nice|excellent|amazing|awesome|fantastic|brilliant|perfect) (job|work|question|thinking|answer|point|one|catch|instinct)\b|\b(well done|proud|amazing|awesome|fantastic|brilliant)\b|\bperfect[.!]|\bthe learner(['’]s\b| (says?|said|asks?|asked|seems?|wants?|has)\b)/i
/** Handed to the teacher with a move that explains, never while something is held back, and not to somebody who wants no pictures. */
export const MAY_DRAW = prompt('teacher/diagrams')('when it may draw', { diagram: DIAGRAM })
/** The moves that explain. */
export const DRAWS: ReadonlySet<string> = new Set(['direct', 'confirm', 'tell', 'ladder_tell'])
