/**
 * Meno drawing on the open board. Its operations arrive one by one and each is carried out as it comes, while the person
 * can go on working. All of one turn is one step to undo.
 */
import { isMark, passes, permits, type Profile } from '../../shared/board/ask.ts'
import type { LiveOp, MarkOp, PartialStroke } from '../../shared/board/ops.ts'
import { partialPolylines } from '../../shared/board/svgPoints.ts'
import { AGENT, newId, type Board, type Id, type Point, type Rect } from '../../shared/board/types.ts'
import { commit, env, foldUndo } from './actions.ts'
import { create, draft, remove, translateItem, type Change, type Tx } from './commands.ts'
import { boundsOf, fitRect, pad, union, type Camera } from './geometry.ts'
import { expandGraph } from './graph.ts'
import { applyOp, resolveRef, type LiveCtx } from './liveOps.ts'
import { draftsOf } from './marks.ts'
import { findPlacement, isFree, placeAt } from './place.ts'
import { FOOT_PX, openView } from './scene.ts'
import { getState, setState, subscribe } from './store.ts'
import { tidy } from './tidy.ts'

/** A graph becomes boxes and arrows in a frame of its own, and then the frame from before it comes back. */
type QueueOp = LiveOp | { op: 'restore'; origin: Point | null }
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const round = (v: number) => Math.round(v)
let current: Drawing | null = null
let glide = 0

export class Drawing {
  private readonly board = getState().board.id
  private readonly ctx: LiveCtx = { names: new Map(), origin: null }
  private readonly queue: QueueOp[] = []
  private cam: Camera = getState().camera
  private deferred: LiveOp[] = []
  private pumping: Promise<void> | null = null
  private lastTx: Tx | null = null
  private readonly added: Id[] = []
  /** What this turn has circled and numbered. */
  private readonly over: MarkOp[] = []
  private marks = 0
  private ghost = false
  private stopped = false
  /** Open while its board is on the screen. */
  private gate: Promise<void> = Promise.resolve()
  private open: () => void = () => {}

  /** `id` is the ask it is for. It stays with everything that is drawn, so that the reply can find it again. */
  constructor(private readonly profile: Profile, private readonly pointed: Id[], private readonly id: Id = newId('r')) {
    if (current?.live) current.stop()
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- The one that is drawing, so that Esc can stop it.
    current = this
  }
  private get live(): boolean { return !this.stopped && getState().board.id === this.board }

  /** Its board has been left. */
  pause(): void { this.open(); this.gate = new Promise((r) => { this.open = r }) }
  /** Its board is back, with what was drawn before. */
  resume(): void {
    this.cam = getState().camera
    // The steps from before cannot be undone any more, so there is nothing to join.
    this.lastTx = null
    if (passes(this.profile)) this.showPassing()
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- The one that is drawing.
    if (!this.stopped) current = this
    this.open()
  }

  op(op: LiveOp): void {
    if (!this.live) return
    this.queue.push(op)
    this.pumping ??= this.pump().finally(() => { this.pumping = null })
  }
  /** The stroke still being written. Shown only when everything before it is on the board, so that it lands in its place. */
  stroke(p: PartialStroke): void {
    if (!this.live || this.queue.length || this.pumping) return
    if (this.profile !== 'draw' && this.profile !== 'answer') return
    const o = this.ctx.origin ?? { x: 0, y: 0 }
    const lines = partialPolylines(p.d, { scale: p.scale, dx: o.x + p.x, dy: o.y + p.y }).map((s) => s.points)
    if (!lines.at(-1)?.length) return
    this.ghost = true
    setState({ liveGhost: { lines, width: p.width ?? 1.8 } })
  }
  /** Everything has arrived. Resolves when it is all on the board. */
  async end(): Promise<void> {
    while (this.pumping) await this.pumping
    await this.gate
    if (this.live) {
      for (const a of this.deferred) this.apply(a, true)
      this.straighten()
    }
    this.close()
  }
  /** What has been drawn stays. One undo takes it all away. */
  stop(): void {
    this.stopped = true
    this.open()
    this.queue.length = 0
    this.close()
  }
  private close(): void {
    if (current === this) current = null
    if (this.ghost) { this.ghost = false; setState({ liveGhost: null }) }
  }

  private async pump(): Promise<void> {
    for (;;) {
      await this.gate
      if (!this.live) return
      await gestureOver(() => this.stopped)
      await this.gate
      const op = this.live && this.queue.shift()
      if (!op) return
      const quick = this.apply(op)
      if (this.deferred.length) { const waiting = this.deferred; this.deferred = []; for (const a of waiting) this.apply(a) }
      // The rhythm of a hand, but never behind what is arriving.
      if (!quick) await sleep(this.queue.length > 5 ? 25 : this.queue.length > 1 ? 70 : 130)
    }
  }
  private allowed(op: LiveOp): boolean {
    const { board } = getState()
    const names = new Set(this.pointed)
    // A label counts as the box it names, and the other way round.
    const real = (ref: string) => resolveRef(ref, board, this.ctx)
    const as = 'id' in op && op.id && !names.has(op.id) && !isMark(op) ? { ...op, id: real(op.id) ?? op.id } : op
    return permits(this.profile, as as LiveOp, { marks: this.marks, pointed: names, mine: (ref) => { const id = real(ref); return id ? board.items[id]!.createdBy === 'agent' : null } })
  }

  /** True when no pause is needed after it. */
  private apply(op: QueueOp, final = false): boolean {
    const watched = this.ghost && op.op === 'svg'
    if (this.ghost) { this.ghost = false; setState({ liveGhost: null }) }
    if (op.op === 'restore') { this.ctx.origin = op.origin; return true }
    if (op.op === 'say' || !this.allowed(op)) return true
    if (op.op === 'frame') { this.frame(op); return true }
    if (op.op === 'graph') { this.graph(op); return true }
    const o = this.ctx.origin ?? { x: 0, y: 0 }
    if (op.op === 'look') { this.follow({ x: op.x + o.x, y: op.y + o.y, w: op.w, h: op.h }); return true }
    // Small words cannot be read on a board seen from far away.
    if (op.op === 'text' && op.size === 'small' && getState().camera.zoom < 0.75) op = { ...op, size: 'normal' }
    const { board } = getState()
    if (op.op === 'circle' || op.op === 'number') {
      const real = (ref: string) => resolveRef(ref, board, this.ctx)
      const ids = (op.op === 'circle' ? op.ids : [op.id]).flatMap((ref) => real(ref) ?? [])
      if (!ids.length) return true
      const mark: MarkOp = op.op === 'circle' ? { op: 'circle', ids } : { ...op, id: ids[0]! }
      this.over.push(mark)
      this.marks++
      // What only helps an answer is never on the board.
      const drafts = draftsOf(board, this.over).at(-1)!
      if (passes(this.profile)) {
        this.showPassing()
        const b = union(drafts.map((d) => boundsOf(draft(d), board, env.measurer)))
        if (b) this.follow(pad(b, 24))
        return false
      }
      this.keep(create(drafts), drafts.map((d) => d.id), [])
      return false
    }
    const res = applyOp(op, board, this.ctx, env.measurer)
    if (res.kind === 'defer') { if (!final) this.deferred.push(op); return true }
    if (res.kind === 'skip') return true
    const changes = this.clearOf(op, res.changes, board)
    this.keep(changes, res.created, res.touched, watched)
    if (isMark(op)) this.marks++
    return watched
  }
  private keep(changes: Change[], created: Id[], touched: Id[], watched = false): void {
    const tx = commit(changes, { actorId: AGENT, label: 'Meno', runId: this.id })
    if (!tx) return
    this.added.push(...created)
    this.oneStep(tx)
    const { board } = getState()
    if (!watched && created.length) {
      setState((s) => ({ drawIds: [...s.drawIds, ...created] }))
      setTimeout(() => setState((s) => ({ drawIds: s.drawIds.filter((id) => !created.includes(id)) })), 700)
    }
    const b = union([...created, ...touched].filter((id) => board.items[id]).map((id) => boundsOf(board.items[id]!, board, env.measurer)))
    if (b && !this.ctx.origin) this.follow(pad(b, 24))
  }
  private showPassing(): void { setState({ passing: [...this.over] }) }
  private oneStep(tx: Tx): void { this.lastTx = foldUndo(this.lastTx, tx) }

  private get place() {
    const { board } = getState()
    const anchorId = this.pointed.find((id) => board.items[id]) ?? ''
    return { board, anchorId, side: 'auto' as const, viewport: openView(), measurer: env.measurer }
  }
  /** Room for a new picture: where Meno wants it, or in the middle, or beside what was pointed at. */
  private frame(op: Extract<LiveOp, { op: 'frame' }>): void {
    const input = this.place
    const view = input.viewport
    const wish = op.x !== undefined && op.y !== undefined ? { x: op.x, y: op.y } : input.anchorId ? null : { x: view.x + (view.w - op.w) / 2, y: view.y + (view.h - op.h) / 2 }
    const spot = (wish ? placeAt({ w: op.w, h: op.h }, wish, input) : null) ?? findPlacement({ w: op.w, h: op.h }, input)
    this.ctx.origin = { x: round(spot.origin.x), y: round(spot.origin.y) }
    this.follow({ ...this.ctx.origin, w: op.w, h: op.h })
  }
  private graph(op: Extract<LiveOp, { op: 'graph' }>): void {
    const before = this.ctx.origin
    const { size, ops } = expandGraph(op, env.measurer)
    this.frame({ op: 'frame', w: size.w, h: size.h, ...(op.x !== undefined && op.y !== undefined ? { x: op.x + (before?.x ?? 0), y: op.y + (before?.y ?? 0) } : {}) })
    this.queue.unshift(...ops, { op: 'restore', origin: before })
  }
  /** Words and boxes put straight on the board slide to the nearest free spot. Strokes may lie over things: they circle and underline. */
  private clearOf(op: LiveOp, changes: Change[], board: Board): Change[] {
    if (this.ctx.origin || (op.op !== 'text' && op.op !== 'box')) return changes
    const made = changes.flatMap((c) => (c.action === 'create' && c.after ? [c.after] : []))
    const first = made[0]
    if (!first || first.kind === 'arrow') return changes
    const b = boundsOf(first, { ...board, items: { ...board.items, [first.id]: first } }, env.measurer)
    if (isFree(b, board, env.measurer)) return changes
    const spot = placeAt({ w: b.w, h: b.h }, { x: b.x, y: b.y }, { ...this.place, anchorId: '' })
    if (!spot) return changes
    const dx = spot.origin.x - b.x, dy = spot.origin.y - b.y
    return changes.map((c) => (c.after && made.includes(c.after) ? { ...c, after: translateItem(c.after, dx, dy) } : c))
  }
  /** Step back until this is in view. Never closer, and not once the person has moved the view. */
  private follow(rect: Rect): void {
    const s = getState()
    if (this.cam !== s.camera) return
    const view = openView(s)
    if (rect.x >= view.x && rect.y >= view.y && rect.x + rect.w <= view.x + view.w && rect.y + rect.h <= view.y + view.h) return
    const target = fitRect(union([pad(view, -Math.min(view.w, view.h) * 0.05), rect])!, { w: s.viewport.w, h: Math.max(200, s.viewport.h - FOOT_PX) }, 48, s.camera.zoom)
    if (target.zoom < 0.35) return
    const from = s.camera
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const t0 = performance.now()
    const id = ++glide
    const step = () => {
      if (id !== glide || this.cam !== getState().camera || !this.live) return
      const k = still ? 1 : Math.min(1, (performance.now() - t0) / 420), e = 1 - (1 - k) ** 3
      const mix = (a: number, b: number) => a + (b - a) * e
      setState({ camera: { zoom: mix(from.zoom, target.zoom), pan: { x: mix(from.pan.x, target.pan.x), y: mix(from.pan.y, target.pan.y) } } })
      this.cam = getState().camera
      if (k < 1) requestAnimationFrame(step)
    }
    step()
  }
  /** Rows, sizes, gaps and loose ends of what this turn drew. Nothing the person has touched since. */
  private straighten(): void {
    if (this.profile !== 'draw') return
    const { board } = getState()
    const changes = tidy(board, this.added.filter((id) => board.items[id]?.lastEditedBy === 'agent'), env.measurer)
    if (!changes.length) return
    const tx = commit(changes, { actorId: AGENT, label: 'Meno', runId: this.id })
    if (tx) this.oneStep(tx)
  }
}

export const stopDrawing = (): void => current?.stop()
function gestureOver(off: () => boolean): Promise<void> {
  if (!getState().gestureActive) return Promise.resolve()
  return new Promise((done) => { const un = subscribe(() => { if (!getState().gestureActive || off()) { un(); done() } }) })
}
/** "Erase your marks": everything Meno made, and nothing else. False when there was nothing. */
export function eraseMarks(): boolean {
  stopDrawing()
  const { board } = getState()
  const ids = board.order.filter((id) => board.items[id]!.createdBy === 'agent')
  return ids.length > 0 && !!commit(remove(board, ids, env.measurer), { label: 'Erase Meno’s marks' })
}
