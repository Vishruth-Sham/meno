/** A lesson is set like a book, from what it holds already. A note is not. */
import { expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import { Files } from '../../server/learn/files.ts'
import { Store } from '../../server/store.ts'
import { openPage, press, test, type Meno } from './meno.ts'

test.use({ viewport: { width: 1360, height: 860 }, ...(process.env['SHOTS'] && { deviceScaleFactor: 2 }) })
const F = '```', words = 'The queue holds what has not been done yet, and a worker takes from the front of it. '
const long = `A queue keeps jobs in the order they came. ${words.repeat(3)}Workers can be added while it runs, e.g. when many jobs wait. This is what makes it useful. ${words.repeat(3)}A job that fails goes back to the end (it is tried again. Not at once). ${words}`.trim()
const plot = `${F}plot\n${JSON.stringify({ title: 'Jobs that wait', x: 'Hour', y: 'Jobs', bars: [{ name: 'one', value: 3 }, { name: 'two', value: 9 }], notes: 'More wait in the second hour' })}\n${F}`
const lines = `${F}plot\n${JSON.stringify({ title: 'Wait', lines: [{ name: 'wait', at: [[0, 0], [1, 2], [2, 3]] }], notes: '' })}\n${F}`
const graph = (more = '') => `${F}diagram\n{"op":"graph","dir":"right","nodes":[{"id":"a","text":"Sender"},{"id":"b","text":"Queue","fill":true},{"id":"c","text":"Worker"}],"edges":[{"from":"a","to":"b"},{"from":"b","to":"c"}]}${more}\n${F}`
const TEXT = `## Why jobs wait\n\nA **queue** is a line of jobs. A **worker** does one at a time.\n\n${plot}\n\n${long}\n\n### What waits\n\n- **Reads:** come first.\n- One more.\n\n${graph()}\n\n## The line itself\n\n### In order\n\nEvery job has a place, and $n$ is how many there are.\n\n$$a = b$$\n\n${graph('\n{"op":"caption","text":"A job goes from the sender through the queue to a worker."}')}\n\n### At once\n\n${F}python\nprint(1)\n${F}\n\n${F}output\n1\n${F}\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n${lines}\n\n${Array.from({ length: 6 }, (_, i) => `### More ${i}\n\n${long}\n\n${plot}\n\n${F}python\nx = ${i}\nprint(x)\n${F}`).join('\n\n')}`
const PROOFS = [['Why jobs wait', 'A **queue** is a line of jobs.', 's1'], ['Why jobs wait', 'A **worker** does one at a time.', 's1'], ['Why jobs wait', 'A queue keeps jobs in the order they came.', 's2'], ['The line itself', 'Every job has a place, and $n$ is how many there are.', 's2'], ['The line itself', 'A sentence that is not there.', 's1']] as const

async function put(meno: Meno, title: string, markdown: string, proofs: readonly (readonly [string, string, string])[] = []): Promise<void> {
  await meno.stop()
  const store = await Store.open(meno.root), files = new Files(store, Date.now), page = await store.createPage(title)
  await store.submit(page, { kind: 'publish_lesson', version: 1, markdown, previous: null })
  await files.putLesson(page, (l) => ({ ...l, topic: title, version: 1, status: 'review', made: true, markdown, region: 1, madeBy: { weighed: true }, sources: [{ id: 's1', url: 'https://example.com/queues', title: 'Queues, a guide', kind: 'primary', text: '', fetched: '2026-12-25' }, { id: 's2', url: 'https://example.org/jobs', title: 'Jobs', kind: 'primary', text: '', fetched: '2026-12-25' }], proofs: proofs.map(([where, text, source]) => ({ in: where, text, source, quotes: ['q'], step: '', wrong: false })) }) as never)
  await store.close()
  await meno.start()
}
const shot = async (p: Page, name: string) => { if (process.env['SHOTS']) { await p.waitForTimeout(500); await p.screenshot({ path: `${process.env['SHOTS']}/${name}.png` }) } }
const next = (p: Page) => p.getByRole('button', { name: /^Next: / }).click()

test('parts and figures are numbered, terms are in italics, long paragraphs are taken apart, and sources stand at the foot', async ({ page, meno }) => {
  await put(meno, 'Queues', TEXT, PROOFS)
  await page.goto(meno.url)
  await openPage(page, 'Queues')
  const text = page.locator('.cm-content'), numbers = () => text.locator('.md-numbered').evaluateAll((l) => l.map((e) => `${e.getAttribute('data-n')} ${e.textContent}`))
  await expect(text).toContainText('What waits')
  expect(await numbers()).toEqual(['1 Why jobs wait', '1.1 What waits'])
  await expect(text.locator('.md-term')).toHaveText(['queue', 'worker'])
  await expect(text.locator('.md-strong')).toHaveText(['Reads:'])
  // The one without words under it has no number.
  await expect(text.locator('.md-caption')).toHaveText(['Figure 1.1 Jobs that wait. More wait in the second hour.'])
  await expect(text.locator('.md-diagram .dg-text.hand')).toHaveCount(3)
  expect(await text.locator('.md-apart').count()).toBeGreaterThan(1)
  // Never in brackets, after a shortened word, or before a sentence that leans on the last.
  expect(await text.locator('.md-apart').evaluateAll((l) => l.map((e) => e.nextSibling!.textContent!.trim().split(' ')[0]))).not.toEqual(expect.arrayContaining(['This', 'Not', 'when']))
  await expect(text.locator('.md-note')).toHaveText(['1', '2'])
  const foot = page.getByRole('complementary', { name: 'Sources of this page' })
  await expect(foot.getByRole('link')).toHaveText(['Queues, a guide', 'Jobs'])
  await shot(page, 'first')
  await next(page)
  // The name is in the path, and is not said again above the page.
  await expect(page.locator('.page :not(.title):text-is("Queues")')).toHaveCount(0)
  expect((await numbers()).slice(0, 3)).toEqual(['2 The line itself', '2.1 In order', '2.2 At once'])
  await expect(text.locator('.md-caption').first()).toHaveText('Figure 2.1 A job goes from the sender through the queue to a worker.')
  await expect(text.locator('.md-note')).toHaveText(['1'])
  await expect(foot.getByRole('link')).toHaveText(['Jobs'])
  await page.locator('.scroll').evaluate((s) => s.scrollTo(0, 500))
  await shot(page, 'second')
})
test('the words of a lesson are what they were, and are taken as they are written', async ({ page, meno, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await put(meno, 'Queues', TEXT, PROOFS)
  const was = meno.text('Queues')
  await page.goto(meno.url)
  await openPage(page, 'Queues')
  await page.locator('.cm-content').getByText('A queue keeps jobs').click({ clickCount: 3 })
  await page.keyboard.press('ControlOrMeta+c')
  expect((await page.evaluate(() => navigator.clipboard.readText())).trim()).toBe(long)
  expect(meno.text('Queues')).toBe(was)
})
test('a lesson stays where it is while it is scrolled, down and up', async ({ page, meno }) => {
  await put(meno, 'Queues', TEXT, PROOFS)
  await page.goto(meno.url)
  await openPage(page, 'Queues')
  await next(page)
  await expect(page.locator('.cm-content')).toContainText('In order')
  await page.waitForTimeout(400)
  const wheel = (by: number) => page.evaluate(async (by) => {
    const s = document.querySelector('.scroll')!, text = document.querySelector('.cm-content')!, off: number[] = []
    for (let still = 0; still < 5;) {
      const seen = [...text.children].map((e) => [e, e.getBoundingClientRect()] as const).filter(([, r]) => r.bottom > 0 && r.top < innerHeight && r.height), was = s.scrollTop
      s.scrollTop += by
      const asked = s.scrollTop - was
      for (let k = 0; k < 2; k++) await new Promise((r) => requestAnimationFrame(r))
      still = asked ? 0 : still + 1
      off.push(Math.min(9999, ...seen.filter(([e]) => e.isConnected).map(([e, r]) => Math.abs(e.getBoundingClientRect().top - r.top + asked))))
    }
    return Math.max(...off)
  }, by)
  expect(await wheel(90)).toBeLessThan(3)
  await expect(page.locator('.cm-content')).toContainText('More 5')
  expect(await wheel(-90)).toBeLessThan(3)
  expect(await page.locator('.scroll').evaluate((s) => s.scrollTop)).toBe(0)
})
test('a note stays as it was: its own type, clean figures, no numbers', async ({ page, meno }) => {
  await meno.put('Mine', TEXT)
  await page.goto(meno.url)
  await openPage(page, 'Mine')
  await expect(page.locator('.plot').first()).toBeVisible()
  for (const c of ['.book', '.md-numbered', '.md-caption', '.md-apart', '.md-term', '.hand', '.md-note']) await expect(page.locator(c)).toHaveCount(0)
  await expect(page.locator('.plot-title').first()).toHaveText('Jobs that wait')
})
// To look at one that is really there: LOOK=<file> SHOTS=<folder>.
test('looked at', async ({ page, meno }) => {
  test.skip(!process.env['LOOK'])
  const md = fs.readFileSync(process.env['LOOK']!, 'utf8')
  await put(meno, 'Design YouTube', `## First\n\nWords.\n\n## Second\n\nWords.\n\n${md}`, [['How digital video works', 'Without compression, the number of bits needed for each second of video is', 's1'], ['How digital video works', 'This is why video is cut at GOP boundaries, and why cutting it every 5 MB does not produce playable pieces.', 's2']])
  await page.goto(meno.url)
  await openPage(page, 'Design YouTube')
  await next(page); await next(page)
  const s = page.locator('.scroll')
  for (let i = 0; i < 14; i++) { await s.evaluate((e, y) => e.scrollTo(0, y), i * 760); await shot(page, `look${String(i).padStart(2, '0')}`) }
  await page.evaluate(() => { document.documentElement.dataset['theme'] = 'dark' }); await s.evaluate((e) => e.scrollTo(0, 4500)); await shot(page, 'dark')
  await page.setViewportSize({ width: 390, height: 800 }); await s.evaluate((e) => e.scrollTo(0, 900)); await shot(page, 'phone')
  await press(page, 'Map')
})
test('the numbers under bars that lie down never run into each other', async ({ page, meno }) => {
  const bars = ['Read every row of the table', 'Look only in the index', 'Ask the cache before the disk', 'Send all of it to the client', 'Sort what came back again', 'Write the log to the disk'].map((name, i) => ({ name, value: (i * 700_000) - 400_000 }))
  await put(meno, 'Bars', `## One\n\n${F}plot\n${JSON.stringify({ title: 'Cost', x: 'Way', y: 'Rows', bars })}\n${F}\n\n## Two\n\nWords.`)
  await page.goto(meno.url)
  await openPage(page, 'Bars')
  await expect(page.locator('.plot.hand')).toBeVisible()
  await page.waitForTimeout(300)
  await shot(page, 'bars')
  const gaps = await page.locator('.plot text[text-anchor="middle"]').evaluateAll((all) => { const r = all.filter((t) => /^[−\d.e+]+$/.test(t.textContent ?? '')).map((t) => t.getBoundingClientRect()).sort((a, b) => a.left - b.left); return r.slice(1).map((x, i) => x.left - r[i]!.right) })
  expect(gaps.length).toBeGreaterThan(1)
  expect(Math.min(...gaps)).toBeGreaterThan(3)
})
test('a lesson fills most of its place, and its figures, tables and code are as wide as its words', async ({ page, meno }) => {
  await put(meno, 'Queues', TEXT, PROOFS)
  for (const [name, width, height] of [['laptop', 1440, 820], ['large', 2200, 1200]] as const) {
    await page.setViewportSize({ width, height })
    await page.goto(meno.url)
    await openPage(page, 'Queues')
    const text = page.locator('.cm-content'), column = async () => (await text.boundingBox())!.width
    // It opens where it was left.
    if (name === 'large') await page.getByRole('button', { name: /^Previous: / }).click()
    await expect(text.locator('.md-plot svg').first()).toBeVisible()
    expect(await column()).toBeGreaterThan(name === 'large' ? 960 : 820)
    const plot = (await text.locator('.plot svg').first().boundingBox())!
    expect(plot.width).toBeCloseTo(await column(), -1)
    // Drawn for that width and not blown up, so its words are no larger.
    expect(Number((await text.locator('.plot svg').first().getAttribute('viewBox'))!.split(' ')[2])).toBeCloseTo(plot.width, -1)
    // Lines stay short enough to find the next one.
    const letters = await text.evaluate((t) => {
      const line = [...t.querySelectorAll('.cm-line')].find((e) => e.textContent!.length > 400)!, r = document.createRange(), walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT), rows = new Map<number, number>()
      for (let n = walk.nextNode(); n; n = walk.nextNode()) for (let k = 0; k < n.textContent!.length; k++) { r.setStart(n, k); r.setEnd(n, k + 1); const y = Math.round(r.getBoundingClientRect().top / 8); rows.set(y, (rows.get(y) ?? 0) + 1) }
      return Math.max(...rows.values())
    })
    expect(letters).toBeLessThan(105)
    if (process.env['SHOTS']) console.log(name, await column(), letters)
    await shot(page, `wide-${name}`)
    await next(page)
    await expect(text).toContainText('In order')
    for (const s of ['.md-table table', '.md-code-top']) expect((await text.locator(s).first().boundingBox())!.width).toBeGreaterThan((await column()) - 2)
    await shot(page, `wide-${name}-2`)
    await page.locator('.scroll').evaluate((s) => s.scrollTo(0, 700))
    await shot(page, `wide-${name}-3`)
  }
  await page.setViewportSize({ width: 1440, height: 820 })
  await page.getByRole('textbox', { name: 'Ask Meno' }).fill('why?')
  await page.keyboard.press('Enter')
  const near = page.locator('.near')
  await expect(near.locator('.cm-content')).toBeVisible()
  await page.locator('.near .scroll').evaluate((s) => s.scrollTo(0, 0)).catch(() => {})
  await shot(page, 'wide-chat')
  const [n, c] = [(await near.boundingBox())!, (await near.locator('.cm-content').boundingBox())!]
  if (process.env['SHOTS']) console.log('chat', n.width, c.width)
  expect(c.width).toBeGreaterThan(n.width * 0.8)
  expect(c.x + c.width).toBeLessThan(n.x + n.width)
})
