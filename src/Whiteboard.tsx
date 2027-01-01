import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { ServerEvent, Talk } from '../shared/api.ts'
import type { Scene } from '../shared/board/ask.ts'
import { api } from './api.ts'
import { Path, type Crumb } from './Bar.tsx'
import { BoardView } from './board/BoardView.tsx'
import { stopDrawing } from './board/draw.ts'
import { listenForKeys } from './board/keys.ts'
import { hasGesture } from './board/pointer.ts'
import { MARKER_MS, dropMarker, leaveReply, light, marksOn, recallLast, step } from './board/reply.ts'
import { getState, useEditor } from './board/store.ts'
import { Looks, Toolbar, Views } from './board/Tools.tsx'
import { about, asking, leave, settled, show } from './board/turns.ts'
import { BoardFile } from './board/file.ts'
import { buildScene } from './board/scene.ts'
import { Earlier } from './Earlier.tsx'
import { Lines } from './icons.tsx'
import { Persona } from './Persona.tsx'
import type { Spot } from './Lists.tsx'
import type { PageHandle } from './PageView.tsx'
import { Steps } from './Steps.tsx'
import { Said } from './Words.tsx'

export type BoardHandle = PageHandle & {
  /** The board as it is, for what is being asked. */
  scene(asked: string): Promise<Scene>
  readonly id: string
  /** Esc: what is being drawn stops where it is. */
  stop(): void
  /** False when there was nothing to take back. */
  back(way: 'undo' | 'redo'): boolean
}
type Props = {
  board: string
  /** Where it is. */
  way: Crumb[]
  page: string
  title: string
  /** The button to where they were before. */
  back: ReactNode
  /** It is a drawing that is part of a page. */
  part: boolean
  handle: (h: BoardHandle | null) => void
  onTitle: (title: string) => void
  onTitleSaved: () => void
  onTrouble: (message: string | null) => void
  /** The name of the persona that answers here, or null. */
  onPersona: (name: string | null) => void
  /** Meno is busy with something asked on this page. Null when it is not. */
  onStop: (() => void) | null
  /** There is something in the box, or they are talking. */
  typing: boolean
  /** Just above the box, where a reply is shown. */
  foot: HTMLElement | null
  /** A reply that was looked for and found. */
  spot: Spot | null
  /** The chat it was made in. What is asked on it is said there. */
  chat: string | null
  /** It stands beside its chat, which has the box and the replies. */
  near: boolean
  /** At the top on the right. */
  end: ReactNode
  /** The history is open, and the box makes room for it. */
  onSide: (open: boolean) => void
}

/** A whiteboard over the whole screen: a page of its own, or a drawing in a page seen full size. */
export function Whiteboard({ board, way, page, title, back, part, handle, onTitle, onTitleSaved, onTrouble, onStop, typing, foot, spot, chat, near, end, onSide, onPersona }: Props) {
  const reply = useEditor((s) => s.reply)
  const unsent = useEditor((s) => s.marker.filter((m) => !m.sent).length)
  const shapes = useEditor((s) => s.board)
  /** What was said on this page. Kept with it, and shown at the side when they ask for it. */
  const [talk, setTalk] = useState<Talk | null>(null)
  const [side, setSide] = useState(false)
  const [opened, setOpened] = useState(false)
  const [personas, setPersonas] = useState(0)
  const calls = useRef({ handle, onTrouble, onTitleSaved, onStop, typing, onSide, chat, near })
  useLayoutEffect(() => { calls.current = { handle, onTrouble, onTitleSaved, onStop, typing, onSide, chat, near } })
  const [name, setName] = useState(title)
  const typed = useRef<string | null>(null)
  useEffect(() => { if (typed.current === null) setName(title) }, [title])
  const saveName = async (leaving = false) => {
    const t = typed.current
    if (t === null) return
    typed.current = null
    try { await api.rename(page, t, leaving); if (!leaving) calls.current.onTitleSaved() } catch (e) { typed.current ??= t; calls.current.onTrouble(`Not saved. ${(e as Error).message}`) }
  }
  const saveNameRef = useRef(saveName)
  useLayoutEffect(() => { saveNameRef.current = saveName })
  // What was typed in it while the board was on its way out is saved too.
  useEffect(() => () => void saveNameRef.current(), [])

  useEffect(() => {
    const file = new BoardFile(board, page, (m) => calls.current.onTrouble(m))
    const early: ServerEvent[] = []
    let open = false
    /** What is asked waits until the board is there. */
    let ready: Promise<void> = Promise.resolve()
    void api.tab({ page, dirty: false }).catch(() => {})
    let gone = false, heard = 0
    const talked = () => { const n = ++heard; const { chat } = calls.current; return Promise.all([api.talk(page), chat ? api.talk(chat) : null]).then(([t, c]) => {
      if (gone || n !== heard) return
      setTalk(t)
      const said = (c ?? t).threads.flatMap((x) => x.turns).filter((u) => u.by === 'meno'), marked = said.findLast((u) => u.marks?.board === board)
      const last = said.findLast((u) => u.text.length || u.marks?.board === board)
      if (last) recallLast(board, { entry: last.entry, parts: last.text, marks: last.marks?.board === board ? last.marks.ops : [] }, marked?.marks?.ops ?? [])
    }, () => {}) }
    void talked()
    ready = file.open().then(() => { if (gone) return; open = true; show(board); setOpened(true); for (const e of early.splice(0)) file.event(e) }, () => {})
    calls.current.handle({
      id: board,
      save: async (leaving) => { await Promise.all([saveNameRef.current(leaving), file.flush(leaving)]) },
      event: (e) => {
        if (e.type === 'personas' || e.type === 'hello') setPersonas((n) => n + 1)
        if (open) file.event(e)
        else early.push(e)
        if (e.type === 'hello' || (e.type === 'talk' && (e.page === page || e.page === calls.current.chat))) void talked()
        // Nothing on this page is being typed, so an operation on it never waits here.
        if (e.type === 'hello') void api.tab({ page, dirty: false }).catch(() => {})
        if (e.type === 'save_now' && e.pages.includes(page)) void file.flush().catch(() => {}).then(() => api.tab({ dirty: false })).catch(() => {})
      },
      talked,
      sources: async () => {},
      scene: async (asked) => {
        await ready
        await settled(board)
        // The marker is read before the ask takes it.
        const seen = buildScene(marksOn(board))
        asking(board, asked)
        const s = await seen
        about(board, s.meant ? s.pointed : [])
        return s
      },
      stop: stopDrawing,
      back: step,
    })
    return () => { gone = true; leave(board); calls.current.handle(null); void file.close() }
  }, [board, page])

  useEffect(() => listenForKeys(), [])
  // Esc ends one thing at a time: what is being written, then the reply, then the marker. After those it is for the tools.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || hasGesture() || (e.target as Element | null)?.closest?.('.wb-editor, .board-name, .menu')) return
      // While they talk it is for that.
      if (document.querySelector('.talker[aria-pressed="true"]')) return
      if (calls.current.onStop) calls.current.onStop()
      // Beside the chat the words of a reply are not on the board, so there is nothing to see go.
      else if (calls.current.near && !getState().passing.length && !getState().lit) { leaveReply(); if (!dropMarker()) return }
      else if (!leaveReply() && !dropMarker()) return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [])
  // A marker nothing is asked about goes by itself, but never while they are asking.
  useEffect(() => { if (!unsent || typing) return; const t = setTimeout(dropMarker, MARKER_MS); return () => clearTimeout(t) }, [unsent, typing])
  const beside = side && !near
  useLayoutEffect(() => { calls.current.onSide(beside); return () => calls.current.onSide(false) }, [beside])
  // Found by a search: it is shown where it was said.
  const shownSpot = useRef<Spot | null>(null)
  useEffect(() => {
    if (!spot?.entry || !opened || !talk || shownSpot.current === spot) return
    shownSpot.current = spot
    const said = talk.threads.flatMap((t) => t.turns).filter((u) => u.entry === spot.entry && u.by === 'meno')
    setSide(true)
    light({ entry: spot.entry, parts: said.flatMap((u) => u.text), marks: said.flatMap((u) => (u.marks?.board === board ? u.marks.ops : [])) })
  }, [spot, opened, talk, board])

  return (<>
    <div className={`whiteboard${beside ? ' beside' : ''}`}>
      <BoardView />
      <Toolbar />
      <Looks />
      <Views />
      <div className="board-top">
        {back}
        <Path way={way} end={part ? undefined : <input className="board-name" aria-label="Title" maxLength={300} value={name} onChange={(e) => { typed.current = e.target.value; setName(e.target.value); onTitle(e.target.value) }} onBlur={() => void saveName()} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur() }} />} />
      </div>
      <div className="board-end"><Persona board={board} heard={personas} onName={onPersona} onTrouble={onTrouble} />{end}{!side && !near && !!talk?.threads.length && <button className="icon to-earlier" aria-label="Earlier on this board" title="Earlier on this board" onClick={() => setSide(true)}><Lines /></button>}</div>
    </div>
    {beside && <Earlier talk={talk} board={shapes} onPick={light} onClose={() => setSide(false)} />}
    {foot && createPortal(
      <div className="under">
        {reply && reply.asked && <p className="asked">{reply.asked}</p>}
        {!!reply?.steps.length && <div className="words turn by-meno"><Steps steps={reply.at || reply.parts.length || reply.drew || reply.steps.some((s) => s.state === 'on') ? reply.steps : [...reply.steps, { text: 'Thinking', state: 'on', at: 0 }]} folded={reply.at > 0 || reply.parts.length > 0} /></div>}
        <div className="words turn by-meno" role="status">{reply?.parts.map((p, i) => <Said key={i} text={p} />)}</div>
        {reply?.at === 0 && !reply.parts.length && <p className="sr" role="status">Meno is working</p>}
      </div>, foot)}
  </>)
}
