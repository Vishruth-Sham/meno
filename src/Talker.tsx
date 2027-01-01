import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { Mic } from './icons.tsx'
import { Mark, type Mood } from './Mark.tsx'
import { ear, type Listening } from './voice.ts'

/** Shorter than this is a tap: it goes on listening until the next one, which leaves the hand free to draw. */
const TAP_MS = 350

/** Meno's mark in the box. Hold it and talk; let go and what was said is sent. */
export function Talker({ ref, plain = false, busy, off, says, began, ended, heard, kept, left, said, failed }: { /** They went somewhere else while it was listening. */ left: () => void; /** One press begins, the next ends, and the words stay in the box until they are sent. */ kept?: () => void; ref: React.Ref<{ send(): boolean }>; /** In a chat the mark stands beside what Meno says, so here is a microphone until it listens. */ plain?: boolean; /** What Meno is doing for an ask on this board. It shows here, and they can talk all the same. */ busy: Mood | null; off: boolean; says: string | undefined; began: () => void; ended: () => void; /** Null: it was called off. */ heard: (words: string | null, unsure?: number) => void; said: (words: string) => void; failed: (why: string) => void }) {
  const [on, setOn] = useState(false)
  const [able] = useState(ear)
  const now = useRef<Listening | null>(null)
  const since = useRef(0)
  /** The press that is under way began by ending what was being said. */
  const ending = useRef(false)
  /** It has been let go, and the last words are on their way. */
  const last = useRef(false)
  /** Pressed again before they came. */
  const again = useRef(false)
  /** Enter was pressed: what is in the box goes, also when nothing was heard. */
  const sending = useRef(false)
  const calls = useRef({ began, ended, heard, kept, left, said, failed })
  useLayoutEffect(() => { calls.current = { began, ended, heard, kept, left, said, failed } })
  const over = () => { now.current = null; last.current = false; sending.current = false; setOn(false); calls.current.ended(); if (again.current) { again.current = false; setTimeout(begin, 0) } }
  const stop = () => { last.current = true; now.current?.stop() }
  const down = () => {
    // Also when it has been let go before the last words came: then it was a tap.
    if (now.current && last.current) { again.current = !again.current; ending.current = !again.current; since.current = performance.now(); return }
    if (now.current) { ending.current = true; stop(); return }
    ending.current = false
    since.current = performance.now()
    begin()
  }
  const begin = () => {
    if (!able) return
    setOn(true)
    calls.current.began()
    now.current = able.listen({
      heard: (w, unsure) => calls.current.heard(w, unsure),
      done: (w) => { const typed = sending.current; over(); if (!typed && calls.current.kept) { if (w) calls.current.heard(w); calls.current.kept() } else if (w || typed) calls.current.said(w); else calls.current.heard(null) },
      failed: (why) => { over(); if (calls.current.kept) calls.current.kept(); else calls.current.heard(null); calls.current.failed(why) },
    })
  }
  const up = () => {
    if (calls.current.kept || ending.current || performance.now() - since.current < TAP_MS) return
    if (again.current) again.current = false
    else stop()
  }
  useEffect(() => {
    if (!on) return
    const key = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; e.preventDefault(); e.stopPropagation(); again.current = false; if (calls.current.kept) { stop(); return } now.current?.cancel(); over(); calls.current.heard(null) }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [on]) // eslint-disable-line react-hooks/exhaustive-deps -- It is only for while it listens.
  // Enter sends what has been said so far.
  useImperativeHandle(ref, () => ({ send: () => { if (!now.current) return false; sending.current = true; stop(); return true } }))
  useEffect(() => () => { if (now.current) { now.current.cancel(); now.current = null; calls.current.ended(); calls.current.left() } }, [])
  const space = (e: React.KeyboardEvent) => e.key === ' ' || e.key === 'Enter'
  // A browser that cannot listen has nothing to press.
  if (!able) return null
  return (
    <button
      type="button" className="talker" aria-label="Talk to Meno" title={kept ? (on ? 'Stop' : 'Talk') : 'Hold to talk'} aria-pressed={on} disabled={!able || (off && !on)}
      onPointerDown={(e) => { if (e.button !== 0) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); down() }} onPointerUp={up} onPointerCancel={up}
      onKeyDown={(e) => { if (space(e)) { e.preventDefault(); if (!e.repeat) down() } }} onKeyUp={(e) => { if (space(e)) { e.preventDefault(); up() } }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {plain && (kept || !on) && !off ? <Mic /> : <Mark mood={on ? 'listening' : off ? 'offline' : busy ?? 'waiting'} says={says} size={20} />}
    </button>
  )
}
