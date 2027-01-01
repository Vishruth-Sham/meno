/** A lesson in the database: its questions and its sources have rows of their own. Callers are inside a transaction. */
import type { Db } from '../db.ts'
import type { Lesson } from './types.ts'

/** What was made on the spot: which sessions have questions of their own, and their new ideas. It changes with every session, the lesson does not. */
type Spot = { sessions: string[]; ideas: Lesson['adhocIdeas'] }
type Row = { session: string; id: string; place: number; data: string }
const exercises = (db: Db, page: string) => db.all<Row>('select session, id, place, data from exercise where page = ? order by session, place', page)

/** As it was put together, or null when the page has none. */
export function readLesson(db: Db, page: string): unknown {
  const l = db.get<{ data: string; spot: string }>('select data, spot from lesson where page = ?', page)
  if (!l) return null
  const spot = JSON.parse(l.spot) as Spot, rows = exercises(db, page)
  const of = (session: string) => rows.filter((r) => r.session === session).map((r) => JSON.parse(r.data) as { id: string })
  return {
    ...(JSON.parse(l.data) as object), exercises: Object.fromEntries(of('').map((x) => [x.id, x])), adhoc: Object.fromEntries(spot.sessions.map((s) => [s, of(s)])), adhocIdeas: spot.ideas,
    sources: db.all<{ data: string }>('select data from source where page = ? order by place', page).map((r) => JSON.parse(r.data) as unknown),
  }
}
export function writeLesson(db: Db, page: string, l: Lesson): void {
  const { exercises: own, adhoc, adhocIdeas, sources, ...rest } = l
  db.run('insert into lesson(page, data, spot) values (?, ?, ?) on conflict(page) do update set data = excluded.data, spot = excluded.spot', page, JSON.stringify(rest), JSON.stringify({ sessions: Object.keys(adhoc), ideas: adhocIdeas } satisfies Spot))
  const had = new Map(exercises(db, page).map((r) => [`${r.session}/${r.id}`, r]))
  for (const [session, list] of [['', Object.values(own)] as const, ...Object.entries(adhoc)]) for (const [place, x] of list.entries()) {
    const key = `${session}/${x.id}`, was = had.get(key), data = JSON.stringify(x)
    had.delete(key)
    if (was?.place !== place || was.data !== data) db.run('insert into exercise(page, session, id, place, data) values (?, ?, ?, ?, ?) on conflict(page, session, id) do update set place = excluded.place, data = excluded.data', page, session, x.id, place, data)
  }
  for (const r of had.values()) db.run('delete from exercise where page = ? and session = ? and id = ?', page, r.session, r.id)
  const old = db.all<{ data: string }>('select data from source where page = ? order by place', page)
  for (const [i, s] of sources.entries()) if (old[i]?.data !== JSON.stringify(s)) db.run('insert into source(page, place, data) values (?, ?, ?) on conflict(page, place) do update set data = excluded.data', page, i, JSON.stringify(s))
  db.run('delete from source where page = ? and place >= ?', page, sources.length)
}
