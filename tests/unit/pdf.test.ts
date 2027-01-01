import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import type { BoxEvent } from '../../shared/api.ts'
import { writeFiles } from '../../server/backup.ts'
import { findIn, pagesIn } from '../../server/pdf.ts'
import { ModelError } from '../../server/learn/gateway.ts'
import { DOT, dotAt, pageIn, WIDE, windowAt } from '../../mac/place.mjs'
import { notebook } from './notebook.ts'

const b = notebook()
const AT = '/Users/nobody/Secret folder/Attention notes.pdf', QUOTE = 'the softmax saturates and its gradients become very small'
const light = async (more: object = {}): Promise<{ chat: string; entry: string; events: BoxEvent[] }> => {
  const events: BoxEvent[] = []
  await b.tutor.highlighted({ quote: QUOTE, name: 'Attention notes.pdf', path: AT, page: 4, near: [{ n: 4, text: 'Equation (1) divides by the root of d.' }], ...more }, (e) => events.push(e))
  await b.tutor.idle()
  b.clock += 60_000
  return { chat: events.flatMap((e) => (e.type === 'chat' ? [e.page] : []))[0]!, entry: events.flatMap((e) => (e.type === 'entry' ? [e.entry] : []))[0]!, events }
}
const last = (role: string) => b.calls.filter((c) => c.role === role).at(-1)!.text

describe('a highlight in a PDF', () => {
  test('is answered at once in a chat of its own, with the pages around it, and no model is told where the PDF is', async () => {
    const own = await b.tutor.chatNow(), { chat, events } = await light()
    expect(chat).not.toBe(own)
    expect([...new Set(events.map((e) => e.type))]).toEqual(['chat', 'entry', 'writing', 'text', 'reply'])
    expect(b.count('router')).toBe(0)
    expect(last('reader')).toMatch(/page 4[\s\S]*Equation \(1\)[\s\S]*<highlight>the softmax saturates/)
    const [mine, reply] = b.tutor.talk(chat).threads[0]!.turns
    expect(mine).toMatchObject({ by: 'me', text: [], bits: [{ kind: 'pdf', quote: QUOTE, name: 'Attention notes.pdf', path: AT, page: 4 }] })
    expect(reply).toMatchObject({ by: 'meno', text: [`Pretend meaning of: ${QUOTE}`] })
    await b.say('why the root?', chat)
    expect(last('talk')).toMatch(/THEY ARE READING the PDF “Attention notes.pdf”, page 4[\s\S]*Equation \(1\)/)
    expect(b.calls.filter((c) => c.text.includes('Secret folder'))).toEqual([])
  })
  test('the same PDF goes on in the same chat for an hour, and Chat itself never goes on with it', async () => {
    const { chat } = await light()
    expect((await light({ quote: 'another' })).chat).toBe(chat)
    expect(last('reader')).toContain('SO FAR ABOUT THIS PDF')
    expect((await light({ path: '/Users/nobody/b.pdf', name: 'b.pdf' })).chat).not.toBe(chat)
    expect(b.store.chats().map((c) => c.id)).not.toContain(await b.tutor.chatNow())
    b.clock += 3 * 3600_000
    expect((await light()).chat).not.toBe(chat)
  })
  test('the page is only said when it is known, and comes later when macOS was still asking', async () => {
    const { chat, entry } = await light({ page: null, near: [] })
    expect(last('reader')).not.toMatch(/page \d/)
    expect(last('reader')).toContain('could not be read')
    await b.tutor.pagesOf(chat, entry, 7, [{ n: 7, text: 'Late words.' }])
    expect(b.tutor.talk(chat).threads[0]!.turns[0]!.bits).toMatchObject([{ page: 7 }])
    await b.say('and?', chat)
    expect(last('talk')).toContain('Late words.')
  })
  test('what they say beside it about themselves is still kept', async () => {
    const { chat } = await light()
    b.script.router = () => JSON.stringify({ intent: 'about_me', confidence: 0.9 })
    await b.say('I work as a nurse', chat)
    expect(b.text(b.store.withRole('about')!)).toContain('I work as a nurse')
  })
  test('the words of the PDF are never taken for theirs', async () => {
    const { chat } = await light()
    b.tutor.jots.sitting = 0
    b.script.jotter = () => JSON.stringify({ notes: [
      { topic: null, name: 'Attention', kind: 'stuck', line: 'They mix up saturation and scaling', from: [{ message: 1, quote: 'the softmax saturates' }] },
      { topic: null, name: 'Attention', kind: 'covered', line: 'Copied from the PDF', from: [{ message: 1, quote: 'its gradients become very small' }] },
      { topic: null, name: 'Attention', kind: 'covered', line: 'Why the softmax saturates was explained', from: [{ message: 2, quote: 'Pretend meaning of' }] },
    ] })
    await b.say('ok thanks', chat)
    await new Promise((r) => setTimeout(r, 30))
    await b.tutor.idle()
    expect(last('jotter')).toContain('(Highlighted in the PDF “Attention notes.pdf”, page 4. This is what the PDF says')
    expect(b.tutor.jots.view().topics.flatMap((t) => t.lines.map((l) => l.line))).toEqual(['Why the softmax saturates was explained'])
  })
  test('without Claude it says so in the chat, and the highlight is kept', async () => {
    b.script.reader = () => new ModelError('offline')
    const { chat } = await light()
    expect(b.tutor.talk(chat).threads[0]!.turns.map((u) => u.text.join())).toEqual(['', expect.stringContaining('Offline')])
  })
  test('a follow-up can look through all of the PDF, also after a restart, and no other chat can', async () => {
    const { chat } = await light(), asked: string[] = [], got: string[] = []
    const reads = () => { b.tutor.pdfs.from = async (at) => { asked.push(at); return { read: true, of: 90, pages: [{ n: 4, text: 'Scaling.' }, { n: 71, text: 'Dropout is set to one in ten.' }] } } }
    b.script.talk = async (_, tools = {}) => { got.push(await tools.look_in_pdf!({ query: 'dropout' }), await tools.look_in_pdf!({ from: 4 })); return 'On page 71.' }
    reads()
    await b.say('what dropout do they use?', chat)
    expect(last('talk')).toContain('look_in_pdf')
    expect(got[0]).toMatch(/90 pages[\s\S]*Page 71:[\s\S]*one in ten/)
    expect(got[0]).not.toContain('Scaling.')
    expect(got[1]).toContain('Scaling.')
    // Read once for both.
    expect(asked).toEqual([AT])
    expect(JSON.stringify([b.store.db.all('select * from tool_call'), b.store.db.all('select data from turn')])).not.toContain('one in ten')
    expect(b.calls.filter((c) => c.text.includes('Secret folder'))).toEqual([])
    await b.again()
    reads()
    await b.say('and again?', chat)
    expect(got[2]).toContain('Page 71')
    await b.say('dropout?', await b.tutor.chatNow())
    expect(got[4]).toContain('not about a PDF')
  })
  test('a highlight does not wait for a long reply in the same chat', async () => {
    const { chat } = await light()
    let done = () => {}
    b.script.talk = () => new Promise<string>((ok) => { done = () => ok('At last.') })
    const asked = b.say('look it all up', chat)
    await new Promise((r) => setTimeout(r, 30))
    const events: BoxEvent[] = []
    await b.tutor.highlighted({ quote: 'other words', name: 'Attention notes.pdf', path: AT, page: 5, near: [] }, (e) => events.push(e))
    expect(events.at(-1)).toMatchObject({ type: 'reply', parts: ['Pretend meaning of: other words'] })
    expect(events[0]).not.toMatchObject({ page: chat })
    done()
    await asked
  })
  test('a PDF that is gone is said, and tried again the next time', async () => {
    const { chat } = await light(), got: string[] = []
    let there = false
    b.tutor.pdfs.from = async () => (there ? { read: true, of: 1, pages: [{ n: 1, text: 'Here again.' }] } : { read: false })
    b.script.talk = async (_, tools = {}) => { got.push(await tools.look_in_pdf!({ query: 'again' })); return 'Ok.' }
    await b.say('one', chat)
    there = true
    await b.say('two', chat)
    expect(got).toEqual([expect.stringContaining('could not be read now'), expect.stringContaining('Here again.')])
  })
  test('words are found where they say most, and long pages are cut around them', () => {
    const w = { of: 40, to: 40, pages: Array.from({ length: 40 }, (_, i) => ({ n: i + 1, text: `The model on this page. ${i === 29 ? `${'filler '.repeat(4000)}convergence is slow` : ''}` })) }
    expect(findIn(w, 'model converge')).toMatch(/best:\nPage 30:/)
    expect(findIn(w, 'model converge')).toContain('convergence is slow')
    expect(findIn(w, 'model').length).toBeLessThan(16_000)
    expect(findIn(w, 'zebra')).toContain('None of these words')
    expect(pagesIn(w, 30, 31)).toContain('no room for page 31')
    expect(pagesIn(w, 41, 50)).toContain('only 40 pages')
    // Nothing is said not to be there when it was not looked at.
    expect(findIn({ ...w, of: 900 }, 'zebra')).toContain('only pages 1 to 40')
    expect(pagesIn({ ...w, of: 900 }, 500, 501)).toContain('only pages 1 to 40')
  })
  test('it is in the export and in the chat after a restart, and the pages are nowhere in the notebook', async () => {
    const { chat } = await light()
    writeFiles(b.store.db, b.root)
    const dir = path.join(b.root, 'export/Conversations')
    expect(fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join()).toContain(QUOTE)
    await b.again()
    expect(b.tutor.talk(chat).threads[0]!.turns[0]!.bits).toHaveLength(1)
    expect(JSON.stringify(b.store.db.all('select data from turn'))).not.toContain('Equation (1)')
    await b.say('and?', chat)
    expect(last('talk')).toContain('You cannot see the PDF itself')
  })
})

describe('where it goes on the screen', () => {
  const area = { x: 0, y: 25, width: 1440, height: 875 }, m = { text: 'x'.repeat(140), at: { x: 500, y: 400 }, back: false, view: { x: 100, y: 80, w: 1200, h: 800 }, sheet: { x: 300, y: 0, w: 600, h: 780 } }
  test('the dot is where no highlighted words are, and on the screen', () => {
    expect(dotAt(m, area)).toMatchObject({ x: 504, y: 400 - DOT / 2 })
    expect(dotAt({ ...m, back: true }, area).x).toBe(500 - DOT - 4)
    expect(dotAt({ ...m, at: { x: 1438, y: 26 } }, area)).toMatchObject({ x: 1440 - DOT, y: 25 })
  })
  test('the window is right of the page, else left, else under or over the highlight', () => {
    expect(windowAt(m, area, 300)).toMatchObject({ x: 914, width: WIDE })
    expect(windowAt({ ...m, sheet: { x: 700, y: 0, w: 700, h: 700 } }, area, 300).x).toBe(700 - 14 - WIDE)
    const wide = { ...m, sheet: { x: 0, y: 0, w: 1440, h: 900 } }, under = windowAt({ ...wide, at: { x: 500, y: 200 } }, area, 300), over = windowAt({ ...wide, at: { x: 500, y: 850 } }, area, 300)
    expect(under.y).toBeGreaterThan(200)
    expect(over.y + over.height).toBeLessThan(850 - 44)
  })
  test('it stands still while the answer grows', () => { for (const y of [100, 400, 890]) expect(windowAt({ ...m, at: { x: 500, y } }, area, 180).y).toBe(windowAt({ ...m, at: { x: 500, y } }, area, 560).y) })
  test('the page in the name of the window', () => { expect(['a 3 of 4.pdf – Page 4 of 18', 'x.pdf — Seite 2 von 3', 'x.pdf', 'x.pdf – Page 9 of 3'].map(pageIn)).toEqual([3, 1, null, null]) })
})
