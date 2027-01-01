/** What Meno is told on the Chat page, where it answers anything and does things in the notebook. The words stand in prompts/chat/. */
import { DIAGRAM, quoted } from '../learn/prompts.ts'
import { prompt } from '../prompts.ts'

const Chat = prompt('chat/chat')
export const CHAT = Chat('instructions', { what_it_is_given: Chat('without earlier chats') })

/** The box on the page About you. It has the few tools that this page is about. */
export const ABOUT = prompt('chat/about-you')('instructions')

/** The same chat, begun while they read a lesson. There, and in no other, it explains in short and never quizzes. */
export const BESIDE_LESSON = `${prompt('chat/beside-a-lesson')('rules')}\n`

export const MAY_DRAW = prompt('chat/diagrams')('when it may draw', { diagram: DIAGRAM })

/** The same while they let Meno use what came out of earlier chats. */
export const RECALLING = `${Chat('instructions', { what_it_is_given: Chat('with earlier chats') })}\n\n${Chat('added with earlier chats')}`
/** What they say now tells something about them, which is kept beside the reply. */
const Message = prompt('chat/message')
export const KEPT = {
  about_me: Message('kept beside the reply'),
}

export const NAMER = prompt('chat/name-a-chat')('instructions')
export const namerMsg = (said: string) => quoted('chat', said.slice(0, 3000))

export const GO_ON = (name: string) => Message('they pressed learn', { name: quoted('name', name) })
