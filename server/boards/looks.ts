/** The files of theirs that may be read for what is asked on a whiteboard: those about them, and those in the folder they chose. It only reads. */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { Step } from '../../shared/api.ts'
import { aboutWords, changedSince, folderWords, nameOf, readIn, type FilesRead } from '../chat/files.ts'
import { Steps } from '../chat/steps.ts'
import { newJob, toolsFor, type Hands, type Job } from '../chat/tools.ts'
import type { Did, Gateway } from '../learn/gateway.ts'
import { quoted } from '../learn/prompts.ts'
import type { BoardTurn } from './asks.ts'
import { prompt } from '../prompts.ts'

const Board = prompt('whiteboard/whiteboard')

/** What was looked at for one ask, as it goes on. */
export type Look = { on: unknown; did: (d: Did) => void; over: (how: 'stopped' | 'failed') => void; kept: () => { steps?: Step[]; bits?: FilesRead[] } }

export class Looks {
  /** Whose tool it is, also when another ask has begun before the tool is done. */
  private readonly jobs = new AsyncLocalStorage<Job>()
  constructor(private readonly h: Hands, models: Gateway) {
    models.tools.board = toolsFor(h, () => this.jobs.getStore()!, 'board').map((t) => ({ ...t, run: async (args, not, on) => {
      const now = on as { job: Job; files: boolean } | undefined
      if (!now || now.job.t.signal.aborted) { not?.(); return 'They stopped this. Do nothing more.' }
      if (!now.files) { not?.(); return 'Their files cannot be read from here. They can ask in Chat.' }
      return this.jobs.run(now.job, () => t.run(args, not))
    } }))
  }
  /** What is known of their files before one is looked at, and which were read for what was said here before. */
  async words(t: BoardTurn): Promise<string> {
    if (!t.files) return Board('files cannot be read here')
    const { folder, theirs, files } = this.h
    const before = files.turns(t.page).filter((u) => !u.removed && u.entry !== t.entry).slice(-6).flatMap((u) => (u.bits ?? []).filter((b): b is FilesRead => b.kind === 'files')), other = await changedSince(folder, theirs, before)
    const read = [...new Set(before.flatMap((b) => b.files.map((f) => `${quoted('file', nameOf(b, f, theirs))}${other(b, f) ? Board('a file has changed since') : ''}`)))]
    return [aboutWords(theirs), folderWords(folder), read.length ? Board('files read before', { files: read.join('; ') }) : ''].filter(Boolean).join('\n')
  }
  begin(t: BoardTurn): Look {
    const { folder, theirs } = this.h
    const job = newJob(t), steps = new Steps({ page: () => null, subject: () => null, folder: () => folder.chosen()?.name ?? null, about: (x) => (x === undefined ? theirs.count() > 0 : theirs.byName(x.replace(/^Files about them\//, ''))?.name ?? null) })
    let last: Step[] = []
    const show = (all: Step[]) => { last = all; if (all.length) t.emit({ type: 'steps', steps: all }) }
    return {
      on: { job, files: t.files },
      did: (d) => { if (t.signal.aborted || !t.files) return; steps.take(d, 0); show(steps.list()) },
      over: (how) => { show(steps.list(how)) },
      kept: () => { const bits = readIn(job.read); return { ...(last.length && { steps: last }), ...(bits.length && { bits }) } },
    }
  }
}
