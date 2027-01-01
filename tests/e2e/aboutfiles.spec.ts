/** Files about them, in Settings: added, opened, replaced, thrown away, found, and used by Chat. */
import path from 'node:path'
import { expect, type Page } from '@playwright/test'
import { gear, test } from './meno.ts'
import { pdf } from '../pdfs.ts'

const settings = async (page: Page) => { await gear(page, 'Settings'); await expect(page.getByRole('heading', { name: 'Files about you' })).toBeVisible() }
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) }) }

test('a file is added, read, opened, replaced, thrown away and brought back', async ({ page, meno }) => {
  await page.goto(meno.url)
  await settings(page)
  const files = page.getByRole('region', { name: 'Files about you' }), you = page.getByRole('region', { name: 'You', exact: true })
  const pick = files.getByLabel('Choose a file')
  await pick.setInputFiles({ name: 'Projects.pdf', mimeType: 'application/pdf', buffer: pdf([['Experience', '* Gardener at Finch since 2023', '* Works in Python'], ['Skills', 'SQL and Spark']]) })
  await expect(files.getByText('Added 2 lines to About you from Projects.pdf.')).toBeVisible()
  await expect(files.getByText('PDF · 2 pages · today')).toBeVisible()
  await expect(you.getByRole('button', { name: 'Projects.pdf' })).toHaveCount(2)
  await shot(page, 'files-added')
  await files.getByRole('button', { name: 'More for Projects.pdf' }).click()
  await expect(page.getByRole('menuitem')).toHaveText(['Open', 'Original', 'Show in Finder', 'Replace', 'Delete'])
  await shot(page, 'files-menu')
  await page.keyboard.press('Escape')
  // Opened from a line, and back.
  await you.getByRole('button', { name: 'Projects.pdf' }).first().click()
  await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Page 2' })).toBeVisible()
  await expect(page.getByText('SQL and Spark')).toBeVisible()
  await expect(page.getByLabel('Ask Meno')).toHaveCount(0)
  await page.getByRole('button', { name: 'Original' }).click()
  await shot(page, 'files-open')
  await page.getByRole('button', { name: 'About you' }).click()
  // A newer one.
  await files.getByRole('button', { name: 'More for Projects.pdf' }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'Replace' }).click()
  await (await chooser).setFiles({ name: 'Projects.pdf', mimeType: 'application/pdf', buffer: pdf([['* Gardener at Larch since 2026', '* Works in Python']]) })
  await expect(files.getByText('Changed 1 line in About you from the new Projects.pdf.')).toBeVisible()
  await expect(you.getByRole('button', { name: 'Gardener at Larch since 2026', exact: true })).toBeVisible()
  await expect(files.getByText('replaced today')).toBeVisible()
  // Thrown away, with a way back.
  const away = async () => { await files.getByRole('button', { name: 'More for Projects.pdf' }).click(); await page.getByRole('menuitem', { name: 'Delete' }).click(); await expect(page.getByText('Projects.pdf is in the trash.')).toBeVisible() }
  await away()
  await expect(files.getByRole('listitem')).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(files.getByRole('listitem')).toHaveCount(1)
  await away()
  await gear(page, 'Trash')
  await page.getByRole('button', { name: 'Delete Projects.pdf forever' }).click()
  await shot(page, 'files-forever')
  await page.getByRole('button', { name: 'Yes, delete Projects.pdf forever' }).click()
  await expect(page.getByText('Projects.pdf', { exact: true })).toHaveCount(0)
  await settings(page)
  await expect(you.getByRole('button', { name: 'Gardener at Larch since 2026', exact: true })).toBeVisible()
})

test('files dropped on Settings are files about them, a wrong one is refused, and a scan is read when asked', async ({ page, meno }) => {
  await page.goto(meno.url)
  await settings(page)
  const files = page.getByRole('region', { name: 'Files about you' })
  const drop = (name: string, text: string) => page.evaluate(([name, text]) => { const d = new DataTransfer(); d.items.add(new File([text!], name!)); document.querySelector('main')!.dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true })) }, [name, text])
  await drop('Payouts.md', '* Built the payouts queue')
  await expect(files.getByText('Added 1 line to About you from Payouts.md.')).toBeVisible()
  await drop('sheet.numbers', 'x')
  await expect(page.getByText('Meno can read PDF, Word, Markdown and text files.')).toBeVisible()
  // Dropped together, the good one comes in and the wrong one is still said to be wrong.
  await page.evaluate(() => { const d = new DataTransfer(); d.items.add(new File(['x'], 'pic.png')); d.items.add(new File(['* Three things'], 'Three.md')); document.querySelector('main')!.dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true })) })
  await expect(files.getByText('Added 1 line to About you from Three.md.')).toBeVisible()
  await expect(files.getByRole('alert')).toHaveText('Meno can read PDF, Word, Markdown and text files.')
  await expect(files.getByRole('listitem')).toHaveCount(2)
  await files.getByLabel('Choose a file').setInputFiles({ name: 'Scan.pdf', mimeType: 'application/pdf', buffer: pdf(['picture']) })
  await expect(files.getByText('no text in it')).toBeVisible()
  await shot(page, 'files-scan')
  await files.getByRole('button', { name: 'Read with Claude' }).click()
  await expect(files.getByText('Added 1 line to About you from Scan.pdf.')).toBeVisible()
  // In Search, marked as a file.
  await page.keyboard.press('Meta+k')
  await page.getByLabel('Search', { exact: true }).last().fill('payouts')
  await page.getByRole('list', { name: 'Found' }).getByRole('button', { name: /Payouts\.md · File/ }).first().click()
  await expect(page.getByRole('heading', { name: 'Payouts', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.getByRole('list', { name: 'Found' })).toBeVisible()
})
