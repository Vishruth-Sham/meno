import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Models, Part } from '../shared/api.ts'
import { Menu } from './Menu.tsx'

export type Picking = { models: Models; onPick: (part: Part, to: Models['all'][number]['id']) => void }

/** The model that something goes by, and the others to pick from. `after`: what is done once one was picked. */
export function Model({ models, onPick, part, className, after }: Picking & { part: Part; className: string; after?: () => void }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const me = useRef<HTMLButtonElement>(null)
  const p = models.parts.find((x) => x.id === part)!, name = models.all.find((m) => m.id === p.now)!.name
  return (<>
    <button ref={me} type="button" className={className} aria-label={`Model for ${p.name}: ${name}`} title="Model" aria-haspopup="menu" aria-expanded={!!at} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setAt(at ? null : { x: r.left, y: r.top - 6 }) }}>{name.split(' ')[0]}<span> {name.split(' ')[1]}</span></button>
    {/* Outside of the box, so that it looks like every other menu. */}
    {at && createPortal(<Menu x={at.x} y={at.y} above items={models.all.map((m) => ({ says: m.name, on: m.id === p.now, ...(m.id === p.own && { small: 'Default' }), run: () => { if (m.id !== p.now) onPick(part, m.id); if (after) after(); else me.current?.focus() } }))} onClose={(keys) => { setAt(null); if (keys) me.current?.focus() }} />, document.body)}
  </>)
}
