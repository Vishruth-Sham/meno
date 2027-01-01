import { useEffect, useRef, useState, type RefObject } from 'react'
import type { AboutFile, AboutFiles as Files, FileText } from '../shared/api.ts'
import { api } from './api.ts'
import { More, Paper, Plus } from './icons.tsx'
import { Menu } from './Menu.tsx'

const KINDS = { pdf: 'PDF', word: 'Word', markdown: 'Markdown', text: 'Text' } as const
const day = (at: string) => { const d = new Date(at), today = new Date(); return d.toDateString() === today.toDateString() ? 'today' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() !== today.getFullYear() && { year: 'numeric' }) }) }
const says = (f: AboutFile) => [KINDS[f.kind], f.pages && `${f.pages} page${f.pages === 1 ? '' : 's'}`, `${f.replaced ? 'replaced ' : ''}${day(f.at)}`].filter(Boolean).join(' · ')
const BIGGEST = 50 * 1024 * 1024
const TAKES = '.pdf,.docx,.doc,.rtf,.md,.markdown,.txt'

/** The files about them, in Settings. What is dropped anywhere on that page comes here, through `drop`. */
export function AboutFiles({ data, again, drop, onOpen, onDelete, onTrouble }: { data: Files; again: () => Promise<void>; drop: RefObject<((files: File[]) => void) | null>; onOpen: (id: string) => void; onDelete: (f: AboutFile) => void; onTrouble: (t: string | null) => void }) {
  const pick = useRef<HTMLInputElement>(null), instead = useRef<string | null>(null)
  /** What could not be added. It stays until something else is done here. */
  const [refused, setRefused] = useState<string | null>(null), opener = useRef<HTMLButtonElement>(null)
  /** On their way there. */
  const [coming, setComing] = useState<string[]>([])
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null)
  const act = (fn: () => Promise<unknown>) => { setRefused(null); void fn().then(() => { onTrouble(null); return again() }).catch((e: unknown) => onTrouble((e as Error).message)) }
  const take = async (files: File[], of: string | null = null) => {
    onTrouble(null)
    setRefused(null)
    const wrong: string[] = []
    setComing((c) => [...c, ...(of ? [] : files.map((f) => f.name))])
    for (const f of files) {
      try { if (f.size > BIGGEST) throw new Error(`${f.name} is larger than 50 MB.`); await api.addFile(f, of) } catch (e) { wrong.push((e as Error).message) }
      if (!of) setComing((c) => { const i = c.indexOf(f.name); return c.filter((_, n) => n !== i) })
      await again().catch(() => {})
    }
    if (wrong.length) setRefused([...new Set(wrong)].join(' '))
  }
  const taking = useRef(take)
  useEffect(() => { taking.current = take })
  useEffect(() => { drop.current = (files) => void taking.current(files); return () => { drop.current = null } }, [drop])
  const choose = (of: string | null) => { instead.current = of; pick.current!.multiple = !of; pick.current!.click() }
  const on = data.files.find((f) => f.id === menu?.id)
  return (
    <section aria-label="Files about you" className="files">
      <h3>Files about you</h3>
      <ul>
        {coming.map((n, i) => <li key={`${n}${i}`}><Paper /><div><b>{n}</b> <span>Reading…</span></div></li>)}
        {data.files.map((f) => (
          <li key={f.id}>
            <Paper />
            <div><button className="opens" onClick={() => onOpen(f.id)}><b>{f.name}</b> <span>{f.reading ? 'Reading…' : says(f)}{!f.words && !f.reading && ' · no text in it'}</span></button></div>
            {!f.words && !f.reading && f.kind === 'pdf' && <button className="pill" onClick={() => act(() => api.scanFile(f.id))}>Read with Claude</button>}
            <button className="icon" aria-haspopup="menu" aria-expanded={menu?.id === f.id} aria-label={`More for ${f.name}`} title="More" onClick={(e) => { opener.current = e.currentTarget; const r = e.currentTarget.getBoundingClientRect(); setMenu(menu?.id === f.id ? null : { x: r.right - 170, y: r.bottom + 4, id: f.id }) }}><More /></button>
          </li>
        ))}
      </ul>
      <button className="pill add" onClick={() => choose(null)}><Plus />Add file</button>
      <input ref={pick} type="file" hidden accept={TAKES} aria-label="Choose a file" onChange={(e) => { const files = [...e.target.files ?? []]; e.target.value = ''; if (files.length) void take(files, instead.current) }} />
      {refused && <p className="quiet" role="alert">{refused}</p>}
      {data.said && <p className="quiet" role="status">{data.said}</p>}
      {menu && on && <Menu x={menu.x} y={menu.y} onClose={(keys) => { setMenu(null); if (keys) opener.current?.focus() }} items={[
        { says: 'Open', run: () => onOpen(on.id) },
        { says: 'Original', run: () => act(() => api.openFile(on.id, 'open')) },
        { says: 'Show in Finder', run: () => act(() => api.openFile(on.id, 'finder')) },
        { says: 'Replace', run: () => choose(on.id), rest: true },
        { says: 'Delete', run: () => onDelete(on) },
      ]} />}
    </section>
  )
}

/** One of them, as Meno reads it. */
export function FileView({ id, page, version, onName, onGone, onTrouble }: { id: string; /** The page to begin at. */ page: number; version: number; onName: (name: string) => void; onGone: () => void; onTrouble: (t: string | null) => void }) {
  const [file, setFile] = useState<FileText | null>(null), at = useRef<HTMLDivElement>(null), told = useRef({ onName, onGone })
  useEffect(() => { told.current = { onName, onGone } })
  useEffect(() => { let gone = false; api.file(id).then((f) => { if (!gone) { setFile(f); told.current.onName(f.name) } }, (e: Error & { code?: string }) => { if (gone) return; if (e.code === 'NOT_FOUND') told.current.onGone(); else onTrouble(e.message) }); return () => { gone = true } }, [id, version, onTrouble])
  const there = file?.id === id
  useEffect(() => { if (there && page > 1) at.current?.scrollIntoView() }, [there, page])
  return (
    <div className="scroll">
      <article className="page reader">
        {there && <>
          <h1 className="title">{file.name.replace(/\.[^.]+$/, '')}</h1>
          {file.words ? file.text.map((p) => <div key={p.n} ref={p.n === page ? at : undefined}>{file.kind === 'pdf' && <h2>Page {p.n}</h2>}<p>{p.text || 'Nothing on this page can be read.'}</p></div>) : <p>There is no text in this file, so Meno cannot read it.{file.kind === 'pdf' && ' It may be a scan.'}</p>}
        </>}
      </article>
    </div>
  )
}
