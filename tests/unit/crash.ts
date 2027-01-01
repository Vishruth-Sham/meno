/** The crash tests, dealt out over several files so they run side by side. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { PageOp } from '../../shared/pageOps.ts'
import { Crash } from '../../server/db.ts'
import { Store, type StoreOptions } from '../../server/store.ts'

const made: string[] = []
const stores: Store[] = []
const temp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-test-')); made.push(d); return d }
const open = async (root = temp(), opts: StoreOptions = {}) => {
  const s = await Store.open(root, { sync: false, waitMs: 60, ...opts })
  stores.push(s)
  return s
}
afterEach(async () => {
  for (const s of stores.splice(0)) await s.close().catch(() => {})
  for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})
const put = async (s: Store, id: string, text: string) => s.save(id, text, s.read(id).hash)
const note = (text: string): PageOp => ({ kind: 'append_note', text })

type World = { s: Store; a: string; b: string }
const start = async (root: string) => {
  const s = await open(root)
  const a = s.tree()[0]!.id
  await s.rename(a, 'A')
  const b = await s.createPage('B', a)
  await put(s, a, 'one\n\ntwo\n\nthree')
  await s.close()
  return { a, b }
}
const edit = (page: string, e: PageOp) => ({ op: 'edit' as const, page, edit: e })
const jobs: Record<string, { before?: (w: World) => Promise<unknown>; run: (w: World) => Promise<unknown> }> = {
  'first name': { before: async ({ s }) => s.createPage(''), run: async ({ s }) => s.rename(s.tree().find((p) => !p.title)!.id, 'Named: now') },
  rename: { run: ({ s, a }) => s.rename(a, 'A/2') },
  move: { run: ({ s, b }) => s.move(b, null) },
  trash: { run: ({ s, a }) => s.trash(a) },
  restore: { before: ({ s, a }) => s.trash(a), run: ({ s, a }) => s.restore(a) },
  'undo a rename': { before: ({ s, a }) => s.rename(a, 'Z'), run: ({ s }) => s.undo() },
  'undo a trash': { before: ({ s, a }) => s.trash(a), run: ({ s }) => s.undo() },
  'redo a trash': { before: async ({ s, a }) => { await s.trash(a); await s.undo() }, run: ({ s }) => s.redo() },
  note: { run: ({ s, a }) => s.submit(a, note('n')) },
  'two edits and a rename': { run: ({ s, a }) => s.act('x', a, [edit(a, { kind: 'remove_block', block: 'two' }), edit(a, note('n')), { op: 'rename', page: a, from: 'A', to: 'C' }]) },
  'undo two edits': { before: ({ s, a }) => s.act('x', a, [edit(a, { kind: 'remove_block', block: 'two' }), edit(a, note('n'))]), run: ({ s }) => s.undo() },
}
const look = (s: Store) => {
  const flat = (n: ReturnType<Store['tree']>): unknown[] => n.map((p) => [p.id, p.title, s.read(p.id).text, flat(p.children)])
  return JSON.stringify([flat(s.tree()), s.trashed().map((t) => t.id)])
}
/** Everything a page is found by belongs to something that is there, and the file itself is whole. */
const sound = (s: Store) => [...s.db.all("select rowid from pragma_integrity_check where integrity_check <> 'ok'"), ...s.db.all('pragma foreign_key_check'), ...s.db.all('select id from pending_op'), ...s.db.all('select n from find_doc where page is not null and page not in (select id from page)')]
const crashAt = (n: number) => { let i = 0; return Object.assign(() => { if (++i === n) throw new Crash('stop') }, { hit: () => i >= n }) }


export function crashTests(part: number, of: number): void { describe('a crash at any write', () => {
  for (const [name, job] of Object.entries(jobs).filter((_, i) => i % of === part)) {
    it(`${name}: is either whole or never happened, and undo still works`, async () => {
      const base = temp()
      const ids = await start(base)
      const prep = await open(base)
      await job.before?.({ s: prep, ...ids })
      const before = look(prep)
      await prep.close()
      const copy = () => { const d = path.join(temp(), 'w'); fs.cpSync(base, d, { recursive: true }); return d }

      const clean = await open(copy())
      await job.run({ s: clean, ...ids })
      const after = look(clean)
      expect(after).not.toBe(before)
      await clean.undo()
      const undone = look(clean)

      let crashes = 0
      for (let n = 1; ; n++) {
        const root = copy()
        const s = await open(root)
        const stop = crashAt(n)
        s.db.beforeWrite = stop
        await Promise.race([job.run({ s, ...ids }).catch(() => {}), new Promise((r) => setTimeout(r, 40))])
        const hit = stop.hit()
        s.abandon()
        if (!hit) break
        crashes++
        const again = await open(root)
        const now = look(again)
        expect([before, after], `write ${n}`).toContain(now)
        expect(sound(again), `write ${n}`).toEqual([])
        if (now === after) { await again.undo(); expect(look(again), `undo after write ${n}`).toBe(undone) }
        await again.close()
      }
      expect(crashes).toBeGreaterThan(2)
    }, 30_000)
  }
}) }
