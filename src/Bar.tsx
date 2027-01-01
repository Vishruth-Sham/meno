import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Logo } from './Logo.tsx'
import { Menu, type Item } from './Menu.tsx'

/**
 * One button of the bar. To add another, add a line to `bar` in App.tsx.
 * It goes somewhere (`go`), opens a list beside the bar (`go` and `open`), or has a few things to pick from (`menu`).
 */
export type BarItem = {
  name: string
  icon: ReactNode
  /** What is on the screen belongs to it. */
  here?: boolean
  /** For one with a list: whether that is open. */
  open?: boolean
  /** Shown on its corner. */
  mark?: ReactNode
  /** `keys`: it was pressed with the keyboard. */
  go?: (keys: boolean) => void
  menu?: Item[]
  /** Said when the pointer rests on it. */
  title?: string
  /** At the bottom, without its name written under it. */
  end?: boolean
}

export function Bar({ items, onLogo }: { items: BarItem[]; onLogo?: (() => void) | undefined }) {
  const [menu, setMenu] = useState<{ name: string; x: number; y: number } | null>(null)
  const rail = useRef<HTMLDivElement>(null)
  const listed = items.some((i) => i.open)
  const button = (i: BarItem) => {
    const on = i.open || menu?.name === i.name || (i.here && !listed)
    return (
      <button key={i.name} data-bar={i.name} className={`${i.end ? 'icon' : 'stop'}${on ? ' on' : ''}${i.here ? ' here' : ''}`} aria-label={i.end ? i.name : undefined} title={i.title ?? (i.end ? i.name : undefined)}
        aria-current={i.here ? 'page' : undefined} aria-haspopup={i.menu ? 'menu' : undefined} aria-expanded={i.menu ? menu?.name === i.name : i.open}
        onClick={(e) => { if (!i.menu) { i.go?.(e.detail === 0); return } const r = e.currentTarget.getBoundingClientRect(); setMenu(menu?.name === i.name ? null : { name: i.name, x: r.right + 6, y: r.top }) }}>
        {i.icon}{!i.end && i.name}{i.mark && <span className="on-bar">{i.mark}</span>}
      </button>
    )
  }
  const asked = items.find((i) => i.name === menu?.name)
  return (
    <div className="rail" ref={rail}>
      {onLogo ? <button className="brand" aria-label="Meno" title="New chat" onClick={onLogo}><Logo /></button> : <span className="brand"><Logo /></span>}
      {items.filter((i) => !i.end).map(button)}
      <span className="space" />
      {items.filter((i) => i.end).map(button)}
      {menu && asked?.menu && <Menu x={menu.x} y={menu.y} items={asked.menu} onClose={(keys) => { setMenu(null); if (keys) rail.current?.querySelector<HTMLElement>(`[data-bar="${menu.name}"]`)?.focus() }} />}
    </div>
  )
}

/** One part of where something is. Without `go` it is the place itself. */
export type Crumb = { name: string; go?: (keys: boolean) => void; /** It is a part of the one before, and says little without it. */ within?: true }

const MOST = 5
/** Where the open page is, from the folder to the page. Each part opens that place. `end` stands in the place of the last. */
export function Path({ way, end }: { way: Crumb[]; end?: ReactNode }) {
  const box = useRef<HTMLUListElement>(null)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [width, setWidth] = useState(0)
  /** How many parts there is room for, for this way at this width. It starts with all it may have and goes down until each can be read. */
  const [room, setRoom] = useState({ of: '', n: MOST })
  const of = `${width} ${way.map((c) => c.name).join(' / ')}`, fits = room.of === of ? room.n : MOST
  useEffect(() => {
    const el = box.current!, size = new ResizeObserver(() => setWidth(el.clientWidth))
    size.observe(el)
    return () => size.disconnect()
  }, [])
  const all = way.length + (end ? 1 : 0), shown = Math.min(all, fits)
  useLayoutEffect(() => {
    if (shown <= 2) return
    const parts = [...box.current!.querySelectorAll<HTMLElement>(':scope > li:not(.dots-of, .over-it) > *')]
    if (parts.some((p, i) => p.clientWidth < Math.min(p.scrollWidth, i === parts.length - 1 ? 140 : 64))) setRoom({ of, n: shown - 1 })
  }, [of, shown])
  // The dots take one place. The folder keeps its own, unless there is room for one more and the page it is in says more.
  const first = fits > 3 || (fits === 3 && !way.at(-1)?.within) ? 1 : 0, tail = fits - first - 1 - (end ? 1 : 0)
  // Where there is no room for all of it, what is in the middle is behind the dots.
  const cut = all > fits ? way.slice(first, way.length - tail) : []
  const one = (c: Crumb) => <li key={`${way.indexOf(c)}`}>{c.go ? <button title={c.name} onClick={(e) => c.go!(e.detail === 0)}>{c.name}</button> : <span title={c.name} aria-current="page">{c.name}</span>}</li>
  return (
    <ul className="path" ref={box} aria-label="Where this is">
      {cut.length ? <>
        {way.slice(0, first).map(one)}
        <li className="dots-of"><button aria-label="Between" title={cut.map((c) => c.name).join(' / ')} aria-haspopup="menu" aria-expanded={!!menu} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu(menu ? null : { x: r.left, y: r.bottom + 4 }) }}>…</button></li>
        {way.slice(way.length - tail).map(one)}
      </> : way.map(one)}
      {end && <li className="ending">{end}</li>}
      {menu && cut.length > 0 && <li className="over-it"><Menu x={menu.x} y={menu.y} items={cut.map((c) => ({ says: c.name, run: () => c.go?.(false) }))} onClose={(keys) => { setMenu(null); if (keys) box.current?.querySelector<HTMLElement>('.dots-of button')?.focus() }} /></li>}
    </ul>
  )
}
