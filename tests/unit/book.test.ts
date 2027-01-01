import { describe, expect, test } from 'vitest'
import { apart, bookOf, notesOf, numbersOf } from '../../shared/book.ts'
import { listing, readDiagram } from '../../shared/diagram.ts'
import { formulas } from '../../shared/math.ts'
import { undrawn } from '../../server/lessons/show.ts'

const F = '```', wrap = (t: string) => `<!-- meno:lesson v=1 -->\n${t}\n<!-- /meno:lesson -->`
const S = 'A sentence that is of a usual length and says one thing about the subject at hand. '
const plot = `${F}plot\n${JSON.stringify({ title: 'Waits', bars: [{ name: 'a', value: 1 }] })}\n${F}`
const pieces = (t: string) => { const at = apart(t, formulas(t).map((m) => [m.from, m.to])); return [...at, { from: t.length, to: 0 }].map((b, i) => t.slice(at[i - 1]?.to ?? 0, b.from)) }

describe('long paragraphs', () => {
  test('a short one stays whole', () => { expect(apart(S.repeat(4))).toEqual([]) })
  test('every word is still there, and no piece is tiny', () => { const t = S.repeat(12).trim(), p = pieces(t); expect(p.join(' ')).toBe(t); expect(p.length).toBeGreaterThan(2); for (const x of p) expect(x.length).toBeGreaterThan(130) })
  test('never before a sentence that leans on the last', () => { expect(apart(`${S}${S}This one goes on. It does. That too. ${'This is said again in other words that take some room. '.repeat(9)}`)).toEqual([]) })
  test('never in brackets, quotes, code, bold words or a formula, nor after a shortened word', () => {
    const long = 'x'.repeat(200)
    for (const t of [`${long} (one. Two) ${long}${long}`, `${long} “one. Two” ${long}${long}`, `${long} \`a. B\` ${long}${long}`, `${long} **a. B** ${long}${long}`, `${long} $a. B$ ${long}${long}`, `${long} e.g. Two ${long}${long}`, `${long} J. Two ${long}${long}`, `${long} the U.S. Census ${long}${long}`, `${long} at 3 p.m. Eastern ${long}${long}`, `${long} a.k.a. Paxos ${long}${long}`, `${long} Ph.D. Students ${long}${long}`, `${long} Acme Inc. Two ${long}${long}`, `${long} so. However, ${long}${long}`, `${long} so. In this sense ${long}${long}`, `${long} so. For example ${long}${long}`]) expect(pieces(t), t).toEqual([t])
  })
})
describe('numbers', () => {
  test('parts, small parts and figures of each page', () => {
    const t = wrap(`Lead\n\n## One\n\n### A\n\n${plot}\n\n${F}python\n## not a heading\n### nor this\n${F}\n\n### B\n\n## Two\n\n${plot}\n\n### C`), at = [...t.matchAll(/```plot/g)].map((m) => m.index), b = bookOf(t, at)
    expect([...b.heads.values()]).toEqual(['1', '1.1', '1.2', '2', '2.1'])
    expect([...b.figures.values()]).toEqual(['1.1', '2.1'])
    expect(numbersOf(t, 1)).toBe('2 Two\n2.1 C\nFigure 2.1: Waits')
  })
  test('what is theirs has none, and neither has a title with one of its own', () => { expect([...bookOf(wrap('## 1. One\n\n## Two') + '\n\n## Your notes\n\n### Mine', []).heads.values()]).toEqual(['2']) })
  test('a title that only begins with a figure keeps its number', () => { expect([...bookOf(wrap('## 2 phase commit\n\n### 5 nines\n\n### 1.2 Own\n\n## Two'), []).heads.values()]).toEqual(['1', '1.1', '2']) })
  test('a lesson of one page has no numbered parts', () => { const b = bookOf(wrap('## One\n\n### A\n\n### B'), []); expect(b.heads.size).toBe(0) })
})
describe('notes at the foot', () => {
  const t = wrap('## One\n\nFirst is so. Second is so. Third is so.\n\n| a. |\n| --- |\n| In a table. |\n\n## Two\n\nFirst is so.'), rest = (where: string, text: string, url: string) => ({ in: where, text, url, title: url })
  test('one number for a page of the web, once in a paragraph, from 1 on each page of the lesson', () => {
    const n = notesOf(t, [rest('One', 'Third is so.', 'b'), rest('One', 'First is so.', 'a'), rest('One', 'Second is so.', 'a'), rest('One', 'In a table.', 'c'), rest('One', 'Not there.', 'd'), rest('Two', 'First is so.', 'b')])
    expect(n.pages.map((p) => p.map((x) => `${x.n}${x.url}`))).toEqual([['1a', '2b'], ['1b']])
    expect(n.marks.map((m) => t.slice(0, m.at).split('\n').at(-1))).toEqual(['First is so.', 'First is so. Second is so. Third is so.', 'First is so.'])
  })
})
test('a diagram has a caption that is read with it, and one without is as good', () => {
  const d = '{"op":"graph","nodes":[{"id":"a","text":"A"},{"id":"b","text":"B"},{"id":"c","text":"C"}],"edges":[{"from":"a","to":"b"},{"from":"b","to":"c"}]}'
  expect(readDiagram(`${d}\n{"op":"caption","text":"From A\\nto C."}`)).toMatchObject({ caption: 'From A to C.', bad: [] })
  expect(undrawn(`${d}\n{"op":"caption","text":"From A to C."}`)).toEqual([])
  expect(listing(`${d}\n{"op":"caption","text":"From A to C."}`)).toContain('From A to C.')
  expect(readDiagram(d).caption).toBeUndefined()
  expect(readDiagram(`${d}\n{"op":"caption"}`).bad).toHaveLength(1)
})
