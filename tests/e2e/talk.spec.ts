import { type Page, expect } from '@playwright/test'
import fs from 'node:fs'
import { openPage, Meno, test } from './meno.ts'

test.use({ bare: false })
const ask = (p: Page) => p.getByRole('textbox', { name: 'Ask Meno' })
const talk = (p: Page) => p.getByRole('region', { name: 'Conversation' })
const mine = (p: Page) => talk(p).locator('.by-me')
const menos = (p: Page) => talk(p).locator('.by-meno')
async function say(p: Page, words: string) { await ask(p).fill(words); await ask(p).press('Enter') }
async function lesson(p: Page, url: string) {
  await p.goto(url)
  await p.getByRole('textbox', { name: 'Title' }).fill('Home')
  await openPage(p, 'Scaling')
  await expect(p.getByRole('textbox', { name: 'Title' })).toHaveValue('Scaling')
}

/** A page of notes, where what is asked stands under it. */
async function note(p: Page, url: string) { await p.goto(url); await p.getByRole('textbox', { name: 'Title' }).fill('Home') }

/** A test on a lesson, asked for on a page of notes. A lesson itself asks nothing. */
async function tested(p: Page, url: string) {
  await p.goto(url)
  await p.getByRole('textbox', { name: 'Title' }).fill('Home')
  await say(p, 'test me on scaling')
  await expect(menos(p).last()).toContainText('Some ages are missing')
}

test('a lesson has no question under it, and what is asked there is in a chat beside it', async ({ page, meno }) => {
  await lesson(page, meno.url)
  await expect(page.locator('.thread')).toHaveCount(0)
  await say(page, 'should I scale the test data?')
  await expect(ask(page)).toHaveValue('')
  await expect(page.locator('.chat .by-me')).toHaveText('should I scale the test data?')
  await expect(page.locator('.chat .by-meno')).toContainText('That is all of it.')
  await expect(page.locator('.near .turn')).toHaveCount(0)
  // The conversation is not part of the page's text.
  expect(meno.text('Scaling')).not.toContain('should I scale')
})

test('a test: asked, a hint, right, and what was tested is with what was asked on its lesson before, still there after a reload', async ({ page, meno }) => {
  await tested(page, meno.url)
  await say(page, 'leave it alone')
  await expect(menos(page).last()).toContainText('first hint')
  await say(page, 'right, use the train rows')
  await expect(menos(page)).toHaveCount(3)
  await expect(menos(page).last()).toContainText('confirm')
  await page.reload()
  await expect(menos(page)).toHaveCount(3)
  await expect(mine(page)).toHaveCount(3)
  await openPage(page, 'Scaling')
  await page.locator('.to-chat').click()
  await expect(page.getByRole('heading', { name: 'Tested' })).toBeVisible()
})

test('wait what, remove, and a second tab that follows along', async ({ page, meno, context }) => {
  await note(page, meno.url)
  await say(page, 'should I scale the test data?')
  await expect(menos(page)).toHaveCount(1)
  await say(page, 'use the train scaler')
  await expect(menos(page)).toHaveCount(2)
  const other = await context.newPage()
  await other.goto(meno.url)
  await expect(menos(other)).toHaveCount(2)
  await page.bringToFront()
  await page.getByRole('button', { name: 'Wait, what?' }).click()
  await expect(menos(page)).toHaveCount(3)
  expect(await ask(page).evaluate((e) => document.activeElement === e)).toBe(true)
  await expect(mine(page)).toHaveCount(2)
  await expect(page.getByRole('button', { name: 'Wait, what?' })).toHaveCount(1)
  await menos(page).last().hover()
  await menos(page).last().getByRole('button', { name: 'Remove' }).click()
  await expect(menos(page)).toHaveCount(2)
  await other.bringToFront()
  await expect(menos(other)).toHaveCount(2)
})

test('a slow reply: what is typed on the lesson goes to the box, Esc stops it, and what was typed stays', async ({ page, meno }) => {
  await lesson(page, meno.url)
  await say(page, 'should I scale the test data?')
  await expect(menos(page)).toContainText('That is all of it.')
  await say(page, 'SLOWLY I would leave it alone')
  await expect(page.getByRole('status', { name: 'Meno is working' })).toBeVisible()
  const text = page.getByRole('textbox', { name: 'Text' })
  await text.click()
  await page.keyboard.press('ControlOrMeta+ArrowDown')
  await page.keyboard.type('my own note')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('status', { name: 'Meno is working' })).toHaveCount(0)
  await expect(mine(page)).toHaveCount(2)
  await expect(menos(page)).toHaveCount(1)
  // Nobody types in a lesson.
  await expect(ask(page)).toHaveValue('my own note')
  expect(meno.text('Scaling')).not.toContain('my own note')
})

test('no connection, the limit of the login, and a server that is gone', async ({ page, meno }) => {
  await note(page, meno.url)
  const line = page.locator('.foot [role=status]')
  await say(page, 'OFFLINE what does a tree do')
  await expect(line).toHaveText('Offline. Your notes still save.')
  await expect(mine(page)).toHaveCount(1)
  await say(page, 'LIMIT what does a tree do')
  await expect(line).toContainText('Your Claude login is at its limit.')
  await meno.stop()
  await say(page, 'are you there?')
  await expect(line).toContainText('Meno is not')
  await expect(ask(page)).toHaveValue('are you there?')
})

test('a reply goes on when another page is opened', async ({ page, meno }) => {
  await note(page, meno.url)
  await say(page, 'should I scale the test data?')
  await expect(menos(page)).toHaveCount(1)
  await say(page, 'SLOWLY use the train scaler')
  await expect(mine(page)).toHaveCount(2)
  await openPage(page, 'Scaling')
  await expect(page.getByRole('status', { name: 'Meno is working' })).toHaveCount(0)
  await openPage(page, 'Home')
  await expect(menos(page)).toHaveCount(2)
})

test('pictures of the conversation', async ({ page, meno }) => {
  test.skip(!process.env.SHOTS, 'only when asked for')
  await page.setViewportSize({ width: 1280, height: 860 })
  await lesson(page, meno.url)
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${process.env.SHOTS}/talk-page.png` })
  await say(page, 'should I scale the test data?')
  await expect(menos(page)).toHaveCount(1)
  await say(page, 'SLOWLY leave it alone')
  await page.waitForTimeout(700)
  await page.screenshot({ path: `${process.env.SHOTS}/talk-working.png` })
  await expect(menos(page)).toHaveCount(2)
  await say(page, 'use the train scaler')
  await expect(menos(page)).toHaveCount(3)
  await menos(page).last().hover()
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${process.env.SHOTS}/talk-thread.png` })
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${process.env.SHOTS}/talk-dark.png` })
})

test('the first start has the lesson there to open, and the empty page to write on', async ({ page }) => {
  const m = new Meno()
  m.bare = false
  await m.start()
  try {
    await page.goto(m.url)
    await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('')
    await openPage(page, 'Scaling')
    await expect(page.getByRole('textbox', { name: 'Text' })).toContainText('The idea')
    await say(page, 'ready')
    await expect(menos(page).last()).toContainText('Pretend answer to: ready')
  } finally { await m.stop(); fs.rmSync(m.root, { recursive: true, force: true }) }
})

test('a formula is typeset, money is not, and it survives a reload', async ({ page, meno }) => {
  await note(page, meno.url)
  await say(page, 'what is the softmax syntax?')
  for (let i = 0; i < 2; i++) {
    await expect(menos(page).last().locator('.display .katex .mfrac')).toBeVisible()
    await expect(menos(page).last().locator('.math .katex')).toHaveCount(1)
    // The name stands on the same line as what follows it.
    const [name, open] = await Promise.all(['.display .text', '.display .mopen'].map((x) => menos(page).last().locator(x).first().boundingBox()))
    expect(open!.x).toBeGreaterThanOrEqual(name!.x + name!.width - 1)
    await expect(menos(page).last()).toContainText('It costs $5 to $10.')
    await expect(menos(page).last()).not.toContainText('\\[')
    await page.reload()
  }
})
