/** What Meno may do next. The first row that matches wins. The teacher only words the move. */
import type { Move, State, Verdict } from './types.ts'

export type Situation = {
  verdict: Verdict
  assertive: boolean
  /** The first reply to a test: a case, or a check. */
  first: boolean
  test: boolean
} & Pick<State, 'hints' | 'noAttempts' | 'asked' | 'asides'>

const nextHint = (s: Situation): Move => (s.hints === 0 ? 'hint_1' : 'hint_2')
export const ROWS: { name: string; when: (s: Situation) => boolean; move: (s: Situation) => Move }[] = [
  { name: 'just tell me', when: (s) => s.verdict === 'tell_me', move: () => 'tell' },
  { name: 'side question', when: (s) => s.verdict === 'aside', move: () => 'aside' },
  { name: 'off topic', when: (s) => s.verdict === 'off_topic', move: () => 'reroute' },
  { name: 'right', when: (s) => s.verdict === 'right', move: () => 'confirm' },
  { name: 'both hints used', when: (s) => s.hints >= 2, move: () => 'ladder_tell' },
  { name: 'asks for a hint', when: (s) => s.verdict === 'hint', move: nextHint },
  { name: 'no idea, first reply to a test', when: (s) => s.verdict === 'no_attempt' && s.test && s.first, move: nextHint },
  { name: 'no idea yet', when: (s) => s.verdict === 'no_attempt' && s.noAttempts === 0 && s.hints === 0, move: () => 'ask_back' },
  { name: 'certain and wrong', when: (s) => s.verdict === 'wrong' && s.assertive && s.hints === 0 && !s.asked && !s.test, move: () => 'ask_reason' },
  { name: 'not there yet', when: () => true, move: nextHint },
]
export const nextMove = (s: Situation): Move => ROWS.find((r) => r.when(s))!.move(s)

/** Moves that must not give anything away. */
export const HOLDS: ReadonlySet<Move> = new Set<Move>(['ask_back', 'ask_reason', 'hint_1', 'hint_2', 'aside', 'smaller'])
export const isHint = (m: Move): m is 'hint_1' | 'hint_2' => m === 'hint_1' || m === 'hint_2'

/** A session that has been hard going takes smaller steps from then on. */
export const easy = (s: State): boolean => s.gaveUp >= 2 || s.restarts >= 2
/** The state after a move, before anything is asked next. */
export function after(s: State, move: Move, verdict: Verdict | null): State {
  return {
    ...s,
    hints: isHint(move) ? s.hints + 1 : s.hints,
    noAttempts: s.noAttempts + Number(verdict === 'no_attempt'),
    asked: s.asked || move === 'ask_reason',
    asides: s.asides + Number(move === 'aside' || move === 'aside_fixed'),
    gaveUp: s.gaveUp + Number(move === 'ladder_tell' || move === 'tell'),
    restarts: s.restarts + Number(move === 'restart' || move === 'smaller'),
  }
}
export const open = (s: State, exercise: string | null): State => ({ ...s, now: exercise, hints: 0, noAttempts: 0, asked: false, asides: 0 })
