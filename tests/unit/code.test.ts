import { describe, expect, it } from 'vitest'
import { inksOf, nameOf, setIn } from '../../shared/code.ts'
import { fences } from '../../shared/plot.ts'

const inked = (text: string, kind: string) => inksOf(text, kind).map((i) => [text.slice(i.from, i.to), i.as])
describe('the colours of code', () => {
  it('knows what is said about code, what is quoted and the words of the language', () => {
    expect(inked("def go(x):  # not 'quoted'\n    return '# not a note' + x.return_to", 'python')).toEqual([['def', 'word'], ["# not 'quoted'", 'note'], ['return', 'word'], ["'# not a note'", 'text']])
    expect(inked('"""over\ntwo lines""" if', 'py')).toEqual([['"""over\ntwo lines"""', 'text'], ['if', 'word']])
    expect(inked("select a from b where c = 'it''s' -- all", 'sql')).toEqual([['select', 'word'], ['from', 'word'], ['where', 'word'], ["'it''s'", 'text'], ['-- all', 'note']])
    expect(inked('const a = "x" // y', 'ts')).toEqual([['const', 'word'], ['"x"', 'text'], ['// y', 'note']])
    expect(inked('echo ${#a} # b', 'bash')).toEqual([['# b', 'note']])
  })
  it('colours nothing in what it does not know, and never hangs on what is not closed', () => {
    expect(inksOf("GET / HTTP/1.1\nif 'x'", 'http')).toEqual([])
    expect(inksOf('if it', '')).toEqual([])
    expect(inked('x = "open\ny = 1', 'python')).toEqual([['"open', 'text']])
    expect(inksOf(`"""${'\\"'.repeat(50_000)}`, 'python')).toHaveLength(1)
  })
  it('says what a block is written in', () => { expect(['python', 'js', 'sql', '', 'text', 'python title="a"'].map(nameOf)).toEqual(['Python', 'JavaScript', 'SQL', '', '', 'Python']) })
})

describe('code in a list or a quote', () => {
  const F = '```', found = (t: string) => setIn(t, fences(t)).map((f) => [f.kind, f.text, f.deep, f.quote, f.marked])
  it('is the code alone, without the place it stands in', () => {
    expect(found(`- a\n  ${F}py\n  def f():\n      x\n\n  y\n  ${F}\n`)).toEqual([['py', 'def f():\n    x\n\ny', 1, false, false]])
    expect(found(`1. a\n   - b\n\n     ${F}\n     x\n     ${F}`)).toEqual([['', 'x', 2, false, false]])
    expect(found(`- ${F}js\n  x\n  ${F}`)).toEqual([['js', 'x', 1, false, true]])
    expect(found(`> a\n> ${F}py\n> x\n>\n> y\n> ${F}`)).toEqual([['py', 'x\n\ny', 0, true, false]])
    expect(found(`-\ta\n\t${F}\n\t\tx\n\t${F}`)).toEqual([['', '\tx', 1, false, false]])
  })
  it('gives back every line as it stands in the page', () => {
    const t = `Top\n\n- a\n  ${F}py\n  x\n    y\n  ${F}`, f = setIn(t, [])[0]!, lines = t.slice(f.from, f.to).split('\n')
    expect(lines.slice(1, -1).map((l, i) => l.slice(f.leads[i + 1]))).toEqual(f.text.split('\n'))
    expect(f.leads).toHaveLength(lines.length)
  })
  it('is not what is at the edge, never closed, or only looks like it', () => {
    expect(found(`${F}md\n- a\n  ${F}py\n  x\n${F}`)).toEqual([])
    expect(found(`- a\n  ${F}py\n  x\n\nOut of the list.\n\n  ${F}`)).toEqual([])
    expect(found(`> ${F}\n> x\nout`)).toEqual([])
    expect(found(`words\n\n      ${F}\n      x\n      ${F}`)).toEqual([])
    expect(found(`- a ${F}b${F} c`)).toEqual([])
    expect(found(`${F}py\n- a\n  ${F}\n  x\n  ${F}`)).toEqual([])
  })
})
