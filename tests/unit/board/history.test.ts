import { describe, expect, it } from 'vitest'
import { create, duplicate, move, remove, setText, type Tx } from '../../../src/board/commands.ts'
import { MAX_HISTORY, MAX_HISTORY_BYTES, emptyHistory, record, redo, undo } from '../../../src/board/history.ts'
import { AGENT, HUMAN, MAX_RECENT_CHANGES, parseBoard, type Board, type TextItem } from '../../../shared/board/types.ts'
import { M, Session, agentStyle, arrow, bound, box, ink, line, rng, text } from './helpers.ts'

const roundTrips = (b: Board) => {
  const r = parseBoard(JSON.parse(JSON.stringify(b)))
  expect(r.ok, r.ok ? '' : r.reason).toBe(true)
  if (r.ok) expect(r.board).toEqual(JSON.parse(JSON.stringify(b)))
}
function doUndo(s: Session): Tx {
  const r = undo(s.board, s.history)!
  s.board = r.board
  s.history = r.history
  return r.tx
}
function doRedo(s: Session): Tx {
  const r = redo(s.board, s.history)!
  s.board = r.board
  s.history = r.history
  return r.tx
}
const agentText = (id: string, x: number, y: number, source: string) => text(id, x, y, source, { style: agentStyle(), role: 'answer' })

describe('history', () => {
  it('a multi-object transaction undoes and redoes atomically', () => {
    const s = new Session()
    s.add([box('a', 0, 0, 50, 50), box('b', 100, 0, 50, 50), text('t', 0, 100, 'hello')])
    const before = structuredClone(s.board)
    s.edit([...move(s.board, ['a', 'b'], 10, 20), ...setText(s.board, 't', 'changed'), ...create([ink('new', line(0, 0, 5, 5))]), ...remove(s.board, ['b'], M)], { label: 'big' })
    const after = structuredClone(s.board)
    expect(s.history.undo.at(-1)!.patches.length).toBeGreaterThanOrEqual(4)
    expect(Object.keys(after.items).sort()).toEqual(['a', 'new', 't'])

    doUndo(s)
    expect(s.board.order).toEqual(before.order)
    for (const id of before.order) expect({ ...s.board.items[id], modifiedRev: 0 }).toEqual({ ...before.items[id], modifiedRev: 0 })
    expect(s.board.items.new).toBeUndefined()
    expect(s.history.redo).toHaveLength(1)

    doRedo(s)
    expect(s.board.order).toEqual(after.order)
    for (const id of after.order) expect({ ...s.board.items[id], modifiedRev: 0 }).toEqual({ ...after.items[id], modifiedRev: 0 })
    expect(s.board.items.b).toBeUndefined()
    roundTrips(s.board)
  })
  it('a transaction that touches the same item twice still undoes to the original', () => {
    const s = new Session()
    s.add([text('t', 0, 0, 'one')])
    const step1 = setText(s.board, 't', 'two')
    const mid = { ...s.board, items: { ...s.board.items, t: step1[0]!.after! } }
    s.edit([...step1, ...move(mid, ['t'], 40, 0)])
    expect((s.board.items.t as TextItem).source).toBe('two')
    expect((s.board.items.t as TextItem).at.x).toBe(40)
    doUndo(s)
    expect((s.board.items.t as TextItem).source).toBe('one')
    expect((s.board.items.t as TextItem).at.x).toBe(0)
    doRedo(s)
    expect((s.board.items.t as TextItem).source).toBe('two')
    expect((s.board.items.t as TextItem).at.x).toBe(40)
  })
  it('undo/redo restore z-order', () => {
    const s = new Session()
    s.add([box('a', 0, 0, 50, 50), box('b', 100, 0, 50, 50), box('c', 200, 0, 50, 50)])
    s.edit(remove(s.board, ['b'], M))
    expect(s.board.order).toEqual(['a', 'c'])
    doUndo(s)
    expect(s.board.order).toEqual(['a', 'b', 'c'])
  })
  it('nothing to undo or redo returns null', () => {
    const s = new Session()
    expect(undo(s.board, s.history)).toBeNull()
    expect(redo(s.board, s.history)).toBeNull()
    s.add([box('a', 0, 0, 50, 50)])
    expect(redo(s.board, s.history)).toBeNull()
  })
  it('a new edit after undo invalidates redo', () => {
    const s = new Session()
    s.add([box('a', 0, 0, 50, 50)])
    s.edit(move(s.board, ['a'], 10, 0))
    doUndo(s)
    expect(s.history.redo).toHaveLength(1)
    s.edit(move(s.board, ['a'], 0, 99))
    expect(s.history.redo).toHaveLength(0)
    expect(redo(s.board, s.history)).toBeNull()
    expect(s.board.items.a).toMatchObject({ box: { x: 0, y: 99 } })
  })
  it('revisions strictly increase across edit, undo and redo, and items carry the replay revision', () => {
    const s = new Session()
    const seen: number[] = [s.board.revision]
    const step = (fn: () => void) => {
      fn()
      seen.push(s.board.revision)
    }
    step(() => s.add([box('a', 0, 0, 50, 50), text('t', 0, 100, 'x')]))
    step(() => s.edit(move(s.board, ['a'], 5, 5)))
    step(() => doUndo(s))
    expect(s.board.items.a!.modifiedRev).toBe(s.board.revision)
    step(() => doRedo(s))
    expect(s.board.items.a!.modifiedRev).toBe(s.board.revision)
    step(() => doUndo(s))
    step(() => doUndo(s))
    step(() => doRedo(s))
    step(() => s.edit(setText(s.board, 't', 'y')))
    step(() => doUndo(s))
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBe(seen[i - 1]! + 1)
    // the log mirrors it, one record per revision
    expect(s.board.recentChanges.map((r) => r.revision)).toEqual(seen.slice(1))
    roundTrips(s.board)
  })

  it('undo and redo keep original author stamps; the change record names the human who replayed', () => {
    const s = new Session()
    s.add([text('q', 0, 0, 'why?')])
    const answer = s.agent([agentText('ans', 300, 0, 'Because.'), arrow('lead', bound('ans'), bound('q'), { style: agentStyle() })], 'runA', 'Demo')
    const original = structuredClone(s.board.items.ans!)
    expect(original.createdBy).toBe('agent')
    expect(original.runId).toBe('runA')
    expect(original.attribution.origin).toEqual({ actorId: AGENT, revision: 2, action: 'create', runId: 'runA', providerLabel: 'Demo' })

    doUndo(s)
    expect(s.board.items.ans).toBeUndefined()
    const undone = s.board.recentChanges.at(-1)!
    expect(undone).toMatchObject({ actorId: HUMAN, reversesTxId: answer.id, runId: 'runA', revision: 3 })
    expect(undone.changes).toEqual([{ itemId: 'ans', action: 'undo' }, { itemId: 'lead', action: 'undo' }])
    expect(s.board.items.q!.lastEditedBy).toBe('human')

    doRedo(s)
    const restored = s.board.items.ans!
    expect(restored.createdBy).toBe('agent')
    expect(restored.lastEditedBy).toBe('agent')
    expect(restored.attribution).toEqual(original.attribution)
    expect(restored.attribution.content.providerLabel).toBe('Demo')
    expect(restored.runId).toBe('runA')
    expect(restored.createdRev).toBe(original.createdRev)
    expect(restored.modifiedRev).toBe(4)
    expect(s.board.items.lead!.createdBy).toBe('agent')
    const redone = s.board.recentChanges.at(-1)!
    expect(redone).toMatchObject({ actorId: HUMAN, reversesTxId: answer.id, runId: 'runA', revision: 4 })
    expect(redone.changes.every((c) => c.action === 'redo')).toBe(true)
    expect(redone.txId).not.toBe(answer.id)
    roundTrips(s.board)
  })
  it('undoing a human edit of agent text restores the agent content stamp; redo restores the human one', () => {
    const s = new Session()
    s.agent([agentText('ans', 0, 0, 'x = 1')])
    s.edit(setText(s.board, 'ans', 'x = 2'))
    expect(s.board.items.ans!.attribution.content.actorId).toBe(HUMAN)
    doUndo(s)
    expect((s.board.items.ans as TextItem).source).toBe('x = 1')
    expect(s.board.items.ans!.attribution.content).toMatchObject({ actorId: AGENT, providerLabel: 'Demo' })
    expect(s.board.items.ans!.lastEditedBy).toBe('agent')
    doRedo(s)
    expect((s.board.items.ans as TextItem).source).toBe('x = 2')
    expect(s.board.items.ans!.attribution.content).toMatchObject({ actorId: HUMAN, action: 'editContent' })
    expect(s.board.items.ans!.createdBy).toBe('agent')
    roundTrips(s.board)
  })
  it('lastApplied is restored when an agent contribution is undone, and reinstated on redo', () => {
    const s = new Session()
    s.add([text('q', 0, 0, 'why?')])
    expect(s.board.lastApplied).toBeUndefined()
    s.agent([agentText('a1', 300, 0, 'one')], 'run1')
    const first = structuredClone(s.board.lastApplied)
    expect(first).toEqual({ runId: 'run1', capturedRev: 1, addedIds: ['a1'] })
    s.add([text('q2', 0, 200, 'and then?')])
    s.agent([agentText('a2', 300, 200, 'two')], 'run2')
    expect(s.board.lastApplied).toEqual({ runId: 'run2', capturedRev: 3, addedIds: ['a2'] })
    doUndo(s)
    expect(s.board.lastApplied).toEqual(first)
    doUndo(s) // the human's q2
    expect(s.board.lastApplied).toEqual(first)
    doUndo(s) // the first answer
    expect(s.board.lastApplied).toBeUndefined()
    expect('lastApplied' in s.board).toBe(false)
    roundTrips(s.board)
    doRedo(s)
    expect(s.board.lastApplied).toEqual(first)
    doRedo(s)
    doRedo(s)
    expect(s.board.lastApplied).toEqual({ runId: 'run2', capturedRev: 3, addedIds: ['a2'] })
  })

  it('history is bounded at 100 transactions and drops the oldest', () => {
    expect(MAX_HISTORY).toBe(100)
    const s = new Session()
    s.add([box('a', 0, 0, 50, 50)])
    const firstTx = s.history.undo[0]!.id
    for (let i = 0; i < 120; i++) s.edit(move(s.board, ['a'], 1, 0))
    expect(s.history.undo).toHaveLength(100)
    expect(s.history.undo.some((t) => t.id === firstTx)).toBe(false)
    let n = 0
    while (undo(s.board, s.history)) {
      doUndo(s)
      n++
    }
    expect(n).toBe(100)
    expect(s.board.items.a).toMatchObject({ box: { x: 20 } }) // the create and the 20 oldest moves are no longer undoable
  })
  it('history is also bounded by bytes but always keeps the newest transaction', () => {
    const fake = (id: string, bytes: number): Tx => ({ id, label: '', actorId: HUMAN, patches: [], orderBefore: null, orderAfter: null, lastAppliedBefore: undefined, lastAppliedAfter: undefined, bytes })
    let h = emptyHistory()
    for (let i = 0; i < 5; i++) h = record(h, fake(`t${i}`, MAX_HISTORY_BYTES / 4))
    expect(h.undo.map((t) => t.id)).toEqual(['t1', 't2', 't3', 't4'])
    h = record(h, fake('huge', MAX_HISTORY_BYTES * 3))
    expect(h.undo.map((t) => t.id)).toEqual(['huge'])
  })
  it('transactions account for their size', () => {
    const s = new Session()
    const small = s.add([box('a', 0, 0, 50, 50)])
    const big = s.add([ink('i', line(0, 0, 1000, 1000, 2000))])
    expect(small.bytes).toBeGreaterThan(0)
    expect(big.bytes).toBeGreaterThan(small.bytes * 20)
  })

  it('recentChanges keeps only the newest 200 records', () => {
    expect(MAX_RECENT_CHANGES).toBe(200)
    const s = new Session()
    s.add([box('a', 0, 0, 50, 50)])
    for (let i = 0; i < 230; i++) s.edit(move(s.board, ['a'], 1, 0))
    for (let i = 0; i < 10; i++) doUndo(s)
    expect(s.board.revision).toBe(241)
    expect(s.board.recentChanges).toHaveLength(200)
    expect(s.board.recentChanges[0]!.revision).toBe(42)
    expect(s.board.recentChanges.at(-1)!.revision).toBe(241)
    // per-item stamps survive log compaction
    expect(s.board.items.a!.attribution.origin.revision).toBe(1)
    roundTrips(s.board)
  })

  it('seeded random edit/undo/redo sequences always leave a valid, serialisable board', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const r = rng(seed)
      const s = new Session()
      let n = 0, last = 0
      for (let i = 0; i < 60; i++) {
        const k = r()
        const ids = s.board.order
        const pick = ids[Math.floor(r() * ids.length)]
        if (k < 0.3 || !pick) s.add([r() < 0.5 ? box(`b${n++}`, r() * 500 - 250, r() * 500 - 250, 20 + r() * 50, 20 + r() * 50) : text(`t${n++}`, r() * 500 - 250, r() * 500 - 250, 'note')], r() < 0.3 ? AGENT : HUMAN)
        else if (k < 0.4 && ids.length >= 2) {
          const other = ids.find((id) => id !== pick && s.board.items[id]!.kind !== 'arrow')
          if (other && s.board.items[pick]!.kind !== 'arrow') s.add([arrow(`a${n++}`, bound(pick), bound(other))])
        } else if (k < 0.55) { const c = move(s.board, [pick], r() * 40 - 20, 7); if (c.length) s.edit(c) }
        else if (k < 0.65) s.edit(remove(s.board, [pick], M))
        else if (k < 0.72) s.edit(duplicate(s.board, [pick], M).changes)
        else if (k < 0.88 && s.history.undo.length) doUndo(s)
        else if (s.history.redo.length) doRedo(s)
        expect(s.board.revision, `seed ${seed} step ${i}`).toBeGreaterThanOrEqual(last)
        last = s.board.revision
        const parsed = parseBoard(JSON.parse(JSON.stringify(s.board)))
        expect(parsed.ok, `seed ${seed} step ${i}: ${parsed.ok ? '' : parsed.reason}`).toBe(true)
      }
    }
  })
})
