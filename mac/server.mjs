/** The Meno behind the window: it is started here, unless one is running already. There is never a second one on a notebook. */
import { execFileSync, spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
/** Does it once, when it has been quiet for this long. */
export const again = (ms, fn) => { let t; return () => { clearTimeout(t); t = setTimeout(fn, ms) } }
const alive = (pid) => { try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }
const pidIn = (file) => { try { return Number(fs.readFileSync(file, 'utf8')) || 0 } catch { return 0 } }
const wrong = (says, more = '') => Object.assign(new Error(says), { more })
const NEEDS = [24, 15]

export class Server extends EventEmitter {
  constructor({ port, app, notebook, home, own, everyMs = 2000 }) {
    super()
    Object.assign(this, { port, app, notebook, home, everyMs, url: `http://127.0.0.1:${port}`, log: path.join(app, 'meno.log'), mine: path.join(own, 'server'), child: null, left: false, crashes: [], coming: null, watching: null })
  }
  /** Whether Meno answers there, and not something else. */
  async there() {
    try { return /name="meno-secret"/.test(await (await fetch(this.url, { signal: AbortSignal.timeout(4000) })).text()) } catch { return false }
  }
  taken() { return new Promise((ok) => { const s = net.connect(this.port, '127.0.0.1'); s.setTimeout(1000); s.on('connect', () => { s.destroy(); ok(true) }); s.on('error', () => ok(false)); s.on('timeout', () => { s.destroy(); ok(false) }) }) }
  /** They asked for it again, so what went wrong before does not count. */
  fresh() { this.crashes = [] }
  up() { return this.coming ??= this.begin().finally(() => { this.coming = null }) }
  async begin() {
    if (!(await this.ends())) await this.start()
    this.lost = false
    this.watch()
  }
  /** Waits for one that is closing or being replaced. True when there is one that runs. */
  async ends() {
    const update = path.join(this.home, 'updating'), lock = path.join(this.notebook, 'lock')
    for (const from = Date.now(); !this.left;) {
      const updating = alive(pidIn(update) || -1e9), held = alive(pidIn(lock) || -1e9)
      // One that this app started before it was quit still answers for a moment, but is on its way out. There is only one app at a time.
      const leaving = held && !this.child && pidIn(lock) === pidIn(this.mine)
      if (!leaving && await this.there()) return true
      if (!updating && !held) break
      if (Date.now() - from > (updating ? 300_000 : 25_000)) throw wrong(updating ? 'Meno is still being updated.' : 'Another Meno has your notebook open, and does not answer.', updating ? '' : `Process ${pidIn(lock)}.`)
      await sleep(300)
    }
    if (this.left) throw wrong('Closing.')
    if (await this.taken()) throw wrong('Another program is using the place where Meno opens.', `It is at port ${this.port}. Close that program and try again.`)
    return false
  }
  node() {
    const old = []
    const look = (n) => {
      if (!n || !fs.existsSync(n)) return false
      try { const v = execFileSync(n, ['-p', 'process.versions.node'], { encoding: 'utf8', timeout: 10_000 }).trim(), [a, b] = v.split('.').map(Number); if (a > NEEDS[0] || (a === NEEDS[0] && b >= NEEDS[1])) return true; old.push(v) } catch { /* It does not run. */ }
      return false
    }
    const usual = [process.env.MENO_NODE, '/opt/homebrew/bin/node', '/usr/local/bin/node'].find(look)
    if (usual) return usual
    // Elsewhere, such as with nvm: where a terminal finds it.
    let shell = ''
    try { shell = execFileSync(process.env.SHELL || '/bin/zsh', ['-ilc', 'command -v node'], { encoding: 'utf8', timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n').pop() } catch { /* It is not there either. */ }
    if (look(shell)) return shell
    throw wrong(`Meno needs Node.js ${NEEDS.join('.')} or newer.`, old.length ? `This Mac has ${old[0]}.` : 'It was not found on this Mac.')
  }
  async start() {
    const main = path.join(this.app, 'server', 'main.ts')
    if (!fs.existsSync(main)) throw wrong('Meno itself is not where it should be.', this.app)
    const node = this.node(), bin = [...new Set([path.dirname(node), '/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), '.local/bin'), '/usr/bin', '/bin', '/usr/sbin', '/sbin'])]
    // Only what it needs of what this app was started with.
    const env = { LANG: 'en_US.UTF-8', ...Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(HOME|USER|LOGNAME|SHELL|TMPDIR|LANG|MENO_\w+)$/.test(k))), PATH: bin.join(':'), MENO_PORT: String(this.port), MENO_WITH_APP: '1' }
    try { if (fs.statSync(this.log).size > 2_000_000) fs.renameSync(this.log, `${this.log}.old`) } catch { /* There is none yet. */ }
    const out = fs.openSync(this.log, 'a'), from = fs.fstatSync(out).size
    // The pipe is never written to. When this app ends, however that happens, it closes, and Meno stops by itself.
    const child = spawn(node, ['--import', 'tsx', 'server/main.ts'], { cwd: this.app, env, stdio: ['pipe', out, out, 'ipc'] })
    // What it asks of this app, such as the words of a PDF, goes over a line that only the two of them have.
    child.on('message', (m) => { if (m?.ask && this.asked) void this.asked(m).then((got) => { if (child.connected) child.send({ id: m.id, got }, () => {}) }) })
    fs.closeSync(out)
    child.stdin.on('error', () => {})
    let over = null
    child.on('error', (e) => { over = e.message })
    child.on('exit', (code, signal) => { over ??= `${signal ?? code}`; if (this.child === child) { this.child = null; this.over(code === 0) } })
    if (child.pid) for (const f of [path.join(this.app, 'meno.pid'), this.mine]) fs.writeFileSync(f, String(child.pid))
    const said = () => { try { return fs.readFileSync(this.log).subarray(from).toString().trim().split('\n').slice(-6).join('\n').slice(-700) } catch { return '' } }
    for (const began = Date.now(); !(await this.there());) {
      // One that was started in a terminal may have been quicker.
      if (over !== null && await this.there()) return
      if (over !== null) throw wrong('Meno could not start.', said() || over)
      if (Date.now() - began > 90_000) { child.kill(); throw wrong('Meno did not start in time.', said()) }
      await sleep(120)
    }
    if (over === null) this.child = child
  }
  /** The one that was started here has ended. `calm`: somebody stopped it, so it is not started again without being asked. */
  over(calm) {
    if (this.left) return
    if (!calm) {
      this.crashes = [...this.crashes.filter((t) => Date.now() - t < 300_000), Date.now()]
      if (this.crashes.length <= 3) { this.up().then(() => this.emit('back'), (e) => { if (!this.left) this.emit('gone', e) }); return }
    }
    this.lost = true
    this.emit('gone', calm ? wrong('Meno was stopped.') : wrong('Meno stopped working.', 'It was started again three times, and stopped each time.'))
    this.watch()
  }
  /** One that was started elsewhere can go, and come back. */
  watch() {
    clearInterval(this.watching)
    let was = !!this.child || !this.lost, gone = 0, busy = false
    this.watching = setInterval(async () => {
      if (busy || this.coming || this.left) return
      busy = true
      const is = !!this.child || await this.there()
      busy = false
      if (this.coming || this.left) return
      if (is) { gone = 0; this.lost = false; if (!was) this.emit('back'); was = true } else if (was && ++gone >= 3) { was = false; this.lost = true; this.emit('gone', wrong('Meno was stopped.')) }
    }, this.everyMs)
  }
  leave() { this.left = true; clearInterval(this.watching) }
}
