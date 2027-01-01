import { test as base, type Page } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/** A real server on a workspace of its own, which is thrown away afterwards. */
export class Meno {
  readonly root = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-e2e-'))
  readonly port = 21000 + Math.floor(Math.random() * 30000)
  readonly url = `http://127.0.0.1:${this.port}`
  /** Without the lesson that is there from the start. */
  bare = true
  /** As a notebook that is really new, which begins by getting to know them. */
  first = false
  /** A folder with credits for lessons, and with what the pretend API does. */
  credits = ''
  private p: ChildProcess | null = null
  async start(): Promise<void> {
    this.p = spawn('node', ['--import', 'tsx', 'server/main.ts'], { env: { ...process.env, MENO_WORKSPACE: this.root, MENO_PORT: String(this.port), MENO_TEST: '1', MENO_HOME: `${this.root}.home`, MENO_BARE: this.bare ? '1' : '', MENO_FIRST: this.first ? '1' : '', MENO_CREDITS: this.credits, MENO_SLOW: '30' }, stdio: 'inherit' })
    for (let i = 0; i < 200; i++) { try { await fetch(this.url); return } catch { await new Promise((r) => setTimeout(r, 50)) } }
    throw new Error('Meno did not start')
  }
  async stop(how: NodeJS.Signals = 'SIGTERM'): Promise<void> {
    const { p } = this
    if (!p || p.exitCode !== null) return
    const gone = new Promise((r) => p.once('exit', r))
    p.kill(how)
    await gone
  }
  /** Look in the database, without going through the program. */
  rows<T>(q: string, ...v: string[]): T[] { const db = new DatabaseSync(path.join(this.root, 'meno.db'), { readOnly: true }); try { return db.prepare(q).all(...v) as T[] } finally { db.close() } }
  /** The names of the pages at the top. */
  titles(): string[] { return this.rows<{ title: string }>('select title from page where bin is null and parent is null order by title').map((r) => r.title) }
  text(title: string): string { const [r] = this.rows<{ body: string }>('select body from page where bin is null and title = ?', title); if (!r) throw new Error(`There is no page ${title}`); return r.body }
  id(title: string): string { return this.rows<{ id: string }>('select id from page where bin is null and title = ?', title)[0]!.id }
  /** The drawings that are not in the trash. */
  boards(): { id: string; page: string; items: { id: string; kind: string; createdBy: string; source?: string }[] }[] {
    return this.rows<{ id: string; page: string }>('select b.id, b.page from board b join page p on p.id = b.page where p.bin is null').map((b) => ({ ...b, items: this.rows<{ data: string }>('select data from board_item where board = ? order by z', b.id).map((r) => JSON.parse(r.data) as { id: string; kind: string; createdBy: string }) }))
  }
  private secret = ''
  async call<T>(method: string, url: string, body?: unknown): Promise<T> {
    const go = async () => fetch(`${this.url}/api/${url}`, { method, headers: { 'x-meno-secret': this.secret, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
    let r = await go()
    if (r.status === 401) { this.secret = /name="meno-secret" content="([^"]+)"/.exec(await (await fetch(this.url)).text())![1]!; r = await go() }
    if (!r.ok) throw new Error(`${method} ${url}: ${r.status} ${await r.text()}`)
    return (await r.json()) as T
  }
  /** Write a page as somebody else would, such as another tab. It is made when it is not there. `under` is the page it goes under. */
  async put(title: string, text: string | ((now: string) => string), under?: string): Promise<void> {
    const there = this.rows<{ id: string }>('select id from page where bin is null and title = ?', title)[0]
    const id = there?.id ?? (await this.call<{ id: string }>('POST', 'pages', { title, parent: under ? this.id(under) : null })).id
    const p = await this.call<{ text: string; hash: string }>('GET', `pages/${id}`)
    await this.call('PUT', `pages/${id}`, { text: typeof text === 'string' ? text : text(p.text), baseHash: p.hash })
  }
}
export const test = base.extend<{ meno: Meno; bare: boolean; first: boolean }>({
  bare: [true, { option: true }],
  first: [false, { option: true }],
  meno: async ({ bare, first }, give) => { const m = new Meno(); m.bare = bare; m.first = first; await m.start(); await give(m); await m.stop(); fs.rmSync(m.root, { recursive: true, force: true, maxRetries: 5 }) },
})

/** What is going on there is said after its name, such as a lesson on its way. */
const bar = (p: Page, name: string) => p.locator('nav .rail').getByRole('button', { name: new RegExp(`^${name}\\b`) })
/** Opens a list beside the bar, if it is not open. */
export async function list(p: Page, name: 'Notes' | 'Chats' = 'Notes'): Promise<void> { const b = bar(p, name); if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click(); await p.locator('nav .side').getByRole('heading', { name, exact: true }).waitFor() }
export async function add(p: Page, what: 'Chat' | 'Note' | 'Whiteboard' | 'Folder'): Promise<void> { await bar(p, 'New').click(); await p.getByRole('menuitem', { name: what, exact: true }).click() }
export async function gear(p: Page, what: 'Settings' | 'Docs' | 'Trash'): Promise<void> { await bar(p, 'Settings, docs and trash').click(); await p.getByRole('menuitem', { name: what, exact: true }).click() }
export async function press(p: Page, name: 'Search' | 'Map' | 'Practice'): Promise<void> { await bar(p, name).click() }
/** Opens a page from the list, which closes. */
export async function openPage(p: Page, name: string): Promise<void> { await list(p); await p.locator('nav .side').getByRole('button', { name, exact: true }).click(); await p.locator('nav .side').waitFor({ state: 'detached' }) }
