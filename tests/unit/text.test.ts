import { describe, expect, it } from 'vitest'
import { diffChange, diffChanges, merge3 } from '../../shared/merge.ts'
import { NOTES, applyChanges, applyOp, blocks, changesFor, inverseOf, lessonRegion, type PageOp } from '../../shared/pageOps.ts'
import { formatPage, getKey, parsePage, setKey, stemFor, titleOf } from '../../server/frontMatter.ts'

const lesson = (version: number, markdown: string, previous: string | null = null): PageOp => ({ kind: 'publish_lesson', version, markdown, previous })
const note = (text: string): PageOp => ({ kind: 'append_note', text })

describe('page operations', () => {
  it('puts a lesson above what is already written', () => {
    expect(applyOp('mine\n', lesson(1, '## The idea\n\nOne.'))).toBe('<!-- meno:lesson v=1 -->\n## The idea\n\nOne.\n<!-- /meno:lesson -->\n\nmine\n')
  })
  it('replaces the lesson and moves what the learner changed in it to their notes', () => {
    const one = applyOp('', lesson(1, 'A.\n\nB.'))
    const edited = one.replace('B.', 'B, but in my words.')
    const two = applyOp(edited, lesson(2, 'A2.\n\nB2.', 'A.\n\nB.'))
    expect(lessonRegion(two)!.inner).toBe('A2.\n\nB2.')
    expect(two.split(NOTES)[1]).toContain('B, but in my words.')
    const three = applyOp(applyOp(two, note('later')).replace('A2.', 'A2 mine.'), lesson(3, 'C.', 'A2.\n\nB2.'))
    expect(three.split(NOTES)).toHaveLength(2)
    expect(three.split(NOTES)[1]).toMatch(/B, but in my words\.\n\nlater\n\nA2 mine\.$/)
  })
  it('adds notes under Your notes, before a later section', () => {
    expect(applyOp(`${NOTES}\n\nx\n\n## Other\n\ny`, note('new'))).toBe(`${NOTES}\n\nx\n\nnew\n\n## Other\n\ny`)
    expect(applyOp('x', note('new'))).toBe('x\n\nnew')
    expect(applyOp('', note('new'))).toBe('new')
  })
  it('takes back what it added, wherever the learner has typed since', () => {
    for (const op of [note('one\n\ntwo'), note('one')]) {
      const start = 'before\n\nafter'
      const undo = inverseOf(start, op)!
      expect(applyOp(applyOp(start, op), undo)).toBe(start)
      expect(applyOp(`typed\n\n${applyOp(start, op)}\n\nmore`, undo)).toBe(`typed\n\n${start}\n\nmore`)
    }
    const start = 'a\n\nb\n\nc'
    const cut: PageOp = { kind: 'remove_block', block: 'b' }
    expect(applyOp(applyOp(start, cut), inverseOf(start, cut)!)).toBe(start)
  })
  it('refuses to remove a passage that has changed', () => {
    expect(() => applyOp('one!', { kind: 'remove_block', block: 'one' })).toThrow(/changed/)
  })
  it('keeps a code block whole, blank lines and all', () => {
    expect(blocks('a\n\n```py\nx\n\ny\n```\n\nb').map((b) => b.text)).toEqual(['a', '```py\nx\n\ny\n```', 'b'])
  })
  it('never overlaps its own changes', () => {
    const text = applyOp(applyOp('', lesson(1, 'A.')), note('n')).replace('A.', 'mine')
    const c = changesFor(text, lesson(2, 'B.', 'A.')).sort((a, b) => a.from - b.from)
    for (let i = 1; i < c.length; i++) expect(c[i]!.from).toBeGreaterThanOrEqual(c[i - 1]!.to)
    expect(applyChanges(text, c)).toContain('mine')
  })
  it('leaves a page with a broken lesson mark alone', () => {
    expect(lessonRegion('<!-- meno:lesson v=1 -->\ntext')).toBeNull()
  })
})

describe('merging', () => {
  it('joins edits in different places', () => { expect(merge3('A\nb\nc', 'a\nb\nc', 'a\nb\nC')).toBe('A\nb\nC') })
  it('keeps both when the same line changed', () => { const m = merge3('x1', 'x', 'x2'); expect(m).toContain('x1'); expect(m).toContain('x2') })
  it('does not double what both sides did', () => { expect(merge3('a\nn', 'a', 'a\nn')).toBe('a\nn') })
  it('loses no line, whatever the two sides did', () => {
    let seed = 7
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    for (let run = 0; run < 400; run++) {
      const base = Array.from({ length: 1 + rnd(8) }, (_, i) => `line ${i}`)
      const added: string[] = []
      const edit = (who: string) => {
        const out = [...base]
        for (let k = 0; k < 1 + rnd(3); k++) { const t = `${who} ${run} ${k}`; added.push(t); out.splice(rnd(out.length + 1), 0, t) }
        return out.join('\n')
      }
      const m = merge3(edit('mine'), base.join('\n'), edit('theirs')).split('\n')
      for (const l of [...base, ...added]) expect(m).toContain(l)
    }
  })
  it('keeps a line both sides added on their own', () => {
    const m = merge3('list\n- milk\n- eggs', 'list', 'list\n- bread\n- milk')
    expect(m.split('- milk')).toHaveLength(3)
  })
  it('does not leave an older copy of a line that is still being typed', () => {
    expect(merge3('bottom: abc', 'bottom: ', 'bottom: \n\nnew')).toBe('bottom: abc\n\nnew')
    expect(merge3('a: 12\nb: 1', 'a: 1\nb: ', 'a: 1\nb: ')).toBe('a: 12\nb: 1')
    expect(merge3('a: 123\nb: 1', 'a: \nb: ', 'a: 1\nb: 12\n\nnote')).toBe('a: 123\nb: 12\n\nnote')
  })
  it('changes only the places that differ', () => {
    expect(diffChanges('a\nb\nc\nd', 'X\na\nb\nc\nd\ne')).toEqual([{ from: 0, to: 0, insert: 'X\n' }, { from: 7, to: 7, insert: '\ne' }])
    let seed = 3
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    const text = () => Array.from({ length: rnd(9) }, () => ['a', 'b', '', 'long line'][rnd(4)]).join('\n')
    for (let i = 0; i < 2000; i++) { const x = text(), y = text(); expect(applyChanges(x, diffChanges(x, y))).toBe(y) }
  })
  it('finds one small change', () => {
    expect(diffChange('abc', 'abXc')).toEqual({ from: 2, to: 2, insert: 'X' })
    expect(diffChange('aa', 'aaa')).toEqual({ from: 2, to: 2, insert: 'a' })
    expect(diffChange('a', 'a')).toBeNull()
  })
})

describe('the top of a page file', () => {
  it('comes back byte for byte', () => {
    for (const raw of ['', 'plain', '---\nid: p_1\ntags: [a, b]\n---\ntext\n', '---\r\nid: p_1\r\n---\r\na\r\nb', '---\n\na rule first', '---\nnot front matter\n---\nx']) expect(formatPage(parsePage(raw))).toBe(raw)
  })
  it('keeps lines it does not know', () => {
    const p = parsePage('---\nid: p_1\naliases:\n  - x\n---\nt')
    expect(formatPage({ ...p, head: setKey(p.head, 'title', 'a/b: "c"') })).toBe('---\nid: p_1\naliases:\n  - x\ntitle: "a/b: \\"c\\""\n---\nt')
    expect(getKey(setKey([], 'title', 'a/b: "c"'), 'title')).toBe('a/b: "c"')
  })
  it('makes a safe file name and still knows the title', () => {
    expect(stemFor('a/b: c')).toBe('a-b- c')
    expect(stemFor('../../etc')).toBe('-..-etc')
    expect(stemFor('.hidden')).toBe('hidden')
    expect(stemFor('')).toBe('Untitled')
    expect(Buffer.byteLength(stemFor('é'.repeat(300)))).toBeLessThanOrEqual(150)
    expect(titleOf('a-b- c', 'a/b: c')).toBe('a/b: c')
    expect(titleOf('a-b- c 2', 'a/b: c')).toBe('a/b: c')
    expect(titleOf('Renamed outside', 'a/b: c')).toBe('Renamed outside')
    expect(titleOf('Untitled 3', '')).toBe('')
  })
})
