import { useEffect, useRef, useState } from 'react'
import { LONG, OFFLINE, SPIRAL, WAVE } from './paths.ts'

/**
 * Meno's mark while something happens. It moves like a pen: a stroke starts, finishes and rests. Nothing turns, pulses or
 * goes round for ever. When the system asks for less motion it holds still, like everything else: only the last frame is shown.
 */
const less = matchMedia('(prefers-reduced-motion: reduce)')
const still = () => less.matches

export type Mood = 'waiting' | 'listening' | 'reading' | 'answering' | 'thinking' | 'making' | 'ready' | 'offline'
/** How long "answering" is drawn, and how long it then rests before Meno is "thinking for longer". */
const LONGER = 1300 + 4000

export function Mark({ mood, size = 22, done = 0, says }: { mood: Mood; size?: number; /** For those who cannot see it. */ says?: string; /** For "making": how much of it is there, from 0 to 1. */ done?: number }) {
  const line = (d: string, name: string, style?: React.CSSProperties) => <path className={name} d={d} pathLength={100} style={style} />
  return (
    <svg className="mark" data-mood={mood} width={size} height={size} viewBox="0 0 128 128" {...(says ? { role: 'img', 'aria-label': says } : { 'aria-hidden': true })}>
      {(mood === 'waiting' || mood === 'listening') && <Voice on={mood === 'listening'} />}
      {mood === 'reading' && <>{line(SPIRAL, 'pale')}{line(SPIRAL, 'trace')}{line(SPIRAL, 'full')}</>}
      {mood === 'answering' && line(SPIRAL, 'draw')}
      {mood === 'thinking' && line(LONG, 'grow')}
      {mood === 'making' && <>{line(SPIRAL, 'track')}{line(SPIRAL, 'part', { strokeDashoffset: 100 - 100 * done, opacity: done ? 1 : 0 })}</>}
      {mood === 'ready' && line(SPIRAL, 'once')}
      {mood === 'offline' && line(OFFLINE, 'still')}
    </svg>
  )
}
/** The spiral, which opens into a wave while Meno listens and winds up again after. */
function Voice({ on }: { on: boolean }) {
  const path = useRef<SVGPathElement>(null)
  const was = useRef(on)
  useEffect(() => {
    if (was.current === on) return
    was.current = on
    if (still()) return
    for (const a of path.current?.querySelectorAll('animate') ?? []) a.beginElement()
  }, [on])
  const move = { dur: '0.85s', begin: 'indefinite', calcMode: 'spline', keyTimes: '0;1', keySplines: '.4 0 .2 1' }
  return (
    <path ref={path} d={on ? WAVE : SPIRAL} strokeWidth={on ? 8 : 10.5}>
      <animate attributeName="d" values={on ? `${SPIRAL};${WAVE}` : `${WAVE};${SPIRAL}`} {...move} />
      <animate attributeName="stroke-width" values={on ? '10.5;8' : '8;10.5'} {...move} />
    </path>
  )
}

/** Nothing yet: reading. Then answering, and after a while thinking for longer. */
export function useWorking(on: boolean, writing: boolean): Mood | null {
  const [longer, setLonger] = useState(false)
  if (!on && longer) setLonger(false)
  useEffect(() => {
    if (!on || !writing) return
    const t = setTimeout(() => setLonger(true), LONGER)
    return () => clearTimeout(t)
  }, [on, writing])
  return !on ? null : !writing ? 'reading' : longer ? 'thinking' : 'answering'
}

/** Beside a reply in a chat: it moves while that is on its way, and then rests as it is. */
export function Beside({ on, writing }: { on: boolean; writing: boolean }) {
  return <Mark mood={useWorking(on, writing) ?? 'waiting'} />
}

/** Where a reply will be. `on` ends when its first words are there, and the mark then fades as they take its place. */
export function Working({ on, writing }: { on: boolean; writing: boolean }) {
  const [longer, setLonger] = useState(false)
  const [gone, setGone] = useState(!on)
  /** It leaves as it was, and does not start over while it fades. */
  const [last, setLast] = useState(writing)
  if (on && gone) { setGone(false); setLonger(false) }
  if (on && last !== writing) setLast(writing)
  useEffect(() => {
    if (!on) { const t = setTimeout(() => setGone(true), 200); return () => clearTimeout(t) }
    if (!writing) return
    const t = setTimeout(() => setLonger(true), LONGER)
    return () => clearTimeout(t)
  }, [on, writing])
  if (!on && gone) return null
  return <div className={`working${on ? '' : ' leaving'}`} {...(on ? { role: 'status', 'aria-label': 'Meno is working' } : { 'aria-hidden': true })}><Mark mood={(on ? writing : last) ? (longer ? 'thinking' : 'answering') : 'reading'} /></div>
}
