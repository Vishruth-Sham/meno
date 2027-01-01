import type { Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { expect } from '@playwright/test'
import { add, test, type Meno } from './meno.ts'

const on = async (meno: Meno) => { await meno.stop(); const r = spawnSync('node', ['--import', 'tsx', 'server/tool.ts', 'traces', 'on', meno.root], { encoding: 'utf8' }); if (r.status) throw new Error(r.stderr); await meno.start() }
const say = async (p: Page, words: string) => { await p.getByLabel('Ask Meno').fill(words); await p.keyboard.press('Enter') }
const trace = (p: Page) => p.getByRole('region', { name: 'Trace' })
const gearOf = (p: Page) => p.locator('nav .rail').getByRole('button', { name: /^Settings/ })
/** A new chat with something said in it. */
const chat = async (p: Page, meno: Meno, words = 'why is the sky blue?') => { await p.goto(meno.url); await add(p, 'Chat'); await say(p, words); await expect(p.getByRole('group', { name: 'Meno' })).toContainText('Pretend answer') }

test('with the flag off there is no hint of it', async ({ page: p, meno }) => {
  await chat(p, meno)
  await expect(p.getByRole('button', { name: 'Remove' })).toBeAttached()
  await expect(p.getByRole('button', { name: 'Trace' })).toHaveCount(0)
  await gearOf(p).click()
  await expect(p.getByRole('menuitem')).toHaveText(['Settings', 'Docs', 'Trash'])
  await expect(p.getByText(/trace/i)).toHaveCount(0)
  expect(fs.existsSync(path.join(meno.root, 'traces.db'))).toBe(false)
})
test('a trace opens beside the chat, over what is there, goes wide, and closes', async ({ page: p, meno }) => {
  await on(meno)
  await chat(p, meno)
  await p.getByRole('button', { name: 'Trace', exact: true }).click()
  const t = trace(p)
  await expect(t.locator('.stat')).toContainText(/total.*to first token of reply.* in.* out/)
  await t.locator('.span.gen').last().click()
  await expect(t.getByRole('button', { name: 'Context', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await t.getByRole('button', { name: /^user_message/ }).click()
  await expect(t.locator('.body pre')).toContainText('why is the sky blue?')
  await t.getByRole('button', { name: 'Output', exact: true }).click()
  await expect(t.locator('.body pre')).toContainText('Pretend answer to: why is the sky blue?')
  await t.getByRole('button', { name: 'Raw', exact: true }).click()
  await expect(t.locator('.body pre')).toContainText('"to": "Agent SDK"')
  await t.getByRole('button', { name: 'Full width' }).click()
  await expect(p.getByLabel('Ask Meno')).toBeHidden()
  await t.getByRole('button', { name: 'Beside chat' }).click()
  await expect(p.getByLabel('Ask Meno')).toBeVisible()
  await t.getByRole('button', { name: 'Close' }).click()
  await expect(t).toHaveCount(0)
  await p.getByRole('button', { name: 'Trace', exact: true }).click()
  await p.getByRole('button', { name: 'Trace', exact: true }).click()
  await expect(t).toHaveCount(0)
})
test('it grows while Meno answers, and what was tried again is in it', async ({ page: p, meno }) => {
  await on(meno)
  await chat(p, meno)
  await say(p, 'is it OVERLOADED now?')
  await expect(p.getByRole('button', { name: 'Trace', exact: true })).toHaveCount(2)
  await p.getByRole('button', { name: 'Trace', exact: true }).last().click()
  const t = trace(p)
  await expect(t.locator('.stat')).toContainText('running')
  await expect(t.locator('.span', { hasText: 'backoff' }).first()).toBeVisible()
  await expect(t.locator('.stat')).toContainText('2 retries (529)', { timeout: 15_000 })
  await expect(t.locator('.stat')).toContainText('total')
  await t.locator('.span', { hasText: 'attempt 1' }).click()
  await expect(t.locator('.body pre')).toContainText('"error_status": 529')
})
test('the list: found from the gear, filtered, searched, opened, and back', async ({ page: p, meno }) => {
  await on(meno)
  await chat(p, meno)
  await gearOf(p).click()
  await p.getByRole('menuitem', { name: 'Traces' }).click()
  await expect(p.getByRole('button', { name: 'why is the sky blue?' })).toBeVisible()
  await p.getByRole('button', { name: 'Background', exact: true }).click()
  await expect(p.getByRole('button', { name: 'Name chat' })).toBeVisible()
  await expect(p.getByRole('button', { name: 'why is the sky blue?' })).toHaveCount(0)
  await p.getByRole('button', { name: 'All', exact: true }).click()
  await p.getByLabel('Search traces').fill('SKY')
  await p.getByRole('button', { name: 'why is the sky blue?' }).click()
  await expect(p.locator('.tv .stat')).toContainText('total')
  await expect(p.locator('.where-at')).toContainText('why is the sky blue?')
  await p.reload()
  await expect(p.locator('.tv .stat')).toContainText('total')
  await p.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(p.getByLabel('Search traces')).toBeVisible()
})
test('in a narrow window it has all of it', async ({ page: p, meno }) => {
  await on(meno)
  await p.setViewportSize({ width: 700, height: 800 })
  await chat(p, meno)
  // The list of chats lies over it there, so it goes when one is opened.
  await p.locator('nav .rail').getByRole('button', { name: /^Chats/ }).click()
  await expect(p.locator('nav .side')).toBeVisible()
  await p.getByRole('button', { name: 'Trace', exact: true }).evaluate((el: HTMLElement) => el.click())
  await expect(p.locator('nav .side')).toHaveCount(0)
  await expect(trace(p).locator('.stat')).toContainText('total')
  await expect(p.getByLabel('Ask Meno')).toBeHidden()
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(700)
})
