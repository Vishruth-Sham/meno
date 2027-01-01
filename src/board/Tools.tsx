/** What floats over the board: the tools, how things look, and the view. */
import type { ReactNode } from 'react'
import { fitAll, setLook, setTool, zoomBy } from './actions.ts'
import { withGroups } from './commands.ts'
import { KEY_OF } from './keys.ts'
import { step } from './reply.ts'
import { getState, useEditor, type Tool } from './store.ts'
import { INKS, ink, tint } from './theme.ts'

const I = ({ children }: { children: ReactNode }) => (
  <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
)
const TOOLS: { tool: Tool; name: string; icon: ReactNode }[] = [
  { tool: 'select', name: 'Select', icon: <path d="M4 3l4.6 13 2-5.3 5.4-2z" /> },
  { tool: 'pen', name: 'Draw', icon: <path d="M3 17l1-4L14 3l3 3L7 16zM12.5 4.5l3 3" /> },
  { tool: 'shape', name: 'Shape pen', icon: <><path d="M3.5 9.5c0-3 2-5 5.2-5s5.3 1.6 5.3 4.6M3 14l2.5 2.5L9 12" /><rect x="9" y="10" width="7.5" height="6" rx="1" /></> },
  { tool: 'text', name: 'Text', icon: <path d="M4 5V4h12v1M10 4v12M8 16h4" /> },
  { tool: 'rect', name: 'Rectangle', icon: <rect x="3.5" y="5" width="13" height="10" rx="1.5" /> },
  { tool: 'ellipse', name: 'Ellipse', icon: <ellipse cx="10" cy="10" rx="6.8" ry="5.2" /> },
  { tool: 'arrow', name: 'Arrow', icon: <path d="M4 16L16 4M9 4h7v7" /> },
  { tool: 'eraser', name: 'Eraser', icon: <path d="M7.5 16L3 11.500 11 3.500l5.500 5.500-7 7zM7 7.500l5.500 5.500M7.500 16h8.500" /> },
  { tool: 'ask', name: 'Ask about', icon: <ellipse cx="10" cy="10" rx="7" ry="5.6" stroke="var(--meno)" strokeWidth="2.4" strokeDasharray="0 4" /> },
]
/** The keys go back to the board after a click on a button. */
const toBoard = () => getState().editing || document.querySelector<HTMLElement>('.wb')?.focus({ preventScroll: true })
const Button = ({ name, on, onClick, children, className = 'icon', disabled }: { name: string; on?: boolean; onClick: () => void; children: ReactNode; className?: string; disabled?: boolean }) => (
  <button className={`${className}${on ? ' on' : ''}`} aria-label={name.replace(/ · .*/, '')} title={name} aria-pressed={on} disabled={disabled} onClick={(e) => { onClick(); if (e.detail) toBoard() }}>{children}</button>
)

export function Toolbar() {
  const tool = useEditor((s) => s.tool)
  return (
    <div className="float tools-bar" role="toolbar" aria-label="Tools">
      {TOOLS.map((t) => <Button key={t.tool} name={`${t.name} · ${KEY_OF[t.tool]}`} on={tool === t.tool} onClick={() => setTool(t.tool)}><I>{t.icon}</I></Button>)}
    </div>
  )
}

const WIDTHS = [{ name: 'Thin', w: 1.4, px: 1 }, { name: 'Medium', w: 2.2, px: 3 }, { name: 'Thick', w: 4.4, px: 5 }]
const SIZES = [{ name: 'Small', s: 16 }, { name: 'Normal', s: 20 }, { name: 'Large', s: 28 }, { name: 'Very large', s: 40 }]
/** Shown while there is something it can change: what is selected, what is being typed, or what is about to be drawn. */
export function Looks() {
  const { tool, look, board, selection, editing, preview } = useEditor((s) => s)
  const typing = editing?.kind === 'text', was = typing && !editing.isNew ? board.items[editing.id] : undefined
  const items = typing ? (was ? [was] : []) : withGroups(board, selection).map((id) => board.items[id]!)
  if (editing && !typing || preview?.kind === 'marquee' || (items.length || typing ? false : tool === 'select' || tool === 'eraser' || tool === 'ask')) return null
  const has = (...kinds: string[]) => items.some((i) => kinds.includes(i.kind))
  const lines = items.length ? has('ink', 'rect', 'ellipse', 'arrow') : !typing && tool !== 'text'
  const fills = items.length ? has('rect', 'ellipse') : !typing && (tool === 'rect' || tool === 'ellipse' || tool === 'shape')
  const sizes = items.length ? has('text') : typing || tool === 'text'
  /** What all of them have, or nothing. */
  const same = <T,>(of: (i: (typeof items)[number]) => T | undefined, mine: T): T | undefined => {
    if (!items.length) return mine
    const all = items.map(of).filter((x) => x !== undefined)
    return all.length && all.every((x) => x === all[0]) ? all[0] : undefined
  }
  const colour = same((i) => i.style.ink, look.ink)
  const width = same((i) => (i.kind === 'text' ? undefined : i.style.strokeWidth), look.strokeWidth)
  const fill = same((i) => (i.kind === 'rect' || i.kind === 'ellipse' ? i.style.fill ?? null : undefined), look.fill)
  const size = typing ? editing.fontSize : same((i) => (i.kind === 'text' ? i.fontSize : undefined), look.fontSize)
  return (
    <div className="float looks" role="group" aria-label="Style" onMouseDown={(e) => { if (typing) e.preventDefault() /* The cursor stays in the words. */ }}>
      <div role="group" aria-label="Colour">{INKS.map((c) => <Button key={c.ink} className="swatch" name={c.name} on={colour === c.ink} onClick={() => setLook({ ink: c.ink })}><i style={{ background: ink(c.ink) }} /></Button>)}</div>
      {fills && <div role="group" aria-label="Fill">
        <Button className="swatch" name="No fill" on={fill === null} onClick={() => setLook({ fill: null })}><i className="none" /></Button>
        {INKS.map((c) => <Button key={c.fill} className="swatch" name={`${c.name} fill`} on={fill === c.fill} onClick={() => setLook({ fill: c.fill })}><i className="tint" style={{ background: tint(c.fill) }} /></Button>)}
      </div>}
      {lines && <div role="group" aria-label="Line">{WIDTHS.map((x) => <Button key={x.w} className="swatch" name={x.name} on={width === x.w} onClick={() => setLook({ strokeWidth: x.w })}><i className="width" style={{ height: x.px }} /></Button>)}</div>}
      {sizes && <div role="group" aria-label="Text size">{SIZES.map((x) => <Button key={x.s} className="swatch" name={x.name} on={size === x.s} onClick={() => setLook({ fontSize: x.s })}><span style={{ fontSize: 9 + x.s / 4 }}>A</span></Button>)}</div>}
    </div>
  )
}

export function Views() {
  const zoom = useEditor((s) => s.camera.zoom)
  const back = useEditor((s) => s.history.undo.length > 0 || s.passing.length > 0 || s.marker.some((m) => !m.sent))
  const forth = useEditor((s) => s.history.redo.length > 0)
  return (
    <>
      <div className="float steps" role="group" aria-label="Steps">
        <Button name="Undo" disabled={!back} onClick={() => step('undo')}><I><path d="M7.500 5L4 8.500 7.500 12M4 8.500h7.500a4 4 0 0 1 0 8H9" /></I></Button>
        <Button name="Redo" disabled={!forth} onClick={() => step('redo')}><I><path d="M12.500 5L16 8.500 12.500 12M16 8.500H8.500a4 4 0 0 0 0 8H11" /></I></Button>
      </div>
      <div className="float view" role="group" aria-label="Zoom">
        <Button name="Zoom out" onClick={() => zoomBy(1 / 1.2)}><I><path d="M5 10h10" /></I></Button>
        <Button className="pct" name="Zoom to 100%" onClick={() => zoomBy(1 / zoom)}>{Math.round(zoom * 100)}%</Button>
        <Button name="Zoom in" onClick={() => zoomBy(1.2)}><I><path d="M5 10h10M10 5v10" /></I></Button>
        <Button className="pct" name="Fit" onClick={fitAll}>Fit</Button>
      </div>
    </>
  )
}
