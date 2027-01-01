/** Answers in Preview, with a stand-in for the helper, so that nothing looks at anybody's Preview. Neither window is ever on the screen. */
import { expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { gear } from '../e2e/meno.ts'
import { test, type Mac } from './mac.ts'

type Lights = { menoApp: { lights: { ask(): void; dot: { getBounds(): { x: number; y: number } } | null; pop: { getBounds(): { x: number; y: number; width: number; height: number } } | null; shown: object | null; mark: object | null; state: object } } }
const at = (mac: Mac, name: string) => path.join(mac.dir, name)
const PAGES = [{ n: 3, text: 'Attention(Q, K, V) is defined in (1). It gives each word a weighted mean of all the others.' }, { n: 4, text: 'Without the scaling in (1), the softmax saturates. Its slope is then close to nothing, and learning stops.' }]
const MARK = { is: 'mark', text: 'the softmax saturates', path: '/Users/nobody/Papers/Attention notes.pdf', title: 'Attention notes.pdf – Page 4 of 6', window: { x: 0, y: 0, w: 900, h: 700 }, view: { x: 0, y: 50, w: 900, h: 650 }, at: { x: 420, y: 300 }, page: 3, sheet: { x: 100, y: 60, w: 500, h: 700 }, asked: false }
const env = (mac: Mac) => ({ MENO_HELPER: path.join(import.meta.dirname, 'helper.mjs'), MENO_SAYS: at(mac, 'says'), MENO_HEARD: at(mac, 'heard'), MENO_PDF: JSON.stringify(PAGES) })
const says = (mac: Mac, ...all: object[]) => fs.appendFileSync(at(mac, 'says'), all.map((o) => `${JSON.stringify(o)}\n`).join(''))
const heard = (mac: Mac): { do: string }[] => (fs.existsSync(at(mac, 'heard')) ? fs.readFileSync(at(mac, 'heard'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as { do: string }) : [])
const lights = <T>(mac: Mac, fn: (l: Lights['menoApp']['lights']) => T): Promise<T> => mac.app.evaluate((_, f) => (new Function('l', `return (${f})(l)`) as (l: unknown) => T)((globalThis as unknown as Lights).menoApp.lights), fn.toString())
const popup = async (mac: Mac): Promise<Page> => { let p: Page | undefined; await expect.poll(async () => { for (const w of mac.app.windows()) if (await w.evaluate(() => !!window.menoBeside).catch(() => false)) p = w; return !!p }).toBe(true); return p! }
/** Turned on in Settings, allowed by macOS, and Preview is in front. */
async function on(mac: Mac): Promise<Page> {
  const p = await mac.open(env(mac))
  await expect(p.getByRole('textbox', { name: 'Title' })).toBeVisible({ timeout: 20_000 })
  await gear(p, 'Settings')
  const row = p.getByRole('radiogroup', { name: 'Answer in Preview' })
  await expect(row.getByRole('radio', { name: 'Off' })).toBeChecked()
  await row.getByRole('radio', { name: 'On' }).click()
  await expect(p.getByText('Your Mac has to allow it first.')).toBeVisible()
  await expect.poll(() => heard(mac).map((o) => o.do)).toContain('allow')
  says(mac, { is: 'allowed', yes: true }, { is: 'front', yes: true })
  await expect(p.getByText('Your Mac has to allow it first.')).toHaveCount(0)
  return p
}
const asks = async (mac: Mac, more: object = {}) => { says(mac, { ...MARK, ...more }); await expect.poll(() => lights(mac, (l) => !!l.mark)).toBe(true); await lights(mac, (l) => l.ask()) }

test.afterEach(async ({ mac }, info) => { if (info.status !== info.expectedStatus) for (const w of mac.app.windows()) if (await w.evaluate(() => !!window.menoBeside).catch(() => false)) console.log('POPUP', JSON.stringify(await w.locator('body').innerText()), JSON.stringify(mac.rows('select data from turn')).slice(0, 700), JSON.stringify(heard(mac)).slice(0, 900)) })
test('a highlight is answered in the small window, goes on there, and is a chat in Meno with a way back to the PDF', async ({ mac }) => {
  const p = await on(mac)
  says(mac, MARK)
  await expect.poll(() => lights(mac, (l) => l.dot?.getBounds().x ?? 0)).toBe(424)
  // Nothing is read before it is asked for: macOS might ask them about the folder.
  expect(heard(mac).filter((o) => o.do === 'read')).toEqual([])
  await lights(mac, (l) => l.ask())
  const w = await popup(mac)
  await expect(w.getByText('Pretend meaning of: the softmax saturates').first()).toBeVisible()
  expect(heard(mac).find((o) => o.do === 'read')).toMatchObject({ near: [3], sure: true, path: MARK.path })
  await w.getByRole('textbox', { name: 'Ask Meno' }).fill('why the square root?')
  await w.keyboard.press('Enter')
  await expect(w.getByText('Pretend answer to: why the square root?').first()).toBeVisible()
  await expect(w.getByText('why the square root?', { exact: true })).toBeVisible()
  if (process.env.SHOT) await w.screenshot({ path: `${process.env.SHOT}/pop.png` })
  await w.getByRole('button', { name: 'Open in Meno' }).click()
  await expect(p.getByRole('button', { name: 'Attention notes.pdf, page 4' })).toBeVisible()
  await expect(p.locator('.quoted blockquote')).toHaveText('the softmax saturates')
  await expect(p.getByText('Pretend answer to: why the square root?').first()).toBeVisible()
  if (process.env.SHOT) await p.screenshot({ path: `${process.env.SHOT}/chat.png` })
  expect(await lights(mac, (l) => l.shown)).toBeNull()
  // The next one of the same folder is read as soon as it is highlighted.
  says(mac, { ...MARK, text: 'is defined in (1)' })
  await expect.poll(() => heard(mac).filter((o) => o.do === 'read').length).toBe(2)
})

test('the answer does not wait for pages that are slow, and does without those it may not read', async ({ mac }) => {
  await on(mac)
  says(mac, { slow: 4000 })
  await asks(mac)
  const w = await popup(mac)
  await expect(w.getByText('Pretend meaning of: the softmax saturates').first()).toBeVisible({ timeout: 3500 })
  await expect(w.getByText('Meno could not read the pages in time')).toBeVisible()
  const page = () => mac.rows<{ data: string }>('select data from turn').map((r) => (JSON.parse(r.data) as { bits?: { page?: number | null }[] }).bits?.[0]?.page).find((x) => x !== undefined)
  expect(page()).toBeNull()
  await expect.poll(page, { timeout: 6000 }).toBe(4)
  says(mac, { slow: 0 }, { shut: true })
  await asks(mac, { text: 'another one', path: '/Users/nobody/Shut/b.pdf' })
  await expect(w.getByText('Pretend meaning of: another one').first()).toBeVisible()
  await expect(w.getByText('it went by your selection alone')).toBeVisible()
  await expect(w.getByText('the softmax saturates')).toHaveCount(0)
})

test('when macOS does not allow it, that is said beside Preview, once, and goes away when it does', async ({ mac }) => {
  await on(mac)
  says(mac, { is: 'allowed', yes: false }, { is: 'front', yes: true })
  const w = await popup(mac)
  await expect(w.getByText('your Mac is blocking it')).toBeVisible({ timeout: 6000 })
  await expect(w.getByRole('textbox', { name: 'Ask Meno' })).toBeHidden()
  if (process.env.SHOT) await w.screenshot({ path: `${process.env.SHOT}/blocked.png` })
  const asked = heard(mac).filter((o) => o.do === 'allow').length
  await w.getByRole('button', { name: 'Open System Settings' }).click()
  await expect.poll(() => heard(mac).filter((o) => o.do === 'allow').length).toBe(asked + 1)
  says(mac, { is: 'allowed', yes: true })
  await expect.poll(() => lights(mac, (l) => (l as unknown as { note: boolean }).note)).toBe(false)
  await asks(mac)
  await expect(w.getByText('Pretend meaning of: the softmax saturates').first()).toBeVisible()
  await expect(w.getByText('your Mac is blocking it')).toHaveCount(0)
})

test('off is off, and what macOS takes back is asked for again', async ({ mac }) => {
  const p = await on(mac)
  says(mac, { is: 'allowed', yes: false })
  await expect(p.getByText('Your Mac has to allow it first.')).toBeVisible()
  says(mac, { is: 'allowed', yes: true })
  await p.getByRole('radiogroup', { name: 'Answer in Preview' }).getByRole('radio', { name: 'Off' }).click()
  await expect.poll(() => lights(mac, (l) => l.pop === null && l.dot === null)).toBe(true)
  await expect.poll(() => fs.readFileSync(path.join(mac.dir, 'window/meno.json'), 'utf8')).toContain('"preview":false')
  expect(fs.existsSync(path.join(mac.dir, 'window/highlights.sock'))).toBe(false)
})

test('reading notes: tags under an answer, a question that comes back, and the notes on their own page', async ({ mac }) => {
  const p = await on(mac), home = `${mac.root}.home`, wait = async (n: number) => { fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(path.join(home, 'later'), String(n)); await p.waitForTimeout(50) }
  const shot = async (w: Page, name: string) => { if (process.env.SHOT) await w.screenshot({ path: `${process.env.SHOT}/${name}.png` }) }
  const row = p.getByRole('radiogroup', { name: 'Reading notes' }), notes = p.getByRole('region', { name: 'Reading notes' })
  await expect(row.getByRole('radio', { name: 'Off' })).toBeChecked()
  await expect(notes).toContainText('the pages around your highlight only')
  await shot(p, 'notes-off')
  await row.getByRole('radio', { name: 'On' }).click()
  await expect(notes).toContainText('Nothing yet')
  await asks(mac)
  const w = await popup(mac)
  await expect(w.getByText('Pretend meaning of: the softmax saturates').first()).toBeVisible()
  await expect(w.locator('.used, .before')).toHaveCount(0)
  // The PDF comes up in Settings by itself.
  await expect(notes.getByRole('button', { name: /^Attention notes.pdf 30 pages/ })).toBeVisible()
  await expect.poll(() => mac.rows("select 1 from book_line where line like 'what the%'").length).toBe(1)
  await expect.poll(() => mac.rows("select 1 from book_line where kind = 'book'").length).toBe(1)
  await shot(p, 'notes-on')

  // Later, near the same spot: what was asked there, and what the new answer goes by.
  await wait(3)
  await asks(mac, { text: 'Without the scaling' })
  await expect(w.getByText('Pretend meaning of: Without the scaling').first()).toBeVisible()
  await expect(w.getByRole('button', { name: /You asked here before · / })).toContainText('what the softmax saturates means')
  await expect(w.locator('.used button').first()).toBeVisible()
  await expect(w.getByText('NOTES')).toHaveCount(0)
  await shot(w, 'notes-pop')
  await w.locator('.used button').first().click()
  await expect.poll(() => (fs.existsSync(path.join(home, 'shown')) ? fs.readFileSync(path.join(home, 'shown'), 'utf8') : '')).toContain('/Users/nobody/Papers/Attention notes.pdf')
  expect(await lights(mac, (l) => !!l.shown)).toBe(true)

  // The very same again: the answer of then, at once, and a new one when they want it.
  await wait(6)
  await asks(mac)
  await expect(w.getByRole('button', { name: /^Your answer from / })).toBeVisible()
  await expect(w.getByText('Pretend meaning of: the softmax saturates').first()).toBeVisible()
  await shot(w, 'notes-saved')
  await w.getByRole('button', { name: 'Ask again' }).click()
  await expect(w.getByRole('button', { name: 'Ask again' })).toHaveCount(0)
  await expect(w.getByText('Pretend meaning of: the softmax saturates').first()).toBeVisible()

  // In Meno: the chat, the chats under the PDF, and its notes.
  await w.getByRole('button', { name: 'Open in Meno' }).click()
  await expect(p.locator('.quoted blockquote').first()).toHaveText('the softmax saturates')
  await shot(p, 'notes-chat')
  await p.locator('.path').getByRole('button', { name: 'Chats' }).click()
  await shot(p, 'notes-chats')
  await p.getByRole('main').getByRole('button', { name: 'Attention notes.pdf', exact: true }).click()
  await expect(p.getByRole('heading', { name: 'Attention notes.pdf' })).toBeVisible()
  await expect(p.getByText('30 pages')).toBeVisible()
  await expect(p.locator('.path')).toContainText('Reading notes')
  await shot(p, 'notes-page')
  const line = p.locator('.book-notes li').first(), was = (await line.locator('.words').textContent())!
  await line.locator('.words').click()
  await p.keyboard.press('ControlOrMeta+A')
  await p.keyboard.type('Put right by hand')
  await p.keyboard.press('Enter')
  await expect(line).toContainText('Put right by hand')
  await p.getByRole('button', { name: 'Undo' }).click()
  await expect(line).toContainText(was)
  const n = await p.locator('.book-notes li').count()
  await line.hover()
  await line.getByRole('button', { name: /^Forget / }).click()
  await expect(p.locator('.book-notes li')).toHaveCount(n - 1)
  await p.reload()
  await expect(p.getByRole('heading', { name: 'Attention notes.pdf' })).toBeVisible()
  await p.getByRole('button', { name: 'Forget this book' }).click()
  await expect(notes).toContainText('Nothing yet')
  await p.getByRole('button', { name: 'Undo' }).click()
  await expect(notes.getByRole('button', { name: /^Attention notes.pdf / })).toBeVisible()
  // Off, the chats are one list again.
  await row.getByRole('radio', { name: 'Off' }).click()
  await expect(notes).toContainText('kept, but not used')
})
