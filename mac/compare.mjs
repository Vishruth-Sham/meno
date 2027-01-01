/* eslint-disable @typescript-eslint/no-unused-vars -- Columns are taken out by naming them. */
// Every table of the old database, row by row, in the new one. Says numbers only.
import { DatabaseSync } from 'node:sqlite'
const [a, b] = process.argv.slice(2).map((f) => new DatabaseSync(f, { readOnly: true }))
const tables = (d) => d.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and sql not like 'create virtual%'").all().map((r) => r.name)
// What a start or an open tab writes by itself is not a loss.
const loose = new Set(['tab', 'session'])
const all = (d, t) => { const q = d.prepare(`select * from "${t}"`); q.setReadBigInts(true); return q.all() }
const out = {}; let bad = 0
// Gone on purpose with format 9: nothing is kept of what was read in a PDF.
const format = (d) => d.prepare('pragma user_version').get().user_version, plain = format(a) < 9 && format(b) >= 9
for (const t of tables(a)) {
  if (plain && t === 'book_read') continue
  if (!tables(b).includes(t)) { out[t] = 'missing'; bad++; continue }
  const only = (r) => { if (plain && t === 'book') { const { furthest, spans, sections, ...x } = r; return x } if (plain && t === 'book_page') { const { read, ...x } = r; return x } if (t === 'topic') { const { subject, ...x } = r; return x } if (t === 'turn') { const { n, thread, place, ...x } = r; return x } if (t === 'thread') { const { n, place, ...x } = r; return x } return r }
  const rows = (d) => new Set(all(d, t).map(only).map(({ inside, ...r }) => JSON.stringify(t === 'folder' ? r : { ...r, ...(inside !== undefined && { inside }) }, (_, v) => (typeof v === 'bigint' ? String(v) : v))))
  const was = rows(a), now = rows(b), lost = [...was].filter((r) => !now.has(r)).length
  if (t === 'page' && lost) { const y = new Map(all(b, t).map((r) => [r.id, r])); const real = all(a, t).filter((r) => { const s = y.get(r.id); return !s || !s.body.startsWith(r.body) || s.trashed !== r.trashed }).length; out.page = `${lost} grew, ${real} lost`; if (real) bad++; continue }
  if (lost) out[t] = `${lost} of ${was.size} changed`
  if (lost && !/^(setting|migration|tab|find_\w+)$/.test(t)) bad++
}
const ok = b.prepare('pragma integrity_check').get().integrity_check === 'ok' && !b.prepare('pragma foreign_key_check').all().length
console.log(JSON.stringify({ version: b.prepare('pragma user_version').get(), differs: out, sound: ok }))
process.exit(bad || !ok ? 1 : 0)
