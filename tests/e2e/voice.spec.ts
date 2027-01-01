import { type Page, expect } from '@playwright/test'
import { add, test } from './meno.ts'

/** A browser that hears what the test says. */
async function canHear(p: Page) {
  await p.addInitScript(() => {
    class Fake {
      onresult: ((e: object) => void) | null = null; onend: (() => void) | null = null; onerror: ((e: object) => void) | null = null
      start() { Object.assign(window, { hear: (w: string) => this.onresult?.({ results: [{ 0: { transcript: w }, isFinal: true }] }), silence: () => this.onend?.(), trouble: (error: string) => { this.onerror?.({ error }); this.onend?.() } }) }
      stop() { setTimeout(() => this.onend?.(), 20) }
      abort() {}
    }
    Object.assign(window, { SpeechRecognition: Fake, webkitSpeechRecognition: Fake })
  })
}
const hear = (p: Page, what: 'hear' | 'silence' | 'trouble', words = '') => p.evaluate(([f, w]) => (window as unknown as Record<string, (w: string) => void>)[f!]!(w!), [what, words])
const mic = (p: Page) => p.getByRole('button', { name: 'Talk to Meno' })
const ask = (p: Page) => p.getByRole('textbox', { name: 'Ask Meno' })
async function press(p: Page) { await expect(p.getByRole('textbox', { name: 'Title' })).toBeVisible(); const b = (await mic(p).boundingBox())!; await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await p.mouse.down() }

test('hold, talk, let go: the words show as they are heard and are sent', async ({ page, meno }) => {
  await canHear(page)
  await page.goto(meno.url)
  await press(page)
  await expect(mic(page).locator('[data-mood="listening"]')).toBeVisible()
  await hear(page, 'hear', 'why is')
  await expect(ask(page)).toHaveValue('why is')
  // The browser gives up after a silence. Meno goes on listening.
  await hear(page, 'silence')
  await page.waitForTimeout(400)
  await hear(page, 'hear', 'the sky blue')
  await expect(ask(page)).toHaveValue('why is the sky blue')
  const sent = page.waitForRequest((r) => r.url().endsWith('/box'))
  await page.mouse.up()
  expect((await sent).postDataJSON()).toMatchObject({ text: 'why is the sky blue', via: 'voice' })
  await expect(ask(page)).toHaveValue('')
  await expect(mic(page).locator('[data-mood="waiting"]')).toBeVisible()
})
test('a tap keeps listening while they draw, and Esc calls it off', async ({ page, meno }) => {
  await canHear(page)
  await page.goto(meno.url)
  await add(page, 'Whiteboard')
  await ask(page).fill('typed')
  await mic(page).click()
  await hear(page, 'hear', 'nothing much')
  await page.keyboard.press('Escape')
  await expect(ask(page)).toHaveValue('typed')
  await ask(page).fill('')
  await mic(page).click()
  await hear(page, 'hear', 'what goes here')
  const b = (await page.getByLabel('Whiteboard', { exact: true }).boundingBox())!
  await page.mouse.move(b.x + 200, b.y + 200); await page.mouse.down(); await page.mouse.move(b.x + 400, b.y + 260, { steps: 5 }); await page.mouse.up()
  await mic(page).click()
  await expect(page.locator('.under .words')).toHaveText('A score on the test set.')
})
test('no microphone says so, and without speech there is nothing to press', async ({ page, meno, context }) => {
  await canHear(page)
  await page.goto(meno.url)
  await mic(page).click()
  await hear(page, 'trouble', 'not-allowed')
  await expect(page.getByText('The microphone is not allowed for this page.')).toBeVisible()
  await expect(mic(page).locator('[data-mood="waiting"]')).toBeVisible()
  const other = await context.newPage()
  await other.addInitScript(() => { Object.assign(window, { SpeechRecognition: undefined, webkitSpeechRecognition: undefined }) })
  await other.goto(meno.url)
  await expect(other.getByRole('textbox', { name: 'Ask Meno' })).toBeVisible()
  await expect(mic(other)).toHaveCount(0)
})
test('words pasted in by a dictation app go into the box, on a page and on a board', async ({ page, meno, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto(meno.url)
  await page.evaluate(() => navigator.clipboard.writeText('what is softmax'))
  for (const board of [false, true]) {
    if (board) { await add(page, 'Whiteboard'); await expect(page.getByLabel('Whiteboard', { exact: true })).toBeVisible() }
    await ask(page).click()
    await page.keyboard.press('ControlOrMeta+v')
    await expect(ask(page)).toHaveValue('what is softmax')
    await ask(page).fill('')
    await page.keyboard.insertText('what is softmax')
    await expect(ask(page)).toHaveValue('what is softmax')
    await ask(page).fill('')
  }
})

test('pressed again at once, sent with Enter, broken, and left', async ({ page, meno }) => {
  await canHear(page)
  await page.goto(meno.url)
  const sent: string[] = []
  page.on('request', (r) => { if (r.url().endsWith('/box')) sent.push((r.postDataJSON() as { text: string }).text) })
  await press(page)
  await hear(page, 'hear', 'first one')
  await page.waitForTimeout(400)
  await page.mouse.up()
  await page.mouse.down()
  await expect.poll(() => sent).toEqual(['first one'])
  await page.waitForTimeout(100)
  await hear(page, 'hear', 'second one')
  await page.waitForTimeout(400)
  await page.mouse.up()
  await expect.poll(() => sent).toEqual(['first one', 'second one'])
  await ask(page).fill('typed')
  await mic(page).click()
  await hear(page, 'hear', 'and said')
  await ask(page).press('Enter')
  await expect.poll(() => sent).toEqual(['first one', 'second one', 'typed and said'])
  await expect(mic(page).locator('[data-mood="waiting"]')).toBeVisible()
  // It fails at once, over and over.
  await mic(page).click()
  for (let i = 0; i < 4; i++) { await hear(page, 'trouble', 'language-not-supported'); await page.waitForTimeout(200) }
  await expect(page.getByText('This browser cannot turn speech into words right now.')).toBeVisible()
  // What was being said on one page is not sent to another.
  await mic(page).click()
  await hear(page, 'hear', 'for this page')
  await add(page, 'Note')
  await expect(ask(page)).toHaveValue('')
  await expect(mic(page).locator('[data-mood="waiting"]')).toBeVisible()
  expect(sent).toHaveLength(3)
})

test('a quick tap before the last words, typing while it listens, and Enter with nothing heard', async ({ page, meno }) => {
  await canHear(page)
  await page.goto(meno.url)
  const sent: string[] = []
  page.on('request', (r) => { if (r.url().endsWith('/box')) sent.push((r.postDataJSON() as { text: string }).text) })
  await press(page)
  await hear(page, 'hear', 'first one')
  await page.waitForTimeout(400)
  await page.mouse.up()
  await mic(page).click()
  await expect.poll(() => sent).toEqual(['first one'])
  await expect(mic(page).locator('[data-mood="listening"]')).toBeVisible()
  await page.waitForTimeout(100)
  await hear(page, 'hear', 'one two')
  await ask(page).fill('one 2')
  await hear(page, 'hear', 'one two three')
  await expect(ask(page)).toHaveValue('one 2 three')
  await ask(page).press('Enter')
  await expect.poll(() => sent).toEqual(['first one', 'one 2 three'])
  await ask(page).fill('only typed')
  await mic(page).click()
  await ask(page).press('Enter')
  await expect.poll(() => sent).toEqual(['first one', 'one 2 three', 'only typed'])
})

test('the mark turns into a wave while Meno listens, and back', async ({ page, meno }) => {
  await canHear(page)
  await page.goto(meno.url)
  const height = () => mic(page).locator('.mark path').evaluate((p) => Math.round((p as SVGPathElement).getBBox().height))
  await expect(mic(page)).toBeVisible()
  const spiral = await height()
  await mic(page).click()
  const seen = new Set<number>()
  for (let i = 0; i < 12; i++) { seen.add(await height()); await page.waitForTimeout(70) }
  expect(seen.size).toBeGreaterThan(3)
  await page.keyboard.press('Escape')
  await expect.poll(height).toBe(spiral)
})
test('with reduced motion the wave is there at once', async ({ page, meno }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await canHear(page)
  await page.goto(meno.url)
  const height = () => mic(page).locator('.mark path').evaluate((p) => Math.round((p as SVGPathElement).getBBox().height))
  await expect(mic(page)).toBeVisible()
  const spiral = await height()
  await mic(page).click()
  const seen = new Set<number>()
  for (let i = 0; i < 12; i++) { seen.add(await height()); await page.waitForTimeout(70) }
  expect([...seen].filter((h) => h !== spiral)).toHaveLength(1)
})
