import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { openPage, test } from './meno.ts'

const F = '```'
const para = 'Some words that stand between the figures and go on for a while, so that there is a page to read. '.repeat(4)
const figures = [
  `${F}plot\n${JSON.stringify({ title: 'Short names', bars: [{ name: 'a', value: 3 }, { name: 'b', value: 5 }] })}\n${F}`,
  `${F}plot\n${JSON.stringify({ title: 'Long names', x: 'Step', y: 'Milliseconds', bars: ['Look up the address', 'Connect to the server', 'Send the request', 'Build the page', 'Send the page back', 'Draw the page'].map((name, i) => ({ name, value: i * 10 })) })}\n${F}`,
  `${F}plot\n${JSON.stringify({ lines: [{ name: 'l', at: [[0, 0], [1, 2]] }], points: [{ name: 'p', at: [[0, 1], [1, 1]] }] })}\n${F}`,
  `${F}diagram\nbox a "One"\nbox b "Two"\na -> b\n${F}`,
  '| a | b |\n| --- | --- |\n| `x-y` | words |\n| z | more |',
]
const long = Array.from({ length: 4 }, (_, k) => figures.map((f, i) => `### Part ${k}${i}\n\n${para}\n\n${f}\n\n${F}python\nx = 1\nprint(x)\n${F}\n\n${F}output\n1\n${F}\n\n$$a = b$$\n\n- one\n- two\n  ${F}python\n  def f():\n      return 1\n  ${F}\n`).join('\n')).join('\n')

/** How far the words on screen moved from frame to frame, beside how far they should have. */
async function wheel(page: Page, by: number) {
  return page.evaluate(async (by) => {
    const s = document.querySelector('.scroll')!, text = document.querySelector('.cm-content')!, off: number[] = []
    for (let still = 0; still < 5;) {
      const seen = [...text.children].map((e) => [e, e.getBoundingClientRect()] as const).filter(([, r]) => r.bottom > 0 && r.top < innerHeight && r.height)
      const was = s.scrollTop
      s.scrollTop += by
      const asked = s.scrollTop - was
      for (let k = 0; k < 2; k++) await new Promise((r) => requestAnimationFrame(r))
      still = asked ? 0 : still + 1
      const moved = seen.filter(([e]) => e.isConnected).map(([e, r]) => Math.abs(e.getBoundingClientRect().top - r.top + asked))
      off.push(moved.length ? Math.min(...moved) : 9999)
    }
    return Math.max(...off)
  }, by)
}
test('the page stays where it is while charts, diagrams, code and tables go by', async ({ page, meno }) => {
  await meno.put('Long', long)
  await page.goto(meno.url)
  await openPage(page, 'Long')
  await expect(page.locator('.cm-content')).toContainText('Part 00')
  expect(await wheel(page, 90)).toBeLessThan(3)
  await expect(page.locator('.cm-content')).toContainText('Part 34')
  expect(await wheel(page, -90)).toBeLessThan(3)
  expect(await page.locator('.scroll').evaluate((s) => s.scrollTop)).toBe(0)
})
test('code says what it is written in, is copied with a press, and shows its marks only while it is typed in', async ({ page, meno, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await meno.put('Code', `Before.\n\n${F}python\ndef go():\n    return "a" # b\n${F}\n\nAfter.`)
  await page.goto(meno.url)
  await openPage(page, 'Code')
  const text = page.locator('.cm-content')
  await expect(text.locator('.md-code-head')).toContainText('Python')
  await expect(text.locator('.md-ink-word')).toHaveText(['def', 'return'])
  await expect(text).not.toContainText(F)
  await text.getByRole('button', { name: 'Copy code' }).click()
  await expect(text.locator('.md-code-head')).toContainText('Copied')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('def go():\n    return "a" # b')
  await page.locator('.md-fence', { hasText: 'return' }).click()
  await expect(text).toContainText(`${F}python`)
  await page.keyboard.press('End')
  await page.keyboard.type('!')
  await expect.poll(() => meno.text('Code')).toBe(`Before.\n\n${F}python\ndef go():\n    return "a" # b!\n${F}\n\nAfter.`)
})
test('a list stands in, its second line under its words, and long names of bars are read whole', async ({ page, meno }) => {
  await meno.put('Look', `- ${para}\n  - inside\n\n1. first\n\nIt costs \\$5.\n\n${figures[1]}\n\nLast.`)
  await page.goto(meno.url)
  await openPage(page, 'Look')
  const text = page.locator('.cm-content')
  await expect(text).toContainText('It costs $5.')
  await expect(text.locator('.plot svg text', { hasText: 'Send the page back' })).toHaveCount(1)
  const lefts = await text.locator('.md-item').first().evaluate((l) => {
    const r = document.createRange(); r.selectNodeContents(l)
    const words = [...l.childNodes].find((n) => n.textContent?.includes('Some words'))!; r.selectNodeContents(words)
    return [...r.getClientRects()].map((x) => Math.round(x.left))
  })
  expect(lefts.length).toBeGreaterThan(2)
  // The first begins with the blank after the dot.
  expect(new Set(lefts.slice(1)).size).toBe(1)
  expect(lefts[1]! - (await text.boundingBox())!.x).toBeCloseTo(24, 0)
})
test('what is read stays under the eyes while something is written above it and below it', async ({ page, meno }) => {
  await meno.put('Grows', `# Grows\n\n*0 of 9 are written.*\n\n${long}`)
  await page.goto(meno.url)
  await openPage(page, 'Grows')
  await expect(page.locator('.cm-content')).toContainText('Part 00')
  await page.locator('.scroll').evaluate(async (s) => { while (s.scrollTop < 3000) { s.scrollTop += 200; await new Promise((r) => requestAnimationFrame(r)) } })
  await page.waitForTimeout(300)
  const at = () => page.evaluate(() => { const l = [...document.querySelectorAll('.cm-content > .cm-line')].map((e) => [e.textContent, e.getBoundingClientRect().top] as const).find(([t, y]) => y > 100 && /^Part/.test(t ?? '')); return l ? { words: l[0], y: l[1] } : null })
  const was = (await at())!
  await meno.put('Grows', (t) => `${t.replace('*0 of 9 are written.*', '*1 of 9 is written.*\n\nA line that was not there.')}\n\nThe newest words.`)
  await page.waitForTimeout(500)
  const now = (await at())!
  expect(now.words).toBe(was.words)
  expect(Math.abs(now.y - was.y)).toBeLessThan(2)
  await page.locator('.scroll').evaluate((s) => s.scrollTo(0, 0))
  await expect(page.locator('.cm-content')).toContainText('A line that was not there.')
})
test('the words of a list stay where they are when the cursor comes to them, and what is typed after a list is not in it', async ({ page, meno }) => {
  await meno.put('Lists', 'Top\n\n- a one\n  - b one\n    - c one\n\n9. nine\n10. ten\n\nend')
  await page.goto(meno.url)
  await openPage(page, 'Lists')
  const lefts = () => page.locator('.cm-content').evaluate((c) => [...c.querySelectorAll('.cm-line')].flatMap((l) => {
    const w = document.createTreeWalker(l, NodeFilter.SHOW_TEXT)
    for (let n = w.nextNode(); n; n = w.nextNode()) { const i = n.textContent!.search(/[a-z]/i); if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1); return [r.getBoundingClientRect().left] } }
    return []
  }))
  await page.locator('.cm-line', { hasText: 'Top' }).click()
  const was = await lefts()
  expect(was[4]).toBeCloseTo(was[5]!, 0)
  for (let i = 0; i < 9; i++) { await page.keyboard.press('ArrowDown'); (await lefts()).forEach((x, k) => expect(Math.abs(x - was[k]!)).toBeLessThan(1)) }
  await page.locator('.cm-line', { hasText: 'end' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type('\n\n- a\nb\n\nplain')
  await expect.poll(() => meno.text('Lists')).toMatch(/- a\n- b\n\n?plain$/)
  expect((await lefts()).at(-1)).toBeCloseTo(was[0]!, 0)
})

test('code in a list looks like other code, is copied without its place, and stays in the list when it is typed in', async ({ page, meno, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const code = (more = '') => `Top.\n\n- a\n\n  ${F}python\n  def go():\n      return "$a and $b"${more}\n  ${F}\n\n- b`
  await meno.put('Inside', code())
  await page.goto(meno.url)
  await openPage(page, 'Inside')
  const text = page.locator('.cm-content')
  await expect(text.locator('.md-code-head')).toContainText('Python')
  await expect(text.locator('.md-ink-word')).toHaveText(['def', 'return'])
  await expect(text).not.toContainText(F)
  const left = (words: string) => text.locator('.md-fence', { hasText: words }).evaluate((l) => { const r = document.createRange(), w = document.createTreeWalker(l, NodeFilter.SHOW_TEXT); let n = w.nextNode()!; while (!n.textContent!.trim()) n = w.nextNode()!; const i = n.textContent!.search(/\S/); r.setStart(n, i); r.setEnd(n, i + 1); return r.getBoundingClientRect().left })
  const was = await left('def')
  await text.getByRole('button', { name: 'Copy code' }).click()
  await expect(text.locator('.md-code-head')).toContainText('Copied')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('def go():\n    return "$a and $b"')
  await page.locator('.md-fence', { hasText: 'return' }).click()
  await expect(text).toContainText(`${F}python`)
  expect(Math.abs((await left('def')) - was)).toBeLessThan(1)
  await page.keyboard.press('End')
  await page.keyboard.type('\nx = 1')
  await expect.poll(() => meno.text('Inside')).toBe(code('\n      x = 1'))
})

test('what is typed, pasted or taken away in code in a list never brings it out of the list', async ({ page, meno, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await meno.put('Kept', `- a\n  ${F}py\n  x = 1\n\n  z = 3\n  ${F}\n- b\n\nend`)
  await page.goto(meno.url)
  await openPage(page, 'Kept')
  const text = page.locator('.cm-content'), is = (code: string) => expect.poll(() => meno.text('Kept')).toBe(`- a\n  ${F}py\n${code}\n  ${F}\n- b\n\nend`)
  await text.locator('.md-fence').nth(1).click()
  await page.keyboard.type('qr')
  await is('  x = 1\n  qr\n  z = 3')
  await page.evaluate(() => navigator.clipboard.writeText('if a:\n    b'))
  await page.keyboard.press('ControlOrMeta+v')
  await is('  x = 1\n  qrif a:\n      b\n  z = 3')
  await page.locator('.md-fence', { hasText: 'z = 3' }).click()
  await page.keyboard.press('Home')
  await page.keyboard.type('y')
  await is('  x = 1\n  qrif a:\n      b\n  yz = 3')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  await is('  x = 1\n  qrif a:\n      bz = 3')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(text.locator('.md-fence', { hasText: /^\s*b$/ })).toHaveCount(1)
})
test('the mark that ends a block of code goes under the one that began it', async ({ page, meno }) => {
  await meno.put('Ends', 'Top')
  await page.goto(meno.url)
  await openPage(page, 'Ends')
  await page.locator('.cm-line', { hasText: 'Top' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(`\n\n${F}py\nif x:\n    y = 2\n${F}`)
  await expect.poll(() => meno.text('Ends')).toBe(`Top\n\n${F}py\nif x:\n    y = 2\n${F}`)
})
