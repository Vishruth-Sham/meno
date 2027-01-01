/**
 * The one database file that holds everything in Meno, and the only code that talks to SQLite. What belongs together is
 * written in one `tx`: all of it is there afterwards, also after a crash, or none of it.
 *
 * Rows that were JSON objects before keep them whole in `data`. The columns beside it are worked out from it by SQLite,
 * so nothing is stored twice and a part that a later version adds is never dropped.
 */
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite'
import { MenoError } from './errors.ts'

export const VERSION = 9
const from = (key: string, type = 'text') => `${type} generated always as (json_extract(data, '$.${key}')) virtual`

/** Files about them, such as a write-up of a project. The originals are in the folder `files`; this is what they are and the words in them, page by page. */
const FILES = `
create table file(id text primary key, name text not null, kind text not null check (kind in ('pdf', 'word', 'markdown', 'text')), added text not null, trashed text) strict;
create table file_version(file text not null references file(id) on delete cascade, n int not null, stored text not null, hash text not null, pages int not null, at text not null, read text not null check (read in ('text', 'none', 'claude')), primary key (file, n)) strict;
create table file_text(file text not null, n int not null, page int not null, body text not null, primary key (file, n, page), foreign key (file, n) references file_version(file, n) on delete cascade) strict;`

/** Practice: what a topic consists of, each question that was made with what is right, and each sheet with what they answered. */
const PRACTICE = `
create table practice_topic(key text primary key, data text not null) strict;
create table practice_question(n integer primary key, id text not null unique, topic ${from('topic')}, idea ${from('idea')}, data text not null) strict;
create index practice_question_idea on practice_question(idea);
create table practice_sheet(n integer primary key, id text not null unique, topic ${from('topic')}, state ${from('state')}, data text not null) strict;
create index practice_sheet_state on practice_sheet(state);`

/**
 * What came out of their chats, as short lines under topics, each with the words it rests on. A line is never rewritten: it is
 * added, it gives way to a newer one, or they fix or forget it. `action` is what fixed or forgot it, and `made_by` what put it
 * there when that was by hand, so that both can be taken back. `find_vec` is what the search by meaning goes by, and can be made again.
 */
const LINES = `
create table topic(id text primary key, name text not null, home text, made text not null) strict;
create table note(n integer primary key, id text not null unique, topic text not null references topic(id) on delete cascade, kind text not null check (kind in ('covered', 'clicked', 'stuck', 'example', 'building', 'said')), line text not null,
  from_at text not null, until_at text, made_at text not null, replaced_by text, by text not null check (by in ('me', 'meno')), state text not null default 'live' check (state in ('live', 'retired', 'fixed', 'forgotten')), action text, made_by text) strict;
create index note_topic on note(topic);
create table note_source(note text not null references note(id) on delete cascade, chat text not null, turn text not null, quote text not null, primary key (note, turn, quote)) strict;
create index note_source_turn on note_source(turn);
create table note_read(chat text primary key, turn text not null, at text not null) strict;
create trigger note_source_gone after delete on turn begin
  delete from note where id in (select note from note_source where turn = old.id) and not exists (select 1 from note_source s where s.note = note.id and s.turn <> old.id);
  delete from note_source where turn = old.id;
  delete from topic where id not in (select topic from note);
end;
create table find_vec(doc integer primary key, model text not null, v blob not null) strict;
create trigger find_vec_gone after delete on find_doc begin delete from find_vec where doc = old.n; end;`

/** What a topic is a part of. */
const SUBJECT = 'alter table topic add column subject text;'

/**
 * What is kept of each PDF they ask about in Preview, never the PDF itself. `book_page` has a mark of how each page begins
 * and ends, by which the PDF is known again after it was renamed or moved, and whether the page was read for the notes.
 * What was asked rests on that turn and is gone with it. `edits` is what they made of a line, each with the action that did
 * it, and `gone` is the action that forgot it, so that both can be taken back.
 */
const BOOKS = `
create table book(n integer primary key, id text not null unique, name text not null, path text not null, pages int not null, furthest int not null default 0, sections text, made text not null, at text not null, gone text) strict;
create index book_path on book(path);
create table book_page(book text not null references book(id) on delete cascade, page int not null, head text not null, tail text not null, read int not null default 0, primary key (book, page)) strict, without rowid;
create index book_page_head on book_page(head);
create index book_page_tail on book_page(tail);
create table book_line(n integer primary key, id text not null unique, book text not null references book(id) on delete cascade, kind text not null check (kind in ('book', 'term', 'asked', 'stuck', 'clicked')), line text not null, page int, quote text not null,
  turn text, chat text, whole int not null default 0, at text not null, until_at text, edits text not null default '[]', gone text) strict;
create index book_line_book on book_line(book);
create index book_line_turn on book_line(turn);
create table book_read(chat text primary key, turn text not null) strict;
create trigger book_line_gone after delete on turn begin delete from book_line where turn = old.id; end;`

/** Which pages of a PDF count as read. */
const SPANS = 'alter table book add column spans text;'
/** Notes come from what they ask about, so nothing is kept of what they have read. */
const PLAIN = 'drop table book_read; alter table book drop column furthest; alter table book drop column spans; alter table book drop column sections; alter table book_page drop column read;'
const SCHEMA = `
-- Pages and boards
create table page(
  id text primary key, parent text references page(id), title text not null, body text not null, hash text not null,
  kind text not null default 'note' check (kind in ('note', 'lesson')), author text not null default 'me' check (author in ('me', 'meno')),
  role text, hidden int not null default 0, board text, created text not null, changed text not null,
  trashed text, bin text,
  head text not null default '[]', eol text not null default 'lf', file text
) strict;
create index page_parent on page(parent);
create table folder(id text primary key, name text not null, place int not null, subject int not null default 0, trashed text, took text, stood int, inside text) strict;
create table folder_page(folder text not null references folder(id) on delete cascade, place int not null, page text not null, primary key (folder, place)) strict;
create table page_order(place integer primary key, page text not null) strict;
create table board(id text primary key, page text not null references page(id), title text not null, revision int not null, applied text) strict;
create index board_page on board(page);
create table board_item(board text not null references board(id) on delete cascade, id text not null, z int not null, data text not null, kind ${from('kind')}, by ${from('createdBy')}, entry ${from('runId')}, primary key (board, id)) strict;
create table board_change(n integer primary key, board text not null references board(id) on delete cascade, data text not null) strict;
create index board_change_board on board_change(board);
create table blob(id text primary key, body text not null) strict;

-- Talk. A thread without a page is a chat of its own, and only those have a name.
create table thread(n integer primary key, id text not null, page text references page(id), name text, place int not null, data text not null) strict;
create index thread_page on thread(page, place);
create unique index thread_chat on thread(id) where page is null;
create table turn(n integer primary key, thread int not null references thread(n) on delete cascade, place int not null, data text not null,
  id ${from('id')}, by ${from('by')}, at ${from('at')}, entry ${from('entry')}, removed ${from('removed', 'int')}) strict;
create index turn_thread on turn(thread, place);
create index turn_id on turn(id);
create index turn_entry on turn(entry);
create table entry(n integer primary key, id text not null unique, data text not null, at ${from('at')}, via ${from('via')}, page ${from('ctx.page')}, taken_as ${from('takenAs')}) strict;
create table tool_call(id text primary key, turn text, entry text, tool text not null, given text not null, got text, action text, at text not null) strict;
create index tool_call_turn on tool_call(turn);
create view mark as select turn.n as turn_n, turn.id as turn, json_extract(turn.data, '$.marks.board') as board, op.value as op from turn, json_each(turn.data, '$.marks.ops') as op;

-- Learning. The record is only ever added to.
create table event(n integer primary key, data text not null, id ${from('id')}, type ${from('type')}, at ${from('at')}, idea ${from('idea')}, page ${from('page')}, entry ${from('entry')}) strict;
create index event_idea on event(idea, n);
create trigger event_stays before update on event begin select raise(abort, 'the record is never changed'); end;
create trigger event_kept before delete on event begin select raise(abort, 'the record is never changed'); end;
create table idea(id text primary key, place int not null, data text not null, label ${from('label')}, home ${from('home')}) strict;
create view idea_needs as select idea.id as idea, need.value as needs from idea, json_each(idea.data, '$.prereqs') as need;
create table lesson(page text primary key references page(id), data text not null, spot text not null, status ${from('status')}, version ${from('version', 'int')}) strict;
create table exercise(page text not null references lesson(page) on delete cascade, session text not null, id text not null, place int not null, data text not null, kind ${from('kind')}, primary key (page, session, id)) strict;
create table source(page text not null references lesson(page) on delete cascade, place int not null, data text not null, url ${from('url')}, primary key (page, place)) strict;

-- Plan, settings and work under way
-- One value for each thing they decided. What belongs to a goal has its id. The rest is what was said without one.
create table plan_value(goal text not null default '', key text not null, value text not null, primary key (goal, key)) strict;
create table map_place(key text primary key, x real not null, y real not null) strict;
create table setting(key text primary key, value text not null) strict;
create table job(id text primary key, data text not null, page ${from('page')}, state ${from('state')}) strict;
create table job_step(job text not null references job(id) on delete cascade, key text not null, data text not null, primary key (job, key)) strict;
create table activity(n integer primary key, data text not null, at ${from('at')}, page ${from('page')}) strict;
create table filing_example(n integer primary key, data text not null) strict;

-- History and undo. A revision is the state before a change, as what turns the next state back into it, or whole.
create table revision(doc text not null, n int not null, made text, at text not null, by text not null, whole int not null, hash text not null, data blob not null, primary key (doc, n)) strict, without rowid;
create table action(n integer primary key, id text not null unique, data text not null, at ${from('at')}, what ${from('what')}, entry ${from('entry')}, undone ${from('undone', 'int')}) strict;
create table pending_op(n integer primary key, id text not null unique, page text not null references page(id), op text not null) strict;
create table change_log(n integer primary key, at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ')), tbl text not null, key text not null, was text not null) strict;

-- Finding things. It can be made again from the tables above.
create table find_doc(n integer primary key, page text, board text, turn int, heading text not null, body text not null, at int not null, by text not null, file text) strict;
create index find_page on find_doc(page) where page is not null;
create index find_board on find_doc(board) where board is not null;
create index find_turn on find_doc(turn) where turn is not null;
create index find_file on find_doc(file) where file is not null;
create virtual table find using fts5(title, heading, body, content='', contentless_delete=1, tokenize='unicode61 remove_diacritics 2');
create virtual table find_word using fts5vocab(find, 'row');

${FILES}
${PRACTICE}
${LINES}
${SUBJECT}
${BOOKS}
${SPANS}
${PLAIN}
-- Files of the old kind that Meno has no table for, word for word.
create table leftover(path text primary key, body blob not null) strict;
create table meta(key text primary key, value text not null) strict;
`
/** Small tables whose rows change in place. What a row held before goes to `change_log`. */
const LOGGED: Record<string, { key: string; cols: string[]; when?: string }> = {
  idea: { key: 'old.id', cols: ['data'] },
  lesson: { key: 'old.page', cols: ['data'] },
  exercise: { key: "old.page || '/' || old.session || '/' || old.id", cols: ['place', 'data'] },
  source: { key: "old.page || '/' || old.place", cols: ['data'] },
  folder: { key: 'old.id', cols: ['name', 'place', 'subject', 'trashed', 'inside'] },
  plan_value: { key: "iif(old.goal = '', old.key, old.goal || ' ' || old.key)", cols: ['value'] },
  setting: { key: 'old.key', cols: ['value'], when: "old.key <> 'lastPage'" },
}
const triggersOf = (t: string): string[] => {
  const { key, cols, when } = LOGGED[t]!
  const keep = `begin insert into change_log(tbl, key, was) values ('${t}', ${key}, json_object(${cols.map((c) => `'${c}', old.${c}`).join(', ')})); end;`
  const also = when ? ` and ${when}` : ''
  return [`create trigger ${t}_changed after update on ${t} when (${cols.map((c) => `old.${c} is not new.${c}`).join(' or ')})${also} ${keep}`, `create trigger ${t}_gone after delete on ${t} when 1${also} ${keep}`]
}
const triggers = Object.keys(LOGGED).flatMap(triggersOf).join('\n')

/** The goal that what was there before there were several belongs to. */
export const FIRST = 'g_first'
type Set_ = { goal?: string; key: string }
/** What they once said about their time is about them, and not about one goal. */
const ofGoal = (key: string): boolean => !/^time[.:]/.test(key)
/** Their one goal and its plan become the first goal. Somebody who works towards nothing and has no plan has none. */
export function firstGoal(db: Db): void {
  const now = Object.fromEntries(db.all<{ key: string; value: string }>("select key, value from plan_value where goal = ''").map((r) => [r.key, JSON.parse(r.value) as unknown]))
  const on = now['study.state'] === 'on', named = ['goal.text', 'goal.date', 'by.words'].some((k) => now[k] !== undefined)
  if (!on && !named && !Object.keys(now).some((k) => k.startsWith('study.s:'))) return
  db.run("update plan_value set goal = ? where goal = '' and key not glob 'time[.:]*'", FIRST)
  // A plan that was never started is none yet.
  if (on || named) db.run('insert into plan_value(goal, key, value) values (?, ?, ?)', FIRST, 'goal.made', JSON.stringify(new Date().toISOString()))
  // What was done to it before can still be taken back.
  for (const { n, data } of db.all<{ n: number; data: string }>("select n, data from action where data like '%\"op\":\"plan\"%'")) {
    const a = JSON.parse(data) as { steps?: { do?: { op: string; set?: Set_[] }; undo?: { op: string; set?: Set_[] } | null }[] }
    for (const s of a.steps ?? []) for (const x of [s.do, s.undo]) if (x?.op === 'plan') x.set = x.set?.map((c) => (ofGoal(c.key) && !c.goal ? { ...c, goal: FIRST } : c))
    db.run('update action set data = ? where n = ?', JSON.stringify(a), n)
  }
}
const MIGRATIONS: Record<number, (db: Db) => void> = {
  1: (db) => {
    db.sql.exec(`create table plan_value_2(goal text not null default '', key text not null, value text not null, primary key (goal, key)) strict;
      insert into plan_value_2(key, value) select key, value from plan_value order by rowid; drop table plan_value; alter table plan_value_2 rename to plan_value;${FILES}
      alter table find_doc add column file text; create index find_file on find_doc(file) where file is not null;`)
    firstGoal(db)
    db.sql.exec(triggersOf('plan_value').join('\n'))
  },
  2: (db) => { db.sql.exec(PRACTICE) },
  // Folders in folders.
  3: (db) => {
    db.sql.exec('alter table folder add column inside text; drop trigger if exists folder_changed; drop trigger if exists folder_gone;')
    db.sql.exec(triggersOf('folder').join('\n'))
  },
  4: (db) => { db.sql.exec(LINES) },
  5: (db) => { db.sql.exec(SUBJECT) },
  6: (db) => { db.sql.exec(BOOKS) },
  7: (db) => { db.sql.exec(SPANS) },
  8: (db) => { db.sql.exec(PLAIN) },
}

type Value = SQLInputValue | undefined
export type DbOptions = {
  /** Off for tests, and for building a file that is thrown away when it is not finished. */
  sync?: boolean
  version?: number
  migrations?: Record<number, (db: Db) => void>
  /** Before the format of a file that holds something is changed. */
  beforeChange?: (db: Db) => void
}

export class Db {
  readonly sql: DatabaseSync
  /** What could not be read as it should. Shown by /api/health. */
  readonly problems: string[] = []
  /** Called before every single write. Tests throw from it to stand in for a crash at that point. */
  beforeWrite: (what: string) => void = () => {}
  /** Told when something was taken back, so that nothing in memory is ahead of the file. */
  onRollback: () => void = () => {}
  private readonly ready = new Map<string, StatementSync>()
  private depth = 0
  private afters: (() => void)[] = []

  constructor(readonly file: string, { sync = true, version = VERSION, migrations = MIGRATIONS, beforeChange = () => {} }: DbOptions = {}) {
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
    this.sql = new DatabaseSync(file, { timeout: 5000 })
    try {
      if (file !== ':memory:') fs.chmodSync(file, 0o600)
      this.sql.exec(`pragma journal_mode=wal; pragma synchronous=${sync ? 'full' : 'off'}; pragma fullfsync=${sync ? 'on' : 'off'}; pragma checkpoint_fullfsync=${sync ? 'on' : 'off'}; pragma foreign_keys=on; pragma secure_delete=on; pragma trusted_schema=off;`)
      let have = this.get<{ user_version: number }>('pragma user_version')!.user_version
      if (have > version) throw new MenoError('REFUSED', 'These pages were kept by a newer version of Meno.')
      if (!have) {
        if (this.get("select 1 from sqlite_schema where type = 'table'")) throw new MenoError('REFUSED', `${file} is not Meno's.`)
        this.tx(() => { this.sql.exec(SCHEMA); this.sql.exec(triggers); this.sql.exec(`pragma user_version=${version}`) })
        have = version
      }
      if (have < version) beforeChange(this)
      for (; have < version; have++) this.tx(() => { migrations[have]?.(this); this.sql.exec(`pragma user_version=${have + 1}`) })
    } catch (e) { this.sql.close(); throw e }
  }

  private statement(q: string): StatementSync {
    let s = this.ready.get(q)
    if (!s) { s = this.sql.prepare(q); this.ready.set(q, s) }
    return s
  }
  all<T>(q: string, ...v: Value[]): T[] { return this.statement(q).all(...v.map((x) => x ?? null)) as T[] }
  get<T>(q: string, ...v: Value[]): T | undefined { return this.statement(q).get(...v.map((x) => x ?? null)) as T | undefined }
  /** Change something. Returns the number of the row that was put in. */
  run(q: string, ...v: Value[]): number {
    this.beforeWrite(q)
    try { return Number(this.statement(q).run(...v.map((x) => x ?? null)).lastInsertRowid) } catch (e) { throw explain(e) }
  }

  /** Everything in it happens, or nothing does. One inside another can fail by itself. */
  tx<T>(work: () => T): T {
    const name = `s${this.depth}`, inner = this.depth > 0, waiting = this.afters.length
    try { this.sql.exec(inner ? `savepoint ${name}` : 'begin immediate') } catch (e) { throw explain(e) }
    this.depth++
    let result: T
    try {
      result = work()
      if (!inner) this.beforeWrite('commit')
      this.sql.exec(inner ? `release ${name}` : 'commit')
    } catch (e) {
      this.afters.length = waiting
      // A full disk may have ended the transaction already.
      try { if (this.sql.isOpen && this.sql.isTransaction) this.sql.exec(inner ? `rollback to ${name}; release ${name}` : 'rollback') } catch (bad) {
        // Closing it takes back what was not finished. To go on would be to lose everything from here.
        this.problems.push(`A change could not be taken back, so the notebook was closed: ${(bad as Error).message}`)
        this.close()
      } finally { this.depth--; this.onRollback() }
      throw explain(e)
    }
    this.depth--
    // It is written by now, so trouble in one of these is no reason to say that it was not.
    if (!inner) for (const f of this.afters.splice(0)) try { f() } catch (e) { if (e instanceof Crash) throw e; this.problems.push((e as Error).message) }
    return result
  }
  /** Once what is being written is safe. Straight away when nothing is. */
  after(f: () => void): void { if (this.depth) this.afters.push(f); else f() }

  /** What was deleted leaves the index and the file beside the database as well. */
  flush(): void { this.sql.exec("insert into find(find) values ('optimize')"); this.sql.exec('pragma wal_checkpoint(truncate)') }
  close(): void { if (this.sql.isOpen) this.sql.close() }
}
function explain(e: unknown): unknown {
  const code = (e as { errcode?: number }).errcode
  if (code === undefined) return e
  // The low byte is the kind of trouble: 13 full, 8 read-only, 10 disk, 14 cannot open, 5 busy, 11 and 26 damaged.
  const kind = code & 255
  if (kind === 13) return new MenoError('DISK', 'The disk is full, so this could not be saved.')
  if (kind === 8 || kind === 14) return new MenoError('DISK', 'Meno is not allowed to write to its folder.')
  if (kind === 10) return new MenoError('DISK', 'The disk did not take this, so it could not be saved.')
  if (kind === 5) return new MenoError('CONFLICT', 'Another program is using Meno’s file.')
  return e
}
/** Thrown by tests in place of the process dying. Nothing may catch it and carry on. */
export class Crash extends Error {}
