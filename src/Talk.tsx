import { Fragment, useEffect, useRef } from 'react'
import type { Step, Talk } from '../shared/api.ts'
import { pieces } from '../shared/math.ts'
import { Cards, Dids, Pasted, type Acts } from './Cards.tsx'
import { Close } from './icons.tsx'
import { Beside, Working } from './Mark.tsx'
import { shown } from '../shared/table.ts'
import { spoken } from '../shared/diagram.ts'
import { Steps } from './Steps.tsx'
import { Said } from './Words.tsx'

/** A reply on its way. `entry` is null until what was typed has been kept. */
export type Live = { key: number; page: string; entry: string | null; section?: string | null; thread: string | null; parts: string[]; steps: Step[]; writing: boolean; /** The reply is there, and only has to take its place. */ over?: boolean; /** What they said, for as long as it has not been kept. */ words: string; /** They highlighted something on the same spot before. */ before?: { chat: string; at: string; line: string } }

/** What is seen of a reply on its way. As long as no word of it is there, and after each step, a line says that it goes on. */
function goingOn(l: Live): Step[] {
  const steps = l.steps.filter((s) => s.state !== 'on' || l.parts.length <= s.at), last = steps.at(-1)
  return l.over || steps.some((s) => s.state === 'on') || l.parts.length > (last?.at ?? 0) ? steps : [...steps, { text: 'Thinking', state: 'on', at: l.parts.length }]
}

export function Tested({ rows }: { rows: Talk['tested'] }) {
  return (
    <section className="tested">
      <h2>Tested</h2>
      <ul>{rows.map((r) => <li key={r.idea}>{r.label}<span>{r.result}</span></li>)}</ul>
    </section>
  )
}

export function Sees({ rows }: { rows: Talk['sees'] }) {
  return (
    <section className="tested sees">
      <h2>What Meno sees</h2>
      <ul>{rows.map((r) => <li key={r.label}>{r.label}<span>{r.result}</span></li>)}</ul>
    </section>
  )
}

/** For reading aloud: the formula without its marks. */
const aloud = (t: string) => shown(spoken(t)).map((b) => (b.kind === 'table' ? [b.table.head, ...b.table.rows].map((r) => r.join(', ')).join('. ') : b.kind === 'list' ? b.items.join('. ') : b.text)).map((x) => pieces(x).map((p) => p.text).join('')).join(' ')

export function Threads({ chat = false, onTrace, traced, acts, talk, live, onWait, onRemove, onUndo, onOpen }: { /** Theirs on the right in a bubble, Meno's beside the mark. All of it is one conversation. */ chat?: boolean; /** What can be done to what stands with the replies. */ acts?: Acts; onUndo?: (entry: string) => void; /** Opens the trace of a reply. Only while there are any. */ onTrace?: ((entry: string) => void) | undefined; /** Whose trace is open. */ traced?: string | null; onOpen?: (page: string, words: string) => void; talk: Talk | null; live: Live[]; onWait: (turn: string) => void; onRemove: (turn: string) => void }) {
  const end = useRef<HTMLDivElement>(null)
  /** Replies that arrived while this page was open, the newest last. Only they fade in. */
  const arrived = useRef(new Set<string>())
  for (const l of live) if (l.entry) arrived.current.add(l.entry)
  /** Whether the reply is kept in view. Sending something starts it, and scrolling away ends it. */
  const follow = useRef<false | 'reply' | 'end'>(false)
  useEffect(() => {
    const box = end.current?.closest('.scroll')
    const off = () => { follow.current = false }
    box?.addEventListener('wheel', off, { passive: true })
    box?.addEventListener('touchmove', off, { passive: true })
    // Something else on the page has been brought into view.
    box?.addEventListener('stay', off)
    // In a chat, whoever goes up reads on there, and whoever comes back to the end follows again.
    let was = 0
    const moved = () => {
      const down = box!.scrollTop > was
      was = box!.scrollTop
      // It may have grown by a line or two while they were on their way.
      if (down && !follow.current && box!.scrollHeight - was - box!.clientHeight < 100) follow.current = 'end'
    }
    if (chat) box?.addEventListener('scroll', moved, { passive: true })
    return () => { box?.removeEventListener('wheel', off); box?.removeEventListener('touchmove', off); box?.removeEventListener('stay', off); box?.removeEventListener('scroll', moved) }
  }, [chat])
  const sent = live.at(-1)?.key
  useEffect(() => { if (sent !== undefined) follow.current = 'reply' }, [sent])

  const latest = [...arrived.current].at(-1)
  const reply = talk?.threads.flatMap((t) => t.turns).find((u) => u.by === 'meno' && u.entry === latest)
  const moving = `${live.map((l) => `${l.entry} ${chat ? `${l.parts.join('').length} ${l.steps.length}` : l.parts.length}`).join()} ${reply?.id}`
  // Nothing moves on a page that was only opened, or under someone who is writing in it.
  useEffect(() => {
    if (!follow.current || document.activeElement?.closest('.cm-editor')) return
    if (follow.current === 'end') { end.current?.scrollIntoView({ block: 'end' }); return }
    const at = latest ? [...document.querySelectorAll(`[data-entry="${latest}"]`)].at(-1) : null
    const to = at?.classList.contains('by-meno') ? at : end.current
    if (!to) return
    const tall = to.closest('.scroll')?.clientHeight ?? 0
    // In a chat one that has filled the screen stays where it is, and they read on from its beginning.
    if (chat && at === to && to.clientHeight + 48 > tall && live.length && to.getBoundingClientRect().top <= 48) return
    // One too long for the screen is read from its beginning.
    to.scrollIntoView({ block: to.clientHeight + (chat ? 48 : 200) > tall ? 'start' : 'end' })
  }, [moving, latest]) // eslint-disable-line react-hooks/exhaustive-deps -- `moving` says all there is to know about `live`.

  const kept = (talk?.threads ?? []).map((t) => ({ id: t.id, turns: t.turns.filter((u) => u.text.length || (acts && u.bits?.length)).map((u) => ({ ...u, saved: true })) }))
  const threads = chat ? [{ id: 'chat', turns: kept.flatMap((t) => t.turns) }] : kept
  const answered = new Set(threads.flatMap((t) => t.turns.flatMap((u) => (u.by === 'meno' && u.entry ? [u.entry] : []))))
  const waiting = live.filter((l) => !l.entry || !answered.has(l.entry) || (chat && !l.over && l.steps.some((s) => s.state === 'on')))
  for (const l of waiting) {
    if (chat) {
      // What they said is there at once, and so is the place of the reply.
      const t = threads[0]!, mine = l.entry ? t.turns.findLastIndex((u) => u.entry === l.entry) : -1
      const blank = { section: null, entry: l.entry, kept: undefined, undo: undefined, bits: undefined, pasted: undefined, steps: [] as Step[], marks: null, saved: false }
      // What stands there already, such as the whiteboard it is drawing on, and what goes on are one reply.
      const begun = mine < 0 ? -1 : t.turns.findIndex((u) => u.by === 'meno' && u.entry === l.entry && !!u.bits?.length && !u.text.length)
      if (begun >= 0) { t.turns[begun] = { ...t.turns[begun]!, text: l.parts, steps: goingOn(l), undo: undefined, saved: false }; continue }
      if (mine < 0 && l.words) t.turns.push({ ...blank, id: `said${l.key}`, by: 'me', text: [l.words] })
      t.turns.splice(mine < 0 ? t.turns.length : mine + 1, 0, { ...blank, id: `live${l.key}`, by: 'meno', text: l.parts, steps: goingOn(l), ...(l.before && { bits: [{ kind: 'before' as const, ...l.before }] }) })
      continue
    }
    if (!l.parts.length) continue
    // The reply is shown right after what it answers, where the kept one will be.
    const t = threads.find((x) => x.id === l.thread)
    if (t) { const at = t.turns.findLastIndex((u) => u.entry === l.entry); t.turns.splice(at < 0 ? t.turns.length : at + 1, 0, { id: `live${l.key}`, section: l.section ?? null, by: 'meno', entry: l.entry, text: l.parts, kept: undefined, undo: undefined, bits: undefined, pasted: undefined, steps: undefined, marks: null, saved: false }) }
  }
  return (
    <>
      {threads.map((t) => (
        <section className="thread" key={t.id} aria-label="Conversation">
          {t.turns.map((u, n) => {
            const on = chat && !u.saved && u.by === 'meno', writing = on && live.some((l) => l.entry === u.entry && l.writing)
            // What was done stands where it was done: before, between or after what is said.
            const did = (i: number) => { const last = i === u.text.length, here = (u.steps ?? []).filter((s) => (last ? s.at >= i : s.at === i)); return here.length > 0 && <Steps steps={here} folded={u.saved || !last} /> }
            const said = (
              <>
                {acts && u.bits && <Dids bits={u.bits} acts={acts} />}
                {u.pasted !== undefined ? <Pasted lines={u.pasted} /> : u.text.map((p, i) => (u.by === 'meno' ? <Fragment key={i}>{did(i)}<Said text={p} /></Fragment> : u.kept ? <p key={i}><button onClick={() => onOpen?.(u.kept!, p)}>{p}</button></p> : <p key={i}>{p}</p>))}
                {u.by === 'meno' && did(u.text.length)}
                {acts && u.bits && <Cards turn={u.id} bits={u.bits} acts={acts} />}
                {u.undo && u.entry && onUndo && (u.undo === 'can' ? <button className="wait" onClick={() => onUndo(u.entry!)}>Undo</button> : <span className="wait">Undone</span>)}
                {u.id === talk?.waitable && !waiting.length && <button className="wait" onClick={() => onWait(u.id)}>Wait, what?</button>}
                {onTrace && u.by === 'meno' && u.entry && ('traced' in u ? u.traced : on) && !t.turns.slice(n + 1).some((x) => x.by === 'meno' && x.entry === u.entry) && <button className="wait" aria-pressed={traced === u.entry} onClick={() => onTrace(u.entry!)}>Trace</button>}
              </>
            )
            return (
              <div key={u.entry && t.turns.findIndex((x) => x.by === u.by && x.entry === u.entry) === n ? `${u.by}${u.entry}` : u.id} role="group" aria-label={u.by === 'me' ? 'You' : 'Meno'} data-entry={u.entry} className={`turn by-${u.by}${u.kept !== undefined ? ' kept' : ''}${u.pasted !== undefined ? ' paste' : ''}${u.by === 'meno' && u.entry && arrived.current.has(u.entry) ? ' fresh' : ''}`}>
                {chat && u.by === 'meno' ? <><span className="beside-it" {...(on && !u.text.length ? { role: 'status', 'aria-label': 'Meno is working' } : {})}><Beside on={on} writing={writing || u.text.length > 0} /></span><div className="body">{said}</div></> : said}
                {u.by === 'meno' && u.saved && <button className="icon" aria-label="Remove" title="Remove" onClick={() => onRemove(u.id)}><Close size={14} /></button>}
              </div>
            )
          })}
        </section>
      ))}
      {!chat && <Working on={waiting.some((l) => !l.parts.length)} writing={waiting.some((l) => !l.parts.length && l.writing)} />}
      <p className="sr" aria-live="polite">{reply && !waiting.length ? reply.text.map(aloud).join(' ') : ''}</p>
      <div ref={end} className="end" />
    </>
  )
}
