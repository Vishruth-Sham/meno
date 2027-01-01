/**
 * A board keeps its colours as they look on white. On screen the two inks follow the background Meno is set to. In a
 * picture for a model they stay as they are, so it sees the same board whatever that setting is.
 */
import { AGENT_INK, USER_INK } from './commands.ts'
import { FILL } from './drawing.ts'

let paper = false
/** Draw as on white paper while `fn` runs. */
export function onPaper<T>(fn: () => T): T {
  const was = paper
  paper = true
  try { return fn() } finally { paper = was }
}
/** Colours to draw with. The first is the ink of the page. */
export const INKS = [{ name: 'Black', ink: USER_INK, fill: '#EAECEF' }, { name: 'Red', ink: '#C92A2A', fill: '#FBE3E3' }, { name: 'Orange', ink: '#C2571A', fill: '#FCE9DC' }, { name: 'Green', ink: '#2B7A3E', fill: '#DDF0E2' }, { name: 'Purple', ink: '#6B46B0', fill: '#EAE3F7' }] as const
const SCREEN: Record<string, string> = { [USER_INK.toLowerCase()]: 'var(--ink)', [AGENT_INK.toLowerCase()]: 'var(--meno)', [FILL.toLowerCase()]: 'var(--wash)', ...Object.fromEntries(INKS.flatMap((c, i) => [...(i ? [[c.ink.toLowerCase(), `var(--ink-${c.name.toLowerCase()})`]] : []), [c.fill.toLowerCase(), `var(--fill-${c.name.toLowerCase()})`]])) }
export const ink = (c: string): string => (paper ? c : SCREEN[c.toLowerCase()] ?? c)
export const tint = ink
