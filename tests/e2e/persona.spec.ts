import { type Page, expect } from '@playwright/test'
import { add, type Meno, test } from './meno.ts'

const pick = (p: Page) => p.getByRole('button', { name: /^Persona: / })
const file = (name: string, text: string) => ({ name, mimeType: 'text/markdown', buffer: Buffer.from(text) })
async function start(p: Page, meno: Meno) { await p.goto(meno.url); await add(p, 'Whiteboard'); await expect(p.getByLabel('Whiteboard', { exact: true })).toBeVisible() }

test('a persona is added on a whiteboard, stays with that board, and can be taken off and deleted', async ({ page, meno }) => {
  await start(page, meno)
  await expect(pick(page)).toHaveAccessibleName('Persona: Meno')
  await pick(page).click()
  await expect(page.getByRole('menuitemradio')).toHaveText(['MenoDefault'])
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'Add file' }).click()
  await (await chooser).setFiles(file('Socrates.md', 'You are Dana.'))
  await expect(pick(page)).toHaveText('Socrates')
  await expect(page.getByLabel('Ask Meno')).toHaveAttribute('placeholder', 'Talk to Socrates')
  await page.reload()
  await expect(pick(page)).toHaveText('Socrates')
  // It does not run into the tools, however narrow the window is.
  for (const width of [1280, 1000, 700, 420]) {
    await page.setViewportSize({ width, height: 800 })
    const a = (await pick(page).boundingBox())!, b = (await page.locator('.tools-bar').boundingBox())!, n = (await page.locator('.board-top').boundingBox())!
    expect(a.x >= b.x + b.width || a.y + a.height <= b.y, `${width}`).toBe(true)
    expect(a.x, `${width}`).toBeGreaterThanOrEqual(n.x + n.width)
    expect(a.x + a.width).toBeLessThanOrEqual(width)
  }
  await page.setViewportSize({ width: 1280, height: 800 })
  // Another whiteboard is still Meno's, and has it on its list.
  await add(page, 'Whiteboard')
  await expect(pick(page)).toHaveAccessibleName('Persona: Meno')
  await pick(page).click()
  await page.getByRole('menuitemradio', { name: 'Socrates' }).click()
  await expect(pick(page)).toHaveText('Socrates')
  await pick(page).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await pick(page).click()
  await page.getByRole('menuitemradio', { name: 'Meno' }).click()
  await expect(pick(page)).toHaveAccessibleName('Persona: Meno')
  await pick(page).click()
  await page.getByRole('menuitem', { name: 'More for Socrates' }).click()
  await page.getByRole('menuitem', { name: 'Delete Socrates' }).click()
  await pick(page).click()
  await expect(page.getByRole('menuitemradio')).toHaveText(['MenoDefault'])
})
test('a file that cannot be one is refused, and says why', async ({ page, meno }) => {
  await start(page, meno)
  await page.getByLabel('Choose a persona').setInputFiles(file('Empty.md', '  '))
  await expect(page.getByText('There are no words in Empty.md.')).toBeVisible()
  await expect(pick(page)).toHaveAccessibleName('Persona: Meno')
})
test('what a persona asks at the end of ten lines is in sight', async ({ page, meno }) => {
  await start(page, meno)
  await page.getByLabel('Choose a persona').setInputFiles(file('Dana.md', 'You are Dana.'))
  await expect(pick(page)).toHaveText('Dana')
  const parts = ['The API server can stop before it hears back. '.repeat(6), `${'Say that it was charged, and nobody wrote it down. '.repeat(6)}What does the buyer see?`]
  await page.route('**/api/box', (r) => r.fulfill({ contentType: 'application/x-ndjson', body: [{ type: 'reply', parts }, { type: 'done' }].map((e) => `${JSON.stringify(e)}\n`).join('') }), { times: 1 })
  await page.getByLabel('Ask Meno').fill('like this')
  await page.getByLabel('Ask Meno').press('Enter')
  const words = page.locator('.under .words')
  await expect(words).toContainText('What does the buyer see?')
  expect(await words.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1)
})
