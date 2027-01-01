/** What is asked about the page they are on is answered from it, and what they take back there is what Meno did there. */
import { describe, expect, test } from 'vitest'
import { withRule } from '../../server/learn/gateway.ts'
import { notebook, parts } from './notebook.ts'

const b = notebook()
const reads = (r: object) => { b.script.router = () => JSON.stringify({ confidence: 0.95, ...r }) }
const answers = () => b.calls.filter((c) => c.role !== 'router').map((c) => c.text)

test('what the program puts before a message is never taken for theirs', () => {
  expect(withRule('You are Meno.')).toMatch(/^You are Meno\.\n\n[\s\S]*email address[\s\S]*never/i)
})
describe('the page they are on', () => {
  test('goes along with a question that is about it, and nothing from another page does', async () => {
    const on = await b.page('Bread', 'Dough rests for forty minutes.')
    await b.page('Trees', 'Depth is a lever.')
    reads({ intent: 'question', page: true, lookup: true })
    await b.say('is this right?', on)
    expect(answers().join('\n')).toContain('Dough rests for forty minutes.')
    expect(answers().join('\n')).not.toContain('Depth is a lever.')
  })
  test('is said to be empty when it is', async () => {
    const on = await b.page('Bread')
    reads({ intent: 'question', page: true, lookup: true })
    await b.say('what is on this page?', on)
    expect(answers().join('\n')).toMatch(/nothing on it yet/)
  })
})
describe('in a chat', () => {
  test('a page that was made stands under the reply, and nobody is taken away from the chat', async () => {
    const id = await b.tutor.chatNow()
    b.script.talk = async (_, t = {}) => { await t.write_page!({ title: 'Priors', text: 'What you believe first.' }); return 'Made it.' }
    const out = await b.say('put that on a page called Priors', id)
    // It opens beside the chat, which stays where it is.
    expect(out.filter((e) => e.type === 'open')).toEqual([{ type: 'open', page: b.named('Priors'), made: true }])
    expect(b.tutor.talk(id).threads[0]!.turns.at(-1)!.bits).toEqual([{ kind: 'page', page: b.named('Priors'), title: 'Priors', made: true, begins: 'What you believe first.' }])
  })
  test('a whiteboard is called what it is about, and not by what is to be drawn where', async () => {
    const id = await b.tutor.chatNow(), what = 'Design. Top: the problem in one line. A requirements box on the left, and the services on the right'
    b.script.talk = async (_, t = {}) => { await t.draw!({ what, name: 'Graph assistant design', board: true }); return '' }
    await b.say('draw the design on a whiteboard', id)
    expect(b.named('Graph assistant design')).toBeTruthy()
    b.script.talk = async (_, t = {}) => { await t.draw!({ what, board: true }); return '' }
    await b.say('draw the design on a whiteboard', id)
    expect(Math.max(...b.store.all().map((p) => p.title.length))).toBeLessThan(45)
  })
  test('asked to search, the Search screen opens with their words', async () => {
    const id = await b.tutor.chatNow()
    b.script.talk = async (_, t = {}) => { await t.open_search!({ words: 'trees' }); return 'Here it is.' }
    expect(await b.say('search for trees', id)).toContainEqual({ type: 'search', words: 'trees' })
  })
  test('what was done long ago in it has no button to take it back, and saying so still does', async () => {
    const id = await b.tutor.chatNow(), page = await b.page('Trees', 'x')
    b.script.talk = async (_, t = {}) => { await t.rename!({ what: page, name: 'Woods' }); return 'Renamed.' }
    await b.say('call it Woods', id)
    const undo = () => b.tutor.talk(id).threads[0]!.turns.find((u) => u.text[0] === 'Renamed.')!.undo
    expect(undo()).toBe('can')
    b.script.talk = () => 'Yes.'
    for (let i = 0; i < 10; i++) await b.say(`and ${i}?`, id)
    expect(undo()).toBeUndefined()
    b.script.talk = async (_, t = {}) => { await t.undo!({}); return 'Taken back.' }
    await b.say('undo the rename', id)
    expect(b.store.read(page).title).toBe('Trees')
  })
})
describe('taking back what was done here', () => {
  test('it leaves alone what they did by hand, and what was done on another page', async () => {
    const on = await b.page('Bread', 'x'), other = await b.page('Trees', 'y')
    await b.store.rename(other, 'Woods')
    expect(await b.tutor.undoHere(on)).toEqual({ nothing: true })
    await b.store.rename(on, 'Loaf')
    expect(await b.tutor.undoHere(on)).toEqual({ nothing: true })
    expect([on, other].map((x) => b.store.read(x).title)).toEqual(['Loaf', 'Woods'])
  })
  test('said in other words it is done too, and then said', async () => {
    const on = await b.page('Bread', 'x')
    reads({ intent: 'command', do: 'blank' })
    await b.say('give me something to draw on', on)
    expect(b.text(on)).toContain('board:')
    reads({ intent: 'command', do: 'undo' })
    expect(parts(await b.say('take that back please', on)).join()).toMatch(/^Taken back: /)
    expect(b.text(on)).not.toContain('board:')
    expect(parts(await b.say('take that back please', on))).toEqual(['Nothing to undo.'])
  })
})
