import { useEffect, useRef, useState } from 'react'
import type { Personas } from '../shared/api.ts'
import { api } from './api.ts'
import { Person, Plus } from './icons.tsx'
import { Menu } from './Menu.tsx'

/** Who answers on this whiteboard: Meno, or a persona from a file of theirs. `heard`: counts up when it was changed elsewhere. */
export function Persona({ board, heard, onName, onTrouble }: { board: string; heard: number; /** Who answers there now. Null when it is Meno. */ onName: (name: string | null) => void; onTrouble: (t: string | null) => void }) {
  const [data, setData] = useState<Personas | null>(null), [at, setAt] = useState<{ x: number; y: number; of?: string } | null>(null)
  const me = useRef<HTMLButtonElement>(null), pick = useRef<HTMLInputElement>(null), last = useRef(0)
  /** Only the newest answer counts. */
  const take = (get: () => Promise<Personas>, trouble = onTrouble) => { const n = ++last.current; get().then((p) => { if (n === last.current) { setData(p); if (trouble === onTrouble) onTrouble(null) } }, (e: unknown) => trouble((e as Error).message)) }
  const again = useRef(take)
  useEffect(() => { again.current = take })
  useEffect(() => { again.current(() => api.personas(board), () => {}) }, [board, heard])
  const on = data?.all.find((p) => p.id === data.on), of = data?.all.find((p) => p.id === at?.of)
  const tell = useRef(onName), name = on?.name ?? null
  useEffect(() => { tell.current = onName })
  useEffect(() => { tell.current(name); const t = tell; return () => t.current(null) }, [name])
  const add = async (f: File) => { if (f.size > 1_000_000) throw new Error(`${f.name} is too long for a persona.`); return api.personaAdd(board, f.name, await f.text()) }
  const choose = (id: string | null) => take(() => api.personaPick(board, id))
  return (<>
    <button ref={me} className="persona" aria-label={`Persona: ${on?.name ?? 'Meno'}`} title="Persona" aria-haspopup="menu" aria-expanded={!!at} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setAt(at ? null : { x: r.left, y: r.bottom + 6 }) }}><Person />{on && <span>{on.name}</span>}</button>
    <input ref={pick} type="file" hidden accept=".md,.markdown,.txt" aria-label="Choose a persona" onChange={(e) => { const f = e.target.files?.[0]; if (f) take(() => add(f)); e.target.value = '' }} />
    {at && data && <Menu key={at.of ?? ''} x={at.x} y={at.y} onClose={(keys) => { setAt(null); if (keys) me.current?.focus() }} items={of ? [{ says: `Delete ${of.name}`, run: () => take(async () => { await api.personaRemove(of.id); return api.personas(board) }) }] : [
      { says: 'Meno', on: !on, small: 'Default', run: () => choose(null) },
      ...data.all.map((p) => ({ says: p.name, on: p.id === on?.id, run: () => choose(p.id), also: { says: `More for ${p.name}`, run: () => setAt({ ...at, of: p.id }) } })),
      { says: 'Add file', icon: <Plus />, rest: true, run: () => pick.current?.click() },
    ]} />}
  </>)
}
