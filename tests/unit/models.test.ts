import { afterEach, expect, test } from 'vitest'
import { Gateway, ModelError, type Backend, type Role } from '../../server/learn/gateway.ts'
import { Tutor } from '../../server/learn/tutor.ts'
import { LESSON_ROLES, modelFor, msFor, type LessonModels, type LessonRole, type Writer } from '../../server/lessons/models.ts'
import { JOBS, MODELS, PICKS } from '../../server/settings.ts'
import { PARTS } from '../../shared/api.ts'
import { scripted } from '../pretend.ts'
import { pretendLessons, pretendMaker } from '../pretendLessons.ts'
import { notebook } from './notebook.ts'

const book = notebook()
let g: Gateway | null = null
afterEach(() => { g?.close(); g = null })
const picks = () => book.tutor.picks, now = () => Object.fromEntries(picks().list().parts.map((p) => [p.id, p.now]))

test('what has no pick goes by its own model, and a pick is there after a restart', async () => {
  const own = { chat: 'mid', board: 'mid', outline: 'big', write: 'big', review: 'mid', practice: 'mid', notes: 'mid', pdf: 'mid', you: 'mid' }
  expect(now()).toEqual(own)
  expect(picks().list().all.map((m) => m.name)).toEqual(['Fable 5.2', 'Opus 5.6', 'Sonnet 5.6', 'Haiku 5.5'])
  await picks().pick('board', 'big')
  await book.again()
  expect(now()).toEqual({ ...own, board: 'big' })
  await picks().pick('board', 'mid')
  // Its own model is no pick.
  expect([now(), book.store.setting('models')]).toEqual([own, {}])
})
test('a part is called by the model that does most of it, and no job is in two parts', () => {
  // Small changes to an outline have a smaller model of their own.
  for (const p of PARTS) expect(new Set(PICKS[p].jobs.filter((j) => j !== 'reviser').map((j) => JOBS[j].size)).size).toBeLessThan(2)
  const all = PARTS.flatMap((p) => PICKS[p].jobs)
  expect(new Set(all).size).toBe(all.length)
})
test('a lesson is reviewed by somebody else than its writer, unless that is picked', async () => {
  const who = () => { const c = picks().cast(); return [c.write, c.review, c.final].map((x) => x.model) }, { big, mid, top } = MODELS
  expect(who()).toEqual([big, mid, big])
  await picks().pick('write', 'mid')
  expect(who()).toEqual([mid, big, mid])
  expect(now().review).toBe('big')
  await picks().pick('review', 'mid')
  expect(who()).toEqual([mid, mid, mid])
  expect(now().review).toBe('mid')
  // Back and forth: the last one picked is the one that counts.
  for (const to of ['big', 'mid', 'big', 'mid'] as const) { await picks().pick('review', to); expect(now().review).toBe(to) }
  await picks().pick('write', 'top')
  expect(who()).toEqual([top, mid, top])
})
test('the next question goes to the model that was picked, and one that is being answered is finished by the one it has', async () => {
  const seen: string[] = [], closed: string[] = []
  let go: () => void = () => {}
  const back: Backend = (model) => ({ ask: async (t) => { seen.push(`${model} ${t}`); if (t === 'slow') await new Promise<void>((r) => { go = r }); return model }, clear: async () => {}, close: () => { closed.push(model) } })
  g = new Gateway(back, { small: 'S', mid: 'M', big: 'B', top: 'T' })
  const ask = (text: string) => g!.run({ role: 'board', system: 's', text })
  expect(await ask('a')).toBe('M')
  const slow = ask('slow')
  await new Promise((r) => setTimeout(r, 5))
  g.pick(['board'], 'big')
  expect(closed).toEqual([])
  expect([await ask('b'), g.model('talk')]).toEqual(['B', 'M'])
  go()
  expect(await slow).toBe('M')
  expect(closed).toEqual(['M'])
  g.pick(['board'], null)
  expect(await ask('c')).toBe('M')
})
test('a limit on one model says nothing about the one that is picked instead', async () => {
  g = new Gateway((model) => ({ ask: async () => { if (model === 'M') throw new ModelError('limit', undefined, Date.now() + 3600_000); return model }, clear: async () => {}, close: () => {} }), { small: 'S', mid: 'M', big: 'B', top: 'T' })
  await expect(g.run({ role: 'board', system: 's', text: 'a' })).rejects.toThrow()
  expect(g.limit('board')).not.toBeNull()
  g.pick(['board'], 'big')
  expect(g.limit('board')).toBeNull()
  expect(await g.run({ role: 'board', system: 's', text: 'a' })).toBe('B')
})
test('a lesson that has begun is finished by the models it began with, unless they set it going again', async () => {
  const by: string[] = [], { big, mid, top } = MODELS
  let hold = () => {}
  const models = (): LessonModels => { const m = pretendLessons(), saw = (role: LessonRole, w: Writer) => { by.push(`${role} ${modelFor(role, w)}`) }; return { ...m, ask: async (a) => { saw(a.role, a.writer); hold(); return m.ask(a) }, long: (a) => { saw(a.role, a.writer); return m.long(a) } } }
  await book.tutor.close()
  book.tutor = new Tutor(book.store, new Gateway(scripted(), undefined, () => book.clock), () => book.clock, { ...pretendMaker(), models })
  let picked: Promise<void> | null = null
  // They pick another one while it is read, and that call fails once, so it is begun a second time by itself.
  hold = () => { if (picked) return; picked = picks().pick('write', 'top'); throw new ModelError('failed') }
  await book.tutor.lessons!.start('trees'); await book.tutor.lessons!.idle(); await picked
  expect(by).toEqual([`write ${big}`, `review ${mid}`, `review ${mid}`, `final ${big}`])
  // One that begins after it goes by the pick.
  by.length = 0
  await book.tutor.lessons!.start('forests'); await book.tutor.lessons!.idle()
  expect(by).toEqual([`write ${top}`, `review ${mid}`, `final ${top}`])
  // It is given up, and carries on with what is picked by then.
  by.length = 0
  hold = () => { throw new ModelError('failed') }
  const page = await book.tutor.lessons!.start('hills'); await book.tutor.lessons!.idle()
  await picks().pick('review', 'big')
  by.length = 0; hold = () => {}
  await book.tutor.lessons!.goOn(page); await book.tutor.lessons!.idle()
  expect(by).toEqual([`review ${big}`, `final ${top}`])
})
test('a slower model has longer, also for lessons, and Chat has longer than the outline it waits for', () => {
  const MINUTE = 60_000
  expect([msFor('write', MODELS.big), msFor('review', MODELS.mid), msFor('review', MODELS.small)]).toEqual([LESSON_ROLES.write.ms, LESSON_ROLES.review.ms, LESSON_ROLES.review.ms])
  expect([msFor('write', MODELS.top) / LESSON_ROLES.write.ms, msFor('review', MODELS.top) / LESSON_ROLES.review.ms]).toEqual([1.5, 3])
  g = new Gateway(() => ({ ask: async () => '', clear: async () => {}, close: () => {} }))
  const time = (r: Role) => (g as unknown as { time: (r: Role) => number }).time(r) / MINUTE
  expect([time('outliner'), time('talk'), time('board')]).toEqual([20, 25, 3])
  g.pick(['outliner'], 'top'); g.pick(['board'], 'big')
  expect([time('outliner'), time('talk'), time('board')]).toEqual([30, 35, 6])
})
test('a lesson that waits for a limit goes on right away with another model that is picked', async () => {
  const by: string[] = [], { mid, top } = MODELS
  const models = (): LessonModels => { const m = pretendLessons(); return { ...m, ask: (a) => { by.push(`${a.role} ${modelFor(a.role, a.writer)}`); return m.ask(a) }, long: async (a) => { const w = modelFor(a.role, a.writer); by.push(`${a.role} ${w}`); if (w === top) throw new ModelError('limit', undefined, book.clock + 3600_000); return m.long(a) } } }
  await book.tutor.close()
  book.tutor = new Tutor(book.store, new Gateway(scripted(), undefined, () => book.clock), () => book.clock, { ...pretendMaker(), models })
  await picks().pick('write', 'top')
  for (const t of ['trees', 'forests']) await book.tutor.lessons!.start(t)
  await book.tutor.lessons!.idle()
  expect(by).toEqual([`write ${top}`])
  by.length = 0
  await picks().pick('write', 'mid')
  await book.tutor.lessons!.idle()
  const one = [`write ${mid}`, `review ${MODELS.big}`, `final ${mid}`]
  expect(by).toEqual([...one, ...one])
})
