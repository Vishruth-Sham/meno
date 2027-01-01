/** Stands in for the model that reads a line, in the tests alone: it knows a few wordings by heart. Meno itself has no such list. */

export type Command = 'undo' | 'redo' | 'retake' | 'test_me' | 'wait_what' | 'next' | 'start' | 'teach' | 'lesson' | 'sources' | 'approve' | 'dispute' | 'anyway' | 'patch' | 'later'
  | 'plan' | 'unfair' | 'lucky'
export type Taken = { intent: string; command?: Command; topic?: string; asks?: 'tell' | 'hint'; plainly?: boolean; /** About their own progress or plan. */ own?: boolean; why: string }
export type Where = { open: boolean; recent: boolean }

const PHRASES: [RegExp, Command][] = [
  [/^undo( that)?$/, 'undo'], [/^redo( that)?$/, 'redo'],
  [/^(no,? )?(that|it) was (just )?a note(,? not a question)?$/, 'retake'],
  [/^(please )?(test|quiz) me( (on|about) (this|it|scaling|the lesson|the scaling lesson))?( again| now| please)*$/, 'test_me'],
  [/^wait,? what$/, 'wait_what'],
  [/^(show (me )?|what are )?(the )?sources( (for|of|behind) (this|the)( lesson)?)?$/, 'sources'],
  [/^approve( (this|the))?( lesson)?$/, 'approve'],
  [/^(please )?show it anyway$/, 'anyway'],
  [/^(please )?(patch|improve|expand|extend|fill in) (this|the) (lesson|chapter)( please)?$/, 'patch'],
  [/^((ok(ay)?|so|yes|(i'?m )?ready)[,.!]? )*((the )?next( one| question)?|(give me |ask me )?(a |the )?(next|another|new) (question|one)|what('?s| is) (the )?next( question| one)?|carry on|continue|keep going|((idc|i don'?t care)[, ]*)?((can we|let'?s|just) )*(move on|skip( this| it| that)?( one| question)?|pass))( please)?$/, 'next'],
  // The lesson is meant when no other subject is named.
  [/^((ok(ay)?|so|yes|(i'?m )?ready)[,.!]? )*((i'?m )?ready|start|begin|let'?s (go|start|begin)|(ask me )?(the )?first question|what('?s| is) (the )?first( question| one)?|((can|could) (we|you|u|i) )?(please )?(let'?s )?(start|begin|do|open|take|try|go to)( me)?( with)?( the| a| this| that| your)?( prepared)?( scaling( lesson)?| lesson( on scaling)?))( now| then| please)*$/, 'start'],
  [/^(but )?(that|this|it) (was|is)n'?t fair([,.!;]* (i mis(read|understood)( (that|this|it|the question))?))?$|^(sorry[,.!]? )?i mis(read|understood) (that|this|it|the question)( one)?$/, 'unfair'],
  [/^(and )?i (just |only )?(got lucky|guessed)( (on |with |at )?(that|this|it)( one| question)?)?$|^(that|it) was (just )?(a guess|luck|lucky)$/, 'lucky'],
  [/^(clean this|poke holes in this|turn this into notes|erase your marks|pull up what i drew.*|walk .+ through this)$/, 'later'],
]
/** Asked about their own progress, which code knows. */
const OWN = /^((ok(ay)?|so|hey|and)[,.!]? )*(how am i doing( .{0,30})?|how (ready|far) am i( .{0,30})?|how far have i (come|got|gotten)|am i (ready|on track)( for (the|my|this|it).{0,30})?|am i spending too (long|much).{0,40}|(will|can) i (make it|be ready)( (in|on|by) (time|then|\w+day)| for (the|my|this|it).{0,30})?|what('?s| is| are) my weak.{0,40}|what am i weak(est)? (at|on|in)|what have i forgotten( so far)?|what did (i|we) do (last|this) week|what should i (learn|study|do|work on|practi[sc]e) (next|now|today|tonight)|what do i (learn|study|do|work on|practi[sc]e) (next|today|tonight)|what (should|do|must|can) i (need to |have to )?(re-?check|retest|revise|review)( (now|next|today|first))?|what('?s| is) (due|due for a re-?check|there to re-?check)( (now|today))?|what('?s| is) (my plan|on (today|tonight|this week))|why (is|has) .{2,60} (fading|faded))( now)?$/
const PLAN = /^((the|my) exam (got |was |has )?moved to )/
const HINT = /^((can|could|may) (i|you) (please )?(have|get|give me) |(please )?give me |i need |i want |i'd like )?(a |an |another |one more |the next |any |some )?(small |little )?(hint|clue)s?( please)?$/
const ASKS = /^(what|why|how|when|where|which|who|should|does|do|is|are|can|could|would|will|did)\b/

/** Asks to have something explained, so it is explained. */
export const EXPLAIN = /^((ok(ay)?|so|and|hey|hi)[,.!]? )*((can|could|would|will) you )?(please )?(tell me (more |a bit |something )*about|explain|describe|walk me through|go over)\b/
/** Carry on with what was being said. */
export const CARRY = /^((ok(ay)?|yes|so)[,.!]? )*(carry on|continue|keep going|go on|(tell me )?more)( please)?$/
/** Enough of being taught. Whatever is said otherwise is read by a model. */
export const STOP = /^((ok(ay)?|no|thanks?|thank you|alright|right|well)[,.!]? )*(((that'?s|that is|that will be|this is) )?enough|(that'?s|that is|that will be) (it|all))( (of (this|that|it)|for (now|today|tonight)|thanks?|then))+$|^((ok(ay)?|alright)[,.!]? )*((that'?s|that is) )?enough$|^((ok(ay)?|alright)[,.!]? )*((let'?s|let us|(can|could) (we|you)|please|i want to|i'?d like to) )*(stop|pause)( (here|now|there|it|this|teaching( me)?|for (now|today|tonight)|please))*$|^i'?m done( (here|with (this|that)|for (now|today|tonight)))*$/
/** Said to somebody, and not worth a note. */
const ABOUT_MENO = /^((ok(ay)?|so|hey|hi)[,.!]? )*(what (can|do|does) (you|u|meno|this|it)( app)? (do|teach( me)?|help( me)? with)|how (do|does|can) (i|you|u|this|it|meno)( app)? (use|work)( this| it| meno)?( app| thing)?|what('?s| is) (this|meno|this (app|thing))|what('?s| is) the point of (this|meno)( app| thing)?|who are (you|u)|help( me)?)$/
/** With a question open, these are about that question. */
const ABOUT_IT = /^(help( me)?|what('?s| is) (this|this thing)|(what|how) (do|does|can) (this|it) (do|work))$/
const CHAT = /^((hi+|hey+|hello+|yo+|sup|(yo |hey )?what'?s up|good (morning|evening|afternoon)|thanks?( you)?|thx|ty|ok(ay)?|k|cool|nice|great|lol|haha+|hm+|yea+h?|yep|yes|no|nope|sure|got it|makes sense|i see|bye)[,!.? ]*)*$/
export const plain = (text: string): string => text.trim().toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').replace(/[.!?]+$/, '')
export function byRule(text: string, where: Where): Taken | null {
  const said = plain(text)
  if (/^(just tell me|tell me the answer)$/.test(said)) return where.open ? { intent: 'answer', asks: 'tell', why: 'phrase' } : null
  // With nothing to give a hint on, the next question is asked.
  if (HINT.test(said)) return where.open ? { intent: 'answer', asks: 'hint', why: 'phrase' } : { intent: 'command', command: 'next', why: 'phrase' }
  if (/^(that|this) question (is|was) (just )?wrong\b/.test(said)) return { intent: 'command', command: 'dispute', why: 'phrase' }
  const on = /^(?:please )?(?:test|quiz) me (?:on|about) (?!(?:this|it|scaling|the (?:scaling )?lesson)(?: again| now| please)*$)(.{2,60}?)(?: again| now| please)*$/.exec(said)?.[1]
  // Not the name of a topic.
  const any = !!on && /^(everything|anything|something|whatever|that|these|those|them|all( of (it|them|this))?|what .+|my .+)$/.test(on)
  if (on) return { intent: 'command', command: 'test_me', ...(!any && { topic: on }), why: 'phrase' }
  const phrase = PHRASES.find(([re]) => re.test(said))
  if (phrase && said.length < 80) return { intent: 'command', command: phrase[1], why: 'phrase' }
  const add = /^\s*(?:(?:can|could|would|will) (?:you|u) )?(?:please )?add (.{2,80}?) to (?:this|the) (?:lesson|chapter)(?: please)?[.!?]*\s*$/i.exec(text.replace(/\s+/g, ' '))?.[1]
  if (add && !/^(((this|that|it|these|those|them|more|something|anything)$)|(my|our|an?|some|the|this|that|these|those) (own )?(\w+ )?notes?\b|(my|our|notes?)\b)/i.test(add)) return { intent: 'command', command: 'patch', topic: add, why: 'phrase' }
  const [, make, named] = /^(?:(?:ok(?:ay)?|so|hey),? )?(?:(?:can|could|would|will) (?:you|u|we) )?(?:please )?(?:teach me|((?:make|write|create|give|start|do)(?: me| us)? a lesson (?:on|about|for))) (?:about )?(.{2,60}?)(?: then| now| again| please)*$/.exec(said) ?? []
  // Only the plain cases. Whatever has more in it is read by a model, which goes by what is meant.
  const topic = named && !/^(this|that|it|these|those|them|more|again|something|anything|everything|how|why|what|to|a|an|some|my|your)\b|^(one|all|both)( of .+)?$|^(the )?(first|second|third|fourth|fifth|next|last|other|same|rest)( (one|ones|thing|topic|subject|part|step|of .+))?$|[,;:]|\blessons?\b/.test(named) ? named : undefined
  const command = make ? 'lesson' : 'teach'
  // Neither is ever an answer to the open question, which stays open.
  if (OWN.test(said)) return { intent: 'question', own: true, why: 'their progress' }
  if (PLAN.test(said)) return { intent: 'command', command: 'plan', why: 'plan' }
  if (where.open && where.recent) {
    // Asking for another subject, or what Meno is, is never an answer to its question.
    if (topic) return { intent: 'command', command, topic, why: 'phrase' }
    if (ABOUT_MENO.test(said) && !ABOUT_IT.test(said)) return { intent: 'question', plainly: true, why: 'about Meno' }
    return { intent: 'answer', why: 'open question' }
  }
  if (ABOUT_MENO.test(said)) return { intent: 'question', plainly: true, why: 'about Meno' }
  if (CHAT.test(said)) return { intent: 'chat', why: 'chat' }
  if (topic) return { intent: 'command', command, topic, why: 'phrase' }
  const one = text.trim()
  if (ASKS.test(said) && /^[^.!?\n:]+\?$/.test(one) && !/\b(i|my|me|i'm|i've)\b/.test(said.replace(/^(should|when should|how should|why should|what should|which .+ should) i\b/, ''))) return { intent: 'question', why: 'question' }
  return null
}

const DO: Partial<Record<Command, string>> = { test_me: 'test', next: 'next', start: 'start', wait_what: 'simpler', sources: 'sources', approve: 'approve', anyway: 'anyway', patch: 'add', dispute: 'wrong_question', unfair: 'fair', lucky: 'lucky', retake: 'was_note', plan: 'plan' }
/** The same as the reader of lines gives it. */
export function readLine(text: string): Record<string, unknown> | null {
  const said = plain(text), command = (what: string, topic?: string) => ({ intent: 'command', do: what, ...(topic && { topic }), confidence: 0.9 })
  if (STOP.test(said)) return { intent: 'chat', stop: true, confidence: 0.9 }
  if (CARRY.test(said)) return command('more')
  if (/^forget (that|about) /.test(said)) return command('organise')
  if (/^(?:please )?(?:(?:open|add|start|make|give me|new)(?: me)? )?(?:a |an |the )?(?:new |empty |blank )?(?:whiteboard|board|drawing)(?: here)?$|^let me draw$/.test(said)) return command('blank')
  if (/^(?:(?:ok(?:ay)?|so|now)[, ]+)?(?:(?:can|could|would|will) you )?(?:please )?(?:draw|sketch)\b/.test(said)) return command('draw')
  if (/^what (should|can|do|could) i (ask|tell) (chat ?gpt|claude|gemini|it|(the |an)?other ai)/.test(said)) return command('ask_another')
  if (/^(what do you (know|remember)|what have you (saved|kept)) about me$/.test(said)) return command('about_page')
  const find = /^search (?:my notes for|my notes|for|:) ?(.{1,200})$/.exec(said)?.[1]
  if (find) return command('search', find)
  if (/\b(belongs? (in|with|to|under)|goes in|should (be|go|have gone) (in|under|to))\b/.test(said) || /^merge /.test(said)) return command('organise')
  if (/^(what|where|when|show me|did|find)\b.*\b(i (ever )?(write|wrote|written|note|put)|my (own )?notes)\b/.test(said)) return { intent: 'question', own: true, notes: true, confidence: 0.9 }
  const r = byRule(text, { open: false, recent: false })
  if (!r) return EXPLAIN.test(said) ? { intent: 'question', tell: true, confidence: 0.9 } : null
  if (r.command === 'teach' || r.command === 'lesson') return { intent: r.command, topic: r.topic, confidence: 0.9 }
  const on = r.command === 'test_me' ? /\b(?:test|quiz|ask) me (?:on|about) (.+)$/.exec(said)?.[1] : undefined
  if (on && !/^(this|that|everything|all|what|my)\b/.test(on)) return command('test', on)
  if (r.command) return DO[r.command] ? command(DO[r.command]!, r.topic) : { intent: 'command', do: 'other', confidence: 0.9 }
  // Which idea a question is about is for the usual stand-in to say.
  return r.intent === 'question' && !r.own && !r.plainly ? null : { intent: r.intent, ...(r.own && { own: true }), ...(r.plainly && { lookup: true }), confidence: 0.9 }
}
/** What the marker of answers makes of a line that is none. */
export function notAnAnswer(text: string): string | null {
  const said = plain(text), r = byRule(text, { open: true, recent: true })
  if (r?.asks) return r.asks === 'hint' ? 'hint' : 'tell_me'
  if (STOP.test(said)) return 'stop'
  if (r?.command === 'next' || CARRY.test(said)) return 'next'
  if (r?.command === 'wait_what') return 'simpler'
  return r && r.intent !== 'answer' ? 'off_topic' : readLine(text)?.do === 'draw' ? 'off_topic' : null
}
