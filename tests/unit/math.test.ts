import katex from 'katex'
import { describe, expect, test } from 'vitest'
import { formulas, inFormula, paragraphs, pieces } from '../../shared/math.ts'

const kinds = (t: string) => pieces(t).map((p) => `${p.kind}:${p.text}`)
describe('formulas in a reply', () => {
  test('every way of writing one', () => {
    expect(kinds('so \\(x_i\\) is')).toEqual(['text:so ', 'math:x_i', 'text: is'])
    expect(kinds('so $x_i$, then')).toEqual(['text:so ', 'math:x_i', 'text:, then'])
    expect(kinds('\\[ \\frac{a}{b} \\]')).toEqual(['display:\\frac{a}{b}'])
    expect(kinds('$$a^2$$')).toEqual(['display:a^2'])
  })
  test('money and code are left alone', () => {
    for (const t of ['it costs $5 to $10', 'from $50,000 and $60,000 a year', '$5-$10', 'a lone $ sign', 'open \\( never closed']) expect(kinds(t)).toEqual([`text:${t}`])
    expect(kinds('type `echo $x and $y`')).toEqual(['text:type ', 'code:echo $x and $y'])
  })
  test('one on its own is one paragraph, over however many lines', () => {
    expect(paragraphs('Softmax is\n\\[\n\\sigma(z)_i =\n\\frac{e^{z_i}}{\\sum_j e^{z_j}}\n\\].\nwhere \\(z\\) is the list.')).toEqual(['Softmax is', '\\[ \\sigma(z)_i = \\frac{e^{z_i}}{\\sum_j e^{z_j}} \\]', 'where \\(z\\) is the list.'])
    expect(paragraphs('One.\n\nTwo.\nThree.')).toEqual(['One.', 'Two.', 'Three.'])
  })
  test('code in a list is read without its place there', () => { expect(kinds('```py\n  def f():\n\n      x\n  ```')).toEqual(['block:def f():\n\n    x']); expect(kinds('```py\nif x:\n    y = 1\n    \n```')).toEqual(['block:if x:\n    y = 1\n    ']) })
  test('a block of code keeps its lines', () => {
    const block = '```python\ndef f(x):\n    return x\n\nf(1)\n```'
    expect(paragraphs(`Like this:\n${block}\nDone.`)).toEqual(['Like this:', block, 'Done.'])
    expect(kinds(block)).toEqual(['block:def f(x):\n    return x\n\nf(1)'])
    expect([inFormula('```python\nx = 1.\n'), inFormula(block)]).toEqual([true, false])
  })
  test('a row break in a matrix opens nothing', () => {
    const m = '\\[ \\begin{pmatrix} a \\\\[4pt] b \\end{pmatrix} \\]'
    expect(inFormula(m)).toBe(false)
    expect(pieces(m).map((p) => p.kind)).toEqual(['display'])
  })
  test('stopping in the middle of one is noticed', () => {
    expect(['\\[ a', 'x \\( a', '$$ a'].map(inFormula)).toEqual([true, true, true])
    expect(['\\[ a \\]', 'x', '$$ a $$'].map(inFormula)).toEqual([false, false, false])
  })
  test('one that cannot be read does not break the page', () => {
    expect(katex.renderToString('\\frac{a', { throwOnError: false })).toContain('frac')
  })
})
test('where the formulas of a page are', () => {
  const at = (t: string) => formulas(t).map((f) => [t.slice(f.from, f.to), f.display])
  expect(at('So $a_i$ and `$b$` cost $5 or $6.\n\n$$\ny = w x\n$$\n')).toEqual([['$a_i$', false], ['$$\ny = w x\n$$', true]])
  expect(at('A stray $$ here.\n\nThen $x$ and $$y$$.')).toEqual([['$x$', false], ['$$y$$', true]])
})
