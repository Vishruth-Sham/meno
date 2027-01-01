/** The board on screen: strokes, words over them, and what is selected on top. */
import { ink, tint } from './theme.ts'
import { memo, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { AGENT_INK, USER_INK, draft, translateItem } from './commands.ts'
import { arrowLabelBox, arrowPoints, boundsOf, intersects, pad, toScreen, union, type Camera } from './geometry.ts'
import { type Board, type Id, type Item, type Rect, type TextItem } from '../../shared/board/types.ts'
import { commitEditing, env, getDraft, setDraft, setEditingRectProvider } from './actions.ts'
import { HANDLE_PX, handlesFor, onPointerCancel, onPointerDown, onPointerMove, onPointerUp, onWheel } from './pointer.ts'
import { getState, setState, useEditor, type Preview } from './store.ts'
import { onFontsChanged, textClass, textInnerHtml } from './measure.ts'
import { FONT_STACK } from './styles.ts'
import { inkPath, itemSvg } from './svg.ts'
import { cursorAt } from './scene.ts'
import { drawnFor, itemsOf } from './marks.ts'
import { setUp } from './setup.ts'

const svgCache = new WeakMap<Item, string>()
function vectorMarkup(it: Item, board: Board): string {
  if (it.kind === 'arrow') return itemSvg(it, board, env.measurer)
  let s = svgCache.get(it)
  if (s === undefined) {
    s = itemSvg(it, board, env.measurer)
    svgCache.set(it, s)
  }
  return s
}

// A mark the live collaborator is drawing right now strokes itself in: pathLength lets one CSS rule animate any shape.
const Vector = memo(function Vector({ id, markup, fresh }: { id: Id; markup: string; fresh?: boolean }) {
  return <g data-id={id} className={fresh ? 'draw-in' : undefined} dangerouslySetInnerHTML={{ __html: fresh ? markup.replace(/<(path|rect|ellipse) /g, '<$1 pathLength="1" ') : markup }} />
})

const TextNode = memo(function TextNode({ it, x, fresh }: { it: TextItem; x: number; v: number; fresh?: boolean }) {
  return (
    <div
      className={fresh ? `${textClass(it)} write-in` : textClass(it)}
      data-item={it.id}
      style={{ left: x, top: it.at.y, fontSize: it.fontSize, maxWidth: it.width, color: ink(it.style.ink), background: it.style.fill ? tint(it.style.fill) : undefined }}
      dangerouslySetInnerHTML={{ __html: textInnerHtml(it) }}
    />
  )
})

/** The board as it should be drawn right now: the document plus the uncommitted gesture preview. */
function withPreview(board: Board, pv: Preview | null): Board {
  if (!pv) return board
  if (pv.kind === 'erase') return pv.ids.length ? { ...board, order: board.order.filter((id) => !pv.ids.includes(id)) } : board
  if (pv.kind === 'move') {
    const items = { ...board.items }
    for (const id of pv.ids) if (items[id]) items[id] = translateItem(items[id]!, pv.dx, pv.dy)
    return { ...board, items }
  }
  if (pv.kind === 'change') return pv.items.length ? { ...board, items: { ...board.items, ...Object.fromEntries(pv.items.map((it) => [it.id, it])) } } : board
  return board
}

function TextEditor() {
  const e = useEditor((s) => s.editing)!
  const colour = useEditor((s) => (e.kind === 'label' ? USER_INK : e.isNew ? s.look.ink : s.board.items[e.id]?.style.ink ?? USER_INK))
  const ref = useRef<HTMLTextAreaElement>(null)
  const grow = () => {
    const el = ref.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = `${el.scrollHeight}px`
  }
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.value = getDraft()
    grow()
    el.focus({ preventScroll: true })
    el.setSelectionRange(el.value.length, el.value.length)
    setEditingRectProvider(() => (ref.current ? { x: e.at.x, y: e.at.y, w: e.width, h: ref.current.offsetHeight } : null))
    return () => setEditingRectProvider(() => null)
  }, [e.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(grow, [e.fontSize])
  return (
    <textarea
      ref={ref}
      className="wb-editor"
      aria-label={e.kind === 'label' ? 'Arrow label' : 'Board text'}
      spellCheck={false}
      rows={1}
      style={{ left: e.at.x, top: e.at.y, width: e.width, fontSize: e.fontSize, color: ink(colour), fontFamily: FONT_STACK, ...(e.box && { textAlign: 'center' as const }) }}
      onInput={(ev) => {
        setDraft(ev.currentTarget.value)
        grow()
      }}
      onKeyDown={(ev) => {
        // IME composition owns its keys.
        if (ev.nativeEvent.isComposing || ev.keyCode === 229) return
        ev.stopPropagation()
        if (ev.key === 'Escape') {
          // What was typed stays.
          ev.preventDefault()
          commitEditing()
          document.querySelector<HTMLElement>('.wb')?.focus()
        } else if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) {
          ev.preventDefault()
          commitEditing()
          document.querySelector<HTMLElement>('.wb')?.focus()
        } else if (ev.key === 'Enter' && e.kind === 'label') {
          ev.preventDefault()
          commitEditing()
        }
      }}
      onBlur={() => {
        if (getState().editing?.id === e.id) commitEditing()
      }}
    />
  )
}

function rectStyle(r: Rect, cam: Camera) {
  const p = toScreen(cam, { x: r.x, y: r.y })
  return { x: p.x, y: p.y, width: r.w * cam.zoom, height: r.h * cam.zoom }
}

function Chrome({ board }: { board: Board }) {
  const s = useEditor((x) => x)
  const cam = s.camera
  const pv = s.preview
  const selected = (pv?.kind === 'marquee' ? pv.ids : s.selection).filter((id) => board.items[id])
  const boxes = selected.map((id) => ({ id, r: pad(boundsOf(board.items[id]!, board, env.measurer), 4 / cam.zoom) }))
  const all = union(boxes.map((b) => b.r))
  const snapId = pv?.kind === 'arrow' || pv?.kind === 'change' ? pv.snapId : null
  const snap = snapId && board.items[snapId] ? pad(boundsOf(board.items[snapId], board, env.measurer), 5 / cam.zoom) : null
  const hs = pv?.kind === 'marquee' || s.editing ? null : handlesFor(board, s.selection)
  return (
      <svg className="wb-chrome" aria-hidden="true">
        {boxes.map((b) => <rect key={b.id} className="sel" {...rectStyle(b.r, cam)} />)}
        {all && boxes.length > 1 && <rect className="sel group" {...rectStyle(all, cam)} />}
        {snap && <rect className="snap" rx={6} {...rectStyle(snap, cam)} />}
        {pv?.kind === 'marquee' && <rect className="marquee" {...rectStyle(pv.box, cam)} />}
        {hs?.handles.map((h) => {
          const p = toScreen(cam, h.p)
          return <rect key={h.h} className="handle" x={p.x - HANDLE_PX / 2} y={p.y - HANDLE_PX / 2} width={HANDLE_PX} height={HANDLE_PX} />
        })}
      </svg>
  )
}

export function BoardView() {
  const ref = useRef<HTMLDivElement>(null)
  const board0 = useEditor((s) => s.board)
  const preview = useEditor((s) => s.preview)
  const cam = useEditor((s) => s.camera)
  const vp = useEditor((s) => s.viewport)
  const tool = useEditor((s) => s.tool)
  const space = useEditor((s) => s.spaceHeld)
  const editing = useEditor((s) => s.editing)
  const fontVersion = useEditor((s) => s.fontVersion)
  const drawIds = useEditor((s) => s.drawIds)
  const liveGhost = useEditor((s) => s.liveGhost)
  const look = useEditor((s) => s.look)
  const passing = useEditor((s) => s.passing)
  const lit = useEditor((s) => s.lit)
  const marker = useEditor((s) => s.marker)
  const board = useMemo(() => withPreview(board0, preview), [board0, preview])
  const over = useMemo(() => itemsOf(board, passing), [board, passing, fontVersion]) // eslint-disable-line react-hooks/exhaustive-deps -- The numbers are measured again when the fonts are there.
  const dotted = [...marker.map((m) => m.points), ...(preview?.kind === 'ask' ? [preview.points] : [])]

  useEffect(() => {
    const el = ref.current!
    setUp()
    const off = onFontsChanged(() => setState((s) => ({ fontVersion: s.fontVersion + 1 })))
    const skip = (e: Event) => !!(e.target as HTMLElement).closest?.('.wb-editor')
    const down = (e: PointerEvent) => { if (!skip(e)) { el.focus({ preventScroll: true }); onPointerDown(e, el) } }
    const move = (e: PointerEvent) => { cursorAt({ x: e.clientX, y: e.clientY }); onPointerMove(e, el) }
    const up = (e: PointerEvent) => onPointerUp(e, el)
    const cancel = (e: PointerEvent) => onPointerCancel(e)
    const wheel = (e: WheelEvent) => { if (!skip(e)) onWheel(e, el) }
    const ctx = (e: Event) => e.preventDefault()
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', cancel)
    el.addEventListener('lostpointercapture', cancel)
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('contextmenu', ctx)
    const ro = new ResizeObserver(() => setState({ viewport: { w: el.clientWidth, h: el.clientHeight } }))
    ro.observe(el)
    setState({ viewport: { w: el.clientWidth, h: el.clientHeight } })
    return () => {
      off()
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', cancel)
      el.removeEventListener('lostpointercapture', cancel)
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('contextmenu', ctx)
      ro.disconnect()
    }
  }, [])

  // Shallow viewport cull.
  const view = pad({ x: -cam.pan.x / cam.zoom, y: -cam.pan.y / cam.zoom, w: vp.w / cam.zoom, h: vp.h / cam.zoom }, 200 / cam.zoom)
  const vectors: Array<{ id: Id; markup: string }> = []
  const texts: Array<{ it: TextItem; x: number }> = []
  const labels: Array<{ id: Id; r: Rect; text: string; ink: string }> = []
  for (const id of board.order) {
    const it = board.items[id]!
    if (editing && !editing.isNew && editing.id === id && it.kind === 'text') continue
    const b = boundsOf(it, board, env.measurer)
    if (!intersects(b, view)) continue
    if (it.kind === 'text') texts.push({ it, x: b.x })
    else {
      vectors.push({ id, markup: vectorMarkup(it, board) })
      if (it.kind === 'arrow' && it.label && !(editing?.kind === 'label' && editing.id === id)) {
        const lb = arrowLabelBox(it, arrowPoints(it, board, env.measurer), env.measurer)
        if (lb) labels.push({ id, r: lb, text: it.label, ink: it.style.ink })
      }
    }
  }
  let ghost = ''
  if (preview?.kind === 'ink') ghost = itemSvg(draft({ id: preview.id, kind: 'ink', points: preview.points, style: { ink: look.ink, strokeWidth: look.strokeWidth } }), board, env.measurer)
  else if (preview?.kind === 'shape' || preview?.kind === 'arrow') {
    const style = { ink: look.ink, strokeWidth: look.strokeWidth, ...(look.fill && preview.kind === 'shape' ? { fill: look.fill } : {}) }
    ghost = itemSvg(draft(preview.kind === 'shape' ? { id: preview.id, kind: preview.shape, box: preview.box, style } : { id: preview.id, kind: 'arrow', from: preview.from, to: preview.to, bends: [], style }), board, env.measurer)
  }
  if (liveGhost) for (const line of liveGhost.lines) if (line.length) ghost += `<path d="${inkPath(line)}" fill="none" stroke="${ink(AGENT_INK)}" stroke-width="${liveGhost.width}" stroke-linecap="round" stroke-linejoin="round"/>`
  const cursor = space ? 'grab' : tool === 'select' ? 'default' : tool === 'text' ? 'text' : 'crosshair'
  return (
    <div
      ref={ref}
      className="wb"
      tabIndex={0}
      role="application"
      aria-label="Whiteboard"
      style={{ cursor }}
    >
      <div className="wb-world" style={{ transform: `translate(${cam.pan.x}px,${cam.pan.y}px) scale(${cam.zoom})` }}>
        <svg className="wb-vectors" width="1" height="1">
          {lit && <g className="lit">{drawnFor(board, lit).map((id) => { const r = pad(boundsOf(board.items[id]!, board, env.measurer), 9); return <rect key={id} x={r.x} y={r.y} width={r.w} height={r.h} rx={12} /> })}</g>}
          {vectors.map((v) => <Vector key={v.id} id={v.id} markup={v.markup} fresh={drawIds.includes(v.id)} />)}
          <g className="passing">{over.map((it) => (it.kind === 'text' ? null : <Vector key={it.id} id={it.id} markup={vectorMarkup(it, board)} fresh />))}</g>
          {dotted.length > 0 && <g className="asking">{dotted.map((p, i) => <path key={i} d={inkPath(p)} />)}</g>}
          {ghost && <g dangerouslySetInnerHTML={{ __html: ghost }} />}
        </svg>
        <div className="wb-texts">
          {texts.map(({ it, x }) => <TextNode key={it.id} it={it} x={x} v={fontVersion} fresh={drawIds.includes(it.id)} />)}
          {over.map((it) => (it.kind === 'text' ? <TextNode key={it.id} it={it} x={it.at.x} v={fontVersion} fresh /> : null))}
          {labels.map((l) => <div key={l.id} className="wb-label" style={{ left: l.r.x, top: l.r.y, color: ink(l.ink) }}>{l.text}</div>)}
        </div>
        {editing && <TextEditor key={editing.id} />}
      </div>
      <Chrome board={board} />
    </div>
  )
}
