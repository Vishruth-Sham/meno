/** Takes every picture in the docs, light and dark. `node guide/shots/shoot.mjs [name ...]` takes only those. */
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright-core'
import conf from './browser.mjs'
const here = import.meta.dirname, repo = path.resolve(here, '../..'), app = path.join(here, '../.app'), out = path.join(here, '../img')
const only = process.argv.slice(2), want = (n) => !only.length || only.includes(n)
fs.mkdirSync(out, { recursive: true })
if (process.env.BUILD !== '0') execFileSync('npx', ['vite', 'build', '--logLevel', 'warn', '--outDir', app, '--emptyOutDir'], { cwd: repo, stdio: 'inherit' })
async function up(env = {}) {
  const p = spawn('node', ['--import', 'tsx', path.join(here, 'server.ts')], { cwd: repo, env: { ...process.env, DIST: app, MENO_TEST: '1', ...env }, stdio: ['pipe', 'pipe', 'inherit'] })
  const port = await new Promise((ok, no) => { p.stdout.on('data', (d) => { const m = /ready (\d+)/.exec(String(d)); if (m) ok(m[1]) }); p.on('exit', () => no(new Error('it did not start'))) })
  return { url: `http://127.0.0.1:${port}`, stop: () => new Promise((r) => { p.once('exit', r); p.kill() }) }
}
const browser = await chromium.launch({ executablePath: conf })
/** As in the Mac app, which has no microphone, and the same every time, so that a picture only changes when Meno does. */
const steady = () => { if (location.hash === '#beside') window.menoBeside = { on: (fn) => { window.beside = fn }, size: (h) => { parent.tall?.(h) }, close() {}, open() {} }; else window.menoApp = { onNote() {}, onChat() {}, theme() {}, preview: { get: async () => ({ on: false, state: 'off', key: true }), set: async () => ({ on: false, state: 'off', key: true }), permit() {}, onChange() {} } }; let s = 7; Math.random = () => { s = (s * 16807) % 2147483647; return s / 2147483647 }; crypto.getRandomValues = (a) => { for (let i = 0; i < a.length; i++) a[i] = Math.random() * 4294967296; return a } }
const open = async (url, w = 1180, h = 740) => { const c = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, reducedMotion: 'reduce' }); await c.addInitScript(steady); const p = await c.newPage(); await p.goto(url); await p.locator('nav, main').first().waitFor(); return p }
const wait = (p, ms = 500) => p.waitForTimeout(ms)
/** The browser itself makes them small. */
const webp = await browser.newPage(), sizesAt = path.join(out, 'sizes.json'), sizes = fs.existsSync(sizesAt) ? JSON.parse(fs.readFileSync(sizesAt, 'utf8')) : {}
const shot = async (p, name) => {
  for (const t of ['white', 'dark']) {
    await p.evaluate((x) => { document.documentElement.dataset.theme = x }, t); await wait(p, 250)
    const png = (await p.screenshot({ caret: 'hide' })).toString('base64')
    const [data, w, h] = await webp.evaluate(async (b) => { const i = new Image(); i.src = `data:image/png;base64,${b}`; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; c.getContext('2d').drawImage(i, 0, 0); return [c.toDataURL('image/webp', .9), i.width / 2, i.height / 2] }, png)
    fs.writeFileSync(`${out}/${name}-${t === 'dark' ? 'dark' : 'light'}.webp`, Buffer.from(data.split(',')[1], 'base64')); sizes[name] = [w, h]
  }
  await p.evaluate(() => { document.documentElement.dataset.theme = 'white' })
  console.log(name)
}
const box = (p) => p.getByRole('textbox', { name: 'Ask Meno' })
const say = async (p, t) => { await box(p).fill(t); await box(p).press('Enter') }
const bar = (p, n) => p.locator('nav .rail').getByRole('button', { name: n, exact: true })
const add = async (p, what) => { await bar(p, 'New').click(); await p.getByRole('menuitem', { name: what, exact: true }).click() }
const press = async (p, key) => { await p.keyboard.press(key) }
const unfold = async (p, n) => { const page = p.locator('nav .side').getByRole('button', { name: 'What clicked about leakage', exact: true }); if (!(await page.isVisible())) await p.locator('nav .side').getByRole('button', { name: n, exact: true }).click(); await wait(p, 400) }
const fails = []
const scene = async (name, run) => { if (!want(name)) return; try { await run() } catch (e) { fails.push(name); console.error(`${name}: ${String(e.message).slice(0, 700)}`) } }

const a = await up(), b = await up({ FIRST: '1' }), c = await up({ LESSON: '1' }), d = await up({ PDF: '1' })
try {
  // The folders and notes that every picture stands on.
  const seed = await open(a.url)
  const call = (m, u, body) => seed.evaluate(async ([m, u, body]) => { const r = await fetch(`/api/${u}`, { method: m, headers: { 'x-meno-secret': document.querySelector('meta[name=meno-secret]').content, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }); if (!r.ok) throw new Error(`${u} ${await r.text()}`); return r.json() }, [m, u, body])
  const pages = {}, tree = (ns) => ns.forEach((n) => { pages[n.title] = n.id; tree(n.children ?? []) })
  tree(await call('GET', 'tree'))
  const note = async (title, text, folder) => { const { id } = await call('POST', 'pages', { title, folder }), p = await call('GET', `pages/${id}`); await call('PUT', `pages/${id}`, { text, baseHash: p.hash }); pages[title] = id }
  const f = {}
  for (const n of ['Machine learning', 'Statistics', 'Baking']) f[n] = (await call('POST', 'folders', { name: n })).id
  for (const t of Object.keys(pages)) await call('PUT', `pages/${pages[t]}/place`, { folder: f[t === 'SQL joins' ? 'Statistics' : 'Machine learning'] })
  await note('What clicked about leakage', 'Anything you **learn from the data** counts as part of the model.\n\n## The rule\n\n1. Split first.\n2. Learn the average and the spread from the training rows.\n3. Use those same two numbers on the test rows.\n\n$$z = \\frac{x - \\mu_{train}}{\\sigma_{train}}$$\n\n| Step | Uses the test rows? |\n| --- | --- |\n| Fill in missing ages | No |\n| Pick the words to count | No |\n| Score the model | Yes, once |\n\n- [x] Fix the notebook from last week\n- [ ] Try it on the housing data\n', f['Machine learning'])
  await note('Questions for Friday', 'Why does a forest still overfit?', f['Machine learning'])
  await note('Sourdough, third try', 'Longer proof, colder kitchen.', f['Baking'])
  await seed.context().close()

  await scene('chat-new', async () => { const p = await open(a.url); await bar(p, 'Meno').click(); await wait(p); await shot(p, 'chat-new') })
  await scene('chat', async () => { const p = await open(a.url); await add(p, 'Chat'); await say(p, 'Do decision trees need scaling?'); await p.locator('.chat table').waitFor(); await wait(p, 900); await shot(p, 'chat') })
  // A whiteboard first, so that its hand font is there: the width of a box goes by it.
  await scene('chat-board', async () => { const p = await open(c.url, 1360, 760); await add(p, 'Whiteboard'); await p.waitForFunction(() => [...document.fonts].some((f) => /Excalifont/.test(f.family) && f.status === 'loaded')); await wait(p); await add(p, 'Chat'); await say(p, 'Draw how a request reaches my database'); await p.locator('.near .wb-text', { hasText: 'Database' }).waitFor({ timeout: 15000 }); await wait(p, 2200); await shot(p, 'chat-board') })
  await scene('outline', async () => { const p = await open(a.url, 1360, 760); await add(p, 'Chat'); await say(p, 'Make me five lessons on how the internet works'); await p.locator('.near .outline').waitFor({ timeout: 15000 }); await p.locator('.outline .one-of').first().click(); await wait(p, 900); await shot(p, 'outline') })
  await scene('lesson', async () => {
    const p = await open(c.url, 1360, 900); await bar(p, 'Notes').click(); await p.locator('nav .side').getByRole('button', { name: 'Scaling', exact: true }).first().click(); await wait(p, 1500); await bar(p, 'Notes').click(); await wait(p, 400)
    if (await p.locator('nav .side').count()) { await bar(p, 'Notes').click(); await wait(p, 400) }
    await shot(p, 'lesson')
    await say(p, 'Should I scale the test data too?'); await p.locator('.chat .by-meno', { hasText: 'never seen' }).waitFor(); await wait(p, 1500); await shot(p, 'lesson-chat')
  })
  await scene('note', async () => { const p = await open(a.url, 1180, 860); await bar(p, 'Notes').click(); await unfold(p, 'Machine learning'); await p.locator('nav .side').getByRole('button', { name: 'What clicked about leakage', exact: true }).click(); await wait(p, 1200); await shot(p, 'note') })
  await scene('folders', async () => { const p = await open(a.url); await bar(p, 'Notes').click(); await unfold(p, 'Machine learning'); await p.locator('nav .side').getByRole('button', { name: 'What clicked about leakage', exact: true }).click(); await wait(p, 900); await bar(p, 'Notes').click(); await wait(p, 700); await shot(p, 'folders') })
  // A page of a PDF as Preview shows it, with the small window beside it. The PDF is made up here, and so is the bar of Preview.
  await scene('preview', async () => {
    const p = await open(a.url, 1180, 720)
    // Meno may not be put in a frame, which is right. For this picture it is.
    await p.route(`${a.url}/`, async (r) => { const got = await r.fetch(), { 'x-frame-options': _x, 'content-security-policy': _c, ...headers } = got.headers(); await r.fulfill({ response: got, headers }) })
    await p.evaluate(async (dot) => {
      document.head.insertAdjacentHTML('beforeend', `<style>body{margin:0;background:#d9dbdf;overflow:hidden}[data-theme=dark] body{background:#2a2b2e}.sheet{position:absolute;left:64px;top:36px;width:620px;height:800px;box-sizing:border-box;padding:56px 64px;background:#fff;color:#1d1f23;font:17px/28px 'Source Serif 4 Variable',serif;box-shadow:0 1px 4px #0003}.sheet h1{font-size:24px;margin:0 0 18px}.sheet mark{background:#b4d5fe;color:inherit;padding:3px 0}iframe{position:absolute;left:712px;top:196px;width:390px;height:300px;border:1px solid #d6dae0;border-radius:14px;background:#fff;box-shadow:0 10px 34px #0003}[data-theme=dark] iframe{border-color:#3a3c40;background:#17181a}.dot{position:absolute;width:34px;height:34px;box-sizing:border-box;border:1px solid #d6dae0;border-radius:17px;background:#fff;color:#2459b3;display:grid;place-items:center;box-shadow:0 1px 4px #0005}</style>`)
      document.body.innerHTML = `<div class="sheet"><h1>4&ensp;Cooling a server room</h1><p>Air is pushed up through the floor and drawn into the front of each rack. It leaves at the back, about twelve degrees warmer.</p><p><mark>Without a wall between the two aisles, warm air is drawn in again and the fans speed up for nothing.</mark></p><p>The power that fans need grows with the cube of their speed, so a small rise in temperature is paid for many times over.</p><p>Rooms that closed off the warm aisle used between a tenth and a fifth less power in the first year.</p></div><span class="dot">${dot}</span><iframe src="/#beside"></iframe>`
      const r = [...document.querySelector('mark').getClientRects()].at(-1), d = document.querySelector('.dot'); d.style.left = `${r.right + 8}px`; d.style.top = `${r.top - 4}px`
      const f = document.querySelector('iframe'); window.tall = (h) => { f.style.height = `${h}px` }
      new MutationObserver(() => { f.contentDocument.documentElement.dataset.theme = document.documentElement.dataset.theme }).observe(document.documentElement, { attributes: true })
    }, /<svg.*<\/svg>/s.exec(fs.readFileSync(path.join(repo, 'mac/dot.html'), 'utf8'))[0])
    const f = await (await p.waitForSelector('iframe')).contentFrame()
    await f.waitForFunction(() => !!window.beside)
    await f.evaluate(() => { window.beside({ is: 'begin', id: 1 }); window.beside({ is: 'ask', id: 1, quote: 'Without a wall between the two aisles, warm air is drawn in again and the fans speed up for nothing.', name: 'Server rooms.pdf', path: '/tmp/Server rooms.pdf', page: 4, near: [] }) })
    await f.locator('.by-meno', { hasText: 'own exhaust' }).waitFor()
    await f.getByRole('textbox', { name: 'Ask Meno' }).fill('How much does a wall save?'); await f.getByRole('textbox', { name: 'Ask Meno' }).press('Enter'); await f.locator('.by-meno', { hasText: 'a tenth' }).waitFor(); await wait(p, 900); await shot(p, 'preview')
  })
  await scene('reading-notes', async () => {
    const p = await open(d.url, 1180, 860); await bar(p, 'Chats').click(); await p.locator('nav .side').getByRole('button', { name: 'Server rooms.pdf' }).click(); await p.getByText('The mixing is the problem').waitFor(); await bar(p, 'Chats').click(); await wait(p, 500)
    if (await p.locator('nav .side').count()) { await bar(p, 'Chats').click(); await wait(p, 400) }
    await shot(p, 'reading-notes')
  })
  await scene('search', async () => { const p = await open(a.url); await bar(p, 'Search').click(); await p.getByRole('main').getByLabel('Search').fill('leak'); await wait(p, 900); await shot(p, 'search') })
  await scene('board', async () => {
    const p = await open(a.url); await add(p, 'Whiteboard')
    const wb = p.getByLabel('Whiteboard', { exact: true }); await wb.waitFor(); await wait(p, 500)
    const at = await wb.boundingBox(), drag = async (tool, x, y, X, Y) => { await p.getByRole('button', { name: tool, exact: true }).click(); await p.mouse.move(at.x + x, at.y + y); await p.mouse.down(); await p.mouse.move(at.x + X, at.y + Y, { steps: 8 }); await p.mouse.up(); await wait(p, 120) }
    const label = async (x, y, w, h, t) => { await drag('Rectangle', x, y, x + w, y + h); await p.getByRole('button', { name: 'Select', exact: true }).click(); await p.mouse.dblclick(at.x + x + w / 2, at.y + y + h / 2); await wait(p, 250); await p.keyboard.type(t); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await wait(p, 100) }
    await label(90, 270, 170, 80, 'Browser'); await label(370, 270, 170, 80, 'Server'); await label(680, 160, 170, 80, 'Cache'); await label(680, 390, 170, 80, 'Database')
    await drag('Arrow', 262, 310, 368, 310); await drag('Arrow', 542, 295, 678, 205); await drag('Arrow', 542, 325, 678, 425)
    await p.getByRole('button', { name: 'Ask about', exact: true }).click()
    const ring = Array.from({ length: 33 }, (_, i) => { const r = (i / 32) * Math.PI * 2.06 - 2; return [765 + Math.cos(r) * (128 + 4 * Math.sin(3 * r)), 200 + Math.sin(r) * (74 + 3 * Math.cos(2 * r))] })
    await p.mouse.move(at.x + ring[0][0], at.y + ring[0][1]); await p.mouse.down(); for (const [x, y] of ring.slice(1)) await p.mouse.move(at.x + x, at.y + y); await p.mouse.up()
    await box(p).fill('What happens here when it is full?'); await wait(p, 300); await shot(p, 'board-ask')
    await box(p).press('Enter'); await p.locator('.under .words').filter({ hasText: 'longest ago' }).waitFor(); await wait(p, 900); await shot(p, 'board-answer')
  })
  await scene('persona', async () => {
    const p = await open(a.url); await add(p, 'Whiteboard')
    const wb = p.getByLabel('Whiteboard', { exact: true }); await wb.waitFor(); await wait(p, 500)
    await p.getByLabel('Choose a persona').setInputFiles({ name: 'Strict teacher.md', mimeType: 'text/markdown', buffer: Buffer.from('You are a strict teacher. You answer with questions.') })
    await p.getByRole('button', { name: 'Persona: Strict teacher' }).waitFor()
    await box(p).fill('The Moon is half lit, because we see it from the side'); await box(p).press('Enter'); await p.locator('.under .words').filter({ hasText: 'Which half' }).waitFor(); await wait(p, 900)
    await p.getByRole('button', { name: 'Persona: Strict teacher' }).click(); await wait(p, 300); await shot(p, 'persona')
  })
  await scene('practice', async () => {
    const p = await open(a.url); await bar(p, 'Practice').click(); await wait(p, 700); await shot(p, 'practice')
    await p.getByRole('button', { name: 'Another topic' }).click(); await p.getByLabel('Another topic').getByRole('textbox').fill('Bias and variance'); await press(p, 'Enter')
    const q = (n) => p.getByRole('region', { name: `Question ${n}`, exact: true }); await q(5).waitFor({ timeout: 20000 })
    await q(1).getByRole('button', { name: 'Graph 3' }).click(); await wait(p, 300); await shot(p, 'practice-sheet')
    await q(2).getByRole('slider').click({ position: { x: 300, y: 120 } })
    for (const [r, s] of [['More training data', 'Lowers'], ['A deeper tree', 'Lowers'], ['A stronger L2 penalty', 'Lowers']]) await q(3).getByRole('group', { name: r }).getByRole('button', { name: s }).click()
    await q(4).getByRole('button', { name: 'scaler = StandardScaler' }).click(); await q(5).getByLabel('Your answer').fill('The trees make different errors, and averaging cancels part of them')
    await p.getByRole('button', { name: 'Check all' }).click(); await wait(p, 1200); await q(3).evaluate((e) => { const s = e.closest('.scroll'); s.scrollTop += e.getBoundingClientRect().top - s.getBoundingClientRect().top - 20 }); await wait(p, 300); await shot(p, 'practice-checked')
  })
  await scene('plan', async () => { const p = await open(a.url, 1180, 860); await add(p, 'Chat'); await say(p, 'I want to understand machine learning'); await p.getByRole('button', { name: 'Start', exact: true }).waitFor(); await wait(p, 700); await shot(p, 'plan'); await p.getByRole('button', { name: 'Start', exact: true }).click(); await wait(p, 1500); await bar(p, 'Map').click(); await wait(p, 1200); await shot(p, 'map') })
  await scene('first', async () => { const p = await open(b.url); await wait(p, 900); await shot(p, 'first-start'); await say(p, 'I teach biology and write a little Python. I want to understand machine learning. I did statistics years ago and never touched neural networks.'); await p.getByText('Is there a date').first().waitFor(); await wait(p, 900); await p.getByRole('button', { name: 'That’s enough' }).or(p.getByRole('button', { name: "That's enough" })).click(); await p.getByRole('button', { name: 'Save', exact: true }).waitFor(); await wait(p, 900); await shot(p, 'first-list'); await p.getByRole('button', { name: 'Save', exact: true }).click(); await wait(p, 1500); await bar(p, 'Settings, docs and trash').click(); await p.getByRole('menuitem', { name: 'Settings', exact: true }).click(); await wait(p, 900); await shot(p, 'settings') })
} finally { await browser.close(); await Promise.all([a.stop(), b.stop(), c.stop(), d.stop()]) }
fs.writeFileSync(sizesAt, `${JSON.stringify(Object.fromEntries(Object.entries(sizes).sort()))}\n`)
if (fails.length) { console.error(`not taken: ${fails.join(', ')}`); process.exitCode = 1 }
