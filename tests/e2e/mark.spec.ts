import { expect, type Page } from '@playwright/test'
import { add, list, test, type Meno } from './meno.ts'

const say = async (page: Page, text: string) => { await page.getByLabel('Ask Meno').fill(text); await page.keyboard.press('Enter') }
const moods = (page: Page) => page.evaluate(() => (window as unknown as { moods: string[] }).moods)
/** Notes every state the mark is seen in, and everything that moves without an end. */
async function watch(page: Page, meno: Meno) {
  await page.addInitScript(() => {
    const seen: string[] = []
    Object.assign(window, { moods: seen, endless: 0 })
    const look = () => {
      for (const m of document.querySelectorAll('.mark')) { const x = m.getAttribute('data-mood')!; if (!seen.includes(x)) seen.push(x) }
      if (document.getAnimations().some((a) => a.effect?.getTiming().iterations === Infinity && !(a.effect as KeyframeEffect).target?.closest('.cm-editor'))) (window as unknown as { endless: number }).endless++
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })
  await page.goto(meno.url)
  await page.getByLabel('Title', { exact: true }).fill('Home')
}

test('a reply: read, answered, and the mark gives way to the words', async ({ page, meno }) => {
  await watch(page, meno)
  await say(page, 'teach me scaling')
  await expect(page.locator('.turn.by-meno')).toHaveCount(1)
  await say(page, 'SLOWLY why is that?')
  await expect(page.locator('.working [data-mood=reading]')).toBeVisible()
  await expect(page.locator('.turn.by-meno')).toHaveCount(2, { timeout: 15_000 })
  await expect(page.locator('.working')).toHaveCount(0)
  expect(await moods(page)).toEqual(expect.arrayContaining(['waiting', 'reading', 'answering']))
  expect(await page.evaluate(() => (window as unknown as { endless: number }).endless)).toBe(0)
  expect(await page.evaluate(() => Math.max(...[...document.querySelectorAll('.mark, .logo')].map((m) => m.getBoundingClientRect().width)))).toBeLessThanOrEqual(22)
})
test('a lesson: the mark in the sidebar fills up, settles once and goes', async ({ page, meno }) => {
  await watch(page, meno)
  await add(page, 'Chat')
  await say(page, 'make a lesson on decision trees')
  await page.locator('.outline-end').getByRole('button', { name: 'Write' }).click()
  await list(page)
  await page.locator('nav .side').getByRole('button', { name: 'Machine learning', exact: true }).click()
  const row = page.locator('.row', { hasText: 'Decision trees' })
  await expect(row.locator('[data-mood=making]')).toBeVisible()
  const width = async () => (await row.locator('.mark').boundingBox())?.width
  expect(await width()).toBe(18)
  await expect(row.locator('[data-mood=ready]')).toBeVisible({ timeout: 15_000 })
  await expect(row.locator('.mark')).toHaveCount(0)
})
test('Meno cannot be reached: a grey, still mark until it can', async ({ page, meno }) => {
  await watch(page, meno)
  await meno.stop()
  await say(page, 'hello?')
  const mark = page.locator('.ask .mark')
  await expect(mark).toHaveAttribute('data-mood', 'offline')
  expect(await page.evaluate(() => document.querySelector('.ask .mark')!.getAnimations({ subtree: true }).length)).toBe(0)
  await meno.start()
  await expect(mark).toHaveAttribute('data-mood', 'waiting', { timeout: 20_000 })
})
test('with reduced motion nothing moves, and the mark still says what is going on', async ({ page, meno }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await watch(page, meno)
  await page.evaluate(() => {
    Object.assign(window, { moved: 0 })
    const look = () => { if (document.getAnimations().some((a) => !(a.effect as KeyframeEffect).target!.closest('.cm-editor'))) (window as unknown as { moved: number }).moved++; requestAnimationFrame(look) }
    look()
  })
  await say(page, 'teach me PONDERING')
  await expect(page.locator('.working [data-mood=answering]')).toBeVisible()
  // The whole of it is drawn, not the empty beginning.
  expect(await page.locator('.working .mark path').first().evaluate((p) => getComputedStyle(p).strokeDashoffset)).toMatch(/^0(px)?$/)
  await expect(page.locator('.working [data-mood=thinking]')).toBeVisible({ timeout: 10_000 })
  await expect(page.locator('.working')).toHaveCount(0, { timeout: 15_000 })
  expect(await page.evaluate(() => (window as unknown as { moved: number }).moved)).toBe(0)
  // Turned off again while Meno is open, it moves again.
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await say(page, 'teach me PONDERING twice')
  await expect.poll(() => page.evaluate(() => (window as unknown as { moved: number }).moved)).toBeGreaterThan(0)
})
