/**
 * Only for trying it by hand on a real Preview: the real built app with a notebook of its own, looking at one PDF. Not part of any suite.
 * node tests/mac/live.mjs <dir>. The PDF has to be called "Meno trial.pdf": with any other the real build takes no folder from whoever starts it. Nothing can look into that build, so `log` in the folder has what can be seen from outside.
 */
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const [dir] = process.argv.slice(2), only = 'Meno trial.pdf', repo = path.resolve(import.meta.dirname, '../..'), out = path.join(repo, 'mac/out.noindex/Meno-darwin-arm64'), helper = path.join(out, 'Meno Highlights.app')
fs.mkdirSync(dir, { recursive: true })
const log = (s) => fs.appendFileSync(path.join(dir, 'log'), `${new Date().toLocaleTimeString()} ${s}\n`)
const app = spawn(path.join(out, 'Meno.app/Contents/MacOS/Meno'), [], { env: { ...process.env, MENO_WINDOW: path.join(dir, 'window'), MENO_WORKSPACE: path.join(dir, 'nb'), MENO_APP: repo, MENO_PORT: '5391', MENO_ONLY: only, MENO_HIGHLIGHTS: helper } })
for (const from of [app.stdout, app.stderr]) from.on('data', (d) => log(`app: ${String(d).trim()}`))
app.on('close', (code) => { log(`closed ${code}`); process.exit(0) })
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => app.kill())
let had = ''
setInterval(() => {
  let now
  try { execFileSync('/usr/bin/pgrep', ['-f', `^${helper}/`]); now = 'helper runs' } catch { now = 'no helper' }
  try { const db = new DatabaseSync(path.join(dir, 'nb/meno.db'), { readOnly: true }); try { now += `, ${db.prepare("select count(*) n from turn where by = 'me'").get().n} asked, ${db.prepare("select count(*) n from turn where by = 'meno'").get().n} answered` } finally { db.close() } } catch { /* Not there yet. */ }
  if (now !== had) log(had = now)
}, 1000)
