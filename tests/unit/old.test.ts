/** Bringing a notebook over that was a folder of files. The folder here is made by hand, with what can be wrong in one. */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { writeFiles } from '../../server/backup.ts'
import { Db } from '../../server/db.ts'
import { check } from '../../server/old/check.ts'
import { convert } from '../../server/old/convert.ts'
import { Files } from '../../server/learn/files.ts'
import { Store } from '../../server/store.ts'
import { bringOver } from '../../server/workspace.ts'
import { emptyBoard } from '../../shared/board/types.ts'

const made: string[] = []
const temp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-old-')); made.push(d); return d }
afterEach(() => { for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true }) })
const page = (id: string, body: string, more = '') => `---\nid: ${id}\ncreated: 2026-12-0${id.length % 9}T10:00:00.000Z\n${more}---\n${body}`
const lines = (...x: object[]) => x.map((l) => `${JSON.stringify(l)}\n`).join('')
const turn = (id: string, by: string, text: unknown, more = {}) => ({ id, by, text, at: '2026-12-10T10:00:00.000Z', ...more })
const side = (...turns: object[]) => JSON.stringify({ v: 1, threads: [{ id: 't_1', anchor: { after: 'end' }, session: null, pending: null, later: { x: 1 }, turns }] })
const LESSON = '<!-- meno:lesson v=1 -->\ntaught\n<!-- /meno:lesson -->'

/** Files by their path. */
const world = (): Record<string, string | Buffer> => ({
  '.meno/v': '1', '.gitignore': '.meno/local/\n', '.DS_Store': 'x', '.meno/local/pages.json': '{"p_math":"Math.md"}',
  'Math.md': page('p_math', `# Math\n\nvectors\n\n[Sub](page:p_subpage)\n\n${LESSON}`, 'title: Math\ntags: [a, "b"]\n'),
  'Math/Sub.md': page('p_subpage', 'under\r\nit').replace(/\r?\n/g, '\r\n'),
  'Math/_boards/b_one.board.json': JSON.stringify({ ...emptyBoard('b_one'), revision: 3 }, null, 2),
  'CI-CD.md': page('p_cicd', '---\nnot front matter', 'title: "CI/CD"\nhidden: true\nmeno: loose\n'),
  'Made.md': page('p_made', 'from a board'),
  'Dropped.md': 'no id yet', 'Copy.md': page('p_math', 'a copy of the file'),
  'Loose/Inner.md': page('p_inner', 'x'),
  'Old.md': Buffer.from([0x63, 0x61, 0x66, 0xe9]), 'assets/pic.png': Buffer.from([1, 2, 3, 255]), 'Math/notes.pdf': 'pdf',
  'Math/_boards/b_bad.board.json': '{"half":',
  '.trash/p_gone/trash.json': JSON.stringify({ id: 'p_gone', title: 'Gone', stem: 'Gone', parent: 'p_math', at: '2026-12-11T10:00:00.000Z' }),
  '.trash/p_gone/Gone.md': page('p_gone', 'thrown away'), '.trash/p_gone/Gone/Kid.md': page('p_kidkid', 'with it'),
  '.trash/p_gone/Gone/_boards/b_two.board.json': JSON.stringify(emptyBoard('b_two')),
  '.meno/pages/p_math/side.json': side(turn('u_1', 'me', 'why?', { entry: 'e_1' }), turn('u_2', 'meno', ['because', 'so'], { card: { a: [1] } }), turn('u_3', 'me', 'gone', { removed: true })),
  '.meno/pages/p_gone/side.json': side(turn('u_1', 'me', 'same ids')), '.meno/pages/p_never/side.json': side(turn('u_9', 'me', 'its page is nowhere')), '.meno/pages/p_made/side.json': '{"v":1,',
  '.meno/pages/p_math/lesson.json': JSON.stringify({ v: 1, topic: 'math', markdown: 'taught', extra: 5, adhoc: { s_1: [{ id: 'x_2', kind: 'question', prompt: 'p', askBack: 'b', hints: ['h'], answer: 'a', rubric: { essential: [{ id: 'k', idea: 'i', text: 't' }] } }], s_2: [] } }),
  '.meno/entries.jsonl': `${lines({ id: 'e_1', at: '1', text: 'why?', via: 'typed', ctx: { page: 'p_math' } }, { id: 'e_2', at: '2', textRef: '.meno/local/pastes/e_2.md', via: 'typed', ctx: { page: 'p_math' } }, { id: 'e_1', at: '3', takenAs: 'question' }, { id: 'e_x', at: '4', takenAs: 'note' })}{"id":"e_3","te\n${lines({ id: 'e_1', at: '5', own: true })}`,
  '.meno/events.jsonl': lines({ id: 'ev_1', type: 'claim', at: '1', subject: 'é “x”' }, { id: 'ev_1', type: 'claim', at: '1', subject: 'the same id' }),
  '.meno/ideas.json': JSON.stringify({ v: 1, ideas: [{ id: 'i_1', label: 'I', statement: 'S', home: null, prereqs: ['i_0'], createdBy: 'x', createdAt: '1', more: 1 }] }),
  '.meno/actions.jsonl': lines({ id: 'a_00001', at: '1', what: 'Made the page Made', entry: null, commit: 'abc', page: 'p_made', steps: [{ group: 0, do: { op: 'create', page: 'p_made', title: 'Made', text: 'from', parent: null }, undo: { op: 'trash', page: 'p_made' } }], undone: false, changed: '1', times: 1 }, { id: 'a_00002', at: '2', what: 'Renamed Mth to Math', entry: null, commit: null, page: 'p_math', steps: [{ group: 0, do: { op: 'rename', page: 'p_math', from: 'Mth', to: 'Math' }, undo: { op: 'rename', page: 'p_math', from: 'Math', to: 'Mth' } }], undone: true, changed: '3', times: 2 }, { id: 'a_00001', at: '1', what: 'Made the page Made', entry: null, commit: 'abc', page: 'p_made', steps: [], undone: true, changed: '4', times: 2 }, { id: 'a_00001', at: '1', what: 'Made the page Made', entry: null, commit: 'abc', page: 'p_made', steps: [{ group: 0, do: { op: 'create', page: 'p_made', title: 'Made', text: 'from', parent: null }, undo: { op: 'trash', page: 'p_made' } }], undone: false, changed: '5', times: 3 }),
  '.meno/plan.json': JSON.stringify({ v: 1, set: { goal: 'a job', minutes: 30 } }), '.meno/settings.json': JSON.stringify({ theme: 'dark', other: { a: 1 } }), '.meno/local/state.json': JSON.stringify({ lastPage: 'p_subpage' }),
  '.meno/views.json': JSON.stringify({ v: 1, view: { groups: [{ name: 'One', pages: ['p_math', 'p_nowhere'] }, { id: 'f_2', name: 'Empty', pages: [] }], gone: [{ id: 'f_3', name: 'Bin', pages: ['p_math'], with: [], place: 0, at: '9' }] } }),
  '.meno/activity.jsonl': lines({ at: '1', page: 'p_math', words: 'w' }), '.meno/filing-examples.jsonl': lines({ at: '1', note: 'n', wrong: 'a', right: 'b', action: 'a_00001' }), '.meno/map-layout.json': JSON.stringify({ v: 1, places: { p_math: { x: 1, y: -2.5 } } }),
  '.meno/local/ops.jsonl': lines({ id: 'o_1', page: 'p_made', op: { kind: 'append_note', text: 'was on its way' } }, { id: 'o_2', page: 'p_made', op: { kind: 'append_note', text: 'done' } }, { id: 'o_2', page: 'p_made', end: 'done' }),
  '.meno/local/pastes/e_2.md': 'long words', '.meno/local/thumbs/b_one.png': Buffer.from([0x89, 0x50, 0x4e, 0x47]),
  '.meno/local/jobs/j_1/job.json': JSON.stringify({ id: 'j_1', page: 'p_math', state: 'done' }), '.meno/local/jobs/j_1/answers/k1.json': 'null', '.meno/local/jobs/j_2/answers/k1.json': '{"no":"job"}',
})
const lay = (files: Record<string, string | Buffer>, root = temp()) => { for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), text) } return root }
const all = (root: string) => (fs.readdirSync(root, { recursive: true }) as string[]).filter((f) => fs.statSync(path.join(root, f)).isFile()).sort().map((f) => `${f} ${fs.readFileSync(path.join(root, f), 'latin1')} ${fs.statSync(path.join(root, f)).mtimeMs}`)

describe('an old notebook', () => {
  it('comes over whole, and its folder stays as it is', async () => {
    const old = lay(world()), was = all(old), to = path.join(temp(), 'new')
    const r = await convert(old, to)
    expect(all(old)).toEqual(was)
    expect(r).toMatchObject({ different: [], pages: 8, trashed: 2, drawings: 2 })
    expect(fs.readdirSync(to).sort()).toEqual(['cache', 'meno.db'])

    const s = await Store.open(to, { sync: false }), files = new Files(s, Date.now)
    expect(s.read('p_math')).toMatchObject({ title: 'Math' })
    expect(s.read('p_subpage').text).toBe('under\nit')
    expect(s.read('p_cicd')).toMatchObject({ title: 'CI/CD', text: '---\nnot front matter' })
    expect(s.withRole('loose')).toBe('p_cicd')
    expect(s.getState()).toEqual({ lastPage: 'p_subpage', theme: 'dark' })
    const who = Object.fromEntries(s.all().map((p) => [p.title, [p.kind, p.author, p.parent && s.read(p.parent).title]]))
    expect(who).toEqual({ Math: ['lesson', 'meno', null], Sub: ['note', 'me', 'Math'], 'CI/CD': ['note', 'me', null], Made: ['note', 'meno', null], Dropped: ['note', 'me', null], Copy: ['note', 'me', null], Loose: ['note', 'me', null], Inner: ['note', 'me', 'Loose'] })
    expect([...files.entries.values()]).toEqual([{ id: 'e_1', at: '1', text: 'why?', via: 'typed', ctx: { page: 'p_math' }, takenAs: 'question', own: true }, expect.objectContaining({ id: 'e_2' })])
    expect(files.wordsOf('e_2')).toBe('long words')
    expect(files.lesson('p_math')).toMatchObject({ extra: 5, adhoc: { s_1: [{ id: 'x_2' }], s_2: [] } })
    // What was on its way to a page got there.
    expect(s.read('p_made').text).toBe('from a board\n\nwas on its way')
    expect(s.find('because').map((h) => h.page)).toEqual(['p_math'])
    expect(s.find('thrown')).toEqual([])
    expect(s.trashed()).toEqual([{ id: 'p_gone', title: 'Gone', at: '2026-12-11T10:00:00.000Z' }])
    await s.restore('p_gone')
    expect(s.all().find((p) => p.id === 'p_gone')!.parent).toBe('p_math')
    expect([s.read('p_kidkid').text, s.hasDrawing('p_kidkid', 'b_two')]).toEqual(['with it', false])
    await s.undo()
    // The newest that stood was undone here, and an old action can be too.
    expect(await s.undo()).toMatchObject({ what: 'Made the page Made', failed: [] })
    expect(s.has('p_made')).toBe(false)
    await s.close()
  })
  it('anything that is not the same is noticed, and told without its words', async () => {
    const old = lay(world()), to = path.join(temp(), 'new')
    await convert(old, to)
    const look = (change: string) => {
      const copy = path.join(temp(), 'meno.db')
      fs.copyFileSync(path.join(to, 'meno.db'), copy)
      const db = new Db(copy, { sync: false })
      db.sql.exec('drop trigger event_stays; pragma foreign_keys=off')
      const none = check(old, db, path.join(to, 'cache/thumbs')).different.length
      db.sql.exec(change)
      const { different } = check(old, db, path.join(to, 'cache/thumbs'))
      db.close()
      expect(JSON.stringify(different)).not.toMatch(/vectors|long words/)
      expect(none).toBe(0)
      return [different.length - none, different.map((d) => d.kind)] as const
    }
    for (const [change, kind] of [["update page set body = body || ' ' where id = 'p_math'", 'page'], ["update page set body = 'x' where id = 'p_kidkid'", 'page in the trash'], ["update page set trashed = '2027' where id = 'p_gone'", 'trash card'], ["update turn set data = replace(data, 'why', 'who')", 'conversations'], ["update board set revision = 4 where id = 'b_one'", 'drawing'], ['delete from entry where id = \'e_2\'', 'entries'], ["update event set data = replace(data, 'é', 'e')", 'events'], ["update action set data = json_set(data, '$.undone', 7) where id = 'a_00002'", 'actions'], ['update folder set place = 5 where id = \'f_old0\'', 'views'], ["delete from plan_value where key = 'goal'", 'plan'], ["update blob set body = 'x'", 'kept apart'], ['delete from exercise', 'lesson'], ['update map_place set x = 2', 'map-layout'], ["update job_step set data = '1'", 'lesson job'], ["update leftover set body = x'00' where path like 'assets%'", 'other file'], ["insert into pending_op(id, page, op) values ('o_9', 'p_made', '{}')", 'ops']] as const) {
      const [more, kinds] = look(change)
      expect(more, change).toBeGreaterThan(0)
      expect(kinds, change).toContain(kind)
    }
  })
  it('comes over with files that are written in unusual ways, and work for a page that is gone', async () => {
    const odd = { ...world(), 'Bom.md': `\ufeff${page('p_bombom', 'x')}`, 'Mixed.md': `${page('p_mixed', 'a\r\nb\nc')}`, 'End.md': '---\nid: p_ending\n---', 'assets.md': page('p_assets', 'mine'), 'Proj.md': page('p_projec', 'top'), 'proj/In.md': page('p_inside', 'in'), '.meno/local/ops.jsonl': lines({ id: 'o_1', page: 'p_nowhere', op: { kind: 'append_note', text: 'late' } }, { id: 'o_0', page: 'p_made', op: { kind: 'append_note', text: 'on time' } }) }
    const old = lay(odd), to = path.join(temp(), 'new'), r = await convert(old, to)
    expect(r.different).toEqual([])
    const db = new Db(path.join(to, 'meno.db'), { sync: false })
    expect(check(old, db, path.join(to, 'cache/thumbs')).different).toEqual([])
    expect(db.get("select title, (select title from page q where q.id = page.parent) as under from page where id = 'p_inside'")).toEqual({ title: 'In', under: 'Proj' })
    writeFiles(db, to)
    expect(fs.readFileSync(path.join(to, 'export/Other files/assets/pic.png'))).toEqual(world()['assets/pic.png'])
    db.run("update leftover set body = x'00' where path = 'as it was/Bom.md' or path = 'as it was/Mixed.md'")
    expect(check(old, db, path.join(to, 'cache/thumbs')).different.length).toBeGreaterThan(0)
    db.close()
    await expect(convert(old, path.join(old, 'new'))).rejects.toThrow('inside')
    expect(fs.existsSync(path.join(old, 'new'))).toBe(false)
  })
  it('its git history becomes earlier versions', async () => {
    const old = lay({ '.meno/v': '1', 'A.md': page('p_aaaa', 'one'), 'A/_boards/b_one.board.json': JSON.stringify(emptyBoard('b_one')) })
    const git = (...a: string[]) => execFileSync('git', ['-C', old, '-c', 'user.name=x', '-c', 'user.email=x@x', '-c', 'commit.gpgsign=false', ...a], { stdio: 'pipe' })
    const commit = (day: number) => { git('add', '-A'); execFileSync('git', ['-C', old, '-c', 'user.name=x', '-c', 'user.email=x@x', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'x'], { env: { ...process.env, GIT_COMMITTER_DATE: `2026-11-0${day}T10:00:00Z` } }) }
    git('init', '-q')
    commit(1)
    fs.renameSync(path.join(old, 'A.md'), path.join(old, 'Bé "q".md'))
    fs.renameSync(path.join(old, 'A'), path.join(old, 'Bé "q"'))
    fs.writeFileSync(path.join(old, 'Bé "q".md'), page('p_aaaa', 'two'))
    fs.writeFileSync(path.join(old, 'Bé "q"/_boards/b_one.board.json'), JSON.stringify({ ...emptyBoard('b_one'), revision: 1, title: 'T' }))
    fs.writeFileSync(path.join(old, 'Lost.md'), page('p_lost', 'nowhere now'))
    commit(2)
    fs.rmSync(path.join(old, 'Lost.md'))
    fs.writeFileSync(path.join(old, 'Bé "q".md'), page('p_aaaa', 'three'))
    commit(3)
    const to = path.join(temp(), 'new'), was = all(old), r = await convert(old, to)
    expect(all(old)).toEqual(was)
    expect(r).toMatchObject({ versions: 3, lost: 1 })
    const s = await Store.open(to, { sync: false })
    expect(s.versions('p_aaaa').map((v) => [v.by, v.made, s.version('p_aaaa', v.n)])).toEqual([['git', '2026-11-02T10:00:00.000Z', 'two'], ['git', '2026-11-01T10:00:00.000Z', 'one']])
    await s.close()
  })
  it('is refused while it is open, half done, linked elsewhere or there already, and leaves nothing behind', async () => {
    const tries: [Record<string, string>, string][] = [[{ '.meno/local/lock': String(process.ppid) }, 'still open'], [{ '.meno/local/doing.json': '{}' }, 'in the middle'], [{ '.meno/local/txn/w_1.json': '[]' }, 'in the middle']]
    for (const [more, why] of tries) { const to = path.join(temp(), 'new'); await expect(convert(lay({ ...world(), ...more }), to)).rejects.toThrow(why); expect(fs.existsSync(path.join(to, 'meno.db'))).toBe(false) }
    const old = lay(world()), to = path.join(temp(), 'new')
    fs.symlinkSync(os.tmpdir(), path.join(old, 'Out'))
    await expect(convert(old, to)).rejects.toThrow('a link')
    expect(fs.readdirSync(to)).toEqual([])
    fs.rmSync(path.join(old, 'Out'))
    await convert(old, to)
    await expect(convert(old, to)).rejects.toThrow('already')
    await expect(convert(temp(), path.join(temp(), 'x'))).rejects.toThrow('no old notebook')
  })
  it('is found at the first start, unless another folder was asked for', async () => {
    const home = temp(), root = path.join(home, 'notebook')
    lay(world(), path.join(home, 'workspace'))
    expect(await bringOver(root, true)).toBeNull()
    expect(await bringOver(root, false)).toMatchObject({ pages: 8 })
    expect(await bringOver(root, false)).toBeNull()
    // One that was there and is gone is not taken for a first start.
    fs.renameSync(path.join(root, 'meno.db'), path.join(root, 'meno.db.before-1'))
    await expect(bringOver(root, false)).rejects.toThrow('missing')
    expect(fs.existsSync(path.join(root, 'meno.db'))).toBe(false)
    await expect(bringOver(path.join(home, 'workspace'), true)).rejects.toThrow('from before the database')
    expect(await bringOver(path.join(temp(), 'notebook'), false)).toBeNull()
  })
})
