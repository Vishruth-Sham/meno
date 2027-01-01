import { describe, expect, it } from 'vitest'
import { sectionAt, sectionName, theirsIn } from '../../shared/pageOps.ts'

const MENO = 'First thing Meno wrote here.\n\nSecond thing Meno wrote here.\n\n| a | b |\n| - | - |\n| 1 | 2 |'
const page = (inner: string, rest = '') => `<!-- meno:lesson v=1 -->\n${inner}\n<!-- /meno:lesson -->${rest}`
const parts = (inner: string, rest = '') => { const t = page(inner, rest); return theirsIn(t, MENO).map((p) => t.slice(p.from, p.to)) }
describe('what is theirs in a lesson', () => {
  it('is nothing when nothing was changed, whatever stands outside it', () => { expect(parts(MENO, '\n\n## Your notes\n\nmine')).toEqual([]) })
  it('is a paragraph of theirs', () => { expect(parts(MENO.replace('\n\nSecond', '\n\nmine\n\nSecond'))).toEqual(['mine']) })
  it('is only what was put into a paragraph of Meno’s', () => {
    expect(parts(MENO.replace('First thing Meno', 'First thing that Meno'))).toEqual(['that'])
    expect(parts(MENO.replace('here.\n\nSecond', 'here. And mine.\nMore of mine.\n\nSecond'))).toEqual(['And mine.\nMore of mine.'])
  })
  it('is each part, when a paragraph was changed in two places', () => { expect(parts(MENO.replace('First thing', 'First new thing').replace('here.\n\nSecond', 'here. End.\n\nSecond'))).toEqual(['new', 'End.']) })
  it('is nothing when words were only taken out, or a paragraph was cut in two', () => {
    expect(parts(MENO.replace(' Meno wrote', ''))).toEqual([])
    expect(parts(MENO.replace('First thing ', 'First thing\n\n'))).toEqual([])
  })
  it('is all of a paragraph that was written anew', () => { expect(parts(MENO.replace('First thing Meno wrote here.', 'Quite different!'))).toEqual(['Quite different!']) })
  it('is only theirs when they join two of Meno’s, and only the letters put on a word', () => {
    expect(parts(MENO.replace('here.\n\nSecond', 'here.\nmine\nSecond'))).toEqual(['mine'])
    expect(parts(MENO.replace('First thing', 'First things'))).toEqual(['s'])
  })
  it('is what stands after the lesson too, up to the next heading', () => { expect(theirsIn(page(`## A\n\n${MENO}\n\n## B\n\nx`, '\n\nat the end\n\n## Your notes\n\nnote'), `## A\n\n${MENO}\n\n## B\n\nx`)).toHaveLength(1) })
  it('is a line typed between a paragraph and a block of code, and not the paragraph', () => {
    const w = 'A paragraph that Meno wrote.\n\n```python\nprint(1)\nprint(2)\nprint(3)\nprint(4)\n```', t = page(w.replace('wrote.\n\n', 'wrote.\nmine\n'))
    expect(theirsIn(t, w).map((p) => t.slice(p.from, p.to))).toEqual(['mine'])
  })
  it('is all of a short paragraph that has a few words in common with one that was changed', () => {
    const w = 'When it is hot the price of the ice goes up and people buy less.', t = page(w.replace('hot', 'very hot') + '\n\nso it goes up now')
    expect(theirsIn(t, w).map((p) => t.slice(p.from, p.to))).toEqual(['very', 'so it goes up now'])
  })
  it('is nothing when the empty line between two of Meno’s is taken out', () => { expect(parts(MENO.replace('here.\n\nSecond', 'here.\nSecond'))).toEqual([]) })
  it('is quick on a very long lesson', () => {
    const long = Array.from({ length: 1500 }, (_, i) => `Paragraph ${i} ${'words and '.repeat(28)}`.trim()).join('\n\n'), t = page(long.replace('Paragraph 700', 'mine\n\nParagraph 700'))
    const at = performance.now()
    expect(theirsIn(t, long)).toHaveLength(1)
    expect(performance.now() - at).toBeLessThan(150)
  })
})

describe('the page something was said on', () => {
  const titles = ['One', 'Same', 'Same', '', 'Your notes', 'My own']
  it('is found again, also with headings that are the same or empty', () => { for (let n = 0; n < titles.length; n++) expect(sectionAt(titles, sectionName(titles, n))).toBe(n) })
  it('is the end of the lesson when it is not known', () => { expect(sectionAt(titles, null)).toBe(3); expect(sectionAt(titles, 'Gone')).toBe(3); expect(sectionAt(['a', 'b'], undefined)).toBe(1) })
})
