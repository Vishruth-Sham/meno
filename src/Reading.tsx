import { useCallback, useEffect, useRef, type ReactNode, type RefObject } from 'react'
import type { BookNotes, BookRow, ChatRow, NoteLine } from '../shared/api.ts'
import { api } from './api.ts'
import { Words } from './Cards.tsx'
import { Close, Paper } from './icons.tsx'
import { usePlan } from './Plan.tsx'

export type BookActs = { open: (id: string) => void; forget: (id: string) => void; fix: (note: string, text: string) => void; drop: (note: string) => void; chat: (id: string) => void; /** To that place in Preview. */ go: (note: string) => void }
export const dayOf = (at: string): string => { const d = new Date(at); return d.toLocaleDateString('en-US', { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }) }
const long = (b: BookRow): string => `${b.pages} page${b.pages === 1 ? '' : 's'}`

/** In Settings: whether Meno keeps notes on the PDFs they ask about, and on which there are some. */
export function ReadingNotes({ data, busy, acts, onUse }: { data: { on: boolean; books: BookRow[] }; busy: boolean; acts: BookActs; onUse: (on: boolean) => void }) {
  return (
    <>
      <header><h2>Reading notes</h2><div role="radiogroup" aria-label="Reading notes">{([[false, 'Off'], [true, 'On']] as const).map(([on, says]) => <button key={says} className="pill" role="radio" aria-checked={data.on === on} disabled={busy} onClick={() => { if (on !== data.on) onUse(on) }}>{says}</button>)}</div></header>
      <section aria-label="Reading notes">
        <p>{data.on ? 'On: Meno keeps a few lines on each PDF you ask about, and goes by them when you ask in that PDF again.' : `Off: each answer in Preview goes by the pages around your highlight only.${data.books.length ? ' These notes are kept, but not used.' : ''}`}</p>
        {data.books.length > 0 ? <ul className="books">{data.books.map((b) => <li key={b.id}><Paper /><button className="book" onClick={() => acts.open(b.id)}><b>{b.name}</b> <span>{long(b)}</span></button><button className="off" aria-label={`Forget ${b.name}`} title="Forget this book" onClick={() => acts.forget(b.id)}><Close size={12} /></button></li>)}</ul> : data.on && <p className="nothing">Nothing yet</p>}
      </section>
    </>
  )
}

const KIND: Record<NoteLine['kind'], string> = { book: 'The book', term: 'Term', asked: 'You asked', stuck: 'Stuck', clicked: 'It clicked' }
const Notes = ({ lines, acts }: { lines: NoteLine[]; acts: BookActs }) => (
  <ul className="recalled">{lines.map((l) => (
    <li key={l.id}>
      <small>{KIND[l.kind]}</small>
      <Words row={{ text: l.line }} onEdit={(text) => acts.fix(l.id, text)} />
      <span>{l.page !== null && <button className="link" title="Show in Preview" onClick={() => acts.go(l.id)}>Page {l.page}</button>}{l.chat && <>{l.page !== null && ' · '}<button className="link" title={`Open the chat ${l.chat.name}`} onClick={() => acts.chat(l.chat!.id)}>{dayOf(l.at)}, chat</button></>}</span>
      <button className="off" aria-label={`Forget ${l.line}`} title="Forget" onClick={() => acts.drop(l.id)}><Close size={12} /></button>
    </li>
  ))}</ul>
)
/** All that is kept of one PDF, page by page. Every line can be put right or forgotten. */
export function BookView({ id, version, acts, onName, onGone, onTrouble }: { id: string; version: number; acts: BookActs; onName: (name: string) => void; onGone: () => void; onTrouble: (t: string | null) => void }) {
  const again = useRef(async () => {}), gone = useRef(onGone)
  useEffect(() => { gone.current = onGone })
  const get = useCallback(async () => { const b = await api.book(id).catch((e: unknown) => { if ((e as { code?: string }).code === 'NOT_FOUND') { gone.current(); return null } throw e }); return { b, talk: null } }, [id])
  const b: BookNotes | null | undefined = usePlan(get, version, again as RefObject<() => Promise<void>>, onTrouble)?.data.b
  const name = b?.name
  useEffect(() => { if (name) onName(name) }, [name]) // eslint-disable-line react-hooks/exhaustive-deps -- Only the name is told.
  if (!b) return null
  return (
    <div className="scroll"><article className="page book-notes">
      <header><div><h1 className="title">{b.name}</h1><p>{long(b)}</p></div><button className="pill" onClick={() => acts.forget(b.id)}>Forget this book</button></header>
      {b.lines.length ? <Notes lines={b.lines} acts={acts} /> : <p className="nothing">Nothing yet</p>}
    </article></div>
  )
}

/** Chats with those about a PDF gathered under its name, where the newest of them stands. The others come after them. */
export function byBook(rows: ChatRow[]): { name: string; book?: string; rows: ChatRow[] }[] {
  const out = new Map<string, { name: string; book?: string; rows: ChatRow[] }>(), rest: ChatRow[] = []
  for (const c of rows) {
    if (!c.pdf) { rest.push(c); continue }
    const key = c.pdf.book ?? c.pdf.name, had = out.get(key)
    if (had) had.rows.push(c); else out.set(key, { ...c.pdf, rows: [c] })
  }
  return [...out.values(), ...(rest.length ? [{ name: out.size ? 'Other chats' : '', rows: rest }] : [])]
}
/** The name over some chats. One that has notes opens them. */
export function BookHead({ of, onBook }: { of: { name: string; book?: string }; onBook: (id: string) => void }): ReactNode {
  return of.book ? <button className="of-book" title={`Notes on ${of.name}`} onClick={() => onBook(of.book!)}>{of.name}</button> : <span className="of-book">{of.name}</span>
}

/** They highlighted something on that spot before. When it was the very same, what follows is the answer of then. */
export function Before({ of, onOpen, onAnew }: { of: { chat: string; at: string; line: string; saved?: true }; onOpen: (chat: string) => void; onAnew?: (() => void) | undefined }) {
  if (of.saved) return <p className="before saved"><button title="Open that chat" onClick={() => onOpen(of.chat)}>Your answer from {dayOf(of.at)}</button>{onAnew && <button onClick={onAnew}>Ask again</button>}</p>
  return <button className="before" title="Open that chat" onClick={() => onOpen(of.chat)}><small>You asked here before · {dayOf(of.at)}</small><span>{of.line}</span></button>
}
/** What an answer went by. */
export const Used = ({ notes, onGo }: { notes: { id: string; label: string }[]; onGo: (id: string) => void }) => <div className="used" role="group" aria-label="From this PDF">{notes.map((n) => <button key={n.id} title="Show in Preview" onClick={() => onGo(n.id)}>{n.label}</button>)}</div>
