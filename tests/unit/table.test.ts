import { describe, expect, test } from 'vitest'
import { faults, mended } from '../../server/lessons/show.ts'
import { inFormula, paragraphs } from '../../shared/math.ts'
import { drawTable, shown, tables, withCell } from '../../shared/table.ts'

const T = '| km | late |\n| ---: | --- |\n| 6 | yes |\n| 7 | no |'
describe('one cell in other words', () => {
  test('leaves all else on the line as it was', () => {
    expect(withCell('| Bob | 2 | x | extra |', 0, 'Bobby')).toBe('| Bobby | 2 | x | extra |')
    expect(withCell('  |Ann|1|', 1, 'a | b')).toBe('  | Ann| a \\| b |')
    expect(withCell('a | b \\| c', 0, '')).toBe('|  | b \\| c|')
    expect(withCell('| a |', 2, 'c')).toBe('| a |  | c |')
  })
})
describe('reading tables', () => {
  test('where it is, its head, sides and cells', () => {
    const [t] = tables(`Look:\n\n${T}\n\nAfter`)
    expect(t).toMatchObject({ head: ['km', 'late'], sides: ['right', 'left'], rows: [['6', 'yes'], ['7', 'no']] })
    expect(`Look:\n\n${T}\n\nAfter`.slice(t!.from, t!.to)).toBe(T)
  })
  test('what is not one', () => {
    for (const x of ['a | b\nc | d', `\`\`\`\n${T}\n\`\`\``, '| a | b |\n| --- |\n| 1 | 2 |', 'either | or', '---', 'a\n---']) expect([x, tables(x)]).toEqual([x, []])
  })
  test('short rows are filled, a bar in a cell stays', () => {
    expect(tables('| a | b |\n| - | - |\n| 1 |\n| x \\| y | 2 |')[0]!.rows).toEqual([['1', ''], ['x | y', '2']])
    expect(tables(drawTable(['a', 'b'], [['x|y', '1']]))[0]!.rows).toEqual([['x|y', '1']])
  })
  test('a reply keeps a table and a list in one piece, and shows them as what they are', () => {
    const t = `Here they are:\n\n${T}\n\nTwo steps:\n- one\n- two\n\nDone.`
    expect(paragraphs(t)).toEqual(['Here they are:', T, 'Two steps:', '- one\n- two', 'Done.'])
    expect(shown(t).map((b) => b.kind)).toEqual(['text', 'table', 'text', 'list', 'text'])
    expect(shown('1. a\n2. b')[0]).toMatchObject({ ordered: true, start: 1, items: ['a', 'b'] })
  })
  test('a table is not shown before its first two lines are there, and then row by row', () => {
    expect(['| km', '| km | late |', '| km | late |\n| ---', '| km | late |\n| ---: | --- |\n| 6'].map((x) => inFormula(x))).toEqual([true, true, true, true])
    expect(['| km | late |\n| ---: | --- |', `${T}\n`, 'a | b'].map((x) => inFormula(x))).toEqual([false, false, false])
  })
})
describe('nothing is published that the page cannot draw', () => {
  test('what is fine', () => {
    for (const x of [T, 'It costs $5 or $6.', 'So $x_{1} = \\frac{1}{2}$.', '$$\\sum_i x_i$$', '- a\n- b', '**Strong** and `code_{x}`', '```\n| a |\n```']) expect([x, faults(x)]).toEqual([x, []])
  })
  test('what is not', () => {
    for (const x of ['So $\\frac{1}{$ is it.', 'Take \\frac{1}{2} of it.', 'Take x_{1} now.', '$$x = 1', '| a | b |', '| a | b |\n| - | - |\n| 1 | 2 | 3 |', '| a | b |\n| - | - |', '```\nx', '**half', 'a<br>b', 'Steps: - one thing - two things - three']) expect([x, faults(x).length > 0]).toEqual([x, true])
  })
})
test('a backslash that JSON swallowed is put back, but not in code', () => {
  expect(mended('$\frac{1}{2} \times \beta \rho$')).toBe('$\\frac{1}{2} \\times \\beta \\rho$')
  expect(mended('```python\nif x:\n\tprint(1)\n```')).toBe('```python\nif x:\n\tprint(1)\n```')
})
test('a mark inside another block of code does not hide the tables after it', () => {
  expect(tables('~~~~output\n```\n~~~~\n\n| a |\n| - |\n| 1 |')).toHaveLength(1)
})
