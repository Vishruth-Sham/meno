/**
 * Meno as a Mac app: a window on the Meno that runs on this Mac, which it starts and stops itself. Nothing of the notebook is here.
 * README.md in this folder says how it is built and what it leaves alone.
 */
import { app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeTheme, screen, session, shell, WebContentsView } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Highlights } from './highlights.mjs'
import { again, Server } from './server.mjs'

const HERE = import.meta.dirname
/** Built for the tests, which look into it from outside. */
const TRY = !app.isPackaged || fs.existsSync(path.join(HERE, 'try'))
/** For trying the real one by hand (`tests/mac/live.mjs`): it may have a notebook of its own then, and is told of the PDF with this name and of no other. */
const TRIAL = !TRY && process.env.MENO_ONLY === 'Meno trial.pdf'
// Started with a switch, such as one that opens it for debugging, another program could see what they highlight. Nothing that belongs to Meno does that.
if (!TRY && process.argv.slice(1).some((a) => a.startsWith('-'))) process.exit(1)
// Nor does whoever starts it say which server, notebook or folder it goes by, or that program would be shown what is asked about a highlight.
if (!TRY && !TRIAL) {
  for (const k of Object.keys(process.env)) if (!/^(USER|LOGNAME|LANG|TMPDIR|PATH)$/.test(k)) delete process.env[k]
  const { homedir, shell } = os.userInfo()
  Object.assign(process.env, { HOME: homedir, ...(shell && { SHELL: shell }) })
}
const HOME = path.join(os.homedir(), 'Library', 'Application Support', 'Meno')
/** For tests: no window on the screen, no icon in the Dock, and ⌘J stays with whoever has it. */
const QUIET = process.env.MENO_QUIET === '1'
const KEY = 'Command+J', GROUND = { white: '#ffffff', grey: '#f2f4f6', dark: '#17181a' }

// The browser's own files. Without this they would go in the folder where the notebook is.
const own = process.env.MENO_WINDOW ?? path.join(HOME, 'window')
fs.mkdirSync(own, { recursive: true })
app.setName('Meno')
app.setPath('userData', own)
// It keeps no passwords, so it has nothing to ask the keychain.
app.commandLine.appendSwitch('use-mock-keychain')

const file = path.join(own, 'meno.json')
const kept = { jot: true, preview: false, ground: 'white', at: null, wide: false, ...(() => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return {} } })() }
const keep = (more) => { Object.assign(kept, more); try { fs.writeFileSync(file, JSON.stringify(kept)) } catch { /* Then it opens where it did before. */ } }

const server = new Server({ port: Number(process.env.MENO_PORT ?? 5180), app: process.env.MENO_APP ?? path.join(HOME, 'app'), notebook: process.env.MENO_WORKSPACE?.trim() || path.join(HOME, 'notebook'), home: HOME, own })
const ours = (url) => { try { return new URL(url).origin === server.url } catch { return false } }
/** Pages open in their own browser, but never from a test: that only writes down what would have opened. */
const went = []
const outside = (url) => { if (QUIET) { if (/^(https?|mailto):/i.test(url)) went.push(url) } else if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url) }

let win = null, find = null, quitting = false
/** Meno is on the screen and can be told things. Until then a note that was asked for waits. */
let ready = false, wanted = false

// ---- What the window shows

const wait = (says = '', more = '') => { ready = false; return win?.loadFile(path.join(HERE, 'wait.html'), { query: { says, more, ground: kept.ground } }).catch(() => {}) }
let opening = 0
async function open() { opening++; try { await begin() } finally { opening-- } }
async function begin() {
  await wait()
  try { await server.up() } catch (e) { if (!quitting) await wait(e.message, e.more ?? ''); return }
  lights.load()
  if (quitting || !win) return
  await win.loadURL(server.url).catch(() => {})
  win?.webContents.navigationHistory.clear()
}
// It went away and is there again: a Meno that is on the screen finds that out itself, and keeps what was typed.
server.on('back', () => { lights.load(); if (win && !ours(win.webContents.getURL())) void open() })
server.on('gone', (e) => void wait(e.message, e.more ?? ''))

function make() {
  const on = kept.at && screen.getAllDisplays().some(({ workArea: a }) => kept.at.x < a.x + a.width - 80 && kept.at.x + kept.at.width > a.x + 80 && kept.at.y >= a.y - 5 && kept.at.y < a.y + a.height - 80)
  win = new BrowserWindow({
    width: 1240, height: 840, ...(on && kept.at), minWidth: 480, minHeight: 400, show: false, title: 'Meno', backgroundColor: GROUND[kept.ground],
    webPreferences: { preload: path.join(HERE, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: true },
  })
  if (kept.wide && !QUIET) win.maximize()
  if (!QUIET) win.show()
  const w = win.webContents
  w.setWindowOpenHandler(({ url }) => { outside(url); return { action: 'deny' } })
  w.on('will-navigate', (e, url) => {
    if (url === 'meno:again') { e.preventDefault(); server.fresh(); void open(); return }
    if (url === 'meno:log') { e.preventDefault(); if (!QUIET) void shell.openPath(server.log); return }
    if (!ours(url)) { e.preventDefault(); outside(url) }
  })
  w.on('did-start-navigation', (e) => { if (e.isMainFrame && !e.isSameDocument) { ready = false; closeFind() } })
  // Loaded again while there is no Meno: it is started, or what is wrong is said.
  w.on('did-fail-load', (_, code, __, url, main) => { if (main && code !== -3 && !opening && ours(url)) void open() })
  w.on('context-menu', (_, at) => menuAt(at))
  w.on('render-process-gone', (_, why) => { if (!quitting && why.reason !== 'clean-exit') void open() })
  const placed = again(400, () => { if (win && !win.isDestroyed() && !win.isFullScreen()) keep({ wide: win.isMaximized(), ...(!win.isMaximized() && { at: win.getBounds() }) }) })
  win.on('resize', () => { placed(); layFind() })
  win.on('move', placed)
  // The red button puts the window away. Meno goes on: ⌘J still works, and a lesson that is being written gets finished.
  win.on('close', (e) => {
    if (quitting) return
    e.preventDefault()
    if (win.isFullScreen()) { win.once('leave-full-screen', () => win.hide()); win.setFullScreen(false) } else win.hide()
  })
  // In Meno itself ⌘J is Meno's own: there the note goes where they are. From anywhere else it comes here.
  win.on('focus', listen)
  win.on('blur', listen)
  win.on('hide', listen)
  void open()
}
function show() {
  if (!win || QUIET) return
  if (win.isMinimized()) win.restore()
  win.show()
  app.focus({ steal: true })
  win.focus()
  if (!find) win.webContents.focus()
}

// ---- A note from anywhere

let taken = false
function listen() {
  if (QUIET || quitting) return
  const should = kept.jot && !win?.isFocused(), has = globalShortcut.isRegistered(KEY)
  if (should && !has) { const got = globalShortcut.register(KEY, jot); if (taken !== !got) { taken = !got; menu() } } else if (!should && has) globalShortcut.unregister(KEY)
}
/** `away`: it was asked for while they were in another app. */
function jot() { const away = !win?.isFocused(); show(); wanted = away ? 'away' : 'here'; give() }
/** A chat that was begun beside a PDF, to be shown here. */
let chat = null
function give() { if (!ready) return; if (wanted) win.webContents.send('note', wanted === 'away'); else if (chat) win.webContents.send('chat', chat); wanted = false; chat = null }
const trusted = (e) => e.sender === win?.webContents && ours(e.senderFrame?.url ?? '')
ipcMain.on('ready', (e) => { if (trusted(e)) { ready = true; give() } })
ipcMain.handle('preview', (e, on) => (!trusted(e) ? null : typeof on === 'boolean' ? lights.set(on) : lights.state))
ipcMain.on('preview-permit', (e) => { if (trusted(e)) lights.permit() })
ipcMain.on('theme', (e, theme) => {
  if (!trusted(e) || !Object.hasOwn(GROUND, theme)) return
  nativeTheme.themeSource = theme === 'dark' ? 'dark' : 'light'
  win.setBackgroundColor(GROUND[theme])
  if (kept.ground !== theme) keep({ ground: theme })
})

// ---- Answers in Preview

const lights = new Highlights({
  own, helper: process.env.MENO_HIGHLIGHTS ?? path.join(HOME, 'highlights.noindex', 'Meno Highlights.app'), fake: QUIET ? process.env.MENO_HELPER : undefined, only: process.env.MENO_ONLY, quiet: QUIET, url: server.url, ours, outside, on: kept.preview, ground: () => GROUND[kept.ground],
  keep: (preview) => keep({ preview }), open: (id) => { show(); chat = id; give() }, home: show, says: (now) => { if (win && ours(win.webContents.getURL())) win.webContents.send('preview', now) },
})

server.asked = async (m) => (m.ask === 'pdf' ? lights.whole(m.path) : null)

// ---- Finding words on what is open, as a browser does

const layFind = () => { if (find && win) { const [w] = win.getContentSize(); find.setBounds({ x: Math.max(0, w - 356), y: 8, width: 340, height: 44 }) } }
function openFind() {
  if (!win || !ours(win.webContents.getURL())) return
  if (find) { find.webContents.focus(); find.webContents.send('again'); return }
  find = new WebContentsView({ webPreferences: { preload: path.join(HERE, 'find.cjs'), sandbox: true, contextIsolation: true } })
  find.setBackgroundColor('#00000000')
  win.contentView.addChildView(find)
  layFind()
  void find.webContents.loadFile(path.join(HERE, 'find.html')).then(() => find?.webContents.focus())
  win.webContents.on('found-in-page', found)
}
const found = (_, r) => find?.webContents.send('found', r.activeMatchOrdinal, r.matches)
function closeFind() {
  if (!find || !win) return
  const was = find
  find = null
  win.webContents.off('found-in-page', found)
  win.webContents.stopFindInPage('keepSelection')
  win.contentView.removeChildView(was)
  was.webContents.close()
  win.webContents.focus()
}
const finds = (e) => e.sender === find?.webContents
ipcMain.on('find', (e, words, how) => { if (!finds(e)) return; if (words) win.webContents.findInPage(String(words), { findNext: how === 'new', forward: how !== 'back' }); else { win.webContents.stopFindInPage('clearSelection'); find.webContents.send('found', 0, 0) } })
ipcMain.on('find-close', (e) => { if (finds(e)) closeFind() })

// ---- Menus

function menuAt(at) {
  const w = win.webContents, can = at.editFlags, items = []
  if (at.misspelledWord) items.push(...at.dictionarySuggestions.slice(0, 5).map((s) => ({ label: s, click: () => w.replaceMisspelling(s) })), { label: 'Learn Spelling', click: () => w.session.addWordToSpellCheckerDictionary(at.misspelledWord) }, { type: 'separator' })
  if (at.linkURL && !ours(at.linkURL)) items.push({ label: 'Open Link', click: () => outside(at.linkURL) }, { type: 'separator' })
  if (at.isEditable) items.push({ role: 'cut', enabled: can.canCut }, { role: 'copy', enabled: can.canCopy }, { role: 'paste', enabled: can.canPaste })
  else if (at.selectionText.trim()) items.push({ role: 'copy' }, { label: 'Look Up', click: () => w.showDefinitionForSelection() })
  if (items.length && !QUIET) Menu.buildFromTemplate(items).popup({ window: win })
}
const go = (n) => { const h = win?.webContents.navigationHistory; if (h && ours(win.webContents.getURL())) { if (n < 0 && h.canGoBack()) h.goBack(); if (n > 0 && h.canGoForward()) h.goForward() } }
/** Not while they type in the small window beside Preview: Meno's own window is not what they are looking at then. */
const main = (fn) => () => { if (!lights.typing) fn() }
function menu() {
  const line = { type: 'separator' }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Meno', submenu: [
      { role: 'about' }, line,
      { label: taken ? '⌘J from Any App (another app has it)' : '⌘J from Any App', type: 'checkbox', checked: kept.jot && !taken, click: () => { keep({ jot: taken || !kept.jot }); taken = false; listen(); menu() } },
      line, { role: 'services' }, line, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, line, { label: 'Quit Meno', accelerator: 'Command+Q', click: () => (lights.typing ? lights.close() : app.quit()) },
    ] },
    { label: 'File', submenu: [{ label: 'New Note', accelerator: KEY, click: jot }, line, { label: 'Close Window', accelerator: 'Command+W', click: () => (lights.typing ? lights.close() : win?.close()) }] },
    { label: 'Edit', submenu: [
      { role: 'undo' }, { role: 'redo' }, line, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'pasteAndMatchStyle' }, { role: 'delete' }, { role: 'selectAll' }, line,
      { label: 'Find on This Page', accelerator: 'Command+F', click: main(openFind) },
    ] },
    { label: 'View', submenu: [
      { label: 'Back', accelerator: 'Command+[', click: main(() => go(-1)) }, { label: 'Forward', accelerator: 'Command+]', click: main(() => go(1)) }, line,
      { label: 'Reload', accelerator: 'Command+R', click: main(() => { if (win && ours(win.webContents.getURL())) win.webContents.reload(); else void open() }) }, line,
      { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomIn', accelerator: 'Command+=', visible: false }, { role: 'zoomOut' }, line, { role: 'togglefullscreen' },
    ] },
    { label: 'Window', role: 'window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, line, { label: 'Meno', click: show }, { role: 'front' }] },
  ]))
}

// ---- The app

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', show)
  app.on('activate', show)
  app.on('before-quit', () => {
    quitting = true
    globalShortcut.unregisterAll()
    // Going out of sight makes Meno save what is on the page. The one that was started here sees this app end, waits a moment and stops by itself.
    if (win && !win.isDestroyed()) win.hide()
    server.leave()
    lights.leave()
  })
  void app.whenReady().then(() => {
    if (QUIET) app.dock?.hide()
    app.dock?.setMenu(Menu.buildFromTemplate([{ label: 'New Note', click: jot }]))
    app.setAboutPanelOptions({ applicationName: 'Meno', applicationVersion: app.getVersion(), version: '', copyright: 'AI tutor app for Mac' })
    // Meno may put words on the clipboard. The microphone, places and the rest it never asks for here.
    const may = (what) => what === 'clipboard-sanitized-write'
    session.defaultSession.setPermissionRequestHandler((_, what, say) => say(may(what)))
    session.defaultSession.setPermissionCheckHandler((_, what) => may(what))
    menu()
    make()
    listen()
    lights.start()
  })
}
// For tests and checks only: what the key does, without pressing it on somebody's Mac.
if (TRY && (QUIET || process.env.MENO_ONLY)) globalThis.menoApp = { went, jot, lights, openFind, server, window: () => win, find: () => find }
