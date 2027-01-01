import { useState } from 'react'
import type { Remembered, RememberedLine } from '../shared/api.ts'
import { Words } from './Cards.tsx'
import { Dots } from './Dots.tsx'
import { Close } from './icons.tsx'

export type LineActs = { fix: (id: string, text: string) => void; forget: (id: string) => void; chat: (id: string) => void }
const KIND: Record<RememberedLine['kind'], string> = { covered: 'Covered', clicked: 'It clicked', stuck: 'Stuck', example: 'Example', building: 'Your project', said: 'You said' }
const day = (at: string): string => { const d = new Date(at); return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }) }

/** What came out of their chats on one topic. What does not count any more is there when it is asked for. Each line can be put right, forgotten, or followed back to its chat. */
export function Lines({ lines, acts }: { lines: RememberedLine[]; acts: LineActs }) {
  const [all, setAll] = useState(false), old = lines.filter((l) => l.until).length
  return (<>
    <ul className="recalled">{[...lines.filter((l) => !l.until), ...(all ? lines.filter((l) => l.until) : [])].map((l) => (
      <li key={l.id} className={l.until ? 'was' : undefined}>
        <div>
          <small>{KIND[l.kind]}</small>
          {l.until ? <s>{l.line}</s> : <Words row={{ text: l.line }} onEdit={(text) => acts.fix(l.id, text)} />}
          <span>{day(l.at)}{l.until && `, until ${day(l.until)}`} · <button className="link" title={`Open the chat ${l.chat.name}`} onClick={() => acts.chat(l.chat.id)}>{l.chat.name}</button></span>
        </div>
        <button className="off" aria-label={`Forget ${l.line}`} title="Forget" onClick={() => acts.forget(l.id)}><Close size={12} /></button>
      </li>
    ))}</ul>
    {old > 0 && <button className="link older" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Hide older' : `${old} older`}</button>}
  </>)
}
/** In Settings: all of it, and whether Meno goes by it. */
export function Memory({ data, busy, acts, onUse, onOld }: { data: Remembered; busy: boolean; acts: LineActs; onUse: (on: boolean) => void; onOld: (on: boolean) => void }) {
  const { left, reading } = data.old
  return (
    <>
      <header><h2>Memory from your chats</h2><div role="radiogroup" aria-label="Use memory in replies">{([[false, 'Off'], [true, 'On']] as const).map(([on, says]) => <button key={says} className="pill" role="radio" aria-checked={data.use === on} disabled={busy} onClick={() => { if (on !== data.use) onUse(on) }}>{says}</button>)}</div></header>
      <section aria-label="Memory from your chats">
        <p>{data.use ? 'On: Meno uses these lines and your earlier chats when it replies, teaches, and writes lessons and quizzes.' : 'Off: Meno keeps saving these lines, but does not use them.'}{data.search === 'getting' && ' Search by meaning is getting ready.'}{data.search === 'failed' && ' Search by meaning is not there yet, so Meno goes by words for now and tries again later.'}</p>
        {left > 0 && <p className="old">{reading ? `Reading your older chats, ${left} left.` : `${left} older chat${left === 1 ? ' has' : 's have'} not been read for this. Each takes one short Claude request.`} <button className="pill" disabled={busy} onClick={() => onOld(!reading)}>{reading ? 'Stop' : left === 1 ? 'Read it' : 'Read them'}</button></p>}
        {data.topics.length ? <Dots topics={data.topics} acts={acts} /> : <p>Nothing yet. What came out of a chat is saved here ten minutes after it goes quiet, or when you start a new one.</p>}
      </section>
    </>
  )
}
