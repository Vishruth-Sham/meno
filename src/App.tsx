import { heardTrace, TraceHead, TraceView, TracesView } from './Traces.tsx'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { Models, Part, AboutFile, BoxEvent, ChatRow, Folders, Theme, TrashItem, TreeNode, UndoReply } from '../shared/api.ts'
import { sectionName } from '../shared/pageOps.ts'
import { api, listen, onReach, type Changed, type Making } from './api.ts'
import { FileView } from './AboutFiles.tsx'
import { SettingsView } from './About.tsx'
import { Model } from './Model.tsx'
import { DocsView, docName, type InDocs } from './Docs.tsx'
import type { LineActs } from './Remembered.tsx'
import type { Acts } from './Cards.tsx'
import { Bar, Path, type BarItem, type Crumb } from './Bar.tsx'
import { ChatsView, kindName, ShelfView, still, type Shelf } from './Shelf.tsx'
import { Chats, ChatView, LessonHead, Older, type Meeting } from './Chat.tsx'
import { drawn } from './drawn.ts'
import { onDropped } from './dropped.ts'
import { Back, Bin, Book, Bubble, Close, Find, Folder, Gear, Go, Listed, MapSheet, NewBoard, NewPage, Paper, Plus, Ticked, ToPage, Wide } from './icons.tsx'
import type { Live } from './Talk.tsx'
import { Search, type Spot } from './Lists.tsx'
import { Mark, useWorking } from './Mark.tsx'
import { MapView, type GoalActs } from './Plan.tsx'
import { BookView, type BookActs } from './Reading.tsx'
import { opensOn, PageView, type PageHandle } from './PageView.tsx'
import { OutlineView } from './Outline.tsx'
import type { OutlineData } from '../shared/outline.ts'
import { PracticeView, SheetView } from './Practice.tsx'
import { sendDrafts } from './board/file.ts'
import { onBoard } from './board/keys.ts'
import { addsTo, asking, drawsOn, take } from './board/turns.ts'
import { before, usePlaces, type Place } from './places.ts'
import { folderWay, has, Sidebar, type Naming } from './Sidebar.tsx'
import { Talker } from './Talker.tsx'
import { Whiteboard, type BoardHandle } from './Whiteboard.tsx'

const flat = (nodes: TreeNode[]): TreeNode[] => nodes.flatMap((n) => [n, ...flat(n.children)])
/** From the top down to a page, with the page. */
const wayTo = (nodes: TreeNode[], id: string): TreeNode[] | null => { for (const n of nodes) { if (n.id === id) return [n]; const under = wayTo(n.children, id); if (under) return [n, ...under] } return null }
/** So narrow that a list lies over the page. As in style.css. */
const NARROW = '(max-width: 900px)'
/** Room for a chat and what was made in it, side by side. */
const ROOM = '(min-width: 821px)'
const nothing = () => {}
/** A quiz or an outline, which is no page of theirs. Its own id says which of the two it is. */
const noPage = (id: string | null | undefined): id is `sheet:${string}` | `outline:${string}` => !!id && /^(?:sheet|outline):/.test(id)
const idIn = (id: string) => id.slice(id.indexOf(':') + 1)
const isOutline = (id: string) => id.startsWith('ol_')
/** Where they came from to the sheet that was open last. */
const viaOf = (id: string): string | undefined => { const [sheet, via] = (sessionStorage.getItem('meno.via') ?? '').split(' '); return sheet === id ? via : undefined }
const typingIn = (el: Element | null) => !!el?.closest('textarea, input, [contenteditable="true"]')

/** What Meno goes by about them has a place of its own, so its page is not among the others, and neither is a note that nothing is on yet. */
const others = (nodes: TreeNode[], open: string | null): TreeNode[] => nodes.flatMap((n) => ((n.about && !n.children.length) || ((n.blank || n.ahead) && n.id !== open) ? [] : [{ ...n, children: others(n.children, open) }]))
const Clock = () => { const [s, setS] = useState(0); useEffect(() => { const from = Date.now(), t = setInterval(() => setS(Math.floor((Date.now() - from) / 1000)), 250); return () => clearInterval(t) }, []); return <p className="hearing">Listening · {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</p> }

/** Says how high the box is while a long question makes it grow, for what floats right above it. */
const measured = (el: HTMLElement | null) => {
  const main = el?.closest('main')
  if (!el || !main) return
  const o = new ResizeObserver(() => main.style.setProperty('--ask', `${el.offsetHeight}px`))
  o.observe(el)
  return () => { o.disconnect(); main.style.removeProperty('--ask') }
}

/** There is no way back from this one, so it is pressed twice. */
function Forever({ name, onYes }: { name: string; onYes: () => void }) {
  const [sure, setSure] = useState(false)
  return <button className="pill forever" aria-label={sure ? `Yes, delete ${name} forever` : `Delete ${name} forever`} onBlur={() => setSure(false)} onClick={() => { if (sure) onYes(); else setSure(true) }}>{sure ? 'Sure? It cannot come back' : 'Delete forever'}</button>
}

export function App() {
  const [tree, setTree] = useState<TreeNode[] | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [bin, setBin] = useState<TrashItem[] | null>(null)
  const [folders, setFolders] = useState<Folders | null>(null)
  /** A list in the place of a page. The page stays open behind it. */
  const [list, setList] = useState<'search' | 'map' | 'practice' | 'sheet' | 'chat' | 'about' | 'file' | 'folder' | 'chats' | 'docs' | 'book' | 'traces' | null>(() => { const was = before()?.at; return sessionStorage.getItem('meno.chat') ? 'chat' : was === 'practice' || was === 'sheet' || was === 'map' || was === 'search' || was === 'about' || was === 'file' || was === 'folder' || was === 'chats' || was === 'docs' || was === 'book' || was === 'traces' ? was : null })
  /** The list beside the bar. */
  const [panel, setPanel] = useState<'chats' | 'notes' | null>(() => { const p = sessionStorage.getItem('meno.panel'); return p === 'chats' || p === 'notes' ? p : null })
  useEffect(() => { if (panel) sessionStorage.setItem('meno.panel', panel); else sessionStorage.removeItem('meno.panel') }, [panel])
  /** The one folder that is open in it, and the new one that is being named. */
  const [opened, setOpened] = useState<string | null>(null)
  const [folding, setFolding] = useState<Naming | null>(null)
  /** Goes up when a list is asked for. With the keyboard, that goes to the row of what is open. */
  const [arrive, setArrive] = useState(0)
  const withKeys = useRef(false)
  const side = useRef<HTMLElement>(null)
  useEffect(() => { if (!withKeys.current) return; withKeys.current = false; const el = side.current?.querySelector<HTMLElement>('.side .row.on .name') ?? side.current?.querySelector<HTMLElement>('.side .name'); el?.focus() }, [arrive])
  /** The chat that is open or was open last, and every one there is. */
  const [chat, setChat] = useState<string | null>(() => sessionStorage.getItem('meno.chat'))
  const [chats, setChats] = useState<ChatRow[]>([])
  /** What is open beside each chat, for as long as Meno is. */
  const [pairs, setPairs] = useState<Record<string, string>>(() => { const was = before(); return was?.at === 'chat' && was.beside ? { [was.id]: was.beside } : {} })
  /** The lessons of chats in which nothing has been said yet, so that they are in no list. */
  const [begunBy, setBegunBy] = useState<Record<string, string>>({})
  /** What was asked under the pages of a lesson before there were chats beside it, in the place of that chat. */
  const [older, setOlder] = useState<{ chat: string; entry: string | null } | null>(() => { const was = sessionStorage.getItem('meno.older'); return was ? { chat: was, entry: null } : null })
  useEffect(() => { if (older) sessionStorage.setItem('meno.older', older.chat); else sessionStorage.removeItem('meno.older') }, [older])
  const [roomy, setRoomy] = useState(() => matchMedia(ROOM).matches)
  useEffect(() => { const m = matchMedia(ROOM), on = () => setRoomy(m.matches); m.addEventListener('change', on); return () => m.removeEventListener('change', on) }, [])
  const planning = !bin && list === 'map'
  /** The file about them that is open, and from which page on. */
  const [file, setFile] = useState<{ id: string; page: number; name: string } | null>(() => { const was = before(); return was?.at === 'file' ? { id: was.id, page: 1, name: '' } : null })
  const filing = !bin && list === 'file' && file ? file : null
  const practising = !bin && list === 'practice'
  /** The page of the docs that is open. */
  const [doc, setDoc] = useState<InDocs>(() => { const was = before(); return was?.at === 'docs' ? was : { id: '' } })
  const inDocs = !bin && list === 'docs'
  /** The PDF whose reading notes are open. */
  const [book, setBook] = useState<{ id: string; name: string }>(() => { const was = before(); return { id: was?.at === 'book' ? was.id : '', name: '' } })
  const inBook = !bin && list === 'book'
  /** The calls to the models are recorded, and can be looked at. */
  const [traces, setTraces] = useState(false)
  /** The one that is open in the list of them, and the reply whose own is open beside its chat. */
  const [traceOf, setTraceOf] = useState<{ id: string; name: string }>(() => { const was = before(); return { id: was?.at === 'traces' ? was.id : '', name: '' } })
  const inTraces = !bin && list === 'traces'
  const [tracing, setTracing] = useState<{ chat: string; entry: string; full: boolean } | null>(null)
  /** The folder that fills the screen. */
  const [asks, setShelf] = useState<Shelf>(() => { const was = before(); return was?.at === 'folder' ? was : { id: '' } })
  const shelf: Shelf | null = bin || list !== 'folder' ? null : folders ? still(asks, folders.groups) : asks
  const searching = !bin && list === 'search'
  /** The sheet of questions that is open, or the outline. */
  const [sheet, setSheet] = useState<{ id: string; title: string; review: boolean; /** The chat it was asked for in. */ chat?: string | undefined; /** Where they came to it from, which is where it leads back: a chat, or "practice". */ via?: string | undefined } | null>(() => { const was = before(); return was?.at === 'sheet' ? { id: was.id, title: '', review: false, via: viaOf(was.id) } : null })
  useEffect(() => { if (sheet?.via) sessionStorage.setItem('meno.via', `${sheet.id} ${sheet.via}`) }, [sheet])
  const answering = !bin && list === 'sheet' && sheet ? sheet : null
  /** Something is worth asking again, and the chat in which nothing has been said yet. Only there it is offered. */
  const [due, setDue] = useState(false)
  const [bare, setBare] = useState<string | null>(null)
  /** Where files that are dropped go while Settings is open. */
  const dropHere = useRef<((files: File[]) => void) | null>(null)
  /** What to look for when the search opens. `n` starts it afresh. What is typed there is kept with the place, for the way back. Opened from the bar or the keys it is empty. */
  const [find, setFind] = useState(() => { const was = before(); return { q: was?.at === 'search' ? was.words ?? '' : '', n: 0 } })
  /** Counts what was heard of changes, so that what is on screen follows. */
  const [version, setVersion] = useState(0)
  /** How often what is being written has gone on. */
  const [moved, setMoved] = useState(0)
  const [foot, setFoot] = useState<HTMLElement | null>(null)
  /** Where the Map puts the name of what it shows. */
  const [top, setTop] = useState<HTMLElement | null>(null)
  /** The history of the board is open beside it. */
  const [beside, setBeside] = useState(false)
  /** The persona that answers on the whiteboard in view. */
  const [persona, setPersona] = useState<string | null>(null)
  const [hearing, setHearing] = useState(false)
  /** How much of the end of what is in the box may still be heard differently. */
  const [unsure, setUnsure] = useState(0)
  /** A new notebook, in which Meno first gets to know them. Nothing else is there until that is done or skipped. */
  const [first, setFirst] = useState(false)
  /** It is known what is open. Until then there is nothing yet that words could go to. */
  const [up, setUp] = useState(false)
  /** The open chat is the one in which it does. */
  const [meeting, setMeeting] = useState<Meeting | null>(null)
  const [spot, setSpot] = useState<Spot | null>(null)
  const [theme, setTheme] = useState<Theme>('white')
  /** Which model does what. */
  const [models, setModels] = useState<Models | null>(null)
  /** The title being typed, so the sidebar follows along before it is saved. */
  const [typing, setTyping] = useState<{ id: string; title: string } | null>(null)
  const [trouble, setTrouble] = useState<string | null>(null)
  /** The pages of the lesson that is open. */
  const [pages, setPages] = useState<{ id: string; titles: string[]; n: number } | null>(null)
  const shownPages = useRef(pages)
  /** Where they are in each lesson, also while something else is in its place. */
  const partsOf = useRef<Record<string, NonNullable<typeof pages>>>({})
  useLayoutEffect(() => { shownPages.current = pages; if (pages) partsOf.current[pages.id] = pages }, [pages])
  const [line, setLine] = useState<string | null>(null)
  /** What has just gone to the trash, for as long as it can be taken back from here. */
  const [binned, setBinned] = useState<{ says: string; /** What the server takes back, or what is done here for it. */ action: string | (() => void); /** For so long. */ ms?: number } | null>(null)
  useEffect(() => { if (!binned) return; const t = setTimeout(() => setBinned(null), binned.ms ?? 12_000); return () => clearTimeout(t) }, [binned])
  const [ask, setAsk] = useState(() => { const had = sessionStorage.getItem('meno.ask') ?? ''; sessionStorage.removeItem('meno.ask'); return had })
  /** The last thing asked did not get through to Claude. */
  const [away, setAway] = useState(false)
  /** Everything Meno is working on, for any page: a reply goes on when another page is opened. */
  const [live, setLive] = useState<Live[]>([])
  /** A reply that was on its way when this chat was opened. */
  const [going, setGoing] = useState<Live | null>(null)
  const count = useRef(0)
  /** Lessons on their way, the one that has just been finished, and whether Meno answers. */
  const [making, setMaking] = useState<Making[]>([])
  const [ready, setReady] = useState<string | null>(null)
  const [reached, setReached] = useState(true)
  const stopped = useRef(new Set<number>())
  const page = useRef<PageHandle | null>(null)
  /** The whiteboard on the screen, if there is one. Then it is also `page`. */
  const board = useRef<BoardHandle | null>(null)
  /** The turn on each board that is still under way. */
  const drawingOn = useRef(new Map<string, Promise<void>>())
  /** A drawing of the open page, seen full size, and the one that was closed last. */
  const [drawing, setDrawing] = useState<string | null>(null)
  const [left, setLeft] = useState<string | null>(null)
  const now = useRef({ open, bin, ask, list, spot, chat, first, near: null as string | null, title: '', from: null as string | null, about: null as string | null, lesson: null as string | null })
  useEffect(() => { now.current = { open, bin, ask, list, spot, chat, first, near, title: title ?? '', from: over ? madeIn : null, about: aboutPage, lesson: lessonBy } })
  const chatting = !bin && list === 'chat' && chat !== null, abouting = !bin && list === 'about', meet = chatting && meeting?.page === chat ? meeting : null
  const nodes = tree ? flat(tree) : [], isLesson = (id: string | null | undefined) => !!id && nodes.some((n) => n.id === id && n.lesson)
  const made = chatting && !meet ? pairs[chat] ?? null : null
  /** The lesson that the open chat is beside. */
  const lessonBy = chatting && !meet ? [chats.find((c) => c.id === chat)?.lesson, begunBy[chat], made].find(isLesson) ?? null : null
  // What was made there takes the place of the lesson, until it is closed.
  const paired = made && (!tree || noPage(made) || nodes.some((n) => n.id === made)) ? made : lessonBy
  /** The page beside the chat that is open. */
  const near = roomy && paired && nodes.some((n) => n.id === paired) ? paired : null
  /** The quiz or the outline beside the chat that is open. */
  const quiz = roomy && noPage(paired) ? paired : null
  /** The lesson is on the screen: by itself, or beside its chat. */
  const lessonNear = !!near && near === lessonBy, reading = lessonBy ?? (!bin && !list && !drawing && isLesson(open) ? open : null)
  /** The chat that the open page was made in, and where it leads back to. */
  const madeIn = !bin && !list && !drawing ? nodes.find((n) => n.id === open)?.chat ?? null : null
  /** Which lessons have something that was asked under their pages. */
  const [underIt, setUnderIt] = useState<Record<string, boolean>>({}), [hasOutline, setHasOutline] = useState<Record<string, boolean>>({})
  useEffect(() => { if (reading) api.talk(reading).then((t) => { setUnderIt((a) => ({ ...a, [reading]: t.tested.length > 0 || t.threads.some((x) => x.turns.length > 0) })); setHasOutline((a) => ({ ...a, [reading]: t.outline === true })) }, () => {}) }, [reading, version])
  // A chat that was open is open again after a reload.
  useEffect(() => { if (chatting) sessionStorage.setItem('meno.chat', chat); else sessionStorage.removeItem('meno.chat') }, [chatting, chat])
  const aboutPage = (tree ? flat(tree) : []).find((n) => n.about)?.id ?? null
  /** What is typed in the box is about this: the map, the chat, or the open page. */
  const about = planning ? 'map' : chatting ? chat : abouting ? aboutPage ?? 'about' : madeIn && nodes.find((n) => n.id === open)?.board ? madeIn : open

  const refresh = useCallback(async () => {
    const [t, f] = await Promise.all([api.tree(), api.folders()])
    setTree(t)
    // Whoever opens a page right after this knows already which one is about them.
    now.current.about = flat(t).find((n) => n.about)?.id ?? null
    setFolders(f)
    // They may have left it by the time it is there.
    if (now.current.bin) { const gone = await api.trashed(); setBin((b) => b && gone) }
    return t
  }, [])
  const show = useCallback(async (id: string | null, at: Spot | null = null) => {
    // What was typed on the page being left is safe before the next one opens. If saving fails, a copy is kept.
    await page.current?.save().catch(() => {})
    setLine(null)
    setTrouble(null)
    setBin(null)
    setTyping(null)
    if (id === 'map') { setSpot(at); setList('map'); return }
    if (id === 'practice') { setList('practice'); return }
    if (noPage(id)) { setSheet({ id: idIn(id), title: '', review: false, via: now.current.list === 'chat' && now.current.chat ? now.current.chat : viaOf(idIn(id)) }); setList('sheet'); return }
    if (id && id === now.current.about && !at) { setList('about'); return }
    if (id?.startsWith('chat:')) { setChat(id.slice(5)); setList('chat'); return }
    setDrawing(null)
    setLeft(null)
    setList(null)
    setSpot(at)
    setOpen(id)
    void api.setState({ lastPage: id }).catch(() => {})
  }, [])

  useEffect(() => {
    void (async () => {
      try {
        const [t, s, f] = await Promise.all([api.tree(), api.state(), api.folders()])
        setTree(t)
        setFolders(f)
        setTheme(s.theme)
        setTraces(!!s.traces)
        if (!s.traces) setList((l) => (l === 'traces' ? null : l))
        setOpen(s.lastPage ?? flat(t)[0]?.id ?? null)
        if (s.first) { const { id } = await api.meet(false); setChat(id); setList('chat'); setFirst(true); box.current?.focus() }
        else if (!now.current.list && before()?.at === 'trash') setBin(await api.trashed())
        else if (s.lastPage && !now.current.list && flat(t).some((n) => n.about && n.id === s.lastPage)) setList('about')
      } catch (e) { setTrouble((e as Error).message) }
      setUp(true)
    })()
    const stop = listen((e) => {
      if (e.type === 'hello') sendDrafts()
      if (e.type === 'hello') void api.making().then(setMaking, () => {})
      if (e.type === 'chats' || e.type === 'talk' || e.type === 'hello') void api.chats().then(setChats, () => {})
      if (e.type === 'models' || e.type === 'hello') void api.models().then(setModels, () => {})
      if (e.type === 'board') drawn(e.id)
      heardTrace(e)
      if (e.type === 'making') { setMoved((n) => n + 1); setMaking(e.pages); if (e.ready) setReady(e.ready) }
      if (e.type === 'tree' || e.type === 'hello') void refresh().catch(() => {})
      if (e.type === 'page' || e.type === 'talk' || e.type === 'tree' || e.type === 'practice' || e.type === 'outline' || e.type === 'lines' || e.type === 'books' || e.type === 'hello') setVersion((v) => v + 1)
      page.current?.event(e)
    }, () => {
      // A new server has a new secret. Unsaved typing is kept in this browser and comes back after the reload.
      void page.current?.save(true).catch(() => {})
      sessionStorage.setItem('meno.ask', now.current.ask)
      location.reload()
    })
    onReach(setReached)
    const leave = () => { void page.current?.save(true).catch(() => {}) }
    const hidden = () => { if (document.visibilityState === 'hidden') void page.current?.save().catch(() => {}) }
    window.addEventListener('pagehide', leave)
    document.addEventListener('visibilitychange', hidden)
    return () => { stop(); window.removeEventListener('pagehide', leave); document.removeEventListener('visibilitychange', hidden) }
  }, [refresh])
  useEffect(() => { document.documentElement.dataset.theme = theme; if (up) window.menoApp?.theme(theme) }, [theme, up])
  useEffect(() => { if (!ready) return; const t = setTimeout(() => setReady(null), 1700); return () => clearTimeout(t) }, [ready])

  // The open page can go to the trash from here, from another tab, or from outside. Then its neighbour opens.
  // In the order they are shown, so that the neighbour is the one next to it.
  const all = folders ? flat([...folders.rest, ...folders.groups.flatMap((g) => g.pages)]) : tree ? flat(tree) : []
  // Loose notes are on a page that is not in the sidebar.
  const held = near ?? open
  const title = all.find((p) => p.id === held)?.title ?? (spot?.page === held ? spot?.title : undefined)
  const folder = folders?.groups.find((g) => has(g.pages, held)) ?? null
  // The folder of the page that is open is the one to be open, also when the page has been moved.
  const [seen, setSeen] = useState<string | null>(null)
  if (seen !== `${held} ${folder?.id}`) { setSeen(`${held} ${folder?.id}`); if (folder) setOpened(folder.id) }
  const canvas = all.find((p) => p.id === held)?.board ?? null
  const place: Place | null = !up || !tree ? null : bin ? { at: 'trash' } : list === 'chat' ? (chat ? { at: 'chat', id: chat, ...((near ?? quiz ?? (roomy && !tree ? paired : null)) && { beside: paired! }) } : null) : list === 'file' ? (file ? { at: 'file', id: file.id } : null) : list === 'sheet' ? (sheet ? { at: 'sheet', id: sheet.id } : null) : list === 'search' ? { at: 'search', words: find.q } : list === 'folder' ? { ...(shelf ?? asks), at: 'folder' } : list === 'docs' ? { ...doc, at: 'docs' } : list === 'book' ? { at: 'book', id: book.id } : list === 'traces' ? { at: 'traces', id: traceOf.id } : list ? { at: list } : !open ? { at: 'none' } : { at: 'page', id: open, ...(drawing && !canvas && { drawing }), ...(spot?.page === open && !flat(tree).some((n) => n.id === open) && { spot }) }
  /** Shows a place they have been to, if it is still there. */
  const places = usePlaces(place, first, (p) => (p.at === 'folder' ? !p.id || !folders || folders.groups.some((g) => g.id === p.id) : p.at !== 'page' || !!p.spot || !tree || flat(tree).some((n) => n.id === p.id)), async (to) => {
    await page.current?.save().catch(() => {})
    let gone: TrashItem[] | null = null
    if (to.at === 'trash') gone = await api.trashed()
    else if (to.at === 'chat') {
      const all = await api.chats()
      // What was said while Meno got to know them, and was not saved, is not shown again.
      if (!all.some((c) => c.id === to.id) && !live.some((l) => l.page === to.id) && (await api.talk(to.id)).threads.some((t) => t.turns.length)) return false
      setChats(all)
    }
    else if (to.at === 'folder') { const f = await api.folders(); if (to.id && !f?.groups.some((g) => g.id === to.id)) return false; setFolders(f); setShelf(to) }
    else if (to.at === 'docs') setDoc({ id: to.id, ...(to.part && { part: to.part }), ...(to.words && { words: to.words }) })
    else if (to.at === 'book') setBook({ id: to.id, name: (await api.book(to.id)).name })
    else if (to.at === 'traces') { if (!traces) return false; setTraceOf({ id: to.id, name: '' }) }
    else if (to.at === 'file') setFile({ id: to.id, page: 1, name: (await api.file(to.id)).name })
    else if (to.at === 'sheet' && isOutline(to.id)) { const o = await api.outline(to.id); setSheet({ id: o.id, title: o.title, review: false, chat: o.chat, via: viaOf(o.id) }) }
    else if (to.at === 'sheet') { const s = await api.sheet(to.id); setSheet({ id: s.id, title: s.title, review: s.review, chat: s.chat, via: viaOf(s.id) }) }
    else if (to.at === 'page') {
      const t = await api.tree()
      if (to.drawing && !(await api.page(to.id)).text.includes(to.drawing)) return false
      if (!flat(t).some((n) => n.id === to.id)) { if (!to.spot) return false; await api.page(to.id) }
      setTree(t)
    }
    setLine(null)
    setTrouble(null)
    setTyping(null)
    setBin(gone)
    if (matchMedia(NARROW).matches) setPanel(null)
    if (to.at === 'chat') { setSpot(null); setPairs((p) => { const { [to.id]: _, ...rest } = p; return to.beside ? { ...rest, [to.id]: to.beside } : rest }); setChat(to.id); setList('chat'); box.current?.focus() }
    else if (to.at === 'page') {
      setLeft(!to.drawing && to.id === now.current.open ? drawing : null)
      setDrawing(to.drawing ?? null)
      setList(null)
      setSpot(to.spot ?? null)
      setOpen(to.id)
      void api.setState({ lastPage: to.id }).catch(() => {})
    } else if (to.at === 'trash' || to.at === 'none') setList(null)
    else { if (to.at === 'search') { const q = to.words ?? ''; setFind((f) => ({ q, n: f.n + 1 })) }; setList(to.at) }
    return true
  })
  /** How many things that they asked for here are under way. */
  const acting = useRef(0)
  /** The page that is on the screen is gone, and `there` says where they are now. */
  const lost = useRef((_there: string | null) => {})
  /** The last page that was open and there. */
  const last = useRef<string | null>(null)
  useEffect(() => {
    lost.current = (there) => {
      if (!list) places.replace()
      // Taken away in another window, no other page comes under their hands: what they are typing would go on it.
      if (list || acting.current || last.current !== open || live.some((l) => l.page === open)) { setOpen(there); return }
      setOpen(null)
      goChat(null, true, () => { box.current?.blur(); setLine('That page is not here any more.') })
    }
  })
  useEffect(() => {
    if (!tree || !open || bin) return
    const list = flat(tree)
    if (list.some((p) => p.id === open)) last.current = open
    else if (spot?.page !== open) lost.current(list[0]?.id ?? null)
  }, [tree, open, bin, spot])
  useEffect(() => { document.title = (typing?.id === held ? typing.title : title) || 'Meno' }, [title, typing, held])

  const attempt = useCallback(async (fn: () => Promise<unknown>) => {
    acting.current++
    try { setLine(null); setBinned(null); await fn() } catch (e) { setLine((e as Error).message) } finally { setTimeout(() => { acting.current-- }, 300) }
  }, [])
  /** The folder they opened in the list themselves, for as long as they go nowhere else. They are in it then. */
  const chosen = useRef<string | null>(null)
  useEffect(() => { chosen.current = null }, [open, list, bin, chat, panel])
  /** A new note is on its way to the screen. What is typed until it is there goes on it. */
  const begun = useRef<{ id: string | null; words: string; on: string | null } | null>(null)
  /** Its name can be typed as soon as it is seen, before the note is there to be written on. */
  const naming = (b: { id: string | null; on: string | null }) => { const at = document.activeElement; return !!b.id && b.id !== b.on && at instanceof HTMLElement && at.dataset['names'] === b.id }
  const starts = (id: string) => { const b = begun.current; if (!b || b.id !== id) return null; begun.current = null; return b.words }
  /** The note did not come. What was typed for it is in the box, and so is what they type next. */
  const astray = (id: string | null) => {
    const b = begun.current
    if (!b || b.id !== id) return
    flushSync(() => { if (b.words) setAsk((a) => [a, b.words].filter(Boolean).join(' ')) })
    begun.current = null
    // They go on with its name, which is kept.
    if (naming(b)) return
    box.current?.focus()
    box.current?.setSelectionRange(box.current.value.length, box.current.value.length)
  }
  /** The folder they are in: the one they opened in the list, or the one of the page that is open. */
  const around = () => (panel === 'notes' ? chosen.current : null) ?? (shelf ? shelf.id || null : !bin && !list ? folder?.id ?? null : null)
  /** An empty note to write on. It goes in the folder they are in, or where the page is that they are on. Anywhere else, Meno finds its place afterwards. */
  const write = (folder?: string, /** They were in another app, so where Meno was left says nothing about it. */ away = false) => {
    if (begun.current) return
    const into = away ? null : folder ?? (panel === 'notes' ? chosen.current : null) ?? (shelf?.id || null), on = !bin && !list ? open : null, mine = { id: null as string | null, words: '', on }
    begun.current = mine
    void attempt(async () => {
      try {
        await page.current?.save()
        const { id } = await api.note({ ...(into && { folder: into }), ...(on && !away && { on }) })
        mine.id = id
        if (panel === 'chats' || matchMedia(NARROW).matches) setPanel(null)
        await refresh()
        if (id === on) page.current?.write?.(starts(id) ?? ''); else await show(id)
      } catch (e) { if (begun.current === mine) astray(mine.id); throw e }
    })
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const b = begun.current
      if (!b || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || naming(b)) return
      if (e.key.length === 1) b.words += e.key; else if (e.key === 'Enter') b.words += '\n'; else if (e.key === 'Backspace') b.words = b.words.slice(0, -1); else return
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    const paste = (e: ClipboardEvent) => {
      const b = begun.current, words = e.clipboardData?.getData('text/plain')
      if (!b || !words || naming(b)) return
      b.words += words
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('paste', paste, true)
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('paste', paste, true) }
  }, [])
  const newBoard = (folder = around()) => attempt(async () => {
    setPanel(null)
    const { id } = await api.create({ title: 'Whiteboard', board: `b_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`, ...(folder && { folder }) })
    await refresh()
    await show(id)
  })
  const create = (kind: 'note' | 'board', folder?: string) => { if (kind === 'note') write(folder); else void newBoard(folder) }
  /** It counts from when it is asked for, so that ⌘Z right after it is about it. */
  const did = async <T,>(fn: () => Promise<T>): Promise<T> => { const was = since.current; since.current = { done: was.done + 1, undone: 0 }; try { return await fn() } catch (e) { since.current = was; throw e } }
  /** Something in the sidebar that leaves the open page where it is. What is typed on it is safe first. */
  const arrange = (fn: () => Promise<unknown>) => void attempt(async () => { try { await did(async () => { await page.current?.save(); await fn() }) } finally { await refresh() } })
  const trash = (id: string) => attempt(async () => {
    const looking = !now.current.bin && !now.current.list
    const list = all
    const i = list.findIndex((p) => p.id === id)
    const gone = new Set(flat([list[i]!]).map((p) => p.id))
    if (open === id) await page.current?.save()
    const { action } = await did(() => api.trash(id))
    if (open && gone.has(open)) {
      const next = list.slice(i).find((p) => !gone.has(p.id)) ?? list.slice(0, i).reverse().find((p) => !gone.has(p.id))
      if (looking) places.replace()
      setOpen(next?.id ?? null)
      void api.setState({ lastPage: next?.id ?? null })
    }
    await refresh()
    setBinned({ says: `“${list[i]!.title || 'Untitled'}” is in the trash.`, action })
  })
  const trashFolder = (id: string, name: string) => attempt(async () => {
    await page.current?.save()
    const { action } = await did(() => api.trashFolder(id))
    await refresh()
    setBinned({ says: `“${name}” is in the trash.`, action })
  })
  const restore = (id: string, folder = false) => attempt(async () => {
    if (folder) { await api.restoreFolder(id); await refresh(); return }
    await api.restore(id)
    await refresh()
    await show(id)
  })
  const back = useCallback((way: 'undo' | 'redo', action?: string) => attempt(async () => {
    await page.current?.save()
    const { near: beside, title: name } = now.current, at = beside ?? (now.current.list || now.current.bin ? null : now.current.open)
    const r: UndoReply = await (way === 'undo' ? api.undo(action) : api.redo())
    const list = flat(await refresh())
    // It may have been something that is on no page, such as a topic of Practice.
    setVersion((v) => v + 1)
    if ('nothing' in r) { setLine(`Nothing to ${way}.`); return }
    if (r.failed.length) { setLine(r.failed.join(' ')); return }
    // What they were looking at is gone with all that is on it, so that is said, with a way back.
    if (at && !list.some((p) => p.id === at)) { setBinned({ says: `“${name || 'Untitled'}” is in the trash.`, action: () => void attempt(async () => { if ('nothing' in await api.redo()) await api.restore(at); await refresh(); setVersion((v) => v + 1); if (beside && now.current.chat) { const to = now.current.chat; setPairs((p) => ({ ...p, [to]: at })) } else await show(at) }) }); return }
    if (r.page && now.current.list !== 'chat' && now.current.list !== 'about' && r.page !== now.current.open && list.some((p) => p.id === r.page)) await show(r.page)
  }), [attempt, refresh, show])

  /** “undo”, typed. It is about what Meno did here. What they did by hand is taken back with ⌘Z or its own Undo. */
  const backHere = (on: string | null, way: 'undo' | 'redo') => attempt(async () => {
    await page.current?.save()
    const r: UndoReply = on ? await api.undoHere(on, way) : { nothing: true }
    await refresh()
    await planned.current().catch(() => {})
    setVersion((v) => v + 1)
    setLine('nothing' in r ? `Nothing to ${way}.` : r.failed.length ? r.failed.join(' ') : `${way === 'undo' ? 'Taken back' : 'Done again'}: ${r.what}.`)
  })

  const bringIn = useRef((_files: { path: string; text: string }[]) => {})
  useEffect(() => {
    bringIn.current = (files) => void attempt(async () => {
      if (!files.length) { setLine('Only Markdown and text files can be brought in.'); return }
      await page.current?.save()
      const { pages } = await did(() => api.bringIn(files))
      await refresh()
      await show(pages[0]!)
    })
  })
  useEffect(() => onDropped((files) => bringIn.current(files), () => dropHere.current), [])

  const showFile = (id: string, from = 1) => void attempt(async () => { await page.current?.save().catch(() => {}); setTrouble(null); setFile({ id, page: from, name: '' }); setBin(null); setPanel(null); setList('file') })
  const trashFile = (f: AboutFile) => void attempt(async () => { const { action } = await did(() => api.trashFile(f.id)); await planned.current().catch(() => {}); setBinned({ says: `${f.name} is in the trash.`, action }) })
  const goTo = (what: 'search' | 'map' | 'practice' | 'about', q = '') => void attempt(async () => { await page.current?.save().catch(() => {}); setBin(null); if (what === 'map') setSpot(null); if (what === 'search') { places.note({ at: 'search', words: q }); setFind((f) => ({ q, n: f.n + 1 })) } setPanel(null); setList(what) })
  /** To the sheet on this topic, or of what is worth asking again. If there is one that is not finished, it is that one. */
  const practise = (of: { topic: string } | { name: string } | { review: true }) => void attempt(async () => { await page.current?.save().catch(() => {}); const { id } = await api.practise(of), s = await api.sheet(id); setTrouble(null); setBin(null); setPanel(null); setSheet({ id, title: s.title, review: s.review, chat: s.chat, via: 'practice' }); setList('sheet') })
  /** To a folder, or to all chats, in the place of the page. */
  const goTraces = (id = '') => void attempt(async () => { await page.current?.save().catch(() => {}); setTrouble(null); setTraceOf({ id, name: '' }); setBin(null); setPanel(null); setList('traces') })
  const goShelf = (to: Shelf | 'chats') => void attempt(async () => { await page.current?.save().catch(() => {}); if (to === 'chats') setChats(await api.chats()); else setShelf({ ...to, up: folderWay(folders?.groups ?? [], to.id).slice(0, -1).map((g) => g.id).reverse() }); setTrouble(null); setBin(null); setPanel(null); setList(to === 'chats' ? 'chats' : 'folder') })
  const goBook = (id: string) => void attempt(async () => { await page.current?.save().catch(() => {}); const { name } = await api.book(id); setTrouble(null); setBook({ id, name }); setBin(null); setPanel(null); setList('book') })
  const goDocs = (to: InDocs) => void attempt(async () => { await page.current?.save().catch(() => {}); setTrouble(null); setDoc(to); setBin(null); setPanel(null); setList('docs') })
  /** Opens a list, with the row of what is open in view. */
  const goList = (what: 'chats' | 'notes', keys = false) => { withKeys.current = keys; const at = shelf ? shelf.id : folder?.id; if (what === 'notes' && at) setOpened(at); if (what !== panel) setFolding(null); setPanel(what); setArrive((n) => n + 1) }
  const flip = (what: 'chats' | 'notes') => (keys: boolean) => { if (panel === what) setPanel(null); else goList(what, keys) }
  /** Closes the list. With the keyboard, that goes back to the button it came from. */
  const shut = (keys = false) => { setPanel(null); if (keys) side.current?.querySelector<HTMLElement>(`[data-bar="${panel === 'chats' ? 'Chats' : 'Notes'}"]`)?.focus() }
  /** A chat is on its way to the screen. What is sent meanwhile is for that one. */
  const arriving = useRef<Promise<void> | null>(null)
  const queued = useRef<{ words: string; via?: 'voice' } | null>(null)
  /** What stood in the box when they set off for another place, and what they have typed since. */
  const leaving = useRef<string | null>(null)
  const later = (w: string) => { const had = leaving.current; return had === null || w === had ? '' : w.startsWith(had) ? w.slice(had.length).trimStart() : w }
  /** If they stayed where they were, nothing was typed on the way. Where they went is on the screen by then. */
  const there = () => { setTimeout(() => { if (!arriving.current) leaving.current = null }, 100) }
  const goChat = (id: string | null, fresh = false, then?: (chat: string) => void) => { leaving.current = ask; const p = attempt(async () => {
    await page.current?.save().catch(() => {})
    const to = id ?? (await api.chat(fresh)).id
    setChats(await api.chats())
    setBin(null)
    setSpot(null)
    setChat(to)
    setList('chat')
    box.current?.focus()
    then?.(to)
  }).finally(() => { if (arriving.current === p) { arriving.current = null; there() } }); arriving.current = p }
  /** To the chat beside a lesson: this one, or the one that goes on there, or a new one. `words` is what stands in the box for it. */
  const goLesson = (on: string, { words = ask, id, fresh = false, then }: { words?: string; id?: string | undefined; fresh?: boolean; then?: (chat: string) => void } = {}) => { leaving.current = words; const p = attempt(async () => {
    try {
      await page.current?.save().catch(() => {})
      const to = id ?? (await api.chat(fresh, on)).id
      setBegunBy((b) => ({ ...b, [to]: on }))
      setChats(await api.chats())
      setPairs(({ [to]: _, ...rest }) => rest)
      setBin(null)
      setSpot(null)
      setPanel(null)
      setOlder(null)
      setOpen(on)
      setChat(to)
      setList('chat')
      box.current?.focus()
      then?.(to)
    } catch (e) {
      // It stays in the box, and is not tried again by itself.
      if (queued.current) { const { words: w } = queued.current; queued.current = null; setAsk((a) => a || w) }
      throw e
    }
  }).finally(() => { if (arriving.current === p) { arriving.current = null; there() } }); arriving.current = p }
  /** What was asked under its pages before. */
  const goOlder = (on: string, entry: string | null = null) => goLesson(on, { then: (to) => { setOlder({ chat: to, entry }); if (entry) setSpot({ page: on, title: '', text: '', entry }) } })
  /** The button on a lesson: the chat that was open there last, or what there was before there were any. */
  const openLesson = (on: string) => { const last = chats.find((c) => c.lesson === on); if (!last && underIt[on]) goOlder(on); else goLesson(on, { id: last?.id }) }
  const search = useRef(() => {}), jot = useRef<(away?: boolean) => void>(() => {})
  const toThat = useRef<(id: string) => void>(() => {})
  useEffect(() => { search.current = () => goTo('search'); jot.current = (away) => write(undefined, away); toThat.current = (id) => goChat(id) })
  // In the Mac app ⌘J comes from anywhere, also before there is anything here.
  useEffect(() => { if (!up) return; window.menoApp?.onNote((away) => { if (!now.current.first) jot.current(away) }); return () => window.menoApp?.onNote(null) }, [up])
  // What was begun in the small window beside Preview goes on here.
  useEffect(() => { if (!up) return; window.menoApp?.onChat((id) => { if (!now.current.first) toThat.current(id) }); return () => window.menoApp?.onChat(null) }, [up])
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && !e.isComposing && !now.current.first) { const k = e.key.toLowerCase(); if (k === 'k' || k === 'j') { e.preventDefault(); if (k === 'k') search.current(); else jot.current() } } }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const since = useRef({ done: 0, undone: 0 })
  useEffect(() => {
    const touched = (e: PointerEvent) => { if ((e.target as Element).closest?.('main')) since.current = { done: 0, undone: 0 } }
    window.addEventListener('pointerdown', touched, true)
    return () => window.removeEventListener('pointerdown', touched, true)
  }, [])
  // Outside the text, ⌘Z takes back the last thing done to a page: a rename, a move, the trash.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z' || typingIn(document.activeElement)) return
      e.preventDefault()
      // The docs say to try it, and there is nothing of theirs on the screen there.
      if (now.current.list === 'docs' && !now.current.bin) return
      const way = e.shiftKey ? 'redo' : 'undo'
      // On a whiteboard it takes back what was drawn, or what was done in the sidebar since they last touched the board.
      const s = since.current
      if (!board.current || !onBoard()) void back(way)
      else if (way === 'undo' ? s.done : s.undone) { const d = way === 'undo' ? -1 : 1; s.done += d; s.undone -= d; void back(way) }
      else board.current.back(way)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [back])

  const box = useRef<HTMLTextAreaElement>(null)
  /** Fetches what the map or the chat shows again. */
  const planned = useRef<() => Promise<void>>(async () => {})
  /** What was in the box before they began to talk. */
  const typed = useRef<string | null>(null)
  /** What is in the box and not sent belongs to the chat it was said or typed in. Every page has the same box. */
  const where = chatting ? chat : abouting ? 'about' : up ? '' : null, drafts = useRef(new Map<string, string>()), stood = useRef(where)
  /** Sent before anything was open. It stays in the box, and goes as soon as something is. */
  const early = useRef<{ via: 'voice' | undefined } | null>(null)
  useLayoutEffect(() => {
    if (stood.current === where || where === null) return
    // What was typed before anything was open is for what opens first.
    if (stood.current === null) { stood.current = where; return }
    // What was sent on the way has gone, and what was typed on the way is for where they went.
    const sent = queued.current, fresh = later(ask)
    drafts.current.set(stood.current, fresh ? leaving.current ?? '' : sent ? '' : ask)
    stood.current = where
    leaving.current = null
    typed.current = null
    setUnsure(0)
    setAsk(sent ? '' : fresh || (drafts.current.get(where) ?? ''))
  }, [where, ask])
  /** It could not be sent, so it goes back where it came from. */
  const putBack = (to: string | null, words: string) => { if (to === null || stood.current === to) setAsk((a) => a || words); else drafts.current.set(to, drafts.current.get(to) || words) }
  /** How many words had been heard when they last typed: those are in what is typed now, or were taken out of it. */
  const heard = useRef({ all: 0, had: 0 })
  const rest = (w: string) => { const all = w.split(' ').filter(Boolean); heard.current.all = all.length; return all.slice(heard.current.had).join(' ') }
  const talker = useRef<{ send(): boolean }>(null)
  /** The page of a lesson that is in view. */
  const sectionOn = (on: string) => { const p = partsOf.current[on]; return p ? sectionName(p.titles, p.n) : null }
  /** Something is waiting for its page to be opened. */
  const opening = useRef(false)
  const again = useRef<(words: string, via: 'voice' | undefined, tries: number) => void>(() => {})
  const submit = (words = ask, via?: 'voice', tries = 0) => {
    const said = words.trim().toLowerCase().replace(/[.!]+$/, '')
    if (!said) return
    const way = /^(undo|redo)( that)?$/.exec(said)?.[1]
    // On a board it is about the board, and never about a page that is out of sight.
    if (way) { setAsk(''); if (!board.current || (chatting && !drew.current)) { if (about) void backHere(about === 'about' ? null : about, way as 'undo' | 'redo') } else if (!board.current.back(way as 'undo' | 'redo')) setLine(`Nothing to ${way}.`); return }
    if (where === null) { early.current = { via }; return }
    if (arriving.current) {
      // The words stay in the box until then. Sent twice meanwhile, they still go once.
      const first = !queued.current
      queued.current = { words: later(words) || words, via }
      if (first) void arriving.current.finally(() => setTimeout(() => { const q = queued.current; queued.current = null; if (q) again.current(q.words, q.via, 0) }, 30))
      return
    }
    const on = about, from = where
    // There is nothing about them yet, so there is no page for it either.
    if (on === 'about') { void attempt(async () => { await api.aboutPage(); await refresh(); setTimeout(() => again.current(words, via, 0), 0) }); return }
    if (!on) { setLine('Open a page first.'); return }
    // Sent while the page is still being opened, it stays in the box until it is known which page of a lesson is in view.
    if (!bin && !list && !canvas && !drawing && shownPages.current?.id !== on && tries < 40) {
      if (!tries && opening.current) return
      opening.current = true
      setTimeout(() => { if (now.current.open === on) again.current(words, via, tries + 1); else opening.current = false }, 25)
      return
    }
    opening.current = false
    // What is asked on a lesson is asked in the chat beside it.
    if (!planning && !chatting && !abouting && !drawing && isLesson(on)) { goLesson(on, { words }); submit(words, via); return }
    setOlder(null)
    // It goes to the page that is open behind the trash, so that page is shown.
    if (bin) setBin(null)
    if (!planning && !chatting && !abouting) setList(null)
    setAsk('')
    // It goes back in the box if it never got as far as being kept.
    // Under a list there may be a board. It comes back first.
    // Notes from a chat are talked about there, with the notes beside it.
    if (madeIn && !canvas) { opening.current = false; goBeside(madeIn, on); setTimeout(() => again.current(words, via, 0), 0); return }
    const at = planning || abouting || (chatting && !near) ? null : chatting ? canvas : canvas ?? drawing
    // What is typed or drawn there is saved first, so that Meno reads it as it is.
    const beside = chatting ? near ?? quiz ?? (!roomy && paired && (noPage(paired) || nodes.some((n) => n.id === paired)) ? paired : null) : null, over = !chatting && at && madeIn ? open : null
    const marked = !bin && (!list || lessonNear) && !at ? page.current?.picked?.() : undefined
    // The next ask on a board looks at it once the last one has been drawn.
    const last = at && (!chatting || drew.current) && drawingOn.current.get(at)
    drew.current = false
    // In a lesson, what is said stays on the page it was said on.
    const section = chatting ? lessonBy && sectionOn(lessonBy) : at || abouting ? null : sectionOn(on)
    // The map starts with nothing said on it, so nothing asked before is being answered.
    const unseen = planning && !foot?.querySelector(':scope > :not(.past) .turn.by-meno')
    const turn = talk(on, async (e) => {
      await last
      if (beside) { await page.current?.save().catch(() => {}); await keepQuiz.current?.().catch(() => {}) }
      for (let n = 0; at && board.current?.id !== at && n < 60; n++) await new Promise((r) => setTimeout(r, 50))
      const it = at && board.current?.id === at ? board.current : null
      if (at && !it) asking(at, words)
      await api.box(on, words, e, { ...(it && { scene: await it.scene(words) }), ...(via && { via }), ...(section !== null && { section }), ...(marked && { marked }), ...(unseen && { unseen }), ...(beside && { beside }), ...(over && { over }) })
    }, () => putBack(from, words), at, section, words)
    if (at) drawingOn.current.set(at, turn)
    void turn
  }
  useEffect(() => { again.current = submit })
  useEffect(() => { const had = early.current; if (where === null || !had) return; early.current = null; again.current(now.current.ask, had.via, 0) }, [where])
  /** While they talk, it ends that, and what was said is sent once it is all there. */
  const enter = () => { if (!talker.current?.send()) submit() }
  /** Meno has drawn on the board beside the chat for what was said last. */
  const drew = useRef(false)
  const talk = async (on: string, send: (e: (e: BoxEvent) => void) => Promise<void>, notKept = () => {}, target: string | null = null, section: string | null = null, words = '') => {
    const key = ++count.current
    let kept = false
    let entry: BoxEvent | null = null
    setLine(null)
    setAway(false)
    setLive((l) => [...l, { key, page: on, entry: null, section, thread: null, parts: [], steps: [], writing: false, words }])
    const change = (c: Partial<Live>) => setLive((l) => l.map((x) => (x.key === key ? { ...x, ...c } : x)))
    const here = () => !now.current.bin && (now.current.from === on || (on === 'map' ? now.current.list === 'map' : now.current.chat === on ? now.current.list === 'chat' : now.current.list === 'about' ? now.current.about === on : now.current.open === on && !now.current.list))
    try {
      await send((e) => {
        if (e.type === 'entry') { kept = true; entry = e; if (target) void take(target, e); change({ entry: e.entry, thread: e.thread }); if (stopped.current.delete(key)) void api.cancel(e.entry).catch(() => {}) }
        else if (e.type === 'writing') change({ writing: true })
        else if (e.type === 'steps') { change({ steps: e.steps, over: false }); if (target) void take(target, e) }
        else if (e.type === 'text' || e.type === 'reply') { change({ parts: e.parts, over: e.type === 'reply', ...(e.type === 'reply' && { steps: e.steps ?? [] }) }); if (target) void take(target, e) }
        else if (e.type === 'line') { if (e.offline) setAway(true); if (here() && (!target || now.current.near || board.current?.id !== target)) setLine(e.text); else if (target) void take(target, e) }
        else if (e.type === 'drawing') { target = e.board; if (e.more) addsTo(target); else if (e.page !== on) drawsOn(target); asking(target, words); if (entry) void take(target, entry); if (!here()) return; if (e.page === on) setDrawing(e.board); else if (now.current.chat === on && now.current.list === 'chat') void goNear(on, e.page).catch(() => {}); else { change({ page: e.page }); void refresh().then(() => show(e.page), () => {}) } }
        else if (e.type === 'draw' || e.type === 'stroke' || e.type === 'act') { if (now.current.near) drew.current = true; if (target) void take(target, e) }
        else if (e.type === 'sources' && here()) void page.current?.sources().catch((x: unknown) => setLine((x as Error).message))
        else if (e.type === 'search' && here()) { goTo('search', e.words) }
        else if (e.type === 'open' && here()) { if (now.current.chat === on && now.current.list === 'chat') void goNear(on, e.page, e.made).catch(() => {}); else void refresh().then(() => show(e.page), () => {}) }
      })
    } catch (e) {
      if (!kept) notKept()
      if (here()) setLine((e as Error).message)
      else if (target) void take(target, { type: 'line', text: (e as Error).message })
    }
    // The kept reply takes its place first, so nothing blinks.
    if (target) await take(target, 'over')
    if (on === 'map' || now.current.chat === on || now.current.list === 'about') await planned.current().catch(() => {})
    else if (now.current.open === on) await page.current?.talked()
    setLive((l) => l.filter((x) => x.key !== key))
  }
  /** Opens a page beside a chat. A lesson is read on its own, and where there is no room for both it takes the place of the chat. */
  const goNear = async (to: string, id: string, made = false) => {
    if (id === now.current.lesson && now.current.chat === to && matchMedia(ROOM).matches) { await page.current?.save().catch(() => {}); setPairs(({ [to]: _, ...rest }) => rest); return }
    if (noPage(id) && matchMedia(ROOM).matches) {
      await page.current?.save().catch(() => {})
      if (now.current.chat !== to || now.current.list !== 'chat') return
      setPanel(null)
      setPairs((p) => ({ ...p, [to]: id }))
      return
    }
    const n = flat(await refresh()).find((x) => x.id === id)
    if (!n || n.lesson || n.about || !matchMedia(ROOM).matches) { if (!made || n?.lesson || id.startsWith('sheet:')) await show(id); return }
    await page.current?.save().catch(() => {})
    if (now.current.chat !== to || now.current.list !== 'chat') return
    setPanel(null)
    setPairs((p) => ({ ...p, [to]: id }))
  }
  /** From the whole of a page that was made in a chat to that chat, with the page beside it. */
  const goBeside = (to: string, id: string) => { void page.current?.save().catch(() => {}); setLine(null); setPanel(null); setSpot(null); setPairs((p) => ({ ...p, [to]: id })); setChat(to); setList('chat'); box.current?.focus() }
  const undoFor = (entry: string) => attempt(async () => {
    await page.current?.save()
    const r = await api.undoFor(entry)
    await refresh()
    if ('nothing' in r) setLine('Nothing to undo.'); else if (r.failed.length) setLine(r.failed.join(' '))
    await planned.current().catch(() => {})
  })
  /** Something that is changed by hand where it stands. What it says is shown with its Undo, unless that is said there. */
  const byHand = (fn: () => Promise<Changed | null | unknown>, tell = false, then?: () => void) => void attempt(async () => {
    await page.current?.save().catch(() => {})
    const r = (await did(fn)) as Changed | null
    if (tell && r?.action) setBinned({ says: `${r.text}.`, action: r.action })
    await refresh()
    await planned.current().catch(() => {})
    then?.()
  })
  /** A subject of the plan that has no lesson is learned in a chat of its own. */
  const learn = (name: string) => void attempt(async () => { const { id, had } = await api.planOpen(name); goChat(id, false, (to) => { if (!had) void talk(to, (e) => api.planGo(to, name, e)) }) })
  const pressMeet = (what: 'enough' | 'more' | 'save' | 'bring') => { if (!chat) return; box.current?.focus(); void talk(chat, (e) => api.meetPress(chat, what, e)) }
  const startMeet = (bring: boolean) => { leaving.current = ask; void attempt(async () => { const { id } = await api.meet(bring); setChat(id); setList('chat'); box.current?.focus() }).finally(() => there()) }
  /** Nothing is asked any more. Leaving the conversation is what ends it. */
  const skip = () => { setFirst(false); goChat(null, true, (to) => { if (to !== chat) places.replace() }) }
  // Whatever takes them away from it before it is saved ends it, and nothing they said there is kept. They can go straight back.
  const asked = meeting?.page
  useEffect(() => {
    if (!asked || (chatting && chat === asked)) return
    setMeeting(null)
    const words = drafts.current.get(asked) ?? ''
    drafts.current.delete(asked)
    void api.meetLeave(asked).then((r) => { if (r.back) setBinned({ says: 'Setup was not saved.', ms: 50_000, action: () => void attempt(async () => { await api.meetBack(asked); if (words) drafts.current.set(asked, words); setBin(null); setSpot(null); setChat(asked); setList('chat'); box.current?.focus() }) }) }, () => {})
  }, [asked, chatting, chat, attempt])
  const met = useCallback((m: Meeting | null) => { setMeeting(m); if (!m) setFirst(false) }, [])
  const actsOn = (on: string | null): Acts => ({
    undo: (u) => { if ('step' in u) byHand(() => api.meetUndo(on!, u.step)); else void back('undo', u.action).then(() => planned.current()).catch(() => {}) },
    about: () => goTo('about'),
    map: () => goTo('map'),
    edit: (row, to) => byHand(() => api.meetEdit(on!, row, to)),
    again: (row) => byHand(() => api.meetAgain(on!, row)),
    press: pressMeet,
    start: () => { box.current?.focus(); void talk(on!, (e) => api.planStart(on!, e)) },
    aside: () => byHand(() => api.plan(on, { do: 'aside' })),
    off: (row, idea) => byHand(() => api.plan(on, { do: 'remove', row, ...(idea && { idea }) })),
    apply: (turn) => byHand(() => api.plan(on, { do: 'apply', turn })),
    not: (turn) => byHand(() => api.plan(on, { do: 'not', turn })),
    note: (id) => void attempt(() => api.noteOpen(id)),
    chat: (id) => goChat(id),
    pdf: (turn) => void attempt(async () => { await api.pdfOpen(on!, turn) }),
    page: (id) => void attempt(() => (chatting && on === chat ? goNear(chat, id) : show(id))),
    beside: near ?? quiz,
    trash: openTrash,
    file: (id) => showFile(id),
    say: (words) => { box.current?.focus(); void talk(on!, (e) => api.box(on!, words, e), undefined, null, null, words) },
    bring: (path) => void attempt(async () => { await page.current?.save().catch(() => {}); const { page: id } = await did(() => api.bringFile(path)); await refresh(); await show(id) }),
    busy: live.some((l) => l.page === on),
  })
  const goals: GoalActs = {
    show: (id) => byHand(() => api.goal({ do: 'show', id })),
    rename: (id, name) => byHand(() => api.goal({ do: 'rename', id, name }), true),
    away: (id) => byHand(() => api.goal({ do: 'away', id }), true),
    remove: (id) => byHand(() => api.goal({ do: 'delete', id }), true),
    // What has gone rusty in it is asked first, in a chat.
    back: (id) => { let rusty = false; byHand(async () => { const r = await api.goal({ do: 'back', id }); rusty = !!r?.rusty; return r }, true, () => { if (rusty) goChat(null, true, (to) => void talk(to, (e) => api.goalCheck(to, id, e))) }) },
  }
  /** Another goal is more than a line when a plan is made for the old one: Meno says what it would change. */
  const lineActs: LineActs = { fix: (id, text) => byHand(() => api.lineFix(id, text), true), forget: (id) => byHand(() => api.lineForget(id), true), chat: (id) => goChat(id) }
  const bookActs: BookActs = { open: goBook, forget: (id) => { if (inBook) goTo('about'); byHand(() => api.bookForget(id), true) }, fix: (id, text) => byHand(() => api.noteFix(id, text), true), drop: (id) => byHand(() => api.noteForget(id), true), chat: (id) => goChat(id), go: (id) => void attempt(() => api.noteOpen(id)) }
  const editAbout: Acts['edit'] = (row, to) => { const m = /^goal(?::(.+))?$/.exec(row); if (m && to?.text) void api.about().then((a) => { const p = a.plans.find((x) => x.id === m[1]); if (p) submit(`Instead of “${p.name}” I now work towards “${to.text}”`); else byHand(() => api.aboutEdit(row, to), true) }, () => {}); else byHand(() => api.aboutEdit(row, to), true) }
  /** Pressed before the server has said which one it is: it is stopped as soon as that is known. */
  const stop = (at: Live) => {
    board.current?.stop()
    if (at.entry) void api.cancel(at.entry).catch(() => {})
    else stopped.current.add(at.key)
  }
  // Esc stops the reply that is being written on this page. A board does that itself.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const at = live.findLast((l) => l.page === about) ?? (going?.page === about ? going : undefined)
      if (e.key !== 'Escape' || e.isComposing || inDocs || !at) return
      e.preventDefault()
      stop(at)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [live, about, going, inDocs])

  const openTrash = () => void attempt(async () => { await page.current?.save().catch(() => {}); const gone = await api.trashed(); setPanel(null); setList(null); setBin(gone) })
  const closeNear = () => { void page.current?.save().catch(() => {}); if (chat) setPairs(({ [chat]: _, ...rest }) => rest); box.current?.focus() }
  /** Away with the chat beside a lesson, which is read by itself then. */
  const closeChat = () => { if (lessonBy) void show(lessonBy) }
  const closeDrawing = () => { void page.current?.save().catch(() => {}); setLeft(drawing); setDrawing(null) }
  // With nothing else to end, Esc closes the list. In a narrow window it lies over the page, and pressing the page closes it.
  useEffect(() => {
    if (!panel) return
    // Whatever else it ends has had its turn by then.
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.isComposing) setTimeout(() => { if (!e.defaultPrevented) setPanel(null) }) }
    const press = (e: PointerEvent) => { if (matchMedia(NARROW).matches && !(e.target as Element).closest?.('nav, .menu')) setPanel(null) }
    window.addEventListener('keydown', key)
    window.addEventListener('pointerdown', press)
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('pointerdown', press) }
  }, [panel])

  /** The whiteboard on the screen, and what Meno is doing on it. */
  const over = !bin && !list && open && title !== undefined ? canvas ?? drawing : null
  const busy = over || (near && canvas) ? live.findLast((l) => l.page === about) : undefined
  /** What Meno is replying to here, which can be stopped. */
  const replying = bin ? undefined : live.findLast((l) => l.page === about) ?? (going?.page === about ? going : undefined)
  /** Where that is: its folder, what it is under, and itself. */
  const way = ((): Crumb[] => {
    if (bin || first) return []
    if (chatting && !lessonNear) return [{ name: 'Chats', go: () => goShelf('chats') }, { name: chats.find((c) => c.id === chat)?.name || 'New chat' }]
    if (filing) return [{ name: 'Settings', go: () => goTo('about') }, { name: 'About you', go: () => goTo('about') }, { name: filing.name }]
    if (inTraces) return traceOf.id ? [{ name: 'Traces', go: () => goTraces() }, { name: traceOf.name || 'Trace' }] : [{ name: 'Traces' }]
    if (inBook) return [{ name: 'Settings', go: () => goTo('about') }, { name: 'Reading notes', go: () => goTo('about') }, { name: book.name || 'PDF' }]
    if (inDocs) return doc.id && docName(doc.id) ? [{ name: 'Docs', go: () => goDocs({ id: '' }) }, { name: docName(doc.id)! }] : []
    if (answering && !answering.title) return []
    if (answering) return answering.review || isOutline(answering.id) ? [{ name: answering.title }] : [{ name: 'Practice', go: () => goTo('practice') }, { name: answering.title }]
    const down = (id: string): Crumb[] => folderWay(folders?.groups ?? [], id).map((g) => ({ name: g.name, go: () => goShelf({ id: g.id }) }))
    // Its own name is over what is in it, so that alone is no way.
    if (shelf) { const to = down(shelf.id); return shelf.of ? [...to, { name: kindName(shelf.of) }] : to.length > 1 ? [...to.slice(0, -1), { name: to.at(-1)!.name }] : [] }
    if ((list && !lessonNear) || !held || title === undefined) return []
    const at = wayTo(folder?.pages ?? folders?.rest ?? tree ?? [], held)
    const own = (typing?.id === held ? typing.title : title) || 'Untitled'
    // The page with the loose notes is in no list.
    const up: Crumb[] = !at ? [] : at.at(-1)!.about ? [{ name: 'Settings', go: () => goTo('about') }] : [
      ...(folder ? [...down(folder.id), ...(folder.pages.some((p) => p.lesson) ? [((of: 'lessons' | 'notes') => ({ name: kindName(of), go: () => goShelf({ id: folder.id, of }) }))(at[0]!.lesson ? 'lessons' : 'notes')] : [])] : [{ name: 'Notes', go: () => goShelf({ id: '' }) }]),
      ...at.slice(0, -1).map((n) => ({ name: n.title || 'Untitled', go: () => void show(n.id) })),
    ]
    if (canvas) return up
    if (drawing && !near) return [...up, { name: own, go: closeDrawing }, { name: 'Drawing', within: true }]
    const part = pages?.id === held && pages.titles.length > 1 ? pages.titles[pages.n] || 'Untitled' : null
    return part ? [...up, { name: own, go: () => page.current?.turn?.(0) }, { name: part }] : [...up, { name: own }]
  })()
  const onItsWay = making.length > 0 ? <Mark mood="making" says="Lesson on its way" size={14} done={making.reduce((n, m) => n + m.done, 0) / Math.max(1, making.reduce((n, m) => n + m.of, 0))} /> : ready && <span className="settle"><Mark mood="ready" says="Lesson ready" size={14} /></span>
  /** What stands at a lesson that is being written, or has just been. */
  const marked = (n: TreeNode) => { const made = making.find((m) => m.page === n.id); return made ? <Mark mood="making" says="Lesson on its way" size={18} done={made.done / made.of} /> : ready === n.id && <span className="settle"><Mark mood="ready" says="Lesson ready" size={18} /></span> }
  /** Not in the docs, as nobody has it who did not turn it on by hand. */
  const tracesItem = { says: 'Traces', icon: <Listed size={18} />, run: () => goTraces() }
  /** The bar, from the top. Another button is another line here. */
  const bar: BarItem[] = [
    { name: 'New', icon: <Plus size={20} />, menu: [
      { says: 'Chat', icon: <Bubble />, run: () => newChat() },
      { says: 'Note', icon: <NewPage />, run: () => create('note') },
      { says: 'Whiteboard', icon: <NewBoard />, run: () => create('board') },
      { says: 'Folder', icon: <Folder />, run: () => { goList('notes'); setFolding({ take: null, inside: shelf?.id || null }) } },
    ] },
    { name: 'Search', icon: <Find size={20} />, here: !bin && list === 'search', go: () => goTo('search') },
    { name: 'Chats', icon: <Bubble size={20} />, here: (chatting && !lessonNear) || (!bin && list === 'chats'), open: panel === 'chats', go: flip('chats') },
    { name: 'Notes', icon: <NewPage size={20} />, here: !bin && (!list || !!shelf || lessonNear), open: panel === 'notes', go: flip('notes'), mark: panel !== 'notes' && onItsWay },
    { name: 'Map', icon: <MapSheet size={20} />, here: planning, go: () => goTo('map') },
    { name: 'Practice', icon: <Ticked size={20} />, here: practising || (!!answering && !answering.review && !isOutline(answering.id)), go: () => goTo('practice') },
    { name: traces ? 'Settings, docs, traces and trash' : 'Settings, docs and trash', icon: <Gear size={20} />, end: true, here: !!bin || abouting || inDocs || inTraces || !!filing, menu: [
      { says: 'Settings', icon: <Gear />, run: () => goTo('about') },
      { says: 'Docs', icon: <Book />, run: () => goDocs({ id: '' }) },
      ...(traces ? [tracesItem] : []),
      { says: 'Trash', icon: <Bin />, run: openTrash },
    ] },
  ]
  /** Review is only under the box of a chat in which nothing has been said, and only while there is something to ask again. */
  const blank = chatting && !lessonBy && !meet && !first && bare === chat && !live.some((l) => l.page === chat), reviewing = blank && due
  useEffect(() => { if (!blank) return; let on = true; api.review().then((r) => { if (on) setDue(r.ready) }, () => {}); return () => { on = false } }, [blank, version])
  /** To a chat with nothing in it yet. */
  const newChat = () => { if (panel === 'notes' || matchMedia(NARROW).matches) setPanel(null); goChat(null, true) }
  const goBack = <button className="icon go-back" aria-label="Back" title="Back" disabled={!places.can} onClick={places.back}><ToPage /></button>
  const shown = !bin && !list ? open : near
  // A page that is left for a chat or a list is open no longer, though it is where they come back to.
  useEffect(() => { if (up && !shown) void api.tab({ page: null }).catch(() => {}) }, [up, shown])
  /** What is drawn on the board in sight. A drawing in a note is only open by itself. */
  const sheetOn = near ? canvas : canvas ?? drawing
  const keepQuiz = useRef<(() => Promise<void>) | null>(null)
  const quizHandle = useCallback((save: (() => Promise<void>) | null) => { keepQuiz.current = save }, [])
  const nearDo = (near ?? quiz) && <><button className="icon" aria-label="Full width" title="Full width" onClick={() => void attempt(async () => { await keepQuiz.current?.().catch(() => {}); await show(near ?? quiz) })}><Wide /></button><button className="icon" aria-label="Close" title="Close" onClick={closeNear}><Close /></button></>
  const toLesson = (id: string, n?: number) => { if (n !== undefined && n >= 0) opensOn(id, n); void show(id) }
  const outlined = useCallback((o: OutlineData) => setSheet((x) => (x?.id !== o.id || (x.title === o.title && x.chat === o.chat) ? x : { ...x, title: o.title, chat: o.chat })), [])
  /** Of the lesson on the screen: what it covers, what is written of it and what was left out. */
  const outlineBut = reading && hasOutline[reading] && (!chatting || lessonNear) && <button className="to-outline" title="What this lesson covers" onClick={() => void attempt(async () => { const { id } = await api.outlineOf(reading); await show(`outline:${id}`) })}><Listed size={16} /><span>Outline</span></button>
  // An outline is changed in a chat of its own, and not in the one beside a lesson.
  const askedIn = answering && ([answering.via, answering.chat].find((c) => chats.some((x) => x.id === c && !(isOutline(answering.id) && x.lesson))) ?? null)
  const leads = answering && askedIn ? { chat: askedIn, page: `${isOutline(answering.id) ? 'outline' : 'sheet'}:${answering.id}` } : madeIn && open ? { chat: madeIn, page: open } : null
  const toChat = leads && <button className="to-chat" title="Open its chat" onClick={() => goBeside(leads.chat, leads.page)}><Bubble size={16} /><span>{chats.find((c) => c.id === leads.chat)?.name || 'Chat'}</span></button>
  const lessonChat = reading && !chatting && <button className="to-chat" title="The chat of this lesson" onClick={() => openLesson(reading)}><Bubble size={16} /><span>Chat</span></button>
  const past = chatting && lessonBy && older?.chat === chat ? older : null
  /** The reply whose trace is open. It lies over what is open beside the chat, which is there again after it. */
  const beTraced = traces && chatting && tracing?.chat === chat && !past ? tracing : null
  const flipTrace = traces ? (entry: string) => { if (matchMedia(NARROW).matches) setPanel(null); void page.current?.save().catch(() => {}); setTracing((t) => (t?.chat === chat && t?.entry === entry ? null : { chat: chat!, entry, full: false })) } : undefined
  const picking = models && { models, onPick: (part: Part, to: Models['all'][number]['id']) => void attempt(async () => setModels(await api.pickModel(part, to))) }
  const mood = useWorking(!!busy, !!busy && (busy.writing || busy.parts.length > 0))

  return (
    <div className="app">
      <nav aria-label="Pages" ref={side} onKeyDown={(e) => { if (e.key !== 'Escape' || e.nativeEvent.isComposing || !panel) return; e.preventDefault(); e.stopPropagation(); shut(true) }}>
        <Bar items={first ? [] : bar} onLogo={first ? undefined : newChat} />
        {!first && panel && <section className="side" aria-label={panel === 'chats' ? 'Chats' : 'Notes'}>
        <h2>{panel === 'chats' ? 'Chats' : 'Notes'}</h2>
        {panel === 'chats' ? <Chats rows={chats} current={chatting ? chat : null} onOpen={(id) => { if (matchMedia(NARROW).matches) setPanel(null); goChat(id) }} onBook={goBook} /> :
        <Sidebar tree={others(tree ?? [], shown)} folders={folders && { ...folders, rest: others(folders.rest, shown), groups: folders.groups.map((g) => ({ ...g, pages: others(g.pages, shown) })) }} current={shown} typing={typing} opened={opened} onOpened={(id) => { chosen.current = id; setOpened(id) }} making={folding} onMaking={setFolding} arrive={arrive}
          mark={marked}
          parts={(n, name, depth) => !drawing && pages?.id === n.id && pages.titles.length > 0 && (
            <ul className="parts" aria-label={`Pages of ${name}`}>{pages.titles.map((t, i) => <li key={i}><button className="name" title={t} style={{ paddingLeft: 24 + depth * 14 }} aria-current={i === pages.n ? 'true' : undefined} onClick={() => { if (matchMedia(NARROW).matches) setPanel(null); page.current?.turn?.(i) }}>{t || 'Untitled'}</button></li>)}</ul>
          )}
          act={{
            show: (id) => void show(id), picked: shut, create: (kind, folder) => create(kind, folder), trash: (id) => void trash(id), trashFolder: (id, name) => void trashFolder(id, name),
            rename: (id, name) => arrange(() => api.rename(id, name, false, true)), move: (id, to) => arrange(() => api.place(id, to)),
            newFolder: (name, { take, inside }) => arrange(async () => { const { id } = await api.newFolder(name, take, inside); if (!take) { chosen.current = id; setOpened(id) } }), renameFolder: (id, name) => arrange(() => api.changeFolder(id, { name })), moveFolder: (id, before, inside) => arrange(() => api.changeFolder(id, { before, inside })),
          }} />}
        </section>}
      </nav>
      <main className={`${chatting || abouting || practising || answering ? 'chatting' : ''}${near ?? quiz ?? (beTraced && roomy ? beTraced : null) ? ' paired' : ''}${lessonBy ? ' by-lesson' : ''}` || undefined}>
        {meet && (!meet.empty || meet.first) && <header className="bar">{!first && goBack}<h2>{!meet.empty && 'Getting to know you'}</h2><div>{meet.first && <button className="pill" onClick={skip}>Skip</button>}{!meet.empty && !meet.set && <button className="pill" disabled={!!replying} onClick={() => pressMeet('enough')}>That’s enough</button>}</div></header>}
        {lessonBy && chat && <LessonHead back={!lessonNear && goBack} rows={chats.filter((c) => c.lesson === lessonBy)} current={chat} name={chats.find((c) => c.id === chat)?.name ?? ''} older={!!underIt[lessonBy]} atOlder={!!past} onOpen={(id) => goLesson(lessonBy, { id })} onOlder={() => setOlder({ chat, entry: null })} onNew={() => goLesson(lessonBy, { fresh: true })} onClose={closeChat} />}
        {!over && !lessonBy && (!meet || meet.empty) && !first && up && <header className="where-at">{goBack}{(planning || practising) && <div key={list} className="goal-top" ref={setTop} />}{!meet && way.length > 0 && <Path way={way} />}{filing && <button className="pill original" onClick={() => void attempt(() => api.openFile(filing.id, 'open'))}>Original</button>}{outlineBut}{toChat}{lessonChat}</header>}
        {bin ? (
          <div className="scroll">
            <article className="page">
              <h1 className="title">Trash</h1>
              {!bin.length && <p className="nothing">Empty</p>}
              <ul className="bin">
                {bin.map((t) => (
                  <li key={t.id}><span>{t.folder ? <Folder /> : t.file && <Paper />}{t.title || 'Untitled'}</span>{t.file && <Forever name={t.title} onYes={() => void attempt(async () => { await api.deleteFile(t.id); await refresh() })} />}<button className="icon" aria-label={`Put ${t.title || 'Untitled'} back`} title="Put back" onClick={() => (t.file ? void attempt(async () => { await api.restoreFile(t.id); await refresh() }) : void restore(t.id, t.folder))}><Back /></button></li>
                ))}
              </ul>
            </article>
          </div>
        ) : past && lessonBy ? (
          <Older key={lessonBy} lesson={lessonBy} entry={past.entry} version={version} onRemove={(turn) => attempt(() => api.removeTurn(lessonBy, turn))} onTrouble={setTrouble} />
        ) : list === 'chat' && chat ? (
          <ChatView onTrace={flipTrace} traced={beTraced?.entry ?? null} onGoing={setGoing} acts={actsOn(chat)} onMeet={met} onEmpty={(id, empty) => setBare((b) => (empty ? id : b === id ? null : b))} key={chat} id={chat} name={chats.find((c) => c.id === chat)?.name ?? ''} said={!tree || chats.some((c) => c.id === chat)} version={version} again={planned} live={live.filter((l) => l.page === chat)} onWait={(turn) => { box.current?.focus(); void talk(chat, (e) => api.waitWhat(chat, turn, e)) }} onRemove={(turn) => { box.current?.focus(); void attempt(() => api.removeTurn(chat, turn)) }} onUndo={(entry) => void undoFor(entry)} onOpen={(id, words) => void attempt(async () => show(id, { page: id, title: (await api.page(id)).title, text: words, entry: null }))} onTrouble={setTrouble} />
        ) : list === 'about' ? (
          <SettingsView picking={picking} books={bookActs} lines={lineActs} drop={dropHere} onFile={showFile} onDeleteFile={trashFile} theme={theme} onTheme={(t) => { setTheme(t); void api.setState({ theme: t }).catch(() => {}) }} version={version} again={planned} live={live.filter((l) => l.page === aboutPage)} acts={actsOn(aboutPage)} onEdit={editAbout} onOff={(row, idea) => byHand(() => api.plan(null, { do: 'remove', row, ...(idea && { idea }) }), true)} onMeet={startMeet} onRemove={(turn) => { box.current?.focus(); if (aboutPage) void attempt(() => api.removeTurn(aboutPage, turn)) }} onTrouble={setTrouble} />
        ) : filing ? (
          <FileView key={filing.id} id={filing.id} page={filing.page} version={version} onName={(name) => setFile((f) => f && f.id === filing.id && f.name !== name ? { ...f, name } : f)} onGone={() => { goTo('about'); setLine('That file is not here any more.') }} onTrouble={setTrouble} />
        ) : list === 'map' ? (
          <MapView lines={lineActs} top={top} goals={goals} version={version} again={planned} live={live.filter((l) => l.page === 'map')} foot={foot} past={spot?.page === 'map' ? spot.entry : null} onOpen={(id) => void show(id)} onSubject={learn} onLearn={(name) => goChat(null, true, (to) => { const words = `teach me ${name}`; void talk(to, (e) => api.box(to, words, e), undefined, null, null, words) })} onTrouble={setTrouble} />
        ) : inDocs ? (
          <DocsView at={doc} onGo={goDocs} onType={(words) => places.note({ at: 'docs', id: '', words })} />
        ) : list === 'chats' ? (
          <ChatsView rows={chats} onOpen={goChat} onBook={goBook} />
        ) : inBook ? (
          <BookView key={book.id} id={book.id} version={version} acts={bookActs} onName={(name) => setBook((b) => (b.name === name ? b : { ...b, name }))} onGone={() => goTo('about')} onTrouble={setTrouble} />
        ) : shelf ? (folders &&
          <ShelfView key={`${shelf.id} ${shelf.of}`} of={shelf.of} name={shelf.of ? kindName(shelf.of) : folders.groups.find((g) => g.id === shelf.id)?.name ?? 'Notes'} groups={folders.groups.filter((g) => (g.inside ?? '') === shelf.id)} pages={others(folders.groups.find((g) => g.id === shelf.id)?.pages ?? folders.rest, null)} mark={marked} onFolder={(id) => goShelf({ id })} onPage={(id) => void show(id)} />
        ) : inTraces ? (traces && (traceOf.id ? <TraceView key={traceOf.id} id={traceOf.id} onName={(name) => setTraceOf((t) => ({ ...t, name }))} /> : <TracesView version={version} onOpen={goTraces} onTrouble={setTrouble} />)
        ) : list === 'practice' ? (
          <PracticeView top={top} goals={goals} version={version} onTopic={practise} onRemove={(t) => byHand(() => api.practiceRemove(t), true)} onTrouble={setTrouble} />
        ) : answering && isOutline(answering.id) ? (
          <OutlineView key={answering.id} id={answering.id} version={version + moved} onLesson={toLesson} onOutline={outlined} onTrouble={setTrouble} />
        ) : answering ? (
          <SheetView key={answering.id} id={answering.id} version={version} onSheet={(s) => { setSheet((x) => (x?.id !== s.id || (x.title === s.title && x.review === s.review && x.chat === s.chat) ? x : { ...x, title: s.title, review: s.review, chat: s.chat })); if (s.review && s.state === 'checked') setDue(false) }} onDone={(s) => { if (s.review) newChat(); else if (askedIn && answering.via !== 'practice') { const to = askedIn; setPairs(({ [to]: _, ...rest }) => rest); setChat(to); setList('chat') } else goTo('practice') }} onTrouble={setTrouble} />
        ) : list === 'search' ? (
          <Search key={find.n} first={find.q} onType={(words) => places.note({ at: 'search', words })} onOpen={(s) => { if (s.file) showFile(s.file.id, s.file.page); else if (s.entry && isLesson(s.page)) goOlder(s.page, s.entry); else void show(s.page, s) }} onTrouble={setTrouble} />
        ) : null}
        {/* Always in the same place, so that a page goes from beside its chat to the whole width and back as it is. */}
        {quiz && <section inert={!!beTraced} className="near quiz" aria-label={quiz.startsWith('outline:') ? 'Outline' : 'Quiz'}><div className="near-do">{nearDo}</div>{quiz.startsWith('outline:') ? <OutlineView key={quiz} id={idIn(quiz)} version={version + moved} onLesson={toLesson} onTrouble={setTrouble} /> : <SheetView key={quiz} id={quiz.slice(6)} version={version} handle={quizHandle} onSheet={nothing} onDone={closeNear} onTrouble={setTrouble} />}</section>}
        {held && title !== undefined && !quiz && (near || (!bin && !list)) && <section inert={!!near && !!beTraced} className={near ? 'near' : 'whole'} aria-label={near ? title || 'Untitled' : undefined}>
          {sheetOn ? (
            <Whiteboard key={sheetOn} way={near ? [] : way} board={sheetOn} page={held} title={title} back={near ? null : goBack} chat={madeIn ?? (near ? chat : null)} near={!!near} end={near ? nearDo : toChat} part={!canvas} handle={(h) => { page.current = h; board.current = h }} onStop={busy ? () => stop(busy) : null} typing={hearing || ask !== ''} foot={near ? null : foot} spot={spot?.page === held ? spot : null} onSide={setBeside} onPersona={setPersona} onTitle={(t) => setTyping({ id: held, title: t })} onTitleSaved={() => void refresh().then(() => setTyping(null), () => {})} onTrouble={setTrouble} />
          ) : <>
            {near && (lessonNear ? <header className="where-at">{goBack}{way.length > 0 && <Path way={way} />}{outlineBut}</header> : <div className="near-do">{nearDo}</div>)}
            <PageView at={left} onPages={setPages} onDrawing={(b) => { void page.current?.save().catch(() => {}); setLine(null); if (near) void show(near).then(() => setDrawing(b)); else setDrawing(b) }} key={held} id={held} title={title} lesson={!!all.find((p) => p.id === held)?.lesson} blank={!!all.find((p) => p.id === held)?.blank} starts={() => starts(held)} astray={() => astray(held)} onType={() => box.current?.focus()} handle={(h) => { page.current = h }} onOpen={(id) => { if (all.some((p) => p.id === id)) void show(id); else setLine('That page is not here any more.') }} onTitle={(t) => setTyping({ id: held, title: t })} onTitleSaved={() => void refresh().then(() => setTyping(null), () => {})} onTrouble={setTrouble} onGone={() => { setSpot(null); void refresh() }} spot={spot?.page === held ? spot : null} live={live.filter((l) => l.page === held)} onWait={(turn) => { box.current?.focus(); void talk(held, (e) => api.waitWhat(held, turn, e), undefined, null, sectionOn(held)) }} onRemove={(turn) => { box.current?.focus(); void attempt(() => api.removeTurn(held, turn)) }} />
          </>}
        </section>}
        {beTraced && <section className={`near trace${beTraced.full || !roomy ? ' full' : ''}`} aria-label="Trace"><TraceView key={beTraced.entry} id={beTraced.entry} head={<TraceHead full={beTraced.full} onFull={roomy ? () => setTracing({ ...beTraced, full: !beTraced.full }) : null} onClose={() => { setTracing(null); box.current?.focus() }} />} /></section>}
        <div className={`foot${over ? ' over' : ''}${over && beside ? ' beside' : ''}${(searching || shelf || inDocs || inBook || inTraces || list === 'chats') && !trouble && !line && !binned ? ' none' : ''}`}>
          <div ref={setFoot} className="said" />
          {(trouble ?? line) ? <p className="line" role="status">{trouble ?? line}</p> : binned && <p className="line" role="status">{binned.says} <button onClick={() => { if (typeof binned.action === 'string') void back('undo', binned.action); else binned.action() }}>Undo</button></p>}
          {/* In Settings everything is changed by hand, Practice is no conversation, and Search has a box of its own. */}
          {!abouting && !filing && !practising && !answering && !searching && !shelf && !inDocs && !inBook && !inTraces && list !== 'chats' && <form ref={measured} className="ask" onSubmit={(e) => { e.preventDefault(); enter() }}>
            {/* Another page or board is another thing to talk about. */}
            <Talker key={`${about} ${drawing}`} ref={talker} left={() => { setUnsure(0); if (typed.current === null) return; if (!chatting) setAsk(typed.current); typed.current = null }} plain={chatting} kept={chatting ? () => { typed.current = null; setUnsure(0) } : undefined} busy={mood}
              off={!reached || away} says={!reached ? 'Meno cannot be reached' : away ? 'Claude cannot be reached' : undefined}
              began={() => { setLine(null); setHearing(true) }}
              ended={() => { setHearing(false); setUnsure(0) }}
              heard={(w, loose = 0) => { setUnsure(loose); if (typed.current === null) { typed.current = ask; heard.current = { all: 0, had: 0 } } setLine(null); setAsk(w === null ? typed.current : `${typed.current} ${rest(w)}`.trim()); if (w === null) typed.current = null }}
              said={(w) => { const all = `${typed.current ?? ask} ${rest(w)}`.trim(); typed.current = null; setAsk(all); submit(all, 'voice') }}
              failed={setLine}
            />
            {/* What may still be heard differently is grey, which a box for typing cannot show by itself. */}
            {unsure > 0 && <div className="loose" aria-hidden ref={(el) => { if (el && box.current) el.scrollTop = box.current.scrollTop }}>{ask.slice(0, -unsure)}<span>{ask.slice(-unsure)}</span></div>}
            <textarea ref={box} rows={1} aria-label="Ask Meno" placeholder={meet?.set || (meet && !meet.first && meet.empty) ? 'Tell Meno what’s changed' : meet ? 'Tell Meno' : persona ? `Talk to ${persona}` : 'Ask Meno'} autoComplete="off" value={ask} onFocus={() => { if (about && !planning) void api.warm(about).catch(() => {}) }} onChange={(e) => { early.current = null; setAsk(e.target.value); if (typed.current !== null) { typed.current = e.target.value; heard.current.had = heard.current.all } setLine(null) }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); enter() } }} />
            {picking && !meet && !first && !planning && <Model {...picking} part={!chatting && !abouting && (canvas || (drawing && !madeIn)) ? 'board' : 'chat'} className="model" after={() => box.current?.focus()} />}
            <Go ready={!!ask.trim()} off={!ask.trim() && !hearing} onStop={replying ? () => stop(replying) : null} />
          </form>}
          {reviewing && <div className="again"><button className="topic" style={{ visibility: ask || hearing ? 'hidden' : undefined }} onClick={() => practise({ review: true })}>Review</button></div>}
          {chatting && hearing && <Clock />}
          {meet?.empty && !hearing && <button className="bring" onClick={() => pressMeet('bring')}>Bring in what another AI knows about you</button>}
        </div>
      </main>
    </div>
  )
}
