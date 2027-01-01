import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { GoalRow, MapData, MapNode, Remembered, Talk } from '../shared/api.ts'
import { api } from './api.ts'
import { Down } from './icons.tsx'
import { Menu, type Item } from './Menu.tsx'
import { Threads, type Live } from './Talk.tsx'
import { Lines, type LineActs } from './Remembered.tsx'

type Again = RefObject<() => Promise<void>>
/** What a screen shows with what was said there, fetched again whenever something has changed. */
export function usePlan<T extends { talk: string | null }>(get: () => Promise<T>, version: number, again: Again, onTrouble: (t: string | null) => void): { data: T; talk: Talk | null; /** The newest thing Meno has said since this was opened. */ newest: Talk['threads'][number] | null } | null {
  const [now, setNow] = useState<ReturnType<typeof usePlan<T>>>(null)
  const last = useRef(0), newest = useRef<Promise<void> | null>(null)
  /** When each reply was first seen here: 0 for what was there on opening. */
  const came = useRef<Map<string, number> | null>(null)
  const one = useCallback(async () => {
    const mine = ++last.current
    const data = await get()
    const talk = data.talk ? await api.talk(data.talk) : null
    if (mine !== last.current) return
    const said = talk?.threads.flatMap((t) => t.turns.filter((u) => u.by === 'meno').map((u) => ({ id: t.id, turns: [u] }))) ?? []
    const seen = came.current, map = seen ?? new Map<string, number>(), at = (x: (typeof said)[number]) => map.get(x.turns[0]!.id)!
    for (const x of said) if (!map.has(x.turns[0]!.id)) map.set(x.turns[0]!.id, seen ? mine : 0)
    came.current = map
    setNow({ data, talk, newest: said.reduce<(typeof said)[number] | null>((a, x) => (at(x) && (!a || at(x) >= at(a)) ? x : a), null) })
  }, [get])
  /** Done once the newest is there, also when that was asked for by something else in the meantime. */
  const load = useCallback(async () => { let at: Promise<void> | null = null; newest.current = one(); while (at !== newest.current) { at = newest.current; await at } }, [one])
  useEffect(() => { again.current = load; return () => { again.current = async () => {} } }, [again, load])
  useEffect(() => { load().then(() => onTrouble(null), (e: unknown) => onTrouble((e as Error).message)) }, [load, version, onTrouble])
  return now
}
const WIDE = 1160
const getMap = async () => { const [map, chats] = await Promise.all([api.map(), api.lines()]); return { ...map, chats: chats.topics } }
const SAYS: Record<MapNode['look'], string> = { shown: 'shown in a test', fading: 'fading', faded: 'faded', claimed: 'you said you know it', part: 'begun', none: 'not yet' }
/** One line through these places, leaving and arriving level. */
const through = (a: { x: number; y: number }[]) => a.map((p, i) => { const b = a[i - 1]; if (!b) return `M${p.x} ${p.y}`; const mid = (b.x + p.x) / 2; return b.y !== p.y && Math.abs(b.x - p.x) < 80 ? `L${p.x} ${p.y}` : `C${mid} ${b.y} ${mid} ${p.y} ${p.x} ${p.y}` }).join('')

/** What can be done with a goal from the list at the top of the Map. */
export type GoalActs = { show: (id: string | null) => void; rename: (id: string, name: string) => void; away: (id: string) => void; back: (id: string) => void; remove: (id: string) => void }
/** What the Map or Practice shows: everything, or one goal. Its name opens the list of them. */
export function Pick({ goals, shown, acts, title = 'What the Map shows' }: { goals: GoalRow[]; shown: string | null; acts: GoalActs; title?: string }) {
  /** `of`: what else can be done with that one goal. */
  const [menu, setMenu] = useState<{ x: number; y: number; of: GoalRow | null } | null>(null), [naming, setNaming] = useState<GoalRow | null>(null)
  const opener = useRef<HTMLButtonElement>(null), over = useRef(false)
  const now = goals.find((g) => g.id === shown), live = goals.filter((g) => !g.away), away = goals.filter((g) => g.away)
  const also = (g: GoalRow) => ({ says: `More for ${g.name}`, run: () => setMenu((m) => m && { ...m, of: g }) })
  const of = menu?.of
  const items: Item[] = of ? [
    { says: 'Rename', run: () => { over.current = false; setNaming(of) } },
    of.away ? { says: 'Bring back', run: () => acts.back(of.id) } : { says: 'Put away', run: () => acts.away(of.id) },
    { says: 'Delete', run: () => acts.remove(of.id) },
  ] : [
    { says: 'All', on: !now, run: () => acts.show(null) },
    ...live.map((g, i): Item => ({ says: g.name, small: g.short, on: g.id === shown, rest: !i, run: () => acts.show(g.id), also: also(g) })),
    ...away.map((g, i): Item => ({ says: g.name, small: 'Put away', on: false, muted: true, rest: !i, run: () => acts.back(g.id), also: also(g) })),
  ]
  // Without any there is nothing to pick. They are made in Chat.
  if (!goals.length) return null
  const named = (keep: boolean, v: string) => { if (over.current || !naming) return; over.current = true; setNaming(null); const to = v.replace(/\s+/g, ' ').trim(); if (keep && to && to !== naming.name) acts.rename(naming.id, to) }
  if (naming) return <input className="goal-name" aria-label={`Rename ${naming.name}`} autoFocus defaultValue={naming.name} maxLength={120} autoComplete="off" onFocus={(e) => e.currentTarget.select()} onBlur={(e) => named(true, e.currentTarget.value)} onKeyDown={(e) => { if (!e.nativeEvent.isComposing && (e.key === 'Enter' || e.key === 'Escape')) { e.preventDefault(); e.stopPropagation(); named(e.key === 'Enter', e.currentTarget.value) } }} />
  return <>
    <button ref={opener} className="goal-pick" aria-haspopup="menu" aria-expanded={!!menu} title={title} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu(menu ? null : { x: r.left, y: r.bottom + 4, of: null }) }}><span>{now?.name ?? 'All'}</span><Down /></button>
    {now?.by && <span className="goal-by">{now.by}</span>}
    {menu && createPortal(<div className="goals"><Menu key={of?.id ?? ''} x={menu.x} y={menu.y} items={items} onClose={(keys) => { setMenu(null); if (keys) opener.current?.focus() }} /></div>, document.body)}
  </>
}

export function MapView({ top, goals, version, again, live, foot, past, onOpen, onSubject, onLearn, onTrouble, lines }: { lines: LineActs; /** Where its name goes, beside the button back. */ top: HTMLElement | null; goals: GoalActs; version: number; again: Again; live: Live[]; foot: HTMLElement | null; /** Something said here before, which they looked for and opened. */ past: string | null; onOpen: (page: string) => void; /** A subject of the plan that has no page. */ onSubject: (name: string) => void; /** Something they put on the map that has no page. */ onLearn: (name: string) => void; onTrouble: (t: string | null) => void }) {
  const now = usePlan<MapData & { chats: Remembered['topics'] }>(getMap, version, again, onTrouble)
  /** The topic they pressed. What it is and how it stands is under it until they press elsewhere. */
  const [told, setTold] = useState<string | null>(null)
  useEffect(() => {
    if (!told) return
    const out = (e: Event) => { if (!(e.target as Element).closest?.('.about-node, .node')) setTold(null) }, key = (e: KeyboardEvent) => { if (e.key !== 'Escape' || (e.target as Element).closest?.('.about-node input')) return; e.stopPropagation(); setTold(null); document.querySelector<HTMLElement>('.node[aria-expanded="true"]')?.focus() }
    document.addEventListener('pointerdown', out)
    document.addEventListener('keydown', key, true)
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', key, true) }
  }, [told])
  if (!now) return null
  const { nodes, route, edges } = now.data
  const full = nodes.filter((n) => !n.dot), at = new Map(full.map((n) => [n.key, n]))
  const high = Math.max(0, ...full.map((n) => n.y)) + 80
  const dots = new Map<string, MapNode[]>()
  for (const n of nodes) if (n.dot) dots.set(n.area, [...(dots.get(n.area) ?? []), n])
  const has = (...l: MapNode['look'][]) => nodes.some((n) => l.includes(n.look))
  // Only the newest thing said since the map was opened, or the one they looked for.
  const old = past ? now.talk?.threads.flatMap((t) => { const turns = t.turns.filter((u) => u.entry === past); return turns.length ? [{ id: t.id, turns }] : [] }) ?? [] : []
  const latest: Talk | null = now.talk && !live.length && (now.newest || old.length) ? { ...now.talk, waitable: null, threads: now.newest ? [now.newest] : old } : null
  const says = (n: MapNode) => `${SAYS[n.look]}${n.due ? ', due for a recheck' : ''}`, bare = (n: MapNode) => n.key.startsWith('plan:') || n.key.startsWith('add:')
  const open = full.find((n) => n.key === told), on = open ? edges.flatMap(([a, b]) => (b === open.key ? at.get(a)?.title ?? [] : [])) : [], upper = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)
  const own = open ? now.data.chats.filter((t) => t.on === open.key).flatMap((t) => t.lines) : []
  return (
    <div className="scroll">
      <h1 className="sr">Map</h1>
      <div className="map">
        <div className="field" style={{ height: high }}>
          <svg viewBox={`0 0 ${WIDE} ${high}`} preserveAspectRatio="none" aria-hidden="true">
            {edges.map(([a, b]) => { const p = at.get(a), q = at.get(b); return p && q && <path key={`${a} ${b}`} d={through([p, q])} /> })}
            <path className="way" d={through(route.flatMap((k) => at.get(k) ?? []))} />
          </svg>
          {full.map((n) => <button key={n.key} className={`node ${n.look}${n.next ? ' next' : ''}`} style={{ left: `${(n.x / WIDE) * 100}%`, top: n.y }} aria-expanded={told === n.key} title={`${n.title}, ${says(n)}`} onClick={() => (told !== n.key ? setTold(n.key) : n.page ? onOpen(n.page) : setTold(null))}>{n.title}{n.due && <i className="due" />}<span className="sr">, {n.next ? 'next, ' : ''}{says(n)}</span></button>)}
          {open && <section className={`about-node${own.length ? ' wide' : ''}`} aria-label={open.title} style={{ left: `clamp(${own.length ? 200 : 150}px, ${(open.x / WIDE) * 100}%, calc(100% - ${own.length ? 200 : 150}px))`, top: open.y + 26 }}>
            <h2>{open.title}</h2>
            <p>{upper(says(open))}{on.length > 0 && `. Builds on ${on.join(' and ')}`}</p>
            {(open.page || bare(open)) && <button className="pill" autoFocus onClick={() => (open.page ? onOpen(open.page) : open.key.startsWith('plan:') ? onSubject(open.title) : onLearn(open.title))}>{open.page ? 'Open' : 'Learn'}</button>}
            {own.length > 0 && <><h3>From your chats</h3><Lines lines={own} acts={lines} /></>}
          </section>}
        </div>
        {!nodes.length && <p className="nothing">Nothing yet</p>}
        {dots.size > 0 && <div className="dots">{[...dots].map(([area, list]) => <section key={area}><h2>{area || 'Other'}</h2><div>{list.map((n) => <button key={n.key} aria-label={`${n.title}, ${SAYS[n.look]}`} title={n.title} disabled={!n.page} onClick={() => n.page && onOpen(n.page)} />)}</div></section>)}</div>}
      </div>
      {nodes.length > 0 && <ul className="key">
        {nodes.some((n) => n.next) && <li><i className="next" />what’s next</li>}
        {has('shown') && <li><i className="shown" />shown in a test</li>}
        {has('claimed') && <li><i className="claimed" />you said you know it</li>}
        {has('part') && <li><i className="part" />begun</li>}
        {has('none') && <li><i />not yet</li>}
        {route.length > 1 && <li><i className="way" />{now.data.shown ? 'route to your goal' : 'your route'}</li>}
        {has('fading') && <li><i className="fading" />fading</li>}
        {has('faded') && <li><i className="faded" />faded</li>}
        {nodes.some((n) => n.due) && <li><i className="due" />due for a recheck</li>}
      </ul>}
      {top && createPortal(<Pick goals={now.data.goals} shown={now.data.shown} acts={goals} />, top)}
      {foot && createPortal(<div className={now.newest || !old.length ? undefined : 'past'}><Threads talk={latest} live={live} onWait={() => {}} onRemove={() => {}} /></div>, foot)}
    </div>
  )
}
