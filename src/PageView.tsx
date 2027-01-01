import { EditorView } from '@codemirror/view'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ServerEvent, Sources as Rests, Talk } from '../shared/api.ts'
import { ApiError, TAB, api } from './api.ts'
import { changeFromOutside, createEditor, drawingChanged, pagesOf, picked, restsOn, setLocked, turn, turnTo, unpick, wroteThis, type Pages } from './editor.ts'
import { PageSync, type Draft } from './sync.ts'
import { blocks, sectionAt } from '../shared/pageOps.ts'
import type { Note, Rest } from '../shared/book.ts'
import { Foot, Sources, titled } from './Sources.tsx'
import { setUp } from './board/setup.ts'
import { Sees, Tested, Threads, type Live } from './Talk.tsx'

const draftKey = (id: string) => `meno.draft.${id}`
type Kept = Draft & { by: string }
const readDraft = (id: string): Kept | null => { try { return JSON.parse(localStorage.getItem(draftKey(id)) ?? 'null') as Kept | null } catch { return null } }
function keepDraft(id: string, d: Draft | null): void {
  try { if (d) localStorage.setItem(draftKey(id), JSON.stringify({ ...d, by: TAB })); else if (readDraft(id)?.by === TAB) localStorage.removeItem(draftKey(id)) } catch { }
}

export type PageHandle = { save(leaving?: boolean): Promise<void>; event(e: ServerEvent): void; /** Read the conversation again. */ talked(): Promise<void>; /** Show what the lesson on this page rests on. */ sources(): Promise<void>; /** Open a page of the lesson. */ turn?(n: number): void; /** The words marked in a lesson, to be asked about. They are marked no longer. */ picked?(): string; /** Go on writing at the end, with these words first. */ write?(words: string): void }
/** `stay`: they are somewhere else on the page, and stay there. */
function write(v: EditorView, words: string, stay = false): void {
  const at = v.state.doc.length
  if (!stay) v.focus()
  v.dispatch({ changes: { from: at, insert: words }, selection: { anchor: at + words.length }, ...(words && { userEvent: 'input.type' }) })
}
/** The pen its figures are drawn with is there before they are, so that none of them is another height a moment later. Not waited for long. */
const handThere = () => { setUp(); return Promise.race([document.fonts.load("20px 'Excalifont'").catch(() => []), new Promise((r) => setTimeout(r, 600))]) }
const inView = (at: number) => [turnTo(at), EditorView.scrollIntoView(at, { y: 'center' })]
const pageKey = (id: string) => `meno.page.${id}`
/** It opens on this page of it. */
export const opensOn = (id: string, n: number) => { try { localStorage.setItem(pageKey(id), String(n)) } catch { } }
type Props = {
  id: string
  title: string
  /** Only Meno writes on it. */
  lesson: boolean
  /** A new note that nothing is on yet. */
  blank: boolean
  /** What was typed for it while it was on its way, if it was asked for just now. */
  starts: () => string | null
  /** It could not be opened, or was left before it was there. */
  astray: () => void
  handle: (h: PageHandle | null) => void
  onOpen: (page: string) => void
  onDrawing: (board: string) => void
  /** The drawing that has just been closed, to be shown again. */
  at: string | null
  onTitle: (title: string) => void
  /** The pages of the lesson, and which one is in view. */
  onPages: (p: Pages & { id: string }) => void
  onTitleSaved: () => void
  onTrouble: (message: string | null) => void
  onGone: () => void
  /** Typing on a lesson goes to the box. `words`: what was typed there before it could not be any more. */
  onType: (words?: string) => void
  /** Replies on their way on this page. */
  live: Live[]
  onWait: (turn: string) => void
  onRemove: (turn: string) => void
  /** What to bring into view once the page is there. */
  spot: { text: string; entry: string | null } | null
}

/** One open page. Mounted fresh for every page, so nothing of the last one can leak into the next. */
export function PageView({ id, title, lesson, blank, starts, astray, handle, onOpen, onDrawing, at, onTitle, onPages, onTitleSaved, onTrouble, onGone, onType, live, onWait, onRemove, spot }: Props) {
  const place = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLTextAreaElement>(null)
  const view = useRef<EditorView | null>(null)
  const typedTitle = useRef<string | null>(null)
  const [value, setValue] = useState(title)
  const [talk, setTalk] = useState<Talk | null>(null)
  const [halting, setHalting] = useState<'stop' | 'go' | null>(null)
  const [rests, setRests] = useState<Rests | null>(null)
  /** On the page about them, what Meno sees follows the lines. */
  const about = useRef(false)
  const [there, setThere] = useState(false)
  const [locked, setLockedHere] = useState(lesson)
  const [pages, setPages] = useState<Pages>({ titles: [], n: 0 })
  const [notes, setNotes] = useState<Note[]>([])
  const scroll = useRef<HTMLDivElement>(null)
  const go = (n: number) => { if (!view.current) return; turn(view.current, n); scroll.current?.scrollTo(0, 0) }
  const goRef = useRef(go)
  const calls = useRef({ lesson, starts, astray, blank, onOpen, onDrawing, at, onTrouble, onGone, onTitle, onPages, onType, handle })
  useLayoutEffect(() => { calls.current = { lesson, starts, astray, blank, onOpen, onDrawing, at, onTrouble, onGone, onTitle, onPages, onType, handle }; goRef.current = go })

  // The name can change elsewhere, but never under the learner's hands.
  useEffect(() => { if (typedTitle.current === null) setValue(title) }, [title])
  useLayoutEffect(() => {
    const h = heading.current
    if (!h) return
    const fit = () => { h.style.height = '0'; h.style.height = `${h.scrollHeight}px` }
    fit()
    void document.fonts.ready.then(fit)
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [value])

  const saveTitle = async (leaving = false) => {
    const t = typedTitle.current
    if (t === null) return
    typedTitle.current = null
    try { await api.rename(id, t, leaving) } catch (e) { typedTitle.current ??= t; calls.current.onTrouble(`Not saved. ${(e as Error).message}`); throw e }
  }
  const saveTitleRef = useRef(saveTitle)
  useLayoutEffect(() => { saveTitleRef.current = saveTitle })
  // What was typed in it while the page was on its way out is saved too.
  useEffect(() => () => { if (typedTitle.current !== null) void saveTitleRef.current().catch(() => {}) }, [])

  useEffect(() => {
    let sync: PageSync | null = null
    let ended = false
    // Something can happen to the page while it is still being opened. It is dealt with once the text is there.
    const early: ServerEvent[] = []
    let asked = 0, making = false
    const talked = () => { const n = ++asked; return api.talk(id).then((t) => { about.current = t.sees.length > 0; if (ended || n !== asked) return; setTalk(t); if (making && !t.making) restAgain(); making = !!t.making }, () => {}) }
    void talked()
    const wrote = () => api.written(id).then((w) => { if (!ended && view.current) { wroteThis(view.current, w.markdown); setLocked(view.current, w.locked); setLockedHere(w.locked) } }, () => {})
    /** What its sentences rest on, for the notes at the foot. A lesson can do without. */
    const sourced = (): Promise<Rest[]> => api.sources(id).then((r) => r.proofs.filter((p) => !p.wrong && p.source).map((p) => ({ in: p.in, text: p.text, url: p.source, title: titled(r, p.source) })), () => [])
    const restAgain = () => { if (calls.current.lesson) void sourced().then((r) => { if (!ended && view.current) restsOn(view.current, r) }) }
    const event = (e: ServerEvent) => {
      if (e.type === 'board') drawingChanged(e.id)
      if ((e.type === 'talk' && e.page === id) || e.type === 'hello') void talked()
      if (!sync) early.push(e)
      else if (e.type === 'op' && e.op.page === id) { if (e.op.op.kind === 'publish_lesson' && view.current) wroteThis(view.current, e.op.op.markdown); void sync.op(e.op); restAgain() }
      else if (e.type === 'page' && e.id === id) { void sync.moved(e.hash).catch(() => {}); if (about.current) void talked(); if (e.tab === null) { void wrote(); restAgain() } }
      else if (e.type === 'save_now' && e.pages.includes(id)) void sync.flush().then(() => sync!.report())
      // After a lost connection, whatever happened meanwhile was not announced.
      else if (e.type === 'hello') void api.tab({ page: id }).then(() => { sync!.report(); return api.page(id) }).then((p) => sync!.moved(p.hash)).then(wrote).catch(() => {})
    }
    calls.current.handle({ save: async (leaving) => { await Promise.all([saveTitleRef.current(leaving), sync?.flush(leaving)]) }, event, talked, sources: () => api.sources(id).then((r) => { if (!ended) setRests(r) }), turn: (n) => goRef.current(n), write: (words) => { if (view.current) write(view.current, words) }, picked: () => { const v = view.current; if (!v) return ''; const words = picked(v); unpick(v); return words } })
    void (async () => {
      try {
        // The server hears which page this tab shows before the text is read, so no operation falls between the two.
        await api.tab({ page: id, dirty: false })
        const draft = readDraft(id)
        const [loaded, lesson, rested] = await Promise.all([api.page(id, draft?.by), api.written(id).catch(() => ({ markdown: null, locked: false })), calls.current.lesson ? sourced() : [], calls.current.lesson ? handThere() : null])
        if (ended) return
        const v = createEditor(place.current!, loaded.text, {
          typed: () => sync?.typed(),
          toTitle: () => heading.current?.focus(),
          pages: (p) => {
            setPages(p)
            calls.current.onPages({ ...p, id })
            // It opens again where they stopped reading.
            try { if (p.n) localStorage.setItem(pageKey(id), String(p.n)); else localStorage.removeItem(pageKey(id)) } catch { }
          },
          foot: (n) => { if (!ended) setNotes(n) },
          open: (href) => {
            const page = /^(?:page|note):(p_\w+)/.exec(href)?.[1]
            const board = /^board:(b_\w+)$/.exec(href)?.[1]
            if (board) calls.current.onDrawing(board)
            else if (page) calls.current.onOpen(page)
            else if (/^https?:\/\//.test(href)) window.open(href, '_blank', 'noopener,noreferrer')
          },
        }, lesson.locked)
        setLockedHere(lesson.locked)
        view.current = v
        wroteThis(v, lesson.markdown)
        if (rested.length) restsOn(v, rested)
        try { turn(v, Number(localStorage.getItem(pageKey(id)) ?? 0)) } catch { }
        setPages(pagesOf(v.state))
        calls.current.onPages({ ...pagesOf(v.state), id })
        sync = new PageSync({
          text: () => v.state.doc.toString(),
          change: (c) => changeFromOutside(v, c),
          load: () => api.page(id),
          save: (b, leaving) => api.save(id, b, leaving),
          dirty: (dirty) => void api.tab({ dirty }).catch(() => {}),
          trouble: (m) => calls.current.onTrouble(m),
          // Nobody types in a lesson, so what differs there is Meno's, and never kept as words of theirs.
          keep: (d) => { if (!lesson.locked || !d) keepDraft(id, d) },
        }, loaded)
        if (draft && lesson.locked) {
          // Typed when that could still be done, and never saved. It is theirs, so it goes to their page beside the lesson, and only then is it let go of here.
          const here = new Set(blocks(loaded.text).map((b) => b.text)), was = new Set(blocks(draft.base).map((b) => b.text))
          const words = blocks(draft.text).filter((b) => !here.has(b.text) && !was.has(b.text) && !b.text.includes('meno:lesson')).map((b) => b.text).join('\n\n')
          const done = () => { try { localStorage.removeItem(draftKey(id)) } catch { } }
          if (words) void api.words(id, words).then(done, (e: unknown) => calls.current.onTrouble((e as Error).message)); else done()
        } else if (draft) {
          // From here on it is this tab's to clear. If the save that carried it did arrive, or a later one, there is nothing to bring back.
          keepDraft(id, draft)
          if (loaded.saved && draft.saves?.length && Number(loaded.saved) >= Number(draft.saves[0])) keepDraft(id, null)
          else sync.recover(draft)
        }
        for (const e of early.splice(0)) event(e)
        const back = calls.current.at && loaded.text.indexOf(`](board:${calls.current.at})`)
        if (typeof back === 'number' && back >= 0) v.dispatch({ effects: inView(back) })
        setThere(true)
        // On a new note they write at once, and the name can wait, unless that is what they are typing.
        const words = calls.current.starts()
        if (words !== null || calls.current.blank) write(v, words ?? '', document.activeElement === heading.current)
        else if (!heading.current?.value && !lesson.locked) heading.current?.focus()
      } catch (e) {
        if (!ended) calls.current.astray()
        if (e instanceof ApiError && e.code === 'NOT_FOUND') calls.current.onGone()
        else calls.current.onTrouble((e as Error).message)
      }
    })()
    return () => {
      ended = true
      // Not before the box shows what belongs to where they are now.
      const { astray } = calls.current
      setTimeout(astray)
      calls.current.handle(null)
      void sync?.close()
      view.current?.destroy()
      view.current = null
    }
  }, [id])
  // Nobody types in a lesson. What is typed while it is open goes to the box.
  useEffect(() => {
    if (!locked) return
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || e.key.length !== 1 || e.key === ' ') return
      if (document.activeElement && document.activeElement !== document.body && !place.current?.contains(document.activeElement) && !document.activeElement.matches('nav button')) return
      calls.current.onType()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [locked])
  // On a lesson from before lessons were only read, what was said stays on the page of it that it was said on.
  const here = (section: string | null | undefined) => !pages.titles.length || sectionAt(pages.titles, section) === pages.n
  // Opened from a search: the words that were clicked are brought into view, once.
  const shown = useRef<typeof spot>(null)
  useEffect(() => {
    if (!spot || shown.current === spot || !there || (spot.entry && !talk)) return
    if (spot.entry) {
      const said = talk?.threads.flatMap((t) => t.turns).find((u) => u.entry === spot.entry)
      const n = said && pages.titles.length ? sectionAt(pages.titles, said.section) : pages.n
      // Its page of the lesson is opened first.
      if (n !== pages.n) { goRef.current(n); return }
      const el = [...document.querySelectorAll(`[data-entry="${spot.entry}"]`)].find((x) => x.textContent?.replace(/\s+/g, ' ').includes(spot.text.replace(/\s+/g, ' ').slice(0, 30))) ?? document.querySelector(`[data-entry="${spot.entry}"]`)
      shown.current = spot
      el?.scrollIntoView({ block: 'center' })
      return
    }
    const v = view.current
    if (!v) return
    shown.current = spot
    const text = v.state.doc.toString()
    // The words come with their white space taken together, so they are looked for that way.
    const words = spot.text.trim().slice(0, 60).split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    const at = words.length ? new RegExp(words.join('\\s+')).exec(text)?.index : undefined
    if (at !== undefined) v.dispatch({ selection: { anchor: at }, effects: inView(at) })
  }, [spot, there, talk, pages])

  const writing = (what: 'stop' | 'go', all = false) => { setHalting(what); void api.writing(id, what, all).catch((e: unknown) => onTrouble((e as Error).message)).finally(() => setHalting(null)) }
  // A lesson is only read: what is asked about it stands in the chat beside it.
  const said = lesson || !talk ? null : pages.titles.length ? { ...talk, threads: talk.threads.map((t) => ({ ...t, turns: t.turns.filter((u) => here(u.section)) })).filter((t) => t.turns.length) } : talk
  const now = lesson ? [] : live.filter((l) => here(l.section))
  // What was tested is shown beside the answer that showed it.
  const tested = lesson ? [] : (talk?.tested ?? []).filter((r) => here(talk?.threads.flatMap((t) => t.turns).find((u) => u.id === r.turn)?.section))

  return (
    <div className="scroll" ref={scroll}>
      <article className={`page${pages.titles.length ? ' lesson' : ''}${locked ? ' book' : ''}${locked && pages.n ? ' on' : ''}${said?.threads.length || tested.length || talk?.sees.length || talk?.making || rests || now.length ? ' talks' : ''}`}>
        <textarea
          ref={heading}
          className="title"
          data-names={id}
          aria-label="Title"
          rows={1}
          maxLength={300}
          readOnly={locked}
          placeholder={locked ? undefined : 'Untitled'}
          value={value}
          onChange={(e) => {
            const t = e.target.value.replace(/\n/g, ' ')
            typedTitle.current = t
            setValue(t)
            onTitle(t)
          }}
          onBlur={() => void saveTitle().then(onTitleSaved, () => {})}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            const end = e.currentTarget.selectionStart === e.currentTarget.value.length
            if (e.key === 'Enter' || (e.key === 'ArrowDown' && end)) {
              e.preventDefault()
              // Not there to be written on yet: what is typed next is kept for it.
              if (!view.current) { e.currentTarget.blur(); return }
              view.current.focus()
              view.current.dispatch({ selection: { anchor: 0 } })
            }
          }}
        />
        <div ref={place} className="text" onMouseDown={(e) => {
          const v = view.current
          if (!v || locked || (e.target !== e.currentTarget && e.target !== v.contentDOM)) return
          // Below the last line, which may be a drawing.
          const below = e.clientY > (v.contentDOM.lastElementChild?.getBoundingClientRect().bottom ?? 0)
          if (e.target !== e.currentTarget && !below) return
          e.preventDefault()
          if (below) v.dispatch({ selection: { anchor: v.state.doc.length } })
          v.focus()
        }} />
        {locked && notes.length > 0 && <Foot notes={notes} />}
        {talk?.making && <p className="making" role="status">{talk.making.step}{talk.making.can && <button disabled={!!halting} onClick={() => writing(talk.making!.can === 'stop' ? 'stop' : 'go')}>{talk.making.can === 'stop' ? (halting === 'stop' ? 'Stopping' : 'Stop') : talk.making.can === 'write' ? 'Write it' : 'Go on'}</button>}{(talk.making.all ?? 0) > 1 && !halting && <button onClick={() => writing('stop', true)}>{`Stop all ${talk.making.all}`}</button>}</p>}
        {rests && <Sources rests={rests} onClose={() => setRests(null)} />}
        {!!tested.length && <Tested rows={tested} />}
        {!!talk?.sees.length && <Sees rows={talk.sees} />}
        {!lesson && <Threads talk={said} live={now} onWait={onWait} onRemove={onRemove} />}
        {pages.titles.length > 0 && (
          <div className="turns" role="group" aria-label="Pages of this lesson">
            {pages.n > 0 && <button aria-label={`Previous: ${pages.titles[pages.n - 1] || 'Untitled'}`} onClick={() => go(pages.n - 1)}><span aria-hidden>←</span>{pages.titles[pages.n - 1] || 'Untitled'}</button>}
            {pages.n < pages.titles.length - 1 && <button className="next" aria-label={`Next: ${pages.titles[pages.n + 1] || 'Untitled'}`} onClick={() => go(pages.n + 1)}>{pages.titles[pages.n + 1] || 'Untitled'}<span aria-hidden>→</span></button>}
          </div>
        )}
      </article>
    </div>
  )
}
