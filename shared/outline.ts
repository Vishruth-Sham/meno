/** What the screen and the server know of an outline: what the lessons they asked for would cover, before and while they are written. */

/** One part of a lesson and what goes in it there. `none`: it does not apply there, and the words say so. */
export type Cell = { part: string; text: string; none?: true; /** What exactly is taught in it, in order. */ points?: string[]; /** It came with the last change. */ fresh?: true }
/** What one lesson is to be, for whoever writes it. */
export type Plan = { goal: string; /** What it goes into fully, and what it only names. */ depth: string; /** What it is explained with. */ example: string; /** The concepts that it teaches and no other of them does. */ owns?: string; /** What it takes from the ones before it. */ builds: string; /** What it leaves to others. */ leaves: string }
/** `have`: there is a lesson on it already. `waiting`: its turn comes. `stopped`: it stands still, and `why` says what for. */
export type RowState = 'plan' | 'have' | 'waiting' | 'writing' | 'ready' | 'stopped'
export type OutlineRow = { id: string; name: string; group: string; /** What is specific to it, in a line. */ line: string; cells: Cell[]; plan?: Plan; /** The same, when the row is a part of a single lesson. */ points?: string[]; state: RowState; /** What it stands still for. */ why?: string; /** Its lesson, once there is something to read. */ page?: string; /** Which page of it, when the row is a part of one. */ at?: number; /** What the last change did to it. */ fresh?: 'new' | 'changed'; /** It can be taken out. */ off: boolean }
export type OutlineData = {
  id: string; title: string
  /** A single lesson. Its rows are its parts. */
  one: boolean
  plan?: Plan
  /** What each of several is called, such as "exercise". */
  kind: string
  /** What all of them go through. */
  parts: { name: string; fresh?: true }[]
  rows: OutlineRow[]
  /** Close to it, but not in it. `free`: it can come in now. */
  free: boolean
  out: { id: string; name: string }[]
  /** While it is being written or stands still: how much there is of what they asked for. */
  written: { done: number; of: number } | null
  going: boolean
  /** There is something to write. */
  can: boolean
  /** The chat it was made in. Empty for that of a lesson from before there were outlines. */
  chat: string
  /** What it stopped for. */
  why?: string
  /** Writing it costs money. */
  costs?: true
  /** The lesson, when it is a single one. */
  page?: string
}
