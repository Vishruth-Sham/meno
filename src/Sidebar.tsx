import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { LIMITS, type Folders, type TreeNode } from '../shared/api.ts'
import { Book, Folder, More, NewBoard, NewPage, Plus, Turn } from './icons.tsx'
import { Menu as Choices, type Item } from './Menu.tsx'

export type Place = { folder?: string | null; parent?: string | null; before?: string | null }
export type Doing = {
  /** `keys`: with the keyboard. */
  show: (id: string) => void
  /** One was picked, and the list is not needed any more. */
  picked: (keys: boolean) => void
  create: (kind: 'note' | 'board', folder?: string) => void
  rename: (id: string, name: string) => void
  move: (id: string, to: Place) => void
  trash: (id: string) => void
  newFolder: (name: string, at: Naming) => void
  renameFolder: (id: string, name: string) => void
  moveFolder: (id: string, before: string | null, inside: string | null) => void
  trashFolder: (id: string, name: string) => void
}
type Kind = 'page' | 'folder'
/** A new folder that is being named. `take` is the page that goes in it, `inside` the folder it is made in. */
export type Naming = { take: string | null; inside: string | null }
/** `list`: what can be done with it, where it can go, or what can be made in it. */
type Menu = { kind: Kind; id: string; x: number; y: number; list: 'do' | 'move' | 'new' }
/** Where a dragged row would land. `list` is the space around the rows of a folder, or of the ones in none. */
type Over = { id: string; at: 'before' | 'after' | 'in' | 'list' }
type Group = Folders['groups'][number]

/** How long after a click it may still turn out to be the first of two. */
const TWICE = 280
/** How long something is held over a closed folder before that opens. */
const HELD = 600
export const has = (nodes: TreeNode[], id: string | null): boolean => !!id && nodes.some((n) => n.id === id || has(n.children, id))
/** The folders a folder is in, the outermost first, and then itself. */
export function folderWay(all: Group[], id: string | null): Group[] {
  const out: Group[] = []
  for (let g = all.find((x) => x.id === id); g && !out.includes(g); g = all.find((x) => x.id === g!.inside)) out.unshift(g)
  return out
}
/** The row of a page, what it stands among, and what it is in. */
function spotOf(nodes: TreeNode[], id: string, place: Place): { list: TreeNode[]; node: TreeNode; place: Place } | null {
  for (const n of nodes) {
    if (n.id === id) return { list: nodes, node: n, place }
    const under = spotOf(n.children, id, { parent: n.id })
    if (under) return under
  }
  return null
}

/** A name being typed in the place of the row. Enter or leaving it keeps it, Esc does not. */
function Name({ label, first, onDone }: { label: string; first: string; onDone: (name: string | null, keys: boolean) => void }) {
  const input = useRef<HTMLInputElement>(null), over = useRef(false)
  useEffect(() => { input.current?.focus(); input.current?.select(); input.current?.scrollIntoView({ block: 'nearest' }) }, [])
  const done = (keep: boolean, keys = false) => { if (over.current) return; over.current = true; const v = input.current?.value.replace(/\s+/g, ' ').trim() ?? ''; onDone(keep && v ? v : null, keys) }
  return <input ref={input} className="naming" aria-label={label} defaultValue={first} maxLength={LIMITS.title} autoComplete="off" spellCheck={false} onBlur={() => done(true)}
    onKeyDown={(e) => { if (e.nativeEvent.isComposing) return; if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(e.key === 'Enter', true) } }} />
}

export function Sidebar({ tree, folders, current, opened, onOpened, making, onMaking, arrive, typing, mark, parts, act }: {
  tree: TreeNode[]; folders: Folders | null; current: string | null; typing: { id: string; title: string } | null
  /** The folder that is open. The ones it is in are open too, and no other. */
  opened: string | null; onOpened: (id: string | null) => void
  making: Naming | null; onMaking: (m: Naming | null) => void
  /** Goes up when the open page is to be shown in the list. */
  arrive: number
  /** What stands at the end of a row, and the pages of the lesson that is open under it. */
  mark: (n: TreeNode) => ReactNode; parts: (n: TreeNode, name: string, depth: number) => ReactNode; act: Doing
}) {
  const groups = folders?.groups ?? [], rest = folders?.rest ?? tree
  const [naming, setNaming] = useState<{ kind: Kind; id: string } | null>(null)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [drag, setDrag] = useState<{ kind: Kind; id: string } | null>(null)
  const [over, setOver] = useState<Over | null>(null)
  /** A closed folder that something was held over. The one it comes from stays open, as it cannot be dragged once it is gone. */
  const [peek, setPeek] = useState<string | null>(null)
  const pages = useRef<HTMLDivElement>(null)
  const twice = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(twice.current), [])
  /** Whose row gets the keyboard back when a menu or a name is done with. */
  const back = useRef<string | null>(null)
  useEffect(() => {
    if (menu || naming || making || !back.current) return
    const el = pages.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(back.current)}"]`)
    back.current = null
    if (el && (!document.activeElement || document.activeElement === document.body)) el.focus({ preventScroll: true })
  }, [menu, naming, making])
  /** A folder was made with the keyboard, which goes on from its row. These were there before it. */
  const born = useRef<string[] | null>(null)
  useEffect(() => {
    const el = born.current && opened && !born.current.includes(opened) && pages.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(opened)}"]`)
    if (!el || (document.activeElement && document.activeElement !== document.body)) return
    born.current = null
    el.focus({ preventScroll: true })
  }, [opened, folders])
  const inside = groups.find((g) => has(g.pages, current))?.id ?? null
  const isOpen = (id: string) => folderWay(groups, opened).some((g) => g.id === id)
  // Opening one folder closes another, which may have been a long one above it.
  useEffect(() => { if (opened) pages.current?.querySelector(`[data-row="${CSS.escape(opened)}"]`)?.scrollIntoView({ block: 'nearest' }) }, [opened])
  useEffect(() => { if (current) pages.current?.querySelector('.row.on')?.scrollIntoView({ block: 'nearest' }) }, [current, inside, arrive])
  const held = drag?.kind === 'page' && over?.at === 'in' && !isOpen(over.id) && groups.some((g) => g.id === over.id) ? over.id : null
  useEffect(() => { if (!held) return; const t = setTimeout(() => setPeek(held), HELD); return () => clearTimeout(t) }, [held])

  const find = (id: string) => { for (const [list, place] of [[rest, {}], ...groups.map((g) => [g.pages, { folder: g.id }])] as [TreeNode[], Place][]) { const s = spotOf(list, id, place); if (s) return s } return null }
  /** Whether what is dragged may land there: never in itself. */
  const fits = (o: Over): boolean => {
    if (!drag || drag.id === o.id) return false
    if (drag.kind === 'folder') return o.at !== 'list' && groups.some((g) => g.id === o.id) && !folderWay(groups, o.id).some((g) => g.id === drag.id)
    const me = find(drag.id)
    return !!me && !has([me.node], o.id)
  }
  const land = (o: Over) => {
    if (!drag) return
    const next = <T extends { id: string }>(list: T[], id: string) => { const l = list.filter((x) => x.id !== drag.id); return l[l.findIndex((x) => x.id === id) + 1]?.id ?? null }
    if (drag.kind === 'folder') {
      if (o.at === 'in') { onOpened(o.id); act.moveFolder(drag.id, null, o.id); return }
      const up = groups.find((g) => g.id === o.id)?.inside
      act.moveFolder(drag.id, o.at === 'before' ? o.id : next(groups.filter((g) => g.inside === up), o.id), up ?? null)
      return
    }
    const to = groups.find((g) => g.id === o.id || (o.id !== 'rest' && has(g.pages, o.id)))?.id
    // The folder they are taking things out of stays open, unless they looked into the other.
    if (to && (!opened || peek === to)) onOpened(to)
    if (to === o.id) { act.move(drag.id, { folder: o.id, before: null }); return }
    if (o.id === 'rest') { act.move(drag.id, { before: null }); return }
    if (o.at === 'in') { act.move(drag.id, { parent: o.id }); return }
    const at = find(o.id)
    if (at) act.move(drag.id, { ...at.place, before: o.at === 'before' ? o.id : next(at.list, o.id) })
  }
  const end = () => { setDrag(null); setOver(null); setPeek(null) }
  const zone = (where: (e: DragEvent<HTMLElement>) => Over | null) => ({
    onDragOver: (e: DragEvent<HTMLElement>) => {
      const o = where(e)
      if (!o || !fits(o)) { if (o && drag) { e.stopPropagation(); setOver(null) } return }
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect = 'move'
      setOver((was) => (was?.id === o.id && was.at === o.at ? was : o))
    },
    onDrop: (e: DragEvent<HTMLElement>) => { const o = where(e); if (!o || !fits(o)) return; e.preventDefault(); e.stopPropagation(); land(o); end() },
  })
  /** Near its edges it goes beside a row, in the middle under it. */
  const third = (e: DragEvent<HTMLElement>, edge: number): 'before' | 'after' | 'in' => { const r = e.currentTarget.getBoundingClientRect(), y = (e.clientY - r.top) / r.height; return y < edge ? 'before' : y > 1 - edge ? 'after' : 'in' }
  const lifted = (kind: Kind, id: string) => ({
    draggable: !naming && !making,
    onDragStart: (e: DragEvent<HTMLElement>) => { e.stopPropagation(); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('application/x-meno', id); setMenu(null); setDrag({ kind, id }) },
    onDragEnd: end,
  })
  const spot = (id: string) => (over?.id === id ? ` over-${over.at}` : '')
  /** A button at the end of a row, with a list to pick from. */
  const asks = (kind: Kind, id: string, list: 'do' | 'new', label: string, title: string, icon: ReactNode) => {
    const on = menu?.id === id && (menu.list === 'new') === (list === 'new')
    return <button className={`icon small${list === 'new' ? ' adds' : ''}`} aria-label={label} title={title} aria-haspopup="menu" aria-expanded={on} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu(on ? null : { kind, id, x: r.left, y: r.bottom + 4, list }) }}>{icon}</button>
  }
  const opens = (kind: Kind, id: string, name: string) => ({
    onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); setMenu({ kind, id, x: e.clientX, y: e.clientY, list: 'do' }) },
    more: asks(kind, id, 'do', `More for ${name}`, 'More', <More />),
  })

  /** `sorted`: it stands under a word that says what it is. */
  const rows = (nodes: TreeNode[], depth: number, sorted = false): ReactNode => nodes.map((n) => {
    const title = typing?.id === n.id ? typing.title : n.title, name = title || 'Untitled'
    const on = n.id === current, { more, onContextMenu } = opens('page', n.id, name)
    return (
      <li key={n.id}>
        {naming?.kind === 'page' && naming.id === n.id
          ? <div className="row on" style={{ paddingLeft: depth * 14 }}><Name label={`Name of ${name}`} first={title} onDone={(v, keys) => { back.current = keys ? n.id : null; setNaming(null); if (v && v !== title) act.rename(n.id, v) }} /></div>
          : <div className={`row${on ? ' on' : ''}${menu?.id === n.id ? ' asked' : ''}${drag?.id === n.id ? ' lifted' : ''}${spot(n.id)}`} {...lifted('page', n.id)} {...zone((e) => ({ id: n.id, at: third(e, 0.28) }))} onContextMenu={onContextMenu}>
              <button className="name" data-row={n.id} style={{ paddingLeft: 10 + depth * 14 }} aria-current={on ? 'page' : undefined} title={name} onClick={(e) => { clearTimeout(twice.current); if (e.detail > 1) return; act.show(n.id); if (e.detail) twice.current = setTimeout(() => act.picked(false), TWICE); else act.picked(true) }} onDoubleClick={() => { clearTimeout(twice.current); setNaming({ kind: 'page', id: n.id }) }}>{title || <span className="unnamed">Untitled</span>}</button>
              {mark(n) || (n.board ? <span className="kind-of"><NewBoard size={15} /></span> : n.lesson && !sorted && <span className="kind-of"><Book size={15} /></span>)}
              {more}
            </div>}
        {on && parts(n, name, depth)}
        {n.children.length > 0 && <ul>{rows(n.children, depth + 1, sorted)}</ul>}
      </li>
    )
  })
  const fresh = (inside: string | null, depth: number) => making && making.inside === inside && <div className="row group on" style={{ paddingLeft: depth * 14 }}><Name label="Name of the new folder" first="New folder" onDone={(v, keys) => { onMaking(null); born.current = v && keys && !making.take ? groups.map((g) => g.id) : null; if (v) act.newFolder(v, making) }} /></div>
  const group = (g: Group, depth: number): ReactNode => {
    const shut = !isOpen(g.id) && peek !== g.id, { more, onContextMenu } = opens('folder', g.id, g.name)
    return (
      <section key={g.id} aria-label={g.name} className={over?.id === g.id && over.at === 'list' ? 'over-in' : undefined} {...zone(() => (drag?.kind === 'page' ? { id: g.id, at: 'list' } : null))}>
        {naming?.kind === 'folder' && naming.id === g.id
          ? <div className="row group on" style={{ paddingLeft: depth * 14 }}><Name label={`Name of ${g.name}`} first={g.name} onDone={(v, keys) => { back.current = keys ? g.id : null; setNaming(null); if (v && v !== g.name) act.renameFolder(g.id, v) }} /></div>
          : <h2 className={`row group${menu?.id === g.id ? ' asked' : ''}${opened === g.id ? ' open' : ''}${drag?.id === g.id ? ' lifted' : ''}${spot(g.id)}`} {...lifted('folder', g.id)} {...zone((e) => ({ id: g.id, at: drag?.kind === 'folder' ? third(e, 0.35) : 'in' }))} onContextMenu={onContextMenu}>
              <button className="name" data-row={g.id} style={{ paddingLeft: 8 + depth * 14 }} aria-expanded={!shut} title={g.name} onClick={(e) => { if (e.detail < 2) onOpened(shut ? g.id : g.inside ?? null) }} onDoubleClick={() => setNaming({ kind: 'folder', id: g.id })}><span className={`turn-mark${shut ? '' : ' down'}`}><Turn /></span><span className="called">{g.name}</span></button>
              {asks('folder', g.id, 'new', `New in ${g.name}`, 'New', <Plus />)}
              {more}
            </h2>}
        {!shut && groups.filter((x) => x.inside === g.id).map((x) => group(x, depth + 1))}
        {!shut && fresh(g.id, depth + 1)}
        {!shut && (g.pages.some((p) => p.lesson) ? ([['Lessons', g.pages.filter((p) => p.lesson)], ['Notes', g.pages.filter((p) => !p.lesson)]] as const).map(([says, some]) => some.length > 0 && <div key={says} role="group" aria-label={`${says} in ${g.name}`}><p className="kind" style={{ paddingLeft: 24 + depth * 14 }}>{says}</p><ul>{rows(some, depth + 1, true)}</ul></div>) : g.pages.length ? <ul>{rows(g.pages, depth + 1)}</ul> : !groups.some((x) => x.inside === g.id) && making?.inside !== g.id && <p className="nothing" style={{ paddingLeft: 24 + depth * 14 }}>Empty</p>)}
      </section>
    )
  }

  return (
    <>
      <div className={`pages${drag?.kind === 'page' ? ' dragging' : ''}`} ref={pages} onPointerDownCapture={() => clearTimeout(twice.current)} onKeyDownCapture={() => clearTimeout(twice.current)} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null) }}>
        {groups.filter((g) => !g.inside).map((g) => group(g, 0))}
        {fresh(null, 0)}
        <ul className={`rest${spot('rest')}`} {...zone(() => (drag?.kind === 'page' ? { id: 'rest', at: 'list' } : null))}>{rows(rest, 0)}</ul>
        {!groups.length && !rest.length && !making && <p className="nothing">Nothing yet</p>}
      </div>
      {menu && <Choices key={`${menu.id} ${menu.list}`} x={menu.x} y={menu.y} onClose={(keys) => { back.current = keys ? menu.id : null; setMenu(null) }} items={((): Item[] => {
        const { kind, id } = menu
        if (kind === 'folder') {
          const g = groups.find((x) => x.id === id)
          if (g && menu.list === 'new') return [{ says: 'Note', icon: <NewPage />, run: () => act.create('note', id) }, { says: 'Whiteboard', icon: <NewBoard />, run: () => act.create('board', id) }, { says: 'Folder', icon: <Folder />, run: () => { onOpened(id); onMaking({ take: null, inside: id }) } }]
          if (g && menu.list === 'move') return [...(g.inside ? [{ says: 'No folder', run: () => act.moveFolder(id, null, null) }] : []), ...groups.filter((x) => x.id !== g.inside && !folderWay(groups, x.id).some((y) => y.id === id)).map((x) => { const up = groups.find((y) => y.id === x.inside)?.name; return { says: x.name, ...(up && { small: up }), run: () => { onOpened(x.id); act.moveFolder(id, null, x.id) } } })]
          const goes = !!g?.inside || groups.some((x) => !folderWay(groups, x.id).some((y) => y.id === id))
          return !g ? [] : [{ says: 'Rename', run: () => setNaming({ kind, id }) }, ...(goes ? [{ says: 'Move to', run: () => setMenu({ ...menu, list: 'move' as const }), more: true }] : []), { says: 'Move to trash', run: () => act.trashFolder(id, g.name) }]
        }
        const at = find(id)
        if (!at) return []
        if (menu.list !== 'move') return [{ says: 'Rename', run: () => setNaming({ kind, id }) }, { says: 'Move to', run: () => setMenu({ ...menu, list: 'move' }), more: true }, { says: 'Move to trash', run: () => act.trash(id) }]
        const top = !at.place.folder && !at.place.parent
        return [...(top ? [] : [{ says: 'No folder', run: () => act.move(id, {}) }]), ...groups.filter((g) => g.id !== at.place.folder).map((g) => { const up = groups.find((x) => x.id === g.inside)?.name; return { says: g.name, ...(up && { small: up }), run: () => act.move(id, { folder: g.id }) } }), { says: 'New folder…', run: () => onMaking({ take: id, inside: null }) }]
      })()} />}
    </>
  )
}
