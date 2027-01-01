import { describe, expect, test } from 'vitest'
import { readable, Steps } from '../../server/chat/steps.ts'
import { promptSoFar } from '../../server/learn/tutor.ts'
import { CHAT_TOOLS } from '../../server/scope.ts'

describe('what can be read of a reply on its way', () => {
  test('whole words, once there are a few', () => {
    expect(readable('The sky is bl')).toBe('')
    expect(readable('The sky is blue because of the li')).toBe('The sky is blue because of the ')
    expect(readable('Yes. It is bl')).toBe('Yes. It is ')
  })
  test('nothing that has only been opened', () => {
    const on = 'This much of it is there. '
    for (const x of ['\\(a + b ', '\\[ a + b ', '**so it ', '*so it ', '`npm run ', '[the page ', '$$ a + ']) expect(readable(on + x), x).toBe(on)
    expect(readable(`${on}\\(a + b\\) is so `)).toBe(`${on}\\(a + b\\) is so `)
    expect(readable(`${on}[the page](https://a.b/c) is so `)).toBe(`${on}[the page](https://a.b/c) is so `)
    expect(readable(`${on}\n- `).trim()).toBe(on.trim())
  })
  test('a table row by row, code as it comes, a diagram when it is whole', () => {
    const on = 'This much of it is there.\n'
    expect(readable(`${on}| a | b |\n`).trim()).toBe(on.trim())
    expect(readable(`${on}| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | fo`).trim()).toBe(`${on}| a | b |\n| --- | --- |\n| 1 | 2 |`)
    expect(readable(`${on}\`\`\`js\nlet a = 1\nlet b `)).toBe(`${on}\`\`\`js\nlet a = 1\nlet b\n\`\`\``)
    expect(readable(`${on}\`\`\`diagram\n{"op": "graph", `)).toBe(on)
  })
})
describe('a reply that is written piece by piece', () => {
  const whole = `Five words come before this \\(a+b\\) and **more** of it, in [0, 1) as in f(*args) and 2 * 3.

Steps:

1. Do this:
   \`\`\`python
   print("$$", [1, 2])
   \`\`\`
2. See [the page](https://a.b/c_(d)) and \`\\(\` in code.

\`\`\`sh
echo $$
\`\`\`

| Model | cost |
| --- | --- |
| Lasso | 3 |

\\[ a = b \\]

And then a long end of it, in many more words than it takes to see whether it still comes.`
  test('only ever grows, and never stands still for long', () => {
    let was = '', still = 0, most = 0
    for (let n = 1; n <= whole.length; n++) {
      // The end that is only there to close the code does not count.
      const now = readable(whole.slice(0, n)).replace(/\n[ \t]*```$/, '').trimEnd()
      expect(now.startsWith(was) || was.startsWith(now) && was.length - now.length < 2, `${JSON.stringify(was.slice(-40))} then ${JSON.stringify(now.slice(-40))}`).toBe(true)
      still = now === was ? still + 1 : 0
      most = Math.max(most, still)
      was = now
    }
    expect(most).toBeLessThan(90)
    expect(was.length).toBeGreaterThan(whole.length - 10)
  })
})
describe('steps in words', () => {
  const names = { page: (x: string) => (x === 'p_1' ? 'Trees' : null), subject: () => null }
  test('begun, known, ended', () => {
    const s = new Steps(names)
    s.take({ id: 'a', name: 'write_page', state: 'on' }, 0)
    expect(s.list()).toEqual([{ text: 'Making a page', state: 'on', at: 0 }])
    s.take({ id: 'a', name: 'write_page', given: { title: 'Eigenvectors', text: 'long' }, state: 'on' }, 0)
    expect(s.list()[0]!.text).toBe('Making the page Eigenvectors')
    s.take({ id: 'a', state: 'done' }, 0)
    s.take({ id: 'b', name: 'read_page', given: { page: 'p_1' }, state: 'on' }, 1)
    expect(s.list('stopped')).toEqual([{ text: 'Made the page Eigenvectors', state: 'done', at: 0 }, { text: 'Reading Trees', state: 'stopped', at: 1 }])
  })
  test('an id nobody knows is never shown, and what failed says so', () => {
    const s = new Steps(names)
    s.take({ id: 'a', name: 'read_page', given: { page: 'p_9zz' }, state: 'on' }, 0)
    s.take({ id: 'a', state: 'failed' }, 0)
    s.take({ id: 'b', name: 'WebSearch', given: { query: 'bread' }, state: 'done' }, 0)
    expect(s.list().map((x) => x.text)).toEqual(['Could not read a page', 'Searched the web for bread'])
  })
})
describe('until the first words are there', () => {
  const names = { page: () => null, subject: () => null }
  test('every tool says what it does', () => {
    for (const name of CHAT_TOOLS) { const s = new Steps(names); s.take({ id: 'a', name, given: {}, state: 'on' }, 0); expect(s.list()[0]!.text, name).not.toBe('Doing one step') }
  })
  test('what goes on after the model is done is not done', () => {
    const s = new Steps(names)
    s.take({ id: 'a', name: 'teach', given: { topic: 'eigenvalues' }, state: 'on' }, 0)
    s.hold('teach')
    s.take({ id: 'a', state: 'done' }, 0)
    expect(s.list()).toEqual([{ text: 'Getting ready to teach you eigenvalues', state: 'on', at: 0 }])
    expect(s.held()).toEqual(s.list())
    expect(s.list('failed')).toEqual([])
    expect(s.list('stopped')[0]!.state).toBe('stopped')
  })
  test('a question is read while its line is still being written', () => {
    const row = JSON.stringify({ prompt: 'Picture an arrow, "x" to y.\nWhere does it point to now?', hints: ['no'] })
    let was = ''
    for (let n = 0; n <= row.length; n++) { const now = promptSoFar(row.slice(0, n)); if (now) { expect(now.startsWith(was)).toBe(true); was = now } }
    expect(was).toBe('Picture an arrow, "x" to y.\nWhere does it point to now?')
    expect(promptSoFar('{"label":"The answer","statement":"no')).toBe('')
  })
})
