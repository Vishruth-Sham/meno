import { expect, type Page } from '@playwright/test'
import { add, gear, press, test } from './meno.ts'

const box = (p: Page) => p.locator('.ask .model')
const pick = async (p: Page, name: string) => { await p.getByRole('menuitemradio', { name: new RegExp(`^${name}`) }).click() }

test('the model is picked in the box, on its own for whiteboards, and is still there after a reload', async ({ page, meno }) => {
  await page.goto(meno.url)
  await expect(box(page)).toHaveText('Sonnet 5.6')
  await box(page).click()
  await expect(page.getByRole('menuitemradio')).toHaveText([/^Fable 5\.2/, /^Opus 5\.6/, /^Sonnet 5\.6.*Default/, /^Haiku 5\.5/])
  await pick(page, 'Haiku')
  await expect(box(page)).toHaveText('Haiku 5.5')
  // What is typed goes in the box right after it.
  await page.keyboard.type('hello')
  await expect(page.getByRole('textbox', { name: 'Ask Meno' })).toHaveValue('hello')
  await add(page, 'Whiteboard')
  await expect(page.getByLabel('Whiteboard', { exact: true })).toBeVisible()
  await expect(box(page)).toHaveText('Sonnet 5.6')
  await box(page).click()
  // Escape closes the list and nothing else.
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menuitemradio')).toHaveCount(0)
  await expect(page.getByLabel('Whiteboard', { exact: true })).toBeVisible()
  await box(page).click(); await pick(page, 'Opus')
  await expect(box(page)).toHaveText('Opus 5.6')
  await page.reload()
  await expect(box(page)).toHaveText('Opus 5.6')
  await add(page, 'Chat')
  await expect(box(page)).toHaveText('Haiku 5.5')
  await press(page, 'Map')
  await expect(box(page)).toHaveCount(0)
})

test('Settings has every part, and another window hears of a pick', async ({ page, meno, context }) => {
  await page.goto(meno.url)
  const other = await context.newPage()
  await other.goto(meno.url)
  await expect(box(other)).toHaveText('Sonnet 5.6')
  await gear(page, 'Settings')
  const all = page.getByRole('region', { name: 'Models' }), of = (name: string) => all.getByRole('button', { name: `Model for ${name}:` })
  await expect(all.getByRole('listitem')).toHaveCount(8)
  await of('Chat').click(); await pick(page, 'Opus')
  await expect(of('Chat')).toHaveText('Opus 5.6')
  await expect(box(other)).toHaveText('Opus 5.6')
  // Nobody reviews what they wrote themselves.
  await expect(of('Lesson review')).toHaveText('Sonnet 5.6')
  await of('Lesson writing').click(); await pick(page, 'Sonnet')
  await expect(of('Lesson review')).toHaveText('Opus 5.6')
})
