import { expect } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from './meno.ts'

test('files dropped on the window become pages, and one step takes them back', async ({ page, meno }) => {
  await page.goto(meno.url)
  const drop = (names: Record<string, string>) => page.evaluate((all) => {
    const data = new DataTransfer()
    for (const [name, text] of Object.entries(all)) data.items.add(new File([text], name))
    document.querySelector('main')!.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }))
  }, names)
  await drop({ 'Vectors.md': '# Vectors\n\nadd them', 'more.txt': 'plain' })
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Vectors')
  await expect.poll(() => meno.titles()).toEqual(['', 'Vectors', 'more'])
  expect(meno.text('Vectors')).toBe('add them')
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => meno.titles()).toEqual([''])
  await drop({ 'photo.png': 'x' })
  await expect(page.getByText('Only Markdown and text files can be brought in.')).toBeVisible()
})

test('a folder dropped on the window comes in with what is in it', async ({ page, meno }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-drop-')), math = path.join(dir, 'Math')
  fs.mkdirSync(path.join(math, 'Deep'), { recursive: true })
  for (const [f, text] of [['Vectors.md', 'add'], ['Deep/Norms.md', 'length'], ['.hidden.md', 'no'], ['pic.png', 'no']] as const) fs.writeFileSync(path.join(math, f), text)
  await page.goto(meno.url)
  await expect(page.getByLabel('Title', { exact: true })).toBeVisible()
  const cdp = await page.context().newCDPSession(page)
  await page.evaluate(() => { window.addEventListener('drop', () => { document.documentElement.dataset.dropped = '1' }, true) })
  // While the page is still moving under the pointer the browser gives the drop to nobody, and a person would do it again.
  await expect(async () => {
    for (const type of ['dragEnter', 'dragOver', 'drop'] as const) await cdp.send('Input.dispatchDragEvent', { type, x: 700, y: 400, data: { items: [], files: [math], dragOperationsMask: 1 } })
    await expect(page.locator('html')).toHaveAttribute('data-dropped', '1', { timeout: 300 })
  }).toPass()
  await expect.poll(() => meno.titles()).toEqual(['', 'Math'])
  expect(meno.rows<{ title: string }>("select title from page where parent is not null order by title").map((r) => r.title)).toEqual(['Deep', 'Norms', 'Vectors'])
  expect(meno.text('Norms')).toBe('length')
  fs.rmSync(dir, { recursive: true, force: true })
})
