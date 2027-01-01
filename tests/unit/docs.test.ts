import fs from 'node:fs'
import { expect, test } from 'vitest'
import { github } from '../../guide/github.ts'
import { around, findDocs, readDocs } from '../../guide/read.ts'

const md = fs.readFileSync('guide/pages.md', 'utf8'), sizes = JSON.parse(fs.readFileSync('guide/img/sizes.json', 'utf8')) as Record<string, number[]>
const read = (text: string, site = false) => { const seen: string[] = []; return { ...readDocs(text, (name) => { seen.push(name); return `<img ${name}>` }, site), seen } }

test('every picture of the docs is there, light and dark, and every link goes somewhere', () => {
  const { docs, seen } = read(md, true), ids = docs.flatMap((d) => d.parts.map((p) => p.id))
  expect(docs.length).toBeGreaterThan(10)
  expect(new Set(ids).size).toBe(ids.length)
  for (const n of seen) { expect(sizes[n]).toHaveLength(2); for (const t of ['light', 'dark']) expect(fs.existsSync(`guide/img/${n}-${t}.webp`)).toBe(true) }
  for (const d of docs) { for (const [, to] of d.html.matchAll(/href="#([^"]+)"/g)) expect(ids).toContain(to); expect(d.html).not.toMatch(/!\[|\*\*|^### /m) }
})
test('nothing of one person is in what ships with the app', () => {
  expect(md).not.toMatch(/\/Users\/|claude\.ai|@[a-z]+\.com|vishruth/i)
})
const small = '# Meno\n\nHello.\n\n<!-- page: a | One | What a is -->\n## A\n\nPress <kbd>Q</kbd> & <b>.\n\n### Get it (site)\n\n1. Buy\n\n![x](img/p.webp)\n\n### Use it\n\n- See [b](#b)\n\n<!-- page: b | hold | Later -->\n## B\n\nNot yet.\n'
test('what is only for the site and what is held back stays out of the app', () => {
  const app = read(small), site = read(small, true)
  expect(app.intro).toBe('Hello.')
  expect(app.docs.map((d) => d.id)).toEqual(['a'])
  expect(app.docs[0]!.parts.map((p) => p.id)).toEqual(['a', 'a-use-it'])
  expect(app.docs[0]!.html).not.toMatch(/Buy|<img p>/)
  expect(app.docs[0]!.html).toContain('<kbd>Q</kbd> &amp; &lt;b&gt;')
  expect(site.docs[0]!.html).toMatch(/Buy[\s\S]*<img p>/)
})
test('looking for words finds the part they are in, whichever apostrophe is typed', () => {
  const { docs } = read(md)
  expect(findDocs(docs, 'circle')[0]!.id).toBe('whiteboard-circle-something-and-ask-about-it')
  expect(findDocs(docs, "doesn't do")[0]!.page.id).toBe('limits')
  expect(findDocs(docs, '  ')).toEqual([])
  expect(findDocs(docs, 'zzzz')).toEqual([])
  expect(around(`${'word '.repeat(40)}needle ${'word '.repeat(40)}`, 'needle')).toMatch(/^….*needle.*…$/)
})
test('GUIDE.md, which GitHub shows, is what pages.md says', () => { expect(fs.readFileSync('guide/GUIDE.md', 'utf8') === github(md), 'run npx tsx guide/github.ts').toBe(true) })

/** When one of these fails, something in Meno got a name or a key that the docs do not know yet. guide/README.md says how to change them. */
test('the docs name what is on the bar and under the gear, and every key of the whiteboard', async () => {
  const app = fs.readFileSync('src/App.tsx', 'utf8'), bar = app.slice(app.indexOf('const bar: BarItem[] = ['), app.indexOf('/** Review is only under the box'))
  const names = [...bar.matchAll(/(?:\bname|says): '([^']+)'/g)].map((m) => m[1]!)
  expect(names).toContain('Practice')
  const way = read(md).docs.find((d) => d.id === 'around')!.html.toLowerCase()
  for (const n of names) for (const word of n.toLowerCase().split(/, | and /)) expect(way, `“${n}” is not in “Finding your way around”`).toContain(word)
  const keys = read(md).docs.find((d) => d.id === 'shortcuts')!.html, of = fs.readFileSync('src/board/keys.ts', 'utf8').match(/KEY_OF[^=]*= \{([^}]+)\}/)![1]!
  for (const [, k] of of.matchAll(/'(.)'/g)) expect(keys, `the key ${k} is not under “Keyboard shortcuts”`).toContain(`<kbd>${k}</kbd>`)
})
