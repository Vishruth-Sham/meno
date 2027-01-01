import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { ChatRow, Talk } from '../shared/api.ts'
import { api } from './api.ts'
import type { Acts } from './Cards.tsx'
import { Bubble, Close, Down, Plus } from './icons.tsx'
import { Logo } from './Logo.tsx'
import { Menu } from './Menu.tsx'
import { usePlan } from './Plan.tsx'
import { BookHead, byBook } from './Reading.tsx'
import { Tested, Threads, type Live } from './Talk.tsx'


/** Every chat there has been. */
export function Chats({ rows, current, onOpen, onBook }: { rows: ChatRow[]; /** The one on the screen. */ current: string | null; onOpen: (id: string) => void; onBook: (id: string) => void }) {
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => { if (current) list.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }) }, [current])
  return <ul ref={list} className="pages" aria-label="Earlier chats">{byBook(rows).flatMap((g) => [...(g.name ? [<li key={g.book ?? g.name} className="over"><BookHead of={g} onBook={onBook} /></li>] : []), ...g.rows.map((c) => { const on = c.id === current; return <li key={c.id} className={`row${on ? ' on' : ''}`}><button className="name" title={c.name} aria-current={on ? 'page' : undefined} onClick={() => onOpen(c.id)}>{c.name || 'Chat'}</button></li> })])}</ul>
}

const OLDER = 'Asked before'
/** Over a chat beside a lesson: its name, with the other chats of this lesson behind it, a new one, and away with it. */
export function LessonHead({ back, rows, current, name, older, atOlder, onOpen, onOlder, onNew, onClose }: { back: ReactNode; /** The chats of this lesson. */ rows: ChatRow[]; current: string; name: string; /** Something was asked under its pages before there were such chats. */ older: boolean; /** That is what is shown. */ atOlder: boolean; onOpen: (id: string) => void; onOlder: () => void; onNew: () => void; onClose: () => void }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null), button = useRef<HTMLButtonElement>(null)
  const says = atOlder ? OLDER : name || 'New chat', others = rows.filter((c) => atOlder || c.id !== current).length > 0 || (older && !atOlder)
  const items = [...rows.map((c) => ({ says: c.name || 'Chat', on: !atOlder && c.id === current, run: () => onOpen(c.id) })), ...(older ? [{ says: OLDER, on: atOlder, rest: rows.length > 0, run: onOlder }] : [])]
  return (
    <header className="where-at lesson-head">
      {back}
      {others ? <button ref={button} className="to-chat" title="Chats of this lesson" aria-haspopup="menu" aria-expanded={!!menu} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu(menu ? null : { x: r.left, y: r.bottom + 4 }) }}><Bubble size={16} /><span>{says}</span><Down /></button> : <span className="to-chat"><Bubble size={16} /><span>{says}</span></span>}
      <div>
        {(atOlder || !!name) && <button className="icon" aria-label="New chat on this lesson" title="New chat" onClick={onNew}><Plus size={18} /></button>}
        <button className="icon" aria-label="Close the chat" title="Close" onClick={onClose}><Close /></button>
      </div>
      {menu && <Menu x={menu.x} y={menu.y} items={items} onClose={(keys) => { setMenu(null); if (keys) button.current?.focus() }} />}
    </header>
  )
}
/** What was asked under the pages of a lesson before it had chats of its own. It is only read. */
export function Older({ lesson, entry, version, onRemove, onTrouble }: { lesson: string; /** What to bring into view. */ entry: string | null; version: number; onRemove: (turn: string) => Promise<unknown>; onTrouble: (t: string | null) => void }) {
  const [talk, setTalk] = useState<Talk | null>(null), box = useRef<HTMLDivElement>(null), there = talk !== null
  const read = useCallback(() => api.talk(lesson).then(setTalk, (e: unknown) => onTrouble((e as Error).message)), [lesson, onTrouble])
  useEffect(() => { void read() }, [read, version])
  useEffect(() => { if (there && entry) box.current?.querySelector(`[data-entry="${CSS.escape(entry)}"]`)?.scrollIntoView({ block: 'center' }) }, [there, entry])
  const turns = talk?.threads.flatMap((t) => t.turns) ?? [], parts = [...new Set(turns.map((u) => u.section))]
  return (
    <div className="scroll chat" ref={box}>
      <article>
        <h1 className="sr">{OLDER}</h1>
        {talk && parts.map((s) => <section className="older" key={s ?? ''}>{s && <h2>{s}</h2>}<Threads chat talk={{ ...talk, waitable: null, threads: [{ id: 'older', turns: turns.filter((u) => u.section === s) }] }} live={[]} onWait={() => {}} onRemove={(turn) => void onRemove(turn).then(read)} /></section>)}
        {!!talk?.tested.length && <Tested rows={talk.tested} />}
      </article>
    </div>
  )
}

export type Meeting = { page: string; first: boolean; set: boolean; empty: boolean }
export function ChatView({ onTrace, traced, onGoing, id, name, said, version, again, live, acts, onMeet, onEmpty, onWait, onRemove, onUndo, onOpen, onTrouble }: { onTrace?: ((entry: string) => void) | undefined; traced?: string | null; /** The reply that was on its way when this was opened, for as long as it is. */ onGoing: (l: Live | null) => void; acts: Acts; /** Whether Meno is getting to know them in this chat. `empty`: nothing has been said. */ onMeet: (m: Meeting | null) => void; /** Whether nothing has been said in this chat, once that is known. */ onEmpty: (chat: string, empty: boolean) => void; id: string; name: string; /** Something has been said in it. */ said: boolean; version: number; again: RefObject<() => Promise<void>>; live: Live[]; onWait: (turn: string) => void; onRemove: (turn: string) => void; onUndo: (entry: string) => void; onOpen: (page: string, words: string) => void; onTrouble: (t: string | null) => void }) {
  const get = useCallback(async () => ({ talk: id }), [id])
  const now = usePlan(get, version, again, onTrouble)
  const box = useRef<HTMLDivElement>(null), there = now !== null
  // It opens where it was left, at the end, and stays there when the box under it grows.
  useEffect(() => {
    const el = box.current
    if (!there || !el) return
    el.scrollTop = el.scrollHeight
    let end = true
    const moved = () => { end = el.scrollHeight - el.scrollTop - el.clientHeight < 40 }
    const size = new ResizeObserver(() => { if (end) el.scrollTop = el.scrollHeight })
    el.addEventListener('scroll', moved, { passive: true })
    size.observe(el)
    return () => { el.removeEventListener('scroll', moved); size.disconnect() }
  }, [there])
  // Sent from here, it comes by itself. After a reload, or from another window, it is asked after until it is there.
  const all = now?.talk?.going ?? [], missed: Live[] = live.some((l) => !l.entry) ? [] : all.filter((g) => !live.some((l) => l.entry === g.entry)).map((g, i) => ({ ...g, key: -1 - i, page: id, words: '' }))
  const last = missed.at(-1), says = JSON.stringify(last ?? null), tell = useRef(onGoing)
  useEffect(() => { tell.current = onGoing })
  useEffect(() => { tell.current(JSON.parse(says) as Live | null) }, [says])
  useEffect(() => () => tell.current(null), [])
  const asks = !!last
  useEffect(() => { if (!asks) return; const t = setInterval(() => void again.current().catch(() => {}), 500); return () => clearInterval(t) }, [asks, again])
  const empty = !live.length && !(now?.talk ? now.talk.threads.some((t) => t.turns.length) : said)
  const meet = now?.talk?.meet, { first, set } = meet ?? {}, told = useRef(onMeet)
  useEffect(() => { told.current = onMeet })
  useEffect(() => { if (there) told.current(first === undefined ? null : { page: id, first, set: !!set, empty }) }, [there, id, first, set, empty])
  const bare = useRef(onEmpty)
  useEffect(() => { bare.current = onEmpty })
  useEffect(() => { if (there) bare.current(id, empty) }, [there, id, empty])
  return (
    <div className={`scroll chat${empty ? ' empty' : ''}`} ref={box}>
      <article>
        <h1 className="sr">{name || 'New chat'}</h1>
        {empty && <Logo />}
        {empty && meet && <h2 className="opening">{meet.first ? 'Tell me about yourself and what you want to learn.' : 'What’s changed?'}</h2>}
        <Threads chat onTrace={onTrace} traced={traced} acts={acts} talk={now?.talk ?? null} live={missed.length ? [...missed, ...live] : live} onWait={onWait} onRemove={onRemove} onUndo={onUndo} onOpen={onOpen} />
      </article>
    </div>
  )
}

