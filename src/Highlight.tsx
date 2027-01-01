import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { BoxEvent, Talk } from '../shared/api.ts'
import { api, listen } from './api.ts'
import type { Acts } from './Cards.tsx'
import { Close, Go, Outward } from './icons.tsx'
import { Logo } from './Logo.tsx'
import { Beside } from './Mark.tsx'
import { Threads, type Live } from './Talk.tsx'

const me = window.menoBeside!
/** The talk from this highlight on. What was asked about the same PDF before is in the chat itself. */
const since = (talk: Talk | null, entry: string | null): Talk | null => talk && { ...talk, threads: talk.threads.map((t) => { const i = t.turns.findIndex((u) => u.entry === entry && u.by === 'me'); return { ...t, turns: i < 0 ? [] : t.turns.slice(i + 1) } }) }
/** Folders that it was said of, once. */
const shut = new Set<string>()
type Now = { id: number; chat: string | null; entry: string | null; page: { page: number | null; near: Highlighted['near'] } | null }

/** The small window beside Preview: what Meno says about what they highlighted, and what they ask next. */
export function Highlight() {
  const [talk, setTalk] = useState<Talk | null>(null), [live, setLive] = useState<Live[]>([]), [line, setLine] = useState<string | null>(null), [ask, setAsk] = useState(''), [chat, setChat] = useState<string | null>(null), [id, setId] = useState(0), [blocked, setBlocked] = useState(false)
  /** What was highlighted, to ask about it anew. */
  const [what, setWhat] = useState<Parameters<typeof api.pdf>[0] | null>(null)
  const now = useRef<Now>({ id: 0, chat: null, entry: null, page: null }), count = useRef(0), box = useRef<HTMLTextAreaElement>(null), whole = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null)
  const read = useCallback(async () => { const { id: of, chat: c, entry } = now.current; if (!c || !entry) return; const t = await api.talk(c); if (now.current.id === of) setTalk(since(t, entry)) }, [])
  /** One thing they asked, until its reply is kept. When another highlight has taken its place, it goes on where it is kept. */
  const go = useCallback(async (words: string, send: (e: (e: BoxEvent) => void) => Promise<void>, first = false) => {
    const key = ++count.current, of = now.current.id, here = () => now.current.id === of
    const change = (c: Partial<Live>) => { if (here()) setLive((l) => l.map((x) => (x.key === key ? { ...x, ...c } : x))) }
    setLine(null)
    setLive((l) => [...(first ? [] : l), { key, page: now.current.chat ?? '', entry: null, thread: null, parts: [], steps: [], writing: false, words }])
    let kept = false
    try {
      await send((e) => {
        if (e.type === 'entry') { kept = true; if (first && here()) { now.current.entry = e.entry; late() } }
        if (!here()) return
        if (e.type === 'chat') { now.current.chat = e.page; setChat(e.page) }
        else if (e.type === 'entry') change({ entry: e.entry, thread: e.thread })
        else if (e.type === 'writing') change({ writing: true })
        else if (e.type === 'before') change({ before: { chat: e.chat, at: e.at, line: e.line } })
        else if (e.type === 'steps') change({ steps: e.steps, over: false })
        else if (e.type === 'text' || e.type === 'reply') change({ parts: e.parts, over: e.type === 'reply', ...(e.type === 'reply' && { steps: e.steps ?? [] }) })
        else if (e.type === 'line') setLine(e.text)
      })
    } catch (e) { if (here()) { setLine((e as Error).message); if (!kept && words) setAsk((a) => a || words) } }
    if (here()) await read().catch(() => {})
    if (here()) setLive((l) => l.filter((x) => x.key !== key))
  }, [read])
  /** The pages came later than the question had to wait for them. */
  const late = () => { const { chat: c, entry, page } = now.current; if (c && entry && page) { now.current.page = null; void api.pdfPages({ chat: c, entry, ...page }).catch(() => {}) } }

  useEffect(() => {
    const look = () => void api.state().then((s) => { document.documentElement.dataset.theme = s.theme }, () => {})
    look()
    me.on((e) => {
      if (e.is === 'warm') { void api.pdfWarm().catch(() => {}); look(); return }
      if (e.is === 'blocked') { now.current = { id: 0, chat: null, entry: null, page: null }; setId(0); setChat(null); setBlocked(true); look(); return }
      if (e.is === 'begin') { setBlocked(false); now.current = { id: e.id, chat: null, entry: null, page: null }; setId(e.id); setTalk(null); setLive([]); setLine(null); setChat(null); setAsk(''); box.current?.focus(); return }
      if (e.id !== now.current.id) return
      if (e.is === 'pages') { now.current.page = { page: e.page, near: e.near }; late(); return }
      const { is: _is, id: _id, without, ...what } = e
      const folder = what.path.replace(/[^/]*$/, ''), says = without === 'asking' ? 'Meno could not read the pages in time, so it went by your selection alone. Your Mac may be asking about the folder.'
        : without && !shut.has(folder) ? 'Meno may not read this PDF, so it went by your selection alone. To change that: System Settings, Privacy & Security, Files & Folders, Meno Highlights.' : null
      if (without === 'shut') shut.add(folder)
      setWhat(what)
      void go('', (on) => api.pdf(what, on), true).then(() => { if (says && now.current.id === e.id && now.current.entry) setLine((l) => l ?? says) })
    })
    // A change made elsewhere to the same chat, such as a reply that was taken off it.
    return listen((e) => { if (e.type === 'talk' && e.page === now.current.chat && !busy.current) void read().catch(() => {}) }, () => { me.close(); location.reload() })
  }, [go, read])
  const busy = useRef(false)
  useEffect(() => { busy.current = live.length > 0 }, [live])
  // The window is as tall as what is in it, up to what the app allows. Then it scrolls.
  useLayoutEffect(() => {
    const say = () => me.size(Math.ceil(whole.current!.offsetHeight - inner.current!.parentElement!.clientHeight + inner.current!.offsetHeight))
    const o = new ResizeObserver(say)
    o.observe(inner.current!)
    o.observe(whole.current!)
    say()
    return () => o.disconnect()
  }, [])
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.isComposing) me.close() }; addEventListener('keydown', key); return () => removeEventListener('keydown', key) }, [])

  const say = (words: string) => { const to = now.current.chat; if (!to || !words.trim()) return; setAsk(''); void go(words.trim(), (on) => api.box(to, words.trim(), on)) }
  const open = () => { if (now.current.chat) me.open(now.current.chat) }
  const did = (work: Promise<unknown>) => void work.then(() => read()).catch((e: unknown) => setLine((e as Error).message))
  // What needs more room than there is here is done in the chat, in Meno.
  const acts: Acts = { undo: (u) => { if ('action' in u) did(api.undo(u.action)) }, say, about: open, map: open, edit: open, again: open, press: open, start: open, aside: open, off: open, apply: open, not: open, page: open, trash: open, file: open, bring: open, pdf: open, note: (n) => void api.noteOpen(n).catch((e: unknown) => setLine((e as Error).message)), chat: (c) => me.open(c), ...(what && { anew: () => { setTalk(null); void go('', (on) => api.pdf({ ...what, again: true }, on), true) } }), busy: live.length > 0 }
  const ready = !!chat && !!ask.trim(), waiting = id > 0 && !live.length && !talk && !line
  return (
    <div className="popup" ref={whole}>
      <header><Logo key={id} size={20} /><span /><button className="icon" aria-label="Open in Meno" title="Open in Meno" disabled={!chat} onClick={open}><Outward /></button><button className="icon" aria-label="Close" title="Close" onClick={() => me.close()}><Close size={16} /></button></header>
      <div className="scroll chat"><div ref={inner}>
        {blocked ? <div className="says" role="status"><p>Answer in Preview is on, but your Mac is blocking it. Press the button, then turn on “Meno Highlights” in the list.</p><button className="pill yes" onClick={() => me.permit()}>Open System Settings</button></div> : waiting ? <span className="beside-it" role="status" aria-label="Meno is reading"><Beside on writing={false} /></span> : <Threads chat talk={talk} live={live} acts={acts} onWait={() => {}} onRemove={(turn) => { if (chat) did(api.removeTurn(chat, turn)) }} onUndo={(entry) => did(api.undoFor(entry))} />}
        {line && !blocked && <p className="says" role="status">{line}</p>}
      </div></div>
      <form className="ask" hidden={blocked} onSubmit={(e) => { e.preventDefault(); say(ask) }}>
        <textarea ref={box} aria-label="Ask Meno" placeholder="Ask Meno" rows={1} value={ask} onChange={(e) => setAsk(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); say(ask) } }} />
        <Go ready={ready} off={!ready} onStop={live.some((l) => !l.over) ? () => { for (const l of live) if (l.entry) void api.cancel(l.entry).catch(() => {}) } : null} />
      </form>
    </div>
  )
}
