/** One command for the docs site: takes the pictures, builds the site, looks it over, and says what to publish.
 *  `node guide/update.mjs [picture scenes ...]`, or `--words` when no picture changes. See README.md. */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const here = import.meta.dirname, out = path.join(here, 'out'), args = process.argv.slice(2)
const files = () => !fs.existsSync(out) ? {} : Object.fromEntries(fs.readdirSync(out, { recursive: true }).map(String).filter((f) => fs.statSync(path.join(out, f)).isFile()).map((f) => [f, createHash('sha256').update(fs.readFileSync(path.join(out, f))).digest('hex')]))
const run = (f, ...a) => execFileSync('node', [path.join(here, f), ...a], { stdio: 'inherit' })
const was = files(), look = path.join(os.tmpdir(), 'meno-docs-look'); fs.mkdirSync(look, { recursive: true })
if (!args.includes('--words')) run('shots/shoot.mjs', ...args)
execFileSync('npx', ['tsx', path.join(here, 'github.ts')], { stdio: 'inherit' }); run('site/build.mjs'); run('site/look.mjs', look)
const now = files()
console.log(`\nThe site is in ${out}. Pictures of it, to look over: ${look}\nChanged since it was last built here:`)
console.log(JSON.stringify(Object.keys(now).filter((f) => now[f] !== was[f]).map((f) => ({ as: f, path: path.join(out, f) }))))
console.log(`Not in it any more: ${JSON.stringify(Object.keys(was).filter((f) => !now[f]))}`)
