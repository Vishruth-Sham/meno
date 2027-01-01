/** The API to the screens. Loopback only, JSON only, and every call carries the launch secret. */
import { sampleText } from './learn/samples.ts'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import fs from 'node:fs'
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import path from 'node:path'
import { z } from 'zod'
import { LEVELS, LIMITS, PARTS, SIZES, THEMES, type BoxEvent, type ServerEvent } from '../shared/api.ts'
import { Scene } from '../shared/board/ask.ts'
import { FILTERS } from '../shared/traces.ts'
import type { PageOp } from '../shared/pageOps.ts'
import { MenoError } from './errors.ts'
import { BIGGEST } from './about/files.ts'
import type { Tutor } from './learn/tutor.ts'
import { importFiles } from './import.ts'
import type { Store } from './store.ts'

const STATUS: Record<MenoError['code'], number> = { BAD_REQUEST: 400, NOT_FOUND: 404, STALE: 409, UNSAVED: 409, CONFLICT: 409, DISK: 507, REFUSED: 403 }
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.png': 'image/png', '.webp': 'image/webp' }
const id = z.string().regex(/^[a-z]+_[a-z0-9_]{4,40}$/)
const Filters = z.enum(FILTERS)
const Title = z.string().max(LIMITS.title)
/** To a question of Practice. */
const Answer = z.union([z.number(), z.array(z.number().nullable()).max(12), z.string().max(4000)]).nullable()
const Near = z.array(z.object({ n: z.number().int().positive(), text: z.string().max(40_000) })).max(8)
const Body = {
  save: z.object({ text: z.string().max(LIMITS.page).optional(), part: z.object({ from: z.number().int().min(0), to: z.number().int().min(0), insert: z.string().max(LIMITS.page) }).optional(), baseHash: z.string().max(64), ops: z.array(z.string().max(100)).max(1000).default([]), save: z.string().max(40).default(''), tab: z.string().max(60).nullable().default(null) }),
  files: z.object({ files: z.array(z.object({ path: z.string().min(1).max(1000), text: z.string().max(LIMITS.page + 10_000) })).min(1).max(2000) }),
  create: z.object({ title: Title.default(''), parent: id.nullable().default(null), board: id.nullable().default(null), folder: id.nullable().default(null) }),
  /** `folder`: the one they are in. `on`: the page they have open, whose subject the note goes in. */
  note: z.object({ folder: id.nullable().default(null), on: id.nullable().default(null), tab: z.string().max(100).nullable().default(null) }),
  place: z.object({ folder: id.nullable().optional(), parent: id.nullable().optional(), before: id.nullable().optional() }),
  folder: z.object({ name: Title, page: id.nullable().default(null), inside: id.nullable().default(null) }),
  folderChange: z.object({ name: Title.optional(), before: id.nullable().optional(), inside: id.nullable().optional() }),
  patch: z.object({ step: z.boolean().default(false), title: Title.optional(), parent: id.nullable().optional() }),
  models: z.object({ part: z.enum(PARTS), to: z.enum(SIZES) }),
  state: z.object({ lastPage: id.nullable().optional(), theme: z.enum(THEMES).optional() }),
  /** `trace`: the one that is open in it. */
  tab: z.object({ page: id.nullable().optional(), dirty: z.boolean().optional(), trace: id.nullable().optional() }),
  undo: z.object({ action: id.optional(), entry: id.optional() }),
  /** “undo”, typed in the box of a page, of a chat or of the Map. */
  undoHere: z.object({ page: id.or(z.literal('map')), way: z.enum(['undo', 'redo']) }),
  words: z.object({ text: z.string().max(2_000_000).refine((t) => t.trim()) }),
  /** `lesson`: beside this one. */
  chat: z.object({ fresh: z.boolean().default(false), lesson: id.nullable().default(null) }),
  /** What is typed on the map is kept on a page of its own. */
  box: z.object({ page: z.union([id, z.literal('map')]), text: z.string().max(LIMITS.entry).refine((t) => t.trim()), scene: Scene.nullable().optional(), via: z.enum(['typed', 'voice']).optional(), section: z.string().max(400).optional(),
    /** What is marked on the page it is asked on. */
    marked: z.string().max(20_000).optional(),
    /** Nothing Meno said is in sight where this was typed. */
    unseen: z.boolean().optional(),
    /** In a chat: the page that is open beside it, or the whiteboard from that chat that fills the screen, where this was typed. */
    beside: z.union([id, z.string().regex(/^(?:sheet:sh|outline:ol)_\w{1,60}$/)]).optional(), over: id.optional() }),
  /** What was highlighted in a PDF, and the pages around it. */
  pdf: z.object({ quote: z.string().max(20_000).refine((t) => t.trim()), name: z.string().min(1).max(300), path: z.string().startsWith('/').max(4000), page: z.number().int().positive().nullable().default(null), near: Near.default([]), again: z.boolean().optional() }),
  pdfPages: z.object({ chat: id, entry: id, page: z.number().int().positive().nullable().default(null), near: Near }),
  pdfOpen: z.object({ page: id, turn: id }),
  undrawn: z.object({ tab: z.string().min(1).max(60) }),
  board: z.object({ page: id, board: z.unknown(), base: z.number().int().min(0), tab: z.string().max(60).nullable().optional() }),
  picture: z.object({ png: z.string().max(4_000_000) }),
  on: z.object({ page: id }),
  persona: z.object({ board: id, name: z.string().min(1).max(300), text: z.string() }),
  pick: z.object({ persona: id.nullable() }),
  subject: z.object({ name: z.string().min(1).max(200) }),
  goOn: z.object({ page: id, name: z.string().min(1).max(200) }),
  cancel: z.object({ entry: id }),
  making: z.object({ what: z.enum(['stop', 'go']), all: z.boolean().optional() }),
  file: z.object({ path: z.string().min(1).max(4000) }),
  onDisk: z.object({ path: z.string().max(4000) }),
  meet: z.object({ bring: z.boolean().default(false) }),
  meetPress: z.object({ page: id, do: z.enum(['enough', 'more', 'save', 'bring']) }),
  meetEdit: z.object({ page: id, row: id, text: z.string().max(1000).optional(), level: z.enum(LEVELS).nullable().optional(), remove: z.boolean().default(false) }),
  meetAgain: z.object({ page: id, row: id }),
  meetUndo: z.object({ page: id, step: z.number().int().min(0) }),
  /** `use`: Meno may go by them. `old`: read the chats from before there were any, or stop that. */
  lines: z.object({ use: z.boolean().optional(), old: z.boolean().optional() }),
  books: z.object({ use: z.boolean() }),
  line: z.object({ text: z.string().max(1000) }),
  about: z.object({ row: z.string().max(100), text: z.string().max(1000).optional(), level: z.enum(LEVELS).nullable().optional(), remove: z.boolean().default(false) }),
  goal: z.discriminatedUnion('do', [z.object({ do: z.literal('show'), id: id.nullable() }), z.object({ do: z.literal('rename'), id, name: z.string().min(1).max(120) }), z.object({ do: z.enum(['away', 'back', 'delete']), id })]),
  /** A topic of the page, one they name, or what is worth asking again. */
  topic: z.object({ topic: z.string().min(1).max(300) }),
  row: z.object({ row: z.string().min(1).max(60) }),
  practice: z.union([z.object({ topic: z.string().min(1).max(300) }), z.object({ name: z.string().min(1).max(200) }), z.object({ review: z.literal(true) })]),
  answer: z.object({ question: id, answer: Answer }),
  check: z.object({ answers: z.record(id, Answer) }),
  off: z.object({ question: id, why: z.enum(['misread', 'lucky', 'wrong']).nullable() }),
  goalCheck: z.object({ page: id, goal: id }),
  study: z.object({ page: id.nullable().default(null), what: z.discriminatedUnion('do', [z.object({ do: z.literal('aside') }), z.object({ do: z.literal('remove'), row: id, idea: id.optional() }), z.object({ do: z.literal('apply'), turn: id }), z.object({ do: z.literal('not'), turn: id })]) }),
}

export type HttpOptions = { secret?: string; dist?: string; alsoPort?: number }

export function createServer(store: Store, tutor: Tutor, opts: HttpOptions = {}): { server: http.Server; secret: string } {
  const secret = opts.secret || randomBytes(24).toString('hex')
  const side = tutor.notes.side
  const rightSecret = (s: string | null | undefined) => !!s && Buffer.byteLength(s) === Buffer.byteLength(secret) && timingSafeEqual(Buffer.from(s), Buffer.from(secret))

  /** What was said on the map is shown there, and not on the page that keeps it. */
  const screen = (page: string) => (page === store.withRole('week') ? 'map' : store.isChat(page) ? `chat:${page}` : page)
  const server = http.createServer((req, res) => {
    handle(req, res).catch((e: unknown) => {
      if (res.headersSent) { res.end(); return }
      if (e instanceof MenoError) { json(res, STATUS[e.code], { code: e.code, message: e.message, ...e.extra }); return }
      if (e instanceof z.ZodError) { json(res, 400, { code: 'BAD_REQUEST', message: 'That request was not understood.' }); return }
      console.error('request failed:', (e as Error).stack)
      json(res, 500, { code: 'FAILED', message: 'Something went wrong in Meno.' })
    })
  })

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const port = (server.address() as { port: number }).port
    const hosts = [port, opts.alsoPort].filter(Boolean).flatMap((p) => [`127.0.0.1:${p}`, `localhost:${p}`])
    // A web page that points its own name at this Mac still sends its own name here.
    if (!hosts.includes(req.headers.host ?? '')) throw new MenoError('REFUSED', 'Not allowed.')
    if (req.headers.origin && !hosts.some((h) => req.headers.origin === `http://${h}`)) throw new MenoError('REFUSED', 'Not allowed.')
    const url = new URL(req.url ?? '/', 'http://meno')
    const parts = url.pathname.split('/').filter(Boolean).map((p) => { try { return decodeURIComponent(p) } catch { throw new MenoError('BAD_REQUEST', 'That address is not valid.') } })
    if (parts[0] !== 'api') return page(req, res, url.pathname)

    const live = url.pathname === '/api/events'
    if (!rightSecret(live ? url.searchParams.get('k') : (req.headers['x-meno-secret'] as string | undefined))) { json(res, 401, { code: 'SECRET', message: 'Meno was restarted.' }); return }
    if (live) return events(req, res, url.searchParams.get('tab') ?? '')
    const route = `${req.method} ${parts.slice(1).map((p, i) => (i === 1 && parts[1] !== 'state' ? ':id' : p)).join('/')}`
    const one = parts[2] ?? ''
    // One of the earlier versions, by its number.
    if (req.method === 'GET' && parts.length === 5 && parts[3] === 'versions' && /^\d{1,9}$/.test(parts[4]!)) {
      if (parts[1] === 'pages') return json(res, 200, { text: store.version(one, Number(parts[4])) })
      if (parts[1] === 'boards') return json(res, 200, tutor.boards.version(one, Number(parts[4])))
    }
    switch (route) {
      case 'GET tree': return json(res, 200, tutor.madeIn(store.tree()))
      case 'GET pages/:id': return json(res, 200, store.read(one, url.searchParams.get('tab') ?? ''))
      case 'PUT pages/:id': {
        const b = Body.save.parse(await body(req))
        if (b.text === undefined && !b.part) throw new MenoError('BAD_REQUEST', 'There is nothing to save.')
        return json(res, 200, await store.save(one, b.part ?? b.text ?? '', b.baseHash, b.ops, b.tab, b.save))
      }
      case 'POST pages': {
        const b = Body.create.parse(await body(req))
        return json(res, 200, { id: b.folder ? await side.createIn(b.folder, b.title, b.board) : await store.createPage(b.title, b.parent, { board: b.board }) })
      }
      case 'POST notes': return json(res, 200, { id: await tutor.notes.fresh.begin(Body.note.parse(await body(req))) })
      case 'POST import': return json(res, 200, await importFiles(store, Body.files.parse(await body(req, 60_000_000)).files))
      case 'GET files': return json(res, 200, tutor.theirs.list())
      case 'POST files': {
        const named = String(req.headers['x-meno-name'] ?? ''), instead = req.headers['x-meno-instead'], name = (() => { try { return decodeURIComponent(named) } catch { return '' } })()
        if (!name.trim() || name.length > 1000) throw new MenoError('BAD_REQUEST', 'A file needs a name.')
        const old = typeof instead === 'string' ? id.parse(instead) : null, at = tutor.theirs.coming()
        try { await toDisk(req, at) } catch (e) { fs.rmSync(at, { force: true }); throw e }
        return json(res, 200, await tutor.theirs.take(at, name, old))
      }
      case 'GET files/:id': return json(res, 200, tutor.theirs.text(one))
      case 'DELETE files/:id': return json(res, 200, { action: await tutor.theirs.trash(one) })
      case 'DELETE files/:id/forever': await tutor.theirs.forever(one); return json(res, 200, {})
      case 'POST files/:id/restore': return json(res, 200, { action: await tutor.theirs.trash(one, false) })
      case 'POST files/:id/open': await tutor.theirs.original(one, 'open'); return json(res, 200, {})
      case 'POST files/:id/finder': await tutor.theirs.original(one, 'finder'); return json(res, 200, {})
      case 'POST files/:id/scan': tutor.theirs.scan(one); return json(res, 200, {})
      case 'GET personas/:id': return json(res, 200, tutor.personas.list(one))
      case 'PUT personas/:id': return json(res, 200, await tutor.personas.pick(one, Body.pick.parse(await body(req)).persona))
      case 'POST personas': { const b = Body.persona.parse(await body(req)); return json(res, 200, await tutor.personas.add(b.board, b.name, b.text)) }
      case 'DELETE personas/:id': await tutor.personas.remove(one); return json(res, 200, {})
      case 'GET folder': return json(res, 200, await tutor.folder.state())
      case 'DELETE folder': await tutor.folder.remove(); return json(res, 200, null)
      case 'POST folder/:id': {
        if (one === 'inside') return json(res, 200, await tutor.folder.inside(Body.onDisk.parse(await body(req)).path))
        if (one === 'choose') return json(res, 200, await tutor.folder.choose(Body.onDisk.parse(await body(req)).path))
        if (one === 'bring') return json(res, 200, await tutor.bringFile(Body.file.parse(await body(req)).path))
        break
      }
      case 'GET pages/:id/versions': return json(res, 200, store.versions(one))
      case 'GET boards/:id/versions': return json(res, 200, tutor.boards.versions(one))
      case 'PATCH pages/:id': {
        const b = Body.patch.parse(await body(req))
        if (b.title !== undefined) await store.rename(one, b.title, b.step)
        if (b.parent !== undefined) await store.move(one, b.parent)
        return json(res, 200, {})
      }
      case 'PUT pages/:id/place': return json(res, 200, { action: await side.move(one, Body.place.parse(await body(req))) })
      case 'DELETE pages/:id': return json(res, 200, { action: await side.trash(one) })
      case 'POST folders': { const b = Body.folder.parse(await body(req)); return json(res, 200, await side.create(b.name, b.page, null, b.inside)) }
      case 'PATCH folders/:id': {
        const b = Body.folderChange.parse(await body(req))
        if (b.name !== undefined) await side.rename(one, b.name)
        if (b.before !== undefined || b.inside !== undefined) await side.moveFolder(one, b.before ?? null, b.inside)
        return json(res, 200, {})
      }
      case 'DELETE folders/:id': return json(res, 200, { action: await side.trashFolder(one) })
      case 'POST folders/:id/restore': await side.restoreFolder(one); tutor.lessons?.resume(); return json(res, 200, {})
      case 'POST pages/:id/restore': await store.restore(id.parse(one)); tutor.lessons?.resume(); return json(res, 200, {})
      case 'POST boards/:id/undrawn': return json(res, 200, tutor.boards.undrawn(one, Body.undrawn.parse(await body(req)).tab))
      case 'DELETE boards/:id/undrawn': await tutor.boards.drawn(one); return json(res, 200, {})
      case 'GET boards/:id': return json(res, 200, tutor.boards.read(one))
      case 'PUT boards/:id': { const b = Body.board.parse(await body(req, 60_000_000)); return json(res, 200, await tutor.boards.save(one, b.page, b.board, b.base, b.tab ?? null)) }
      case 'PUT boards/:id/picture': await tutor.boards.picture(one, Body.picture.parse(await body(req)).png); return json(res, 200, {})
      case 'GET trash': return json(res, 200, [...side.trashed(), ...tutor.theirs.trashed()].sort((a, b) => b.at.localeCompare(a.at)))
      case 'POST undo-here': { const b = Body.undoHere.parse(await body(req)), r = await tutor.undoHere(b.page === 'map' ? await tutor.plans.talk() : b.page, b.way); await tutor.books.mend(); tutor.lessons?.resume(); return json(res, 200, r) }
      case 'POST undo': { const b = Body.undo.parse(await body(req)), r = b.entry ? await store.undoFor(b.entry) : await store.undo(b.action); await tutor.books.mend(); tutor.lessons?.resume(); store.tabs.all({ type: 'lines' }); store.tabs.all({ type: 'books' }); return json(res, 200, r) }
      case 'POST redo': { const r = await store.redo(); await tutor.books.mend(); tutor.lessons?.resume(); store.tabs.all({ type: 'lines' }); store.tabs.all({ type: 'books' }); return json(res, 200, r) }
      case 'GET models': return json(res, 200, tutor.picks.list())
      case 'PUT models': { const b = Body.models.parse(await body(req)); await tutor.picks.pick(b.part, b.to); return json(res, 200, tutor.picks.list()) }
      case 'GET state': return json(res, 200, store.getState())
      case 'PUT state': await store.setState(Body.state.parse(await body(req))); return json(res, 200, {})
      case 'POST tabs/:id': { const { trace, ...b } = Body.tab.parse(await body(req)); store.tabs.update(one, b); if (trace !== undefined && tutor.traces?.on) tutor.traces.watch(one, trace); return json(res, 200, {}) }
      case 'GET traces': case 'GET traces/:id': case 'GET traces/:id/text': case 'GET traces/:id/raw': {
        // While that flag is off there is nothing of the kind.
        const all = tutor.traces?.on ? tutor.traces : null, q = url.searchParams
        if (!all) break
        if (parts.length === 2) return json(res, 200, all.list({ filter: Filters.parse(q.get('filter') ?? 'All'), q: (q.get('q') ?? '').slice(0, 200), from: Math.max(0, Number(q.get('from')) || 0) }))
        const got = parts.length === 3 ? all.trace(one) : parts[3] === 'raw' ? await all.raw(one) : await all.text(one, q.get('key') ?? '')
        if (!got) throw new MenoError('NOT_FOUND', 'That trace is not here any more.')
        return json(res, 200, got)
      }
      case 'GET search': { const q = (url.searchParams.get('q') ?? '').slice(0, 300); return json(res, 200, [...tutor.notes.search(q), ...tutor.theirs.find(q)].sort((a, b) => b.score - a.score).map((h) => ({ ...h, page: h.file ? '' : screen(h.page), text: h.text.slice(0, 600) }))) }
      case 'GET folders': { const f = tutor.notes.sidebar(); return json(res, 200, f && { groups: f.groups.map((g) => ({ ...g, pages: tutor.madeIn(g.pages) })), rest: tutor.madeIn(f.rest) }) }
      case 'GET talk/:id': store.read(one); return json(res, 200, tutor.talk(one))
      case 'GET written/:id': { store.read(one); const { markdown, topic } = tutor.files.lesson(one); return json(res, 200, { markdown: typeof markdown === 'string' ? markdown : sampleText(topic), locked: store.locked(one) }) }
      case 'POST words/:id': store.read(one); await tutor.notes.keepBeside(one, Body.words.parse(await body(req)).text); return json(res, 200, {})
      case 'GET sources/:id': store.read(one); if (!tutor.lessons) break; return json(res, 200, tutor.lessons.proofs(one))
      case 'POST making/:id': { const { what, all } = Body.making.parse(await body(req)); store.read(one); await (what === 'stop' && all ? tutor.lessons?.haltAll() : what === 'stop' ? tutor.lessons?.halt(one) : tutor.lessons?.goOn(one)); return json(res, 200, {}) }
      case 'GET making': return json(res, 200, tutor.lessons?.all() ?? [])
      case 'POST warm/:id': if (store.has(one)) tutor.warm(one); return json(res, 200, {})
      case 'POST box': { const b = Body.box.parse(await body(req)); return lines(res, async (emit) => tutor.box(b.page === 'map' ? await tutor.plans.talk() : b.page, b.text.trim(), emit, b.scene ?? null, b.via, b.section ?? null, { marked: b.marked, unseen: b.unseen, beside: b.beside, over: b.over })) }
      case 'POST pdf': { const b = Body.pdf.parse(await body(req)); return lines(res, (emit) => tutor.highlighted(b, emit)) }
      case 'POST pdf/:id': {
        if (one === 'warm') { tutor.warmPdf(); return json(res, 200, {}) }
        if (one === 'pages') { const b = Body.pdfPages.parse(await body(req)); await tutor.pagesOf(b.chat, b.entry, b.page, b.near); return json(res, 200, {}) }
        if (one === 'open') { const b = Body.pdfOpen.parse(await body(req)); await tutor.openPdf(b.page, b.turn); return json(res, 200, {}) }
        break
      }
      case 'GET chats': return json(res, 200, tutor.chats())
      case 'POST chats': { const b = Body.chat.parse(await body(req)); return json(res, 200, { id: await tutor.chatNow(b.fresh, b.lesson) }) }
      case 'POST meet': return json(res, 200, { id: await tutor.startMeet(Body.meet.parse(await body(req)).bring) })
      case 'POST meet/:id': {
        if (one === 'press') { const b = Body.meetPress.parse(await body(req)); return lines(res, (emit) => tutor.pressMeet(b.page, b.do, emit)) }
        if (one === 'edit') { const b = Body.meetEdit.parse(await body(req)); await tutor.meet.edit(b.page, b.row, b.remove ? null : { ...(b.text !== undefined && { text: b.text }), ...(b.level !== undefined && { level: b.level }) }); return json(res, 200, {}) }
        if (one === 'again') { const b = Body.meetAgain.parse(await body(req)); await tutor.meet.again(b.page, b.row); return json(res, 200, {}) }
        if (one === 'undo') { const b = Body.meetUndo.parse(await body(req)); await tutor.meet.undo(b.page, b.step); return json(res, 200, {}) }
        if (one === 'leave') return json(res, 200, { back: await tutor.leaveMeet(Body.on.parse(await body(req)).page) })
        if (one === 'back') { await tutor.meet.back(Body.on.parse(await body(req)).page); return json(res, 200, {}) }
        break
      }
      case 'GET about': return json(res, 200, tutor.you.all())
      case 'POST about': await tutor.notes.aboutPage(); return json(res, 200, tutor.you.all())
      case 'PUT about': { const b = Body.about.parse(await body(req)); return json(res, 200, b.remove ? await tutor.you.remove(b.row) : await tutor.you.change(b.row, { ...(b.text !== undefined && { text: b.text }), ...(b.level !== undefined && { level: b.level }) })) }
      case 'POST study': { const b = Body.study.parse(await body(req)); return json(res, 200, await tutor.pressPlan(b.page, b.what)) }
      case 'POST study/:id': {
        if (one === 'open') return json(res, 200, await tutor.learnIn(Body.subject.parse(await body(req)).name))
        if (one === 'go') { const b = Body.goOn.parse(await body(req)); return lines(res, (emit) => tutor.learn(b.page, b.name, emit)) }
        if (one !== 'start') break
        const { page } = Body.on.parse(await body(req)); return lines(res, (emit) => tutor.startPlan(page, emit)) }
      case 'POST goals': return json(res, 200, await tutor.pressGoal(Body.goal.parse(await body(req))))
      case 'POST goals/:id': {
        if (one !== 'check') break
        const b = Body.goalCheck.parse(await body(req)); return lines(res, (emit) => tutor.checkGoal(b.page, b.goal, emit)) }
      case 'GET practice': return json(res, 200, tutor.practice.home())
      case 'DELETE practice': return json(res, 200, await tutor.practice.remove(Body.topic.parse(await body(req)).topic))
      case 'GET review': return json(res, 200, { ready: tutor.practice.ready() })
      case 'POST practice': return json(res, 200, { id: await tutor.practice.begin(Body.practice.parse(await body(req))) })
      case 'GET practice/:id': return json(res, 200, tutor.practice.view(one))
      case 'PUT practice/:id': { const b = Body.answer.parse(await body(req)); await tutor.practice.answer(one, b.question, b.answer); return json(res, 200, {}) }
      case 'POST outline': return json(res, 200, { id: await tutor.outlines.of(Body.on.parse(await body(req)).page) })
      case 'GET outline/:id': return json(res, 200, tutor.outlines.view(one))
      case 'POST outline/:id/out': await tutor.outlines.takeOut(one, Body.row.parse(await body(req)).row); return json(res, 200, tutor.outlines.view(one))
      case 'POST outline/:id/in': await tutor.outlines.putBack(one, Body.row.parse(await body(req)).row); return json(res, 200, tutor.outlines.view(one))
      case 'POST outline/:id/write': await tutor.outlines.write(one); return json(res, 200, tutor.outlines.view(one))
      case 'POST outline/:id/stop': await tutor.outlines.stop(one); return json(res, 200, tutor.outlines.view(one))
      case 'POST practice/:id/again': await tutor.practice.again(one); return json(res, 200, tutor.practice.view(one))
      case 'POST practice/:id/check': await tutor.practice.check(one, Body.check.parse(await body(req)).answers); return json(res, 200, tutor.practice.view(one))
      case 'POST practice/:id/off': { const b = Body.off.parse(await body(req)); await tutor.practice.off(one, b.question, b.why); return json(res, 200, tutor.practice.view(one)) }
      case 'GET lines': return json(res, 200, tutor.recall.view())
      case 'POST lines': { const b = Body.lines.parse(await body(req)); if (b.use !== undefined) await tutor.recall.use(b.use); if (b.old !== undefined) await tutor.jots.readOld(b.old); return json(res, 200, tutor.recall.view()) }
      case 'PUT lines/:id': return json(res, 200, await tutor.jots.fix(one, Body.line.parse(await body(req)).text))
      case 'DELETE lines/:id': return json(res, 200, await tutor.jots.forget(one))
      case 'GET books': return json(res, 200, tutor.books.list())
      case 'POST books': await tutor.books.use(Body.books.parse(await body(req)).use); return json(res, 200, tutor.books.list())
      case 'GET books/:id': return json(res, 200, tutor.books.view(one))
      case 'DELETE books/:id': return json(res, 200, await tutor.books.forgetBook(one))
      case 'PUT book-lines/:id': return json(res, 200, await tutor.books.fix(one, Body.line.parse(await body(req)).text))
      case 'DELETE book-lines/:id': return json(res, 200, await tutor.books.forget(one))
      case 'POST book-lines/:id/open': await tutor.openNote(one); return json(res, 200, {})
      case 'GET map': return json(res, 200, await tutor.plans.map())
      case 'POST box/:id': if (one !== 'cancel') break; tutor.cancel(Body.cancel.parse(await body(req)).entry); return json(res, 200, {})
      case 'POST turns/:id/remove': await tutor.remove(Body.on.parse(await body(req)).page, one); return json(res, 200, {})
      case 'POST turns/:id/wait-what': { const b = Body.on.parse(await body(req)); return lines(res, (emit) => tutor.waitWhat(b.page, one, emit)) }
      case 'GET health': return json(res, 200, store.health())
      // The browser tests ask for operations here.
      case 'POST test/:id': {
        if (process.env.MENO_TEST !== '1') throw new MenoError('NOT_FOUND', 'There is nothing at that address.')
        const b = (await body(req)) as { page: string; op: PageOp }
        await store.submit(b.page, b.op)
        return json(res, 200, {})
      }
    }
    throw new MenoError('NOT_FOUND', 'There is nothing at that address.')
  }

  function events(req: IncomingMessage, res: ServerResponse, tabId: string): void {
    if (!/^[\w-]{6,60}$/.test(tabId)) throw new MenoError('BAD_REQUEST', 'A tab needs a name.')
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' })
    const send = (e: ServerEvent) => { res.write(`data: ${JSON.stringify(e)}\n\n`) }
    const tab = store.tabs.add(tabId, send)
    send({ type: 'hello', boot: store.boot })
    const beat = setInterval(() => res.write(': still here\n\n'), 20_000)
    req.on('close', () => { clearInterval(beat); store.tabs.drop(tab) })
  }

  /** The built app. The page itself is handed the secret, which no other site can read. */
  async function page(req: IncomingMessage, res: ServerResponse, where: string): Promise<void> {
    const dist = opts.dist
    if (!dist || (req.method !== 'GET' && req.method !== 'HEAD')) throw new MenoError('NOT_FOUND', 'There is nothing at that address.')
    const file = path.join(dist, path.normalize(where))
    const asset = file.startsWith(path.join(dist, 'assets') + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()
    const safe = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin' }
    if (asset) {
      res.writeHead(200, { ...safe, 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'max-age=31536000, immutable' })
      fs.createReadStream(file).pipe(res)
      return
    }
    if (where !== '/') throw new MenoError('NOT_FOUND', 'There is nothing at that address.')
    const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8').replace('%MENO_SECRET%', secret)
    res.writeHead(200, { ...safe, 'Content-Type': TYPES['.html']!, 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' data:; frame-ancestors 'none'" })
    res.end(html)
  }
  return { server, secret }
}

/** An answer that arrives bit by bit, one JSON object per line. It goes on, and is kept, if nobody is reading any more. */
async function lines(res: ServerResponse, work: (emit: (e: BoxEvent) => void) => Promise<void>): Promise<void> {
  const emit = (e: BoxEvent) => {
    if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
    if (!res.destroyed) res.write(`${JSON.stringify(e)}\n`)
  }
  try { await work(emit) } catch (e) {
    if (!res.headersSent) throw e
    if (!(e instanceof MenoError)) console.error('reply failed:', (e as Error).stack)
    emit({ type: 'line', text: e instanceof MenoError ? e.message : 'Something went wrong in Meno. What you wrote is kept.' })
  }
  emit({ type: 'done' })
  res.end()
}
function json(res: ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
  res.end(JSON.stringify(data))
}
/** What is sent is a file as it is. It goes to the disk as it comes. */
async function toDisk(req: IncomingMessage, at: string): Promise<void> {
  if (req.headers['content-type'] !== 'application/octet-stream') throw new MenoError('BAD_REQUEST', 'That request was not understood.')
  const big = () => new MenoError('BAD_REQUEST', 'A file can be 50 MB at most.')
  if (Number(req.headers['content-length'] ?? 0) > BIGGEST) throw big()
  const h = await fs.promises.open(at, 'wx', 0o600)
  let size = 0
  try { for await (const c of req) { size += (c as Buffer).length; if (size > BIGGEST) throw big(); await h.writeFile(c as Buffer) } await h.sync() } finally { await h.close() }
}
async function body(req: IncomingMessage, most = LIMITS.body * 2): Promise<unknown> {
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new MenoError('BAD_REQUEST', 'Only JSON is accepted.')
  const parts: Buffer[] = []
  let size = 0
  for await (const c of req) {
    size += (c as Buffer).length
    if (size > most) throw new MenoError('BAD_REQUEST', 'That is too large.')
    parts.push(c as Buffer)
  }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8') || '{}') } catch { throw new MenoError('BAD_REQUEST', 'That was not valid JSON.') }
}
