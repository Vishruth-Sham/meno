import { describe, expect, test } from 'vitest'
import { draftFrom, joined, readDraft } from '../../../src/board/draft.ts'
import * as cmd from '../../../src/board/commands.ts'
import { emptyBoard, HUMAN, type Board } from '../../../shared/board/types.ts'

const style = { ink: '#111111', strokeWidth: 2 }
const put = (b: Board, ...ids: string[]) => cmd.applyEdit(b, cmd.create(ids.map((id) => ({ id, kind: 'rect' as const, box: { x: 0, y: 0, w: 10, h: 10 }, style }))), { actorId: HUMAN, label: 'x' })!.board
const drop = (b: Board, id: string) => cmd.applyEdit(b, [{ id, after: null, action: 'delete' }], { actorId: HUMAN, label: 'x' })!.board
const empty = () => ({ ...emptyBoard(), id: 'b_1' })
const again = (d: object) => readDraft(JSON.stringify(d))!

describe('what this browser keeps of a board', () => {
  const base = put(empty(), 'i_a', 'i_b')
  test('only what changed is kept, and it goes back on whole', () => {
    const mine = drop(put(base, 'i_c'), 'i_a'), d = again(draftFrom(base, mine, 'p_1'))
    expect(Object.keys(d.items)).toEqual(['i_c'])
    expect(joined('b_1', d, base)).toMatchObject({ order: ['i_b', 'i_c'] })
    // It did arrive after all.
    expect(joined('b_1', d, mine)).toBe(mine)
  })
  test('many changes in a row make a board that can be read', () => {
    let mine = base
    for (const id of ['i_1', 'i_2', 'i_3', 'i_4', 'i_5']) mine = put(mine, id)
    expect(joined('b_1', again(draftFrom(base, mine, 'p_1')), base)!.order).toEqual(['i_a', 'i_b', 'i_1', 'i_2', 'i_3', 'i_4', 'i_5'])
  })
  test('what another tab did meanwhile stays', () => {
    const d = again(draftFrom(base, drop(put(base, 'i_c'), 'i_a'), 'p_1'))
    expect(joined('b_1', d, put(base, 'i_d'))!.order.sort()).toEqual(['i_b', 'i_c', 'i_d'])
    const moved = cmd.applyEdit(base, cmd.move(base, ['i_a'], 5, 5), { actorId: HUMAN, label: 'x' })!.board
    expect(joined('b_1', d, moved)!.order.sort()).toEqual(['i_a', 'i_b', 'i_c'])
  })
  test('drawn before the board was there, on top of what was kept before', () => {
    const before = again(draftFrom(base, drop(put(base, 'i_c'), 'i_a'), 'p_1')), d = again(draftFrom(null, put(empty(), 'i_e'), 'p_1', before))
    expect(joined('b_1', d, base)!.order.sort()).toEqual(['i_b', 'i_c', 'i_e'])
  })
  test('one never saved, and one kept the way it was before', () => {
    const mine = put(empty(), 'i_a')
    expect(joined('b_1', again(draftFrom(null, mine, 'p_1')), null)).toMatchObject({ id: 'b_1', order: ['i_a'] })
    const old = again({ base: base.revision, board: drop(put(base, 'i_c'), 'i_a') })
    expect(joined('b_1', old, base)!.order).toEqual(['i_b', 'i_c'])
    expect(joined('b_1', old, put(base, 'i_d'))!.order.sort()).toEqual(['i_a', 'i_b', 'i_c', 'i_d'])
    expect(readDraft('{"base":1')).toBeNull()
  })
})
