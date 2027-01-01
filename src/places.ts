import { useEffect, useRef, useState } from 'react'
import type { Spot } from './Lists.tsx'
import type { InDocs } from './Docs.tsx'
import type { Shelf } from './Shelf.tsx'

/** What can fill the screen. Where nothing is open is `none`, which is never gone back to. */
export type Place = { at: 'trash' | 'map' | 'practice' | 'about' | 'chats' | 'none' } | ({ at: 'folder' } & Shelf) | { at: 'traces'; /** The one that is open. Without it, all of them. */ id: string } | ({ at: 'docs' } & InDocs) | { at: 'search'; /** What was looked for there. */ words?: string } | { at: 'file' | 'sheet' | 'book'; id: string } | { at: 'chat'; id: string; /** The page that is open beside it. */ beside?: string } | { at: 'page'; id: string; drawing?: string; /** For a page that is in no list. */ spot?: Spot }
type Entry = { n: number; place: Place }

const name = (p: Place): string => `${p.at} ${'id' in p ? p.id : ''} ${('drawing' in p && p.drawing) || ('beside' in p && p.beside) || ('of' in p && p.of) || ('part' in p && p.part) || ''}`
/** A tab from before may still have the week in it, which is the map now. */
const entry = (): Entry | null => { const e = (history.state as { meno?: Entry } | null)?.meno ?? null; return e && (e.place.at as string) === 'week' ? { ...e, place: { at: 'map' } } : e }
/** What was on the screen before a reload. */
export const before = (): Place | null => entry()?.place ?? null
const put = (how: 'pushState' | 'replaceState', e: Entry) => history[how]({ meno: e }, '')
const scroller = () => document.querySelector<HTMLElement>('main .scroll')

/**
 * Where they have been, kept by the browser, so that its own Back does the same as ours. It follows what is on the screen, however that came there.
 * `go` shows a place again, or says that it is not there any more: then it is passed over. `stay`: what comes next takes the place of what is there.
 * `there` says without asking whether a place still seems to be there.
 */
export function usePlaces(place: Place | null, stay: boolean, there: (p: Place) => boolean, go: (p: Place) => Promise<boolean>) {
  /** Where in it they are, and what is known to be before that. After a reload that is not known. */
  const [been, setBeen] = useState<{ n: number; places: Record<number, Place> }>({ n: 0, places: {} })
  const [settled, setSettled] = useState(0)
  const at = useRef(0), instead = useRef(true), moving = useRef(false), target = useRef<Entry | null>(null)
  const tops = useRef(new Map<number, number>()), still = useRef(() => {})
  const now = useRef({ place, go })
  useEffect(() => { now.current = { place, go } })
  const is = place && name(place)
  useEffect(() => {
    const { place } = now.current
    if (!place || moving.current) return
    const had = entry()
    if (!had || name(had.place) !== name(place)) {
      still.current()
      if (instead.current || had?.place.at === 'none') put('replaceState', { n: had?.n ?? 0, place })
      else { put('pushState', { n: (had?.n ?? 0) + 1, place }); tops.current.delete((had?.n ?? 0) + 1) }
    }
    instead.current = stay
    at.current = entry()!.n
    const n = at.current
    setBeen((b) => ({ n, places: { ...b.places, [n]: place } }))
  }, [is, stay, settled])

  useEffect(() => {
    /** To where they were on it, as soon as there is enough of it to go there. */
    const down = (top: number) => {
      let tries = 0, held = 0
      const t = setInterval(() => {
        const el = scroller()
        if (el && el.scrollHeight - el.clientHeight >= top) { if (Math.abs(el.scrollTop - top) < 2) held++; else { held = 0; el.scrollTop = top } }
        if (held > 2 || ++tries > 60) still.current()
      }, 30)
      still.current = () => { clearInterval(t); still.current = () => {} }
    }
    const pop = async () => {
      target.current = entry()
      if (moving.current || !target.current) return
      moving.current = true
      still.current()
      let to: Entry, way = -1, shown = false
      while (target.current) {
        to = target.current
        target.current = null
        way = to.n < at.current ? -1 : 1
        at.current = to.n
        shown = to.place.at !== 'none' && (!now.current.place || name(to.place) !== name(now.current.place)) && await now.current.go(to.place).catch(() => false)
      }
      moving.current = false
      if (shown) { const top = tops.current.get(to!.n); if (top && to!.place.at !== 'chat') down(top); setSettled((n) => n + 1); return }
      // It is gone, or it is what they are looking at. The next one that way, if there is one.
      if (way > 0 || to!.n > 0) { history.go(way); return }
      instead.current = true
      setSettled((n) => n + 1)
    }
    const popped = () => void pop()
    const scrolled = (e: Event) => { if (!moving.current && e.target === scroller()) tops.current.set(at.current, (e.target as HTMLElement).scrollTop) }
    const own = () => still.current()
    window.addEventListener('popstate', popped)
    document.addEventListener('scroll', scrolled, { capture: true, passive: true })
    for (const k of ['wheel', 'pointerdown', 'keydown'] as const) window.addEventListener(k, own, { capture: true, passive: true })
    return () => { still.current(); window.removeEventListener('popstate', popped); document.removeEventListener('scroll', scrolled, true); for (const k of ['wheel', 'pointerdown', 'keydown'] as const) window.removeEventListener(k, own, true) }
  }, [])
  const can = Array.from({ length: been.n }, (_, n) => been.places[n]).some((p) => !p || (p.at !== 'none' && name(p) !== is && there(p)))
  return { can, back: () => history.back(), /** What is about to be shown comes in the place of what is there now, which is going. */ replace: () => { instead.current = true },
    /** The place they are in, with something in it changed. Elsewhere it does nothing. */ note: (p: Place) => { const e = entry(); if (e && name(e.place) === name(p)) put('replaceState', { ...e, place: p }) } }
}
