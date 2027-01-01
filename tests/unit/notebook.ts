/** A workspace with a tutor on scripted models, for the tests about notes. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach } from 'vitest'
import type { Embedder } from '../../server/know/embed.ts'
import { Gateway } from '../../server/learn/gateway.ts'
import { Tutor } from '../../server/learn/tutor.ts'
import { Store } from '../../server/store.ts'
import { Traces } from '../../server/traces/traces.ts'
import type { BoxEvent } from '../../shared/api.ts'
import { scripted, usual, type Say, type Script } from '../pretend.ts'

export class Book {
  root = ''
  store!: Store
  tutor!: Tutor
  clock = 0
  script: Script = {}
  calls: { role: string; text: string }[] = []
  home = ''
  /** Stands in for the model that search by meaning goes by. */
  model: Embedder | null = null
  async open(): Promise<void> {
    const watched = Object.fromEntries((Object.keys(usual) as (keyof typeof usual)[]).map((r) => [r, (t: string, tools?: Parameters<Say>[1]) => { this.calls.push({ role: r, text: t }); return (this.script[r] ?? usual[r])(t, tools) }]))
    this.store = await Store.open(this.root, { sync: false })
    this.tutor = new Tutor(this.store, new Gateway(scripted(watched), undefined, () => this.clock), () => this.clock, null, undefined, undefined, this.model)
    this.tutor.trace(Traces.open(this.root, this.store.setting('traces') === true))
    await this.tutor.settle()
  }
  async close(): Promise<void> { await this.tutor.close(); await this.store.close() }
  async again(): Promise<void> { await this.close(); await this.open() }
  async page(title: string, text = '', parent: string | null = null): Promise<string> {
    const id = await this.store.createPage(title, parent)
    if (text) await this.store.save(id, text, this.store.read(id).hash)
    return id
  }
  text(id: string): string { return this.store.read(id).text }
  /** Say something, and wait until everything it set off is done. */
  async say(text: string, on = this.home): Promise<BoxEvent[]> {
    const out: BoxEvent[] = []
    await this.tutor.box(on, text, (e) => out.push(e))
    await this.tutor.idle()
    this.clock += 60_000
    return out
  }
  beside(page = this.home): string[] { return this.tutor.talk(page).threads.flatMap((t) => t.turns.map((u) => `${u.by}: ${u.text.join(' | ')}`)) }
  named(title: string): string | undefined { return this.store.all().find((p) => p.title === title)?.id }
  count(role: string): number { return this.calls.filter((c) => c.role === role).length }
}
export const parts = (e: BoxEvent[]): string[] => { const r = e.findLast((x) => x.type === 'reply'); return r?.type === 'reply' ? r.parts : [] }
export function notebook(): Book {
  const b = new Book()
  beforeEach(async () => {
    b.root = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-notes-'))
    b.script = {}
    b.calls = []
    b.model = null
    b.clock = new Date(2026, 5, 1, 9).getTime()
    await b.open()
    b.home = b.store.tree()[0]!.id
    await b.store.rename(b.home, 'Home')
  })
  afterEach(async () => { await b.close(); fs.rmSync(b.root, { recursive: true, force: true }) })
  return b
}
