import { expect, type Page } from '@playwright/test'
import path from 'node:path'
import { Db } from '../../server/db.ts'
import { writeLesson } from '../../server/learn/rows.ts'
import { Lesson } from '../../server/learn/types.ts'
import { Side, writeSide } from '../../server/side.ts'
import { list, openPage, test, type Meno } from './meno.ts'

const LESSON = `<!-- meno:lesson v=1 -->
Before it all.

## First part

One is here.

\`\`\`python
## not a heading
\`\`\`

## Second part

Two is here.

$$a = b$$

## Third part

| a | b |
| --- | --- |
| 1 | 2 |

Three is here.
<!-- /meno:lesson -->

## Your notes

Mine.`
const text = (page: Page) => page.locator('.cm-content')
const parts = (page: Page) => page.getByLabel('Pages of Topic').getByRole('button')
async function open(page: Page, meno: Meno) {
  await meno.put('Topic', LESSON)
  await page.goto(meno.url)
  await openPage(page, 'Topic')
  await list(page)
  await expect(parts(page)).toHaveText(['First part', 'Second part', 'Third part', 'Your notes'])
}
const next = (page: Page) => page.getByRole('button', { name: /^Next:/ }).click()

test('a lesson is read one section at a time, and opens again where it was left', async ({ page, meno }) => {
  await open(page, meno)
  await expect(text(page)).toContainText('Before it all.')
  await expect(text(page)).toContainText('One is here.')
  await expect(text(page)).not.toContainText('Two is here.')
  await expect(page.getByRole('button', { name: /^Previous:/ })).toHaveCount(0)
  await next(page)
  await expect(text(page)).toContainText('Two is here.')
  await expect(text(page)).not.toContainText('One is here.')
  await expect(text(page).locator('.katex')).toHaveCount(1)
  await expect(parts(page).nth(1)).toHaveAttribute('aria-current', 'true')
  await parts(page).nth(2).click()
  await expect(text(page).locator('table')).toHaveCount(1)
  await page.reload()
  await expect(text(page)).toContainText('Three is here.')
  await next(page)
  await expect(text(page)).toContainText('Mine.')
  await expect(page.getByRole('button', { name: /^Next:/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Previous: Third part' }).click()
  await expect(text(page)).toContainText('Three is here.')
  // Reading it changes nothing.
  await page.waitForTimeout(800)
  expect(meno.text('Topic')).toBe(LESSON)
})
test('what is typed or deleted on one page never reaches another', async ({ page, meno }) => {
  await open(page, meno)
  await parts(page).nth(1).click()
  await text(page).getByText('Two is here.').click()
  await page.keyboard.press('ControlOrMeta+Home')
  for (let i = 0; i < 4; i++) await page.keyboard.press('Backspace')
  await page.keyboard.press('ControlOrMeta+End')
  for (let i = 0; i < 4; i++) await page.keyboard.press('Delete')
  await page.keyboard.type('Added.')
  await expect.poll(() => meno.text('Topic')).toBe(LESSON.replace('$$a = b$$\n', '$$$$a = b$$$$\nAdded.'))
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Backspace')
  // Its heading went too, so it is no page any more. The others are whole.
  await expect(parts(page)).toHaveText(['First part', 'Third part', 'Your notes'])
  await expect.poll(() => meno.text('Topic')).not.toContain('Two is here.')
  const now = meno.text('Topic')
  for (const x of ['Before it all.', 'One is here.', '## Third part', '| 1 | 2 |', 'Three is here.\n<!-- /meno:lesson -->', 'Mine.']) expect(now).toContain(x)
  // Taking it back works from another page, and shows what came back.
  await parts(page).nth(1).click()
  await text(page).getByText('Three is here.').click()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(text(page)).toContainText('Two is here.')
  await expect(parts(page)).toHaveCount(4)
  await expect.poll(() => meno.text('Topic')).toBe(LESSON.replace('$$a = b$$\n', '$$$$a = b$$$$\nAdded.'))
})
test('a search opens the page its words are on', async ({ page, meno }) => {
  await open(page, meno)
  await page.keyboard.press('ControlOrMeta+k')
  await page.getByLabel('Search', { exact: true }).last().fill('Three is here')
  await page.getByLabel('Found').getByRole('button').first().click()
  await expect(text(page)).toContainText('Three is here.')
  await list(page)
  await expect(parts(page).nth(2)).toHaveAttribute('aria-current', 'true')
})
test('a change from outside leaves the page that is being read in view', async ({ page, meno }) => {
  await open(page, meno)
  await parts(page).nth(2).click()
  await expect(text(page)).toContainText('Three is here.')
  await meno.put('Topic', (raw) => raw.replace('## First part', '## Part zero\n\nNew.\n\n## First part').replace('Three is here.', 'Three was mended.'))
  await expect(parts(page)).toHaveCount(5)
  await expect(text(page)).toContainText('Three was mended.')
  await expect(parts(page).nth(3)).toHaveAttribute('aria-current', 'true')
})
test('a page with headings that is no lesson stays one page', async ({ page, meno }) => {
  await meno.put('Topic', '## One\n\na\n\n## Two\n\nb')
  await page.goto(meno.url)
  await openPage(page, 'Topic')
  await list(page)
  await expect(text(page)).toContainText('Two')
  await expect(page.locator('.parts, .turns')).toHaveCount(0)
})

const WROTE = LESSON.split('-->\n')[1]!.split('\n<!--')[0]!
/** A lesson Meno made, with a conversation from before: Meno's question, and one of theirs that was asked on the second page. */
async function talked(page: Page, meno: Meno) {
  await open(page, meno)
  const id = meno.id('Topic')
  await meno.stop()
  const u = (n: number, by: string, text: string, more = {}) => ({ id: `u_${n}`, by, at: `2026-12-23T10:00:0${n}.000Z`, text, ...more })
  const db = new Db(path.join(meno.root, 'meno.db'))
  writeLesson(db, id, Lesson.parse({ v: 1, topic: 'topic', markdown: WROTE }))
  writeSide(db, id, Side.parse({ v: 1, threads: [{ id: 't_1', anchor: { after: 'end' }, session: null, pending: null, turns: [
    u(1, 'meno', 'What is it for?'), u(2, 'me', 'an old one', { entry: 'e_2' }), u(3, 'me', 'asked on two', { entry: 'e_3', section: 'Second part' }), u(4, 'meno', 'Said on two.', { entry: 'e_3' }), u(5, 'me', 'its page is gone', { entry: 'e_5', section: 'No such part' })] }] }))
  db.close()
  await meno.start()
  await page.goto(meno.url)
  await expect(parts(page)).toHaveCount(4)
}
const turns = (page: Page) => page.locator('.turn')
test('what is said stays on the page it was said on, above the navigation, and is nowhere twice', async ({ page, meno }) => {
  await talked(page, meno)
  await expect(turns(page)).toHaveCount(0)
  await parts(page).nth(1).click()
  await expect(turns(page)).toHaveText(['asked on two', 'Said on two.'])
  // What was said before there were pages is at the end of the lesson, and never among their notes.
  await parts(page).nth(2).click()
  await expect(turns(page)).toHaveText(['What is it for?', 'an old one', 'its page is gone'])
  const [said, nav] = [await page.locator('.thread').boundingBox(), await page.locator('.turns').boundingBox()]
  expect(said!.y + said!.height).toBeLessThanOrEqual(nav!.y)
  await parts(page).nth(3).click()
  await expect(turns(page)).toHaveCount(0)
  // Something new is said on the first page, and is still there, and only there, after a reload.
  await parts(page).nth(0).click()
  await page.getByLabel('Ask Meno').fill('should I scale the test data?')
  await page.keyboard.press('Enter')
  await expect(page.locator('.turn.by-meno')).toHaveCount(1)
  await page.reload()
  await expect(turns(page)).toHaveCount(2)
  await expect(turns(page).first()).toHaveText('should I scale the test data?')
  await next(page)
  await expect(turns(page)).toHaveText(['asked on two', 'Said on two.'])
})
test('what is said is found from a search, on its page of the lesson', async ({ page, meno }) => {
  await talked(page, meno)
  await page.keyboard.press('ControlOrMeta+k')
  await page.getByLabel('Search', { exact: true }).last().fill('Said on two')
  await page.getByLabel('Found').getByRole('button').first().click()
  await expect(page.getByText('Said on two.')).toBeInViewport()
  await list(page)
  await expect(parts(page).nth(1)).toHaveAttribute('aria-current', 'true')
})
test('their words in a lesson look like theirs, stand apart, and overlap nothing', async ({ page, meno }) => {
  await talked(page, meno)
  await parts(page).nth(1).click()
  const line = (t: string) => text(page).locator('.cm-line', { hasText: t })
  await expect(line('Two is here.')).toHaveClass(/md-meno/)
  await line('Two is here.').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' On its line.\nRight below.')
  await expect(line('Right below.')).toHaveClass(/md-mine/)
  await expect(line('Two is here.')).toHaveClass(/md-meno/)
  await expect(page.locator('.md-mine-part')).toHaveText('On its line.')
  // All of it is read in the colour of the page, and what is theirs has a line beside it.
  const ink = await page.evaluate(() => getComputedStyle(document.body).color)
  for (const t of ['Two is here.', 'Right below.', 'Second part']) expect(await line(t).evaluate((e) => getComputedStyle(e).color)).toBe(ink)
  const bar = (t: string) => line(t).evaluate((e) => getComputedStyle(e, '::before').width)
  expect(await bar('Right below.')).toBe('2px')
  expect(await bar('Two is here.')).not.toBe('2px')
  // The words themselves, without the space around them.
  const box = (t: string) => page.evaluate((w) => { const n = document.createTreeWalker(document.querySelector('.cm-content')!, 4); for (let x; (x = n.nextNode());) if (x.textContent!.includes(w)) { const r = document.createRange(); r.selectNodeContents(x); const b = r.getBoundingClientRect(); return { top: b.top, bottom: b.bottom } } return null }, t)
  expect((await box('Right below.'))!.top - (await box('Two is here.'))!.bottom).toBeGreaterThan(15)
  // Beside a table and at the very end, on the page after it.
  await parts(page).nth(2).click()
  await line('Three is here.').click()
  await page.keyboard.press('End')
  await page.keyboard.type('\n\nMy last words.')
  await expect(line('My last words.')).toHaveClass(/md-mine/)
  const over = await page.evaluate(() => { const k = [...document.querySelector('.cm-content')!.children].map((e) => e.getBoundingClientRect()).filter((r) => r.height); return k.filter((r, i) => i && k[i - 1]!.bottom > r.top + 1).length })
  expect(over).toBe(0)
  await page.reload()
  await expect(line('My last words.')).toHaveClass(/md-mine/)
  await expect.poll(() => meno.text('Topic').match(/My last words\./g)).toHaveLength(1)
})
test('a formula wider than the page does not widen the lines around it', async ({ page, meno }) => {
  await open(page, meno)
  await parts(page).nth(1).click()
  await text(page).locator('.cm-line', { hasText: 'Two is here.' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(`\n\n$$${'\\text{precision} + '.repeat(12)}1$$\n\nAfter it.`)
  await expect(page.locator('.md-display').filter({ hasText: 'precision' })).toHaveCount(1)
  const wide = await page.evaluate(() => { const r = document.querySelector('.page')!.getBoundingClientRect().right; return [...document.querySelectorAll('.cm-line')].filter((e) => e.getBoundingClientRect().right > r + 1).length })
  expect(wide).toBe(0)
})
