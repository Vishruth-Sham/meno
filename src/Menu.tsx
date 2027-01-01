import { Fragment, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { More, Tick, Turn } from './icons.tsx'

/** What it says and does. `more`: another list follows. `small`: said beside it, quietly. `on`: whether it is the one picked, for a list where one always is. `rest`: a line is drawn above it. `also`: three dots beside it, for what else can be done with it. */
export type Item = { says: string; run: () => void; icon?: ReactNode; more?: boolean; small?: string; on?: boolean; muted?: boolean; rest?: boolean; also?: { says: string; run: () => void } }

/** A list to pick one thing from, at a place on the screen. `onClose` hears whether it was closed with the keys. */
export function Menu({ x, y, above = false, items, onClose }: { x: number; y: number; /** It ends at that place, and does not begin there. */ above?: boolean; items: Item[]; onClose: (keys?: boolean) => void }) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = box.current!
    // It stays on the screen, also when it was asked for near the bottom.
    el.style.left = `${Math.max(8, Math.min(x, innerWidth - el.offsetWidth - 8))}px`
    el.style.top = `${Math.max(8, Math.min(above ? y - el.offsetHeight : y, innerHeight - el.offsetHeight - 8))}px`
    el.querySelector('button')?.focus()
  }, [x, y, above])
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  const none = !items.length
  useEffect(() => { if (none) close.current() }, [none])
  useEffect(() => {
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !(e.target as Element).closest?.('[aria-haspopup="menu"][aria-expanded="true"]')) close.current() }
    const gone = () => close.current()
    window.addEventListener('pointerdown', out)
    window.addEventListener('blur', gone)
    window.addEventListener('resize', gone)
    return () => { window.removeEventListener('pointerdown', out); window.removeEventListener('blur', gone); window.removeEventListener('resize', gone) }
  }, [])
  return (
    <div ref={box} role="menu" className="menu" style={{ left: x, top: y }} onKeyDown={(e) => {
      const all = [...box.current!.querySelectorAll('button')], i = all.indexOf(document.activeElement as HTMLButtonElement)
      const to = { ArrowDown: (i + 1) % all.length, ArrowUp: (i - 1 + all.length) % all.length, Home: 0, End: all.length - 1 }[e.key]
      if (to !== undefined) { e.preventDefault(); all[to]?.focus() }
      if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); onClose(true) }
    }}>
      {items.map(({ says, run, icon, more, small, on, muted, rest, also }, i) => { const one = <button role={on === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={on} className={muted ? 'quiet' : undefined} aria-haspopup={more ? 'true' : undefined} onClick={() => { if (!more) onClose(); run() }}>{on === undefined ? icon : <i>{on && <Tick />}</i>}<span>{says}</span>{small && <small>{small}</small>}{more && <Turn />}</button>; return (
        <Fragment key={i}>{rest && <hr />}{also ? <div className="with">{one}<button role="menuitem" className="also" aria-haspopup="true" aria-label={also.says} title={also.says} onClick={also.run}><More /></button></div> : one}</Fragment>
      ) })}
    </div>
  )
}
