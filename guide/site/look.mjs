/** Pictures of the docs site itself, to look it over. `node guide/site/look.mjs <folder>` */
import { chromium } from 'playwright-core'
import exe from '../shots/browser.mjs'
const to = process.argv[2], url = `file://${import.meta.dirname}/../out/index.html`
const b = await chromium.launch({ executablePath: exe }), errors = []
const go = async (name, hash, w = 1360, h = 900, scheme = 'light', then) => { const p = await b.newPage({ viewport: { width: w, height: h }, colorScheme: scheme }); p.on('pageerror', (e) => errors.push(e.message)); await p.goto(url + hash); await p.waitForTimeout(500); await then?.(p); if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)) errors.push(`${name} is wider than its screen`); await p.screenshot({ path: `${to}/${name}.png` }); await p.close() }
await go('home', ''); await go('board', '#whiteboard'); await go('dark', '#practice', 1360, 900, 'dark'); await go('mid', '#getting-started', 720, 900)
await go('phone', '', 390, 800); await go('phonemenu', '#chat', 390, 800, 'light', (p) => p.click('#menu')); await go('find', '#notes', 1360, 900, 'light', async (p) => { await p.keyboard.press('/'); await p.keyboard.type('circle'); await p.waitForTimeout(200) })
await go('keys', '#shortcuts', 390, 800)
const p = await b.newPage(); await p.goto(url); const links = await p.$$eval('a[href^="#"]', (a) => a.map((x) => x.hash.slice(1)).filter((h) => !document.getElementById(h))); if (links.length) errors.push(`links to nowhere: ${links}`)
await p.fill('#find', 'circle'); await p.keyboard.press('Enter'); await p.waitForTimeout(200); console.log('search opens', await p.evaluate(() => location.hash))
await b.close(); console.log(errors.length ? errors.join('\n') : 'no errors'); if (errors.length) process.exitCode = 1
