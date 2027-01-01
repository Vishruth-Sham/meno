/**
 * Answers in Preview: the dot beside what they highlight in a PDF, and the small window with what Meno says about it.
 * What is highlighted comes from Meno Highlights (`highlights/main.swift`), which is an app of its own: macOS allows that one to look at Preview, and not all of Meno.
 */
import { BrowserWindow, globalShortcut, ipcMain, screen, shell } from 'electron'
import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import net from 'node:net'
import path from 'node:path'
import { DOT, dotAt, pageIn, TALLEST, WIDE, windowAt } from './place.mjs'

const HERE = import.meta.dirname, KEY = 'Shift+Command+J'
/** What Electron cannot say to macOS itself (`float.mm`). It is only in the built app. */
const float = (() => { try { return createRequire(import.meta.url)(path.join(process.resourcesPath, 'float.node')) } catch { return null } })()
/** So long an answer waits for the pages. Then it goes by the highlight alone, and the pages are there for what is asked next. */
const WAIT_MS = 1500
/** So much of the pages around it goes along, in characters. */
const MOST = 14_000
/** An answer that nobody closed comes back with Preview for so long. */
const STAYS_MS = 10 * 60_000
/** After Preview comes forward it takes a moment until it is known whether macOS lets it be looked at. */
const SURE_MS = 1500

export class Highlights {
  /** `helper`: that app, which talks to the Meno.app it was built with and to nobody else. `fake`: for tests, a script that takes its place. `only`: for a check on somebody's Mac, the one PDF that is looked at. */
  constructor({ own, helper, fake, only, quiet, url, ours, outside, ground, keep, on, open, home, says }) {
    Object.assign(this, { came: false, note: false, noted: false, stale: false, openMeno: home, waits: null, since: 0, own, helper, fake, only, quiet, url, ours, outside, ground, keep, on, openChat: open, says, may: null, taken: false, front: false, wire: null, server: null, dot: null, pop: null, mark: null, shown: null, tall: 180, n: 0, asks: new Map(), read: new Set(), starts: [], failed: false, moved: false })
    ipcMain.on('dot', (e) => { if (e.sender === this.dot?.webContents) this.ask() })
    ipcMain.on('beside-size', (e, h) => { if (this.fromPop(e) && Number.isFinite(h)) this.grow(Math.min(TALLEST, Math.max(110, Math.round(h)))) })
    ipcMain.on('beside-close', (e) => { if (this.fromPop(e)) this.close() })
    ipcMain.on('beside-permit', (e) => { if (this.fromPop(e)) { this.close(); this.permit() } })
    ipcMain.on('beside-open', (e, chat) => { if (this.fromPop(e) && typeof chat === 'string') { this.close(); this.openChat(chat) } })
  }
  fromPop(e) { return e.sender === this.pop?.webContents && this.ours(e.senderFrame?.url ?? '') }
  get state() { return { on: this.on, state: !this.on ? 'off' : this.failed ? 'failed' : this.may ? 'ready' : 'waiting', key: !this.taken, stale: this.stale } }
  tell() { this.says(this.state) }

  // ---- On and off

  set(on) {
    if (on !== this.on) { this.on = on; this.keep(on); if (on) this.start(true); else this.stop() }
    return this.state
  }
  /** `asks`: they have just turned it on, so macOS may ask them. */
  start(asks = false) {
    if (!this.on || this.server) return
    this.failed = false
    this.starts = []
    this.wants = asks
    const at = path.join(this.own, 'highlights.sock')
    fs.rmSync(at, { force: true })
    this.server = net.createServer((s) => this.met(s))
    this.server.on('error', () => { this.failed = true; this.tell() })
    this.server.listen(at, () => { fs.chmodSync(at, 0o600); this.launch(at) })
  }
  launch(at) {
    this.starts = [...this.starts.filter((t) => Date.now() - t < 300_000), Date.now()]
    const no = () => { this.failed = true; this.tell() }
    if (this.starts.length > 4) return no()
    if (this.fake) { this.child = spawn(process.env.MENO_NODE ?? 'node', [this.fake, at], { stdio: 'ignore' }); return }
    // Never the real one in a test. macOS starts it, and not this app, so that what is allowed to it is its own.
    if (this.quiet) return
    // It was started and never says a word.
    clearTimeout(this.waits)
    this.waits = setTimeout(() => { if (this.on && this.server && !this.wire) no() }, 15_000)
    execFile('/usr/bin/open', ['-g', '-n', this.helper, '--args', at, ...(this.only ? [this.only] : [])], (e) => { if (e && this.on) no() })
  }
  /** It is there. It ends by itself when this app does. */
  met(s) {
    if (this.wire) { s.destroy(); return }
    this.wire = s
    clearTimeout(this.waits)
    if (this.failed) { this.failed = false; this.tell() }
    let rest = []
    s.setEncoding('utf8')
    // It waits for a word, so that it sees who has taken its call before it says anything.
    this.send({ do: 'hello' })
    // A whole PDF comes in many pieces, which are only put together once.
    s.on('data', (d) => { if (!d.includes('\n')) { rest.push(d); return } const rows = (rest.join('') + d).split('\n'); rest = [rows.pop()]; for (const r of rows) { try { this.heard(JSON.parse(r)) } catch (e) { console.error('highlights:', e.message) } } })
    s.on('error', () => {})
    s.on('close', () => {
      if (this.wire !== s) return
      this.wire = null
      this.may = null
      this.away()
      for (const [, ok] of this.asks) ok({ read: false })
      this.asks.clear()
      if (this.on && this.server) setTimeout(() => { if (this.on && this.server && !this.wire) this.launch(path.join(this.own, 'highlights.sock')) }, 1500)
    })
  }
  send(o) { this.wire?.write(`${JSON.stringify(o)}\n`) }
  stop() {
    clearTimeout(this.waits)
    clearTimeout(this.sure)
    this.note = this.noted = false
    this.server?.close()
    this.server = null
    const s = this.wire
    this.wire = null
    s?.destroy()
    this.may = null
    this.away()
    this.dot?.destroy()
    this.pop?.destroy()
    this.dot = this.pop = this.shown = null
    fs.rmSync(path.join(this.own, 'highlights.sock'), { force: true })
    this.tell()
  }
  permit() { this.allow(() => { if (!this.quiet) void shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility') }) }
  /**
   * macOS is asked to allow it. What it was allowed goes with the exact build of the helper: after a new one the switch in System Settings
   * still looks on and does nothing. So what is there of the old one is taken away first, and the switch says what is so.
   */
  allow(then = () => {}) {
    const ask = () => { this.send({ do: 'allow' }); then() }
    if (this.may || this.quiet) return ask()
    execFile('/usr/bin/tccutil', ['reset', 'Accessibility', 'local.meno.highlights'], (e) => { if (e) console.error('highlights:', e.message); this.stale = !!e; this.tell(); ask() })
  }

  // ---- What the helper says

  /** In a check by hand nothing is heard of any other PDF, whoever has started the helper. */
  mayHear(at) { return !this.only || path.basename(at ?? '') === this.only }
  heard(o) {
    if (o.is === 'allowed') {
      this.may = o.yes
      if (o.yes) { this.stale = false; if (this.note) this.close() }
      this.tell()
      if (o.yes) this.ready()
      this.key()
      if (this.wants) { this.wants = false; if (!o.yes) this.allow() }
    }
    else if (o.is === 'front') this.fronts(o.yes)
    else if (o.is === 'none') this.gone()
    else if (o.is === 'mark') { if (this.mayHear(o.path)) this.marked(o) }
    else if (o.is === 'pages' || o.is === 'whole') { this.asks.get(o.id)?.(o); this.asks.delete(o.id) }
  }
  fronts(on) {
    this.front = on
    this.key()
    if (!on) return this.away()
    this.warm()
    if (this.shown && Date.now() - this.since > STAYS_MS) this.close()
    if ((this.shown || this.note) && this.pop && !this.quiet) this.pop.showInactive()
    // It is on, and nothing would come of it. That is said once, and whenever they press the key.
    if (!this.may && !this.noted) { clearTimeout(this.sure); this.sure = setTimeout(() => { if (this.front && this.may === false && !this.noted) this.blocked() }, SURE_MS) }
  }
  /** Preview is not in front any more. The small window waits until it is again. */
  away() { if (this.shown && this.front) this.since = Date.now(); this.front = false; this.key(); this.mark = null; this.dot?.hide(); if (this.pop && !this.pop.isFocused()) this.pop.hide() }
  /** The key is only taken while Preview is in front. Everywhere else it stays whose it was. */
  key() {
    if (this.quiet) return
    const should = this.on && this.may !== null && this.front, has = globalShortcut.isRegistered(KEY)
    if (should && !has) { const got = globalShortcut.register(KEY, () => (this.may ? this.send({ do: 'look' }) : this.blocked())); if (this.taken === got) { this.taken = !got; this.tell() } } else if (!should && has) globalShortcut.unregister(KEY)
  }
  gone() {
    // The click on the dot is one beside the highlight as well.
    const p = screen.getCursorScreenPoint(), b = this.dot?.isVisible() && this.dot.getBounds()
    if (b && p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height) return
    this.mark = null
    this.dot?.hide()
  }
  marked(m) {
    const same = (o) => !!o && o.text === m.text && o.path === m.path
    if (m.asked) { this.mark = m; this.ask(); return }
    if (this.shown && same(this.shown)) return
    // Another PDF now, so what is said about the one before is out of place.
    if (this.shown && this.shown.path !== m.path) this.close()
    this.mark = m
    this.warm()
    // Read before it is asked for, but only where macOS has let it read already. Highlighting alone never makes it ask.
    if (this.read.has(path.dirname(m.path))) void this.pages(m)
    if (!m.at) { this.dot?.hide(); return }
    this.ready()
    this.dot.setBounds(dotAt(m, screen.getDisplayNearestPoint({ x: Math.round(m.at.x), y: Math.round(m.at.y) }).workArea))
    this.still(this.dot)
    if (!this.quiet) this.dot.showInactive()
  }
  pages(m) {
    return m.pages ??= new Promise((ok) => {
      if (!this.wire) { ok({ read: false }); return }
      const id = ++this.n, shows = pageIn(m.title ?? ''), near = [...new Set([m.page, shows].filter((x) => x !== null && x !== undefined))]
      this.asks.set(id, (o) => { if (o.read) this.read.add(path.dirname(m.path)); ok(o) })
      this.send({ do: 'read', id, path: m.path, text: m.text, near, sure: m.page !== undefined && m.page !== null, most: MOST })
    })
  }

  /** All of a PDF, for a question that the pages around the highlight do not answer. */
  whole(at) {
    return new Promise((ok) => {
      if (!this.wire || typeof at !== 'string' || !this.mayHear(at)) { ok({ read: false }); return }
      const id = ++this.n, late = setTimeout(() => { this.asks.delete(id); ok({ read: false }) }, 40_000)
      this.asks.set(id, (o) => { clearTimeout(late); ok(o) })
      this.send({ do: 'whole', id, path: at })
    })
  }

  // ---- The dot and the window

  /** Both are there before they are needed, out of sight, so that they show at once. */
  ready() {
    if (!this.on) return
    // They come over Preview without taking its place as the app in front, on whatever desktop it is.
    const over = (w) => { w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true }); w.setAlwaysOnTop(true, 'floating'); this.still(w); w.on('closed', () => { if (this.dot === w) this.dot = null; if (this.pop === w) this.pop = null }) }
    const base = { show: false, frame: false, type: 'panel', resizable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, acceptFirstMouse: true }
    if (!this.dot) {
      this.dot = new BrowserWindow({ ...base, width: DOT, height: DOT, transparent: true, hasShadow: false, focusable: false, webPreferences: { preload: path.join(HERE, 'dot.cjs'), sandbox: true, contextIsolation: true } })
      over(this.dot)
      float?.pressed(this.dot.getNativeWindowHandle(), () => this.ask())
      void this.dot.loadFile(path.join(HERE, 'dot.html'))
    }
    if (!this.pop) {
      this.pop = new BrowserWindow({ ...base, title: 'Meno', width: WIDE, height: this.tall, backgroundColor: this.ground(), webPreferences: { preload: path.join(HERE, 'beside.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } })
      over(this.pop)
      const w = this.pop.webContents
      w.setWindowOpenHandler(({ url }) => { this.outside(url); return { action: 'deny' } })
      w.on('will-navigate', (e, url) => { if (!this.ours(url)) { e.preventDefault(); this.outside(url) } })
      w.on('render-process-gone', (_, why) => { if (why.reason !== 'clean-exit') this.load() })
      this.pop.on('will-move', () => { this.moved = true })
      this.pop.on('blur', () => { if (!this.front) this.pop?.hide() })
      this.load()
    }
  }
  /** A click in it leaves Preview the app in front. Said again each time it is shown, because AppKit can forget it when a window changes. */
  still(w) { try { float?.still(w.getNativeWindowHandle()) } catch (e) { console.error('float:', e.message) } }
  /** Whether what is typed goes to the small window. The menus of Meno are then not what they mean. */
  get typing() { return !!this.pop?.isFocused() }
  /** Meno was started again, so the page of before knows nothing of it. */
  load() { if (!this.pop) return; this.close(); this.came = false; const now = this.loaded = this.pop.loadURL(this.url).then(() => { if (this.loaded === now) this.came = true }, () => {}); void now.then(() => this.warm()) }
  /** Whether Meno's page is in the small window. */
  get here() { return !!this.pop && this.came && this.ours(this.pop.webContents.getURL()) }
  tellPop(o) { void this.loaded?.then(() => { if (this.pop && this.ours(this.pop.webContents.getURL())) this.pop.webContents.send('beside', o) }) }
  warm() { if (this.may) this.tellPop({ is: 'warm' }) }
  /** The small window says that macOS does not let it look, with the way to change that. */
  blocked() {
    this.ready()
    if (!this.here) return void this.loaded?.then(() => { if (this.front && this.may === false && this.here) this.blocked() })
    this.noted = this.note = true
    this.shown = null
    const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
    this.tall = 150
    this.pop.setBounds({ x: a.x + a.width - WIDE - 24, y: a.y + 24, width: WIDE, height: this.tall })
    this.pop.setBackgroundColor(this.ground())
    this.tellPop({ is: 'blocked' })
    this.still(this.pop)
    if (!this.quiet) this.pop.showInactive()
  }
  ask() {
    const m = this.mark
    if (!m) return
    this.ready()
    // Its page may still be on the way. When it does not come, Meno itself is not there, and an empty window would only be in the way.
    if (!this.here) {
      this.dot.hide()
      const { loaded } = this
      void loaded.then(() => { if (this.mark !== m) return; if (this.here) this.ask(); else if (this.loaded === loaded) { this.mark = null; this.openMeno() } })
      return
    }
    this.mark = null
    this.dot.hide()
    this.shown = m
    this.note = false
    this.since = Date.now()
    this.moved = false
    const id = ++this.n, at = { quote: m.text.trim().slice(0, 20_000), name: path.basename(m.path).normalize('NFC'), path: m.path }
    this.tall = 180
    this.lay()
    this.pop.setBackgroundColor(this.ground())
    this.tellPop({ is: 'begin', id })
    // It takes the keys, so that they can type on and Esc closes it. Preview stays the app in front.
    this.still(this.pop)
    if (!this.quiet) { this.pop.show(); this.pop.focus() }
    const pages = this.pages(m), of = (o) => ({ page: o.page ?? null, near: o.pages ?? [] })
    void Promise.race([pages, new Promise((ok) => setTimeout(() => ok(null), WAIT_MS))]).then((o) => {
      this.tellPop({ is: 'ask', id, ...at, ...of(o ?? {}), ...(!o ? { without: 'asking' } : !o.read && { without: 'shut' }) })
      if (!o) void pages.then((x) => { if (x.read) this.tellPop({ is: 'pages', id, ...of(x) }) })
    })
  }
  lay() {
    if (!this.pop || !this.shown) return
    const m = this.shown, p = m.at ?? { x: m.view.x + m.view.w / 2, y: m.view.y + m.view.h / 2 }, area = screen.getDisplayNearestPoint({ x: Math.round(p.x), y: Math.round(p.y) }).workArea
    const { grows, most = TALLEST, ...to } = windowAt(m, area, this.tall)
    this.most = most
    this.grows = grows
    this.pop.setBounds(to)
  }
  grow(tall) {
    if (!this.pop || (!this.shown && !this.note) || tall === this.tall) return
    this.tall = tall
    if (this.note) { this.pop.setBounds({ ...this.pop.getBounds(), height: tall }); return }
    if (!this.moved) return this.lay()
    // They have put it somewhere, so it stays there.
    const b = this.pop.getBounds()
    this.pop.setBounds({ ...b, height: Math.min(tall, this.most) })
  }
  close() { this.shown = null; this.note = false; this.pop?.hide() }
  leave() { clearTimeout(this.waits); clearTimeout(this.sure); this.on = false; globalShortcut.unregister(KEY); this.server?.close(); this.wire?.destroy(); this.dot?.destroy(); this.pop?.destroy() }
}
