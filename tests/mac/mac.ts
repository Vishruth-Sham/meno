/** The Mac app for a test, with a notebook of its own and nothing on the screen. `MENO_BUILT` is a built app to try in place of the one in `mac/`. */
import { _electron, expect, test as base, type ElectronApplication, type Page } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export type Inside = { menoApp: { went: string[]; jot(): void; openFind(): void; server: { child: { pid: number } | null }; window(): { close(): void }; find(): object | null } }
const repo = path.resolve(import.meta.dirname, '../..')

export class Mac {
  readonly dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-mac-'))
  readonly port = 21000 + Math.floor(Math.random() * 30000)
  readonly root = path.join(this.dir, 'notebook')
  readonly code = path.join(this.dir, 'app')
  readonly env = { ...process.env as Record<string, string>, MENO_WORKSPACE: this.root, MENO_PORT: String(this.port), MENO_TEST: '1', MENO_HOME: `${this.root}.home`, MENO_BARE: '1', MENO_QUIET: '1', MENO_WINDOW: path.join(this.dir, 'window'), MENO_APP: this.code }
  app!: ElectronApplication
  other: ChildProcess | null = null
  constructor() { fs.mkdirSync(this.code); for (const n of ['server', 'shared', 'tests', 'dist', 'node_modules', 'package.json', 'guide']) fs.symlinkSync(path.join(repo, n), path.join(this.code, n)) }
  async open(more: Record<string, string> = {}): Promise<Page> {
    const built = process.env.MENO_BUILT
    this.app = await _electron.launch({ ...(built ? { executablePath: path.join(built, 'Contents/MacOS/Meno'), args: [] } : { executablePath: path.join(repo, 'mac/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'), args: [path.join(repo, 'mac')] }), env: { ...this.env, ...more } })
    return this.app.firstWindow()
  }
  /** One that was started in a terminal. */
  async elsewhere(): Promise<void> {
    this.other = spawn('node', ['--import', 'tsx', 'server/main.ts'], { cwd: repo, env: this.env, stdio: 'ignore' })
    await expect.poll(() => this.answers(), { timeout: 15_000 }).toBe(true)
  }
  answers(): Promise<boolean> { return fetch(`http://127.0.0.1:${this.port}`).then((r) => r.ok, () => false) }
  pid(): Promise<number> { return this.app.evaluate(() => (globalThis as unknown as Inside).menoApp.server.child?.pid ?? 0) }
  jot(): Promise<void> { return this.app.evaluate(() => (globalThis as unknown as Inside).menoApp.jot()) }
  rows<T>(q: string): T[] { const db = new DatabaseSync(path.join(this.root, 'meno.db'), { readOnly: true }); try { return db.prepare(q).all() as T[] } finally { db.close() } }
}
export const test = base.extend<{ mac: Mac }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright wants it so.
  mac: async ({}, give) => { const m = new Mac(); await give(m); await m.app?.close().catch(() => {}); m.other?.kill(); await expect.poll(() => m.answers(), { timeout: 15_000 }).toBe(false); fs.rmSync(m.dir, { recursive: true, force: true, maxRetries: 5 }) },
})
