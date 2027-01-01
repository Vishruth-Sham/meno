import { expect } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { add, gear, test } from './meno.ts'

test('a lesson that begins on the credits goes on without them, and Settings says nothing about it', async ({ page, meno }) => {
  const dir = `${meno.root}.credits`, put = (f: string, t: string) => fs.writeFileSync(path.join(dir, f), t)
  await meno.stop()
  fs.mkdirSync(dir)
  put('credits.json', JSON.stringify({ amount: 50 }))
  meno.credits = dir
  await meno.start()
  try {
    await page.goto(meno.url)
    const asked = () => { try { return fs.readFileSync(path.join(dir, 'asked.log'), 'utf8') } catch { return '' } }
    await add(page, 'Chat')
    await page.getByLabel('Ask Meno').fill('make a lesson on decision trees')
    await page.keyboard.press('Enter')
    const end = page.locator('.outline-end')
    // Nothing is asked first, because it costs nothing.
    await expect(end).not.toContainText('money')
    await end.getByRole('button', { name: 'Write' }).click()
    await expect.poll(asked).toContain('api ')
    put('mood', 'empty')
    await expect.poll(asked).toMatch(/plan (?!fetch)/)
    const text = () => meno.rows<{ body: string }>("select body from page where title = 'Decision trees'")[0]?.body ?? ''
    for (const t of ['The idea', 'Where people trip', 'In real work']) await expect.poll(() => text().split(`## ${t}\n`).length, { timeout: 20_000 }).toBe(2)
    await gear(page, 'Settings')
    await expect(page.getByRole('heading', { name: 'Background' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Lessons' })).toHaveCount(0)
    await expect(page.locator('main')).not.toContainText('credits')
    if (process.env['SHOT_PAYS']) await page.screenshot({ path: process.env['SHOT_PAYS'] })
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
