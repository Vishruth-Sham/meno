import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PendingOp } from '../../shared/api.ts'
import { applyChanges, applyOp } from '../../shared/pageOps.ts'
import { PageSync, type Draft } from '../../src/sync.ts'

/** A file with the server's rules, and an editor, without a network or a browser between them. */
function setup(text: string) {
  let n = 0
  const w = {
    file: { text, hash: 'h0' }, editor: text, applied: new Set<string>(), dirty: [] as boolean[], trouble: null as string | null, kept: null as Draft | null,
    fail: 0, loseReply: 0, delay: 0, saves: 0, last: null as string | null,
    write(t: string) { w.file = { text: t, hash: `h${++n}` } },
    type(at: number, s: string) { w.editor = w.editor.slice(0, at) + s + w.editor.slice(at); sync.typed() },
  }
  const sync: PageSync = new PageSync({
    text: () => w.editor,
    change: (c) => { w.editor = applyChanges(w.editor, c) },
    load: async () => ({ ...w.file }),
    save: async (b) => {
      if (w.delay) await new Promise((r) => setTimeout(r, w.delay))
      if (w.fail > 0) { w.fail--; throw Object.assign(new Error('down'), { code: 'OFFLINE' }) }
      if (b.baseHash !== w.file.hash && b.text !== w.file.text) throw Object.assign(new Error('stale'), { code: 'STALE', reply: { ...w.file, applied: b.ops.filter((o) => w.applied.has(o)), saved: w.last } })
      if (b.text !== w.file.text) w.write(b.text)
      for (const o of b.ops) w.applied.add(o)
      w.last = b.save
      w.saves++
      if (w.loseReply > 0) { w.loseReply--; throw Object.assign(new Error('down'), { code: 'OFFLINE' }) }
      return { hash: w.file.hash }
    },
    dirty: (d) => w.dirty.push(d),
    trouble: (m) => { w.trouble = m },
    keep: (d) => { w.kept = d },
  }, w.file)
  return { w, sync }
}
const op = (id: string, text: string): PendingOp => ({ id, page: 'p', op: { kind: 'append_note', text } })

describe('keeping an open page and its file in step', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('saves once typing pauses, and at least every two seconds while it does not', async () => {
    const { w } = setup('')
    for (let i = 0; i < 30; i++) { w.type(i, 'a'); await vi.advanceTimersByTimeAsync(100) }
    expect(w.saves).toBeGreaterThanOrEqual(1)
    await vi.advanceTimersByTimeAsync(1000)
    expect(w.file.text).toBe('a'.repeat(30))
    expect(w.dirty.at(-1)).toBe(false)
  })
  it('puts an operation into the text being typed and saves both', async () => {
    const { w, sync } = setup('start')
    w.type(5, ' typed')
    await sync.op(op('o1', 'a note'))
    await sync.op(op('o1', 'a note'))
    expect(w.file.text).toBe('start typed\n\na note')
    expect(w.applied.has('o1')).toBe(true)
  })
  it('merges when the file moved on, and applies nothing twice', async () => {
    const { w, sync } = setup('one\n\ntwo')
    w.delay = 50
    w.type(3, '!')
    const o = op('o1', 'a note')
    // The server gave up waiting and wrote the note itself just as the tab applied it.
    w.write(applyOp(w.file.text, o.op))
    w.applied.add('o1')
    void sync.op(o)
    await vi.advanceTimersByTimeAsync(3000)
    expect(w.editor).toBe('one!\n\ntwo\n\na note')
    expect(w.file.text).toBe(w.editor)
  })
  it('keeps trying, says so, and says when it works again', async () => {
    const { w } = setup('')
    w.fail = 3
    w.type(0, 'words')
    await vi.advanceTimersByTimeAsync(2500)
    expect(w.trouble).toMatch(/^Not saved/)
    expect(w.kept?.text).toBe('words')
    await vi.advanceTimersByTimeAsync(20000)
    expect(w.trouble).toBeNull()
    expect(w.kept).toBeNull()
    expect(w.file.text).toBe('words')
  })
  it('does not double anything when a save arrived but its answer did not', async () => {
    const { w } = setup('a')
    w.loseReply = 1
    w.type(1, 'b')
    await vi.advanceTimersByTimeAsync(450)
    w.type(2, 'c')
    await vi.advanceTimersByTimeAsync(10000)
    expect(w.file.text).toBe('abc')
    expect(w.editor).toBe('abc')
  })
  it('takes in a change from outside under unsaved typing', async () => {
    const { w, sync } = setup('one\n\ntwo')
    w.type(3, '!')
    w.write('one\n\ntwo\n\nthree')
    await sync.moved(w.file.hash)
    await vi.advanceTimersByTimeAsync(1000)
    expect(w.file.text).toBe('one!\n\ntwo\n\nthree')
  })
  it('brings back typing kept from a tab that lost its server', async () => {
    const { w, sync } = setup('one\n\nnew line from elsewhere')
    sync.recover({ base: 'one', text: 'one and more' })
    await vi.advanceTimersByTimeAsync(1000)
    expect(w.file.text).toContain('one and more')
    expect(w.file.text).toContain('new line from elsewhere')
  })
  it('loses nothing under random typing, notes, outside edits and lost answers', async () => {
    let seed = 11
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    for (let run = 0; run < 60; run++) {
      const { w, sync } = setup('alpha\n\nbeta\n\ngamma')
      const want: string[] = []
      for (let k = 0; k < 25; k++) {
        w.delay = rnd(3) * 40
        const what = rnd(10)
        const word = `w${run}x${k}z`
        if (what < 6) { want.push(word); const lines = w.editor.split('\n'); const i = rnd(lines.length); w.type(lines.slice(0, i).join('\n').length + (i ? 1 : 0), `${word}\n\n`) }
        else if (what === 6) { want.push(word); void sync.op(op(word, word)) }
        else if (what === 7) { want.push(word); w.write(`${w.file.text}\n\n${word}`); void sync.moved(w.file.hash) }
        else if (what === 8) w.fail = 1
        else w.loseReply = 1
        await vi.advanceTimersByTimeAsync(rnd(500))
      }
      await vi.advanceTimersByTimeAsync(30000)
      expect(w.file.text).toBe(w.editor)
      for (const x of [...want, 'alpha', 'beta', 'gamma']) expect(w.editor.split(x).length - 1, `${x} in run ${run}`).toBe(1)
    }
  })
})
