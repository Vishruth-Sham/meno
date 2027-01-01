import { execFileSync } from 'node:child_process'
import { expect, type Page } from '@playwright/test'
import { add, gear, Meno, press, test as base } from './meno.ts'

const test = base.extend<{ world: Meno }>({
  // eslint-disable-next-line no-empty-pattern
  world: async ({}, give) => { const m = new Meno(); execFileSync('node', ['--import', 'tsx', 'tests/seed.ts', m.root]); await m.start(); await give(m); await m.stop() },
})
const say = async (page: Page, words: string) => { await page.getByLabel('Ask Meno').fill(words); await page.keyboard.press('Enter') }
const shot = async (page: Page, name: string) => { if (process.env['SHOTS']) await page.screenshot({ path: `${process.env['SHOTS']}/${name}.png` }) }

test('what came out of a chat stands on the Map and in Settings, and can be put right and forgotten there', async ({ page, world }) => {
  await page.goto(world.url)
  await add(page, 'Chat')
  await say(page, 'on Scaling, i mixed up mean and median')
  await expect(page.locator('.chat .turn.by-meno').first()).toBeVisible()
  await say(page, 'on Beekeeping, i forgot the smoker')
  await expect.poll(() => world.rows('select 1 from turn where by = ?', 'meno').length).toBeGreaterThan(1)
  await add(page, 'Chat')
  await expect.poll(() => world.rows('select 1 from note').length).toBe(2)

  await press(page, 'Map')
  await page.locator('.node', { hasText: 'Scaling' }).first().click()
  const card = page.locator('.about-node')
  await expect(card).toContainText('From your chats')
  await expect(card).toContainText('They i mixed up mean and median')
  await shot(page, 'map-card')
  await card.getByRole('button', { name: 'They i mixed up mean and median', exact: true }).click()
  await card.getByRole('textbox').fill('I mix up mean and median')
  await page.keyboard.press('Enter')
  await expect(card).toContainText('I mix up mean and median')
  await expect(page.locator('.line')).toContainText('Changed the line')
  await page.keyboard.press('Escape')
  // What has no place on the Map is only in Settings.
  await expect(page.getByRole('main')).not.toContainText('Beekeeping')
  await expect(page.getByRole('main')).not.toContainText('More from your chats')
  await shot(page, 'map')

  await gear(page, 'Settings')
  const memory = page.getByRole('region', { name: 'Memory from your chats' })
  await expect(page.getByRole('radio', { name: 'Off', exact: true })).toBeChecked()
  await expect(memory).toContainText('does not use them')
  // Each topic is a dot with its subject. Pointing at one shows its lines and dims the rest.
  const dot = (name: string) => memory.getByRole('button', { name: new RegExp(`^${name}, \\d+ line`) }), told = memory.getByRole('region')
  await expect(memory.getByRole('button', { name: 'Subject B', exact: true })).toBeVisible()
  await dot('Beekeeping').hover()
  await expect(told).toContainText('They i forgot the smoker')
  await expect(dot('Scaling')).toHaveCSS('opacity', '0.22')
  await page.mouse.move(2, 2)
  await expect(told).toHaveCount(0)
  // A press keeps them, so that they can be changed.
  await dot('Beekeeping').click()
  await page.mouse.move(2, 2)
  await told.getByRole('button', { name: /^Forget They i forgot/ }).click()
  await expect(dot('Beekeeping')).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(dot('Beekeeping')).toBeVisible()
  // Looked for by what is in its lines, and opened with the keys alone.
  await memory.getByLabel('Search memory').fill('median')
  await expect(memory.getByRole('status')).toHaveText('1 topic')
  await expect(dot('Beekeeping')).toHaveCSS('opacity', '0.22')
  await page.keyboard.press('Enter')
  await expect(dot('Scaling')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(told).toContainText('I mix up mean and median')
  await told.getByRole('button', { name: 'I mix up mean and median', exact: true }).click()
  await told.getByRole('textbox').fill('I still mix them up')
  await page.keyboard.press('Enter')
  await expect(told).toContainText('I still mix them up')
  await shot(page, 'settings')
  await page.keyboard.press('Escape')
  await expect(told).toHaveCount(0)
  await memory.getByLabel('Search memory').fill('')
  // One subject by itself, and all of them again.
  await memory.getByRole('button', { name: 'Subject S', exact: true }).click()
  await expect(dot('Beekeeping')).toHaveCount(0)
  await memory.getByRole('button', { name: 'All subjects' }).click()
  // From dot to dot with the arrows.
  await dot('Scaling').focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowLeft')
  await expect(memory.locator('.spot:focus')).toHaveCount(1)
  await page.getByRole('radio', { name: 'On', exact: true }).click()
  await expect(page.getByRole('radio', { name: 'On', exact: true })).toBeChecked()
  await expect(memory).toContainText('uses these lines')
  await page.reload()
  await expect(page.getByRole('radio', { name: 'On', exact: true })).toBeChecked()
  // Back to the chat it came from.
  await dot('Scaling').click()
  await memory.getByTitle(/^Open the chat/).first().click()
  await expect(page.locator('body')).toContainText('i mixed up mean and median')
})
