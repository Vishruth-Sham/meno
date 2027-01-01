import { useEffect, useRef, type ReactNode } from 'react'
import type { ChatRow, Folders, TreeNode } from '../shared/api.ts'
import { Book, Folder, NewBoard } from './icons.tsx'
import { BookHead, byBook } from './Reading.tsx'

/** A folder that fills the screen. `id` is '' for what is in no folder. `of`: only its lessons, or only what is no lesson. */
export type Shelf = { id: string; of?: 'lessons' | 'notes'; /** The folders it is in, the nearest first, for when it is gone. */ up?: string[] }
/** What there is to show for it: the nearest folder that is still there, and all of it where nothing of that kind is left. */
export function still(to: Shelf, groups: Group[]): Shelf {
  const at = groups.find((g) => g.id === to.id)
  if (to.id && !at) return { id: to.up?.find((id) => groups.some((g) => g.id === id)) ?? '' }
  return to.of && !at?.pages.some((p) => !!p.lesson === (to.of === 'lessons')) ? { id: to.id } : to
}
export const kindName = (of: 'lessons' | 'notes') => (of === 'lessons' ? 'Lessons' : 'Notes')
type Group = Folders['groups'][number]

/** The name of the place gets the keyboard, so that Tab goes on to what is in it. */
function List({ name, children }: { name: string; children: ReactNode }) {
  const head = useRef<HTMLHeadingElement>(null)
  useEffect(() => { head.current?.focus({ preventScroll: true }) }, [])
  return <div className="scroll"><article className="page list shelf"><h1 className="title" ref={head} tabIndex={-1}>{name}</h1>{children}</article></div>
}
const Row = ({ name, icon, depth = 0, onOpen }: { name: string; icon?: ReactNode; depth?: number; onOpen: () => void }) => <li><button style={{ paddingLeft: depth * 24 }} title={name} onClick={onOpen}>{icon}<span className="what">{name}</span></button></li>

/** What is in a folder: the folders in it, its lessons, and its notes with what is under them. */
export function ShelfView({ of, name, groups, pages, mark, onFolder, onPage }: { of: Shelf['of']; name: string; groups: Group[]; pages: TreeNode[]; mark: (n: TreeNode) => ReactNode; onFolder: (id: string) => void; onPage: (id: string) => void }) {
  const rows = (nodes: TreeNode[], depth = 0): ReactNode => nodes.flatMap((n) => [<Row key={n.id} depth={depth} name={n.title || 'Untitled'} icon={mark(n) || (n.board ? <NewBoard /> : n.lesson && <Book size={18} />)} onOpen={() => onPage(n.id)} />, rows(n.children, depth + 1)])
  const lessons = pages.filter((p) => p.lesson), notes = pages.filter((p) => !p.lesson)
  const parts = of ? [of === 'lessons' ? lessons : notes] : lessons.length ? [lessons, notes] : [notes], inside = of ? [] : groups
  return (
    <List name={name}>
      {inside.length > 0 && <ul aria-label="Folders">{inside.map((g) => <Row key={g.id} name={g.name} icon={<Folder />} onOpen={() => onFolder(g.id)} />)}</ul>}
      {parts.map((some, i) => some.length > 0 && <section key={i}>{parts.length > 1 && <h2>{kindName(some === lessons ? 'lessons' : 'notes')}</h2>}<ul aria-label={kindName(some === lessons ? 'lessons' : 'notes')}>{rows(some)}</ul></section>)}
      {!inside.length && parts.every((p) => !p.length) && <p className="nothing">Empty</p>}
    </List>
  )
}

export const ChatsView = ({ rows, onOpen, onBook }: { rows: ChatRow[]; onOpen: (id: string) => void; onBook: (id: string) => void }) => <List name="Chats">{rows.length ? byBook(rows).map((g) => <section key={g.book ?? g.name}>{g.name && <h2><BookHead of={g} onBook={onBook} /></h2>}<ul aria-label={g.name || 'Earlier chats'}>{g.rows.map((c) => <Row key={c.id} name={c.name || 'Chat'} onOpen={() => onOpen(c.id)} />)}</ul></section>) : <p className="nothing">Nothing yet</p>}</List>
