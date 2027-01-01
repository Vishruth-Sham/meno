import { describe, expect, test } from 'vitest'
import { publishSample, sampleFor, sampleText } from '../../server/learn/samples.ts'
import { moveAllWords, moveWords, takeApart } from '../../server/lessons/words.ts'
import { notebook, parts } from './notebook.ts'

const b = notebook()
const region = (inner: string) => `<!-- meno:lesson v=1 -->\n${inner}\n<!-- /meno:lesson -->`
const LESSON = '## The idea\n\nFit on train.\n\nThen use it.\n\n## Trouble\n\nLeaks.'

describe('taking a lesson apart', () => {
  test('nothing typed, nothing taken', () => { expect(takeApart(region(LESSON), LESSON)).toEqual({ lesson: region(LESSON), notes: '' }) })
  test('each paragraph goes under the heading it was typed under, and the notes at the end first', () => {
    const typed = region(LESSON.replace('Then use it.', 'Then use it.\n\nmine one\n\nmine two').replace('Leaks.', 'Leaks.\n\nmine three'))
    expect(takeApart(`${typed}\n\n## Your notes\n\nat the end\n\n- a\n- b`, LESSON)).toEqual({ lesson: region(LESSON), notes: 'at the end\n\n- a\n- b\n\n## The idea\n\nmine one\n\nmine two\n\n## Trouble\n\nmine three' })
  })
  test('a sentence of Meno’s that was changed is taken as it stands, and the lesson says again what it said', () => {
    expect(takeApart(region(LESSON.replace('Fit on train.', 'Fit on train ONLY.')), LESSON)).toEqual({ lesson: region(LESSON), notes: '## The idea\n\nFit on train ONLY.' })
  })
  test('a page that is no lesson is left alone', () => { expect(takeApart('mine', LESSON)).toBeNull() })
})

async function lesson(): Promise<string> { return publishSample(b.store, b.tutor.files, sampleFor('scaling')!, () => b.clock) }
/** As it was when lessons could still be typed in. */
async function typedIn(id: string, change: (t: string) => string): Promise<string> {
  await b.store.leaveOpen(id)
  await b.store.save(id, change(b.text(id)), b.store.read(id).hash)
  await b.store.keepSetting('openLessons', [])
  return b.text(id)
}

describe('words that were typed in a lesson', () => {
  test('go to a page beside it in its subject, in one step that can be taken back', async () => {
    const id = await lesson(), clean = b.text(id)
    const { id: folder } = await b.tutor.notes.side.create('Data', id)
    const typed = await typedIn(id, (t) => `${t}\n\n## Your notes\n\nremember the train split`)
    expect(await moveWords(b.store, b.tutor.files, b.tutor.notes, id)).toBe('moved')
    expect(b.text(id)).toBe(clean)
    const own = b.named('Scaling notes')!
    expect(b.text(own)).toBe('remember the train split')
    expect(b.tutor.notes.side.folderOf(own)?.id).toBe(folder)
    expect(b.store.all().find((p) => p.id === own)?.author).toBe('me')
    expect(await moveAllWords(b.store, b.tutor.files, b.tutor.notes, () => false)).toMatchObject({ moved: 0, left: 0 })
    await b.store.undo()
    expect(b.text(id)).toBe(typed)
    expect(b.named('Scaling notes')).toBeUndefined()
    // What they took back is not done again.
    expect(await moveWords(b.store, b.tutor.files, b.tutor.notes, id)).toBe('nothing')
  })
  test('one that cannot be taken apart stays as it is, can still be typed in, and is listed', async () => {
    const id = await lesson()
    const typed = await typedIn(id, (t) => `${t}\n\nmine`)
    await b.tutor.files.putLesson(id, (l) => ({ ...l, topic: 'gone', markdown: undefined }))
    expect(await moveWords(b.store, b.tutor.files, b.tutor.notes, id)).toBe('left')
    expect(b.text(id)).toBe(typed)
    expect(b.store.locked(id)).toBe(false)
    expect(JSON.stringify(b.store.health())).toContain('could not be taken out')
  })
})

describe('a lesson', () => {
  test('is not changed by hand, and nobody makes one by typing its marks', async () => {
    const id = await lesson(), { hash, text } = b.store.read(id)
    await expect(b.store.save(id, `${text}\n\nmine`, hash)).rejects.toThrow()
    expect(b.text(id)).toBe(text)
    const own = await b.page('Mine', region('hello'))
    expect(b.store.locked(own)).toBe(false)
    expect(sampleText('scaling')).toBeTruthy()
  })
  test('a drawing asked for on it gets a whiteboard beside it', async () => {
    const id = await lesson(), was = b.text(id)
    const { id: folder } = await b.tutor.notes.side.create('Data', id)
    const out = await b.say('draw how a scaler works', id)
    const made = out.find((e) => e.type === 'drawing')
    expect(made?.type === 'drawing' && b.store.boardOf(made.page)).toBe(made?.type === 'drawing' && made.board)
    expect(b.tutor.notes.side.folderOf(b.named('Scaling drawing')!)?.id).toBe(folder)
    expect(b.text(id)).toBe(was)
  })
  test('what is marked on it goes along with the question', async () => {
    const id = await lesson()
    await b.tutor.box(id, 'explain this?', () => {}, null, 'typed', null, { marked: 'two numbers per column' })
    expect(b.calls.some((c) => c.text.includes('two numbers per column'))).toBe(true)
  })
})

describe('a note begun on a lesson', () => {
  test('goes in its subject, and the lesson is not written in', async () => {
    const id = await lesson(), was = b.text(id)
    await b.tutor.notes.side.create('Data', id)
    const made = await b.tutor.notes.fresh.begin({ on: id })
    await b.store.save(made, 'blue one was better', b.store.read(made).hash)
    await b.tutor.idle()
    expect(b.text(id)).toBe(was)
    expect(b.tutor.notes.side.folderOf(made)?.name).toBe('Data')
    expect(b.store.all().find((p) => p.id === made)?.parent ?? null).toBeNull()
  })
  test('said to belong with a lesson, it goes in the subject of that lesson', async () => {
    const id = await lesson(), was = b.text(id)
    await b.tutor.notes.side.create('Data', id)
    await b.say('note: buy a new abacus')
    expect(parts(await b.say('the abacus note belongs in scaling'))[0]).toMatch(/^Moved .* to Data/)
    expect(b.tutor.notes.side.folderOf(b.named('Buy a new abacus')!)?.name).toBe('Data')
    expect(b.text(id)).toBe(was)
  })
})

describe('what the review of the lessons and notes found', () => {
  test('a page of theirs with the marks of a lesson in it stays theirs', async () => {
    const id = await b.page('Trees', region('pasted'))
    await b.store.submit(id, { kind: 'append_note', text: 'more' })
    expect(b.store.all().find((p) => p.id === id)).toMatchObject({ kind: 'note', author: 'me' })
    expect(b.store.locked(id)).toBe(false)
  })
  test('a lesson back from the trash gives up their words then, to the page that is there', async () => {
    const id = await lesson(), clean = b.text(id)
    await b.tutor.notes.keepBeside(id, 'blue one was better')
    // The tab loaded again and brought them once more.
    await b.tutor.notes.keepBeside(id, 'blue one was better')
    const own = b.named('Scaling notes')!
    await typedIn(id, (t) => `${t}\n\n## Your notes\n\ntyped long ago`)
    await b.store.act('Trashed it', id, [{ op: 'trash', page: id }])
    await b.store.undo()
    await b.tutor.idle()
    expect(b.text(id)).toBe(clean)
    expect(b.text(own)).toBe('blue one was better\n\ntyped long ago')
    expect(b.named('Scaling notes 2')).toBeFalsy()
    await b.store.undo()
    expect(b.text(id)).toContain('typed long ago')
    expect(b.text(own)).toBe('blue one was better')
  })
  test('the move is not taken back over what was written on the page since', async () => {
    const id = await lesson(), clean = b.text(id)
    await typedIn(id, (t) => `${t}\n\n## Your notes\n\nold words`)
    await moveWords(b.store, b.tutor.files, b.tutor.notes, id)
    const own = b.named('Scaling notes')!
    await b.store.save(own, 'old words\n\nnew words', b.store.read(own).hash)
    expect(await b.store.undo()).toMatchObject({ failed: ['"Scaling notes" has been changed since.'] })
    expect(b.text(own)).toBe('old words\n\nnew words')
    expect(b.text(id)).toBe(clean)
  })
  test('words still unsaved in a lesson are kept beside it, also a second time', async () => {
    const id = await lesson()
    await b.tutor.notes.keepBeside(id, 'one\n\ntwo')
    await b.tutor.notes.keepBeside(id, 'three')
    expect(b.text(b.named('Scaling notes')!)).toBe('one\n\ntwo\n\nthree')
  })
})
