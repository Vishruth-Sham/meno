/**
 * For looking after a notebook while Meno is closed:
 *   npm run notebook -- convert <old folder> <new folder>
 *   npm run notebook -- compare <old folder> <new folder>
 *   npm run notebook -- copies  [folder]
 *   npm run notebook -- restore <copy> [folder]
 *   npm run notebook -- traces on|off|delete [folder]
 * Traces are for whoever builds Meno: every call to a model is recorded beside the notebook and can be looked at in Meno. They are off
 * unless they are turned on here. Off, those there are stay until they are 30 days old; delete takes them away at once.
 */
import fs from 'node:fs'
import path from 'node:path'
import { restore, snapshots } from './backup.ts'
import { Db } from './db.ts'
import { check, checkHistory } from './old/check.ts'
import { FILE } from './store.ts'
import { Traces, TRACES } from './traces/traces.ts'
import { chooseWorkspace, convertAll } from './workspace.ts'

const [, , what, ...a] = process.argv
try {
  if (what === 'convert' && a.length === 2) console.log(JSON.stringify(await convertAll(a[0]!, path.resolve(a[1]!)), null, 1))
  else if (what === 'compare' && a.length === 2) {
    if (!fs.existsSync(path.join(a[1]!, FILE))) throw new Error('There is no new notebook in that folder.')
    const db = new Db(path.join(a[1]!, FILE)), r = check(a[0]!, db, path.join(a[1]!, 'cache', 'thumbs'))
    console.log(JSON.stringify({ ...r, versions: checkHistory(db) }, null, 1))
    db.close()
    if (r.different.length) process.exitCode = 1
  } else if (what === 'copies') console.log(snapshots(chooseWorkspace(a[0])).join('\n') || 'There are no copies yet.')
  else if (what === 'restore' && a[0]) { const was = restore(chooseWorkspace(a[1]), a[0]); console.log(`The copy is back.${was ? ` What was there is kept as ${was}.` : ''}`) }
  else if (what === 'traces' && (a[0] === 'on' || a[0] === 'off' || a[0] === 'delete')) {
    const root = chooseWorkspace(a[1]), file = path.join(root, FILE)
    if (!fs.existsSync(file)) throw new Error('There is no notebook in that folder.')
    if (a[0] === 'delete') { Traces.erase(root); console.log('The traces are deleted.') }
    else {
      const db = new Db(file), on = a[0] === 'on'
      try { db.tx(() => db.run('insert into setting(key, value) values (?, ?) on conflict(key) do update set value = excluded.value', 'traces', JSON.stringify(on))) } finally { db.close() }
      console.log(`Traces are ${on ? 'on' : 'off'} from the next start of Meno.${on || !fs.existsSync(path.join(root, TRACES)) ? '' : ' Those there are stay until they are 30 days old. To delete them now: npm run notebook -- traces delete'}`)
    }
  } else { console.error('Use: convert <old> <new>, compare <old> <new>, copies [folder], restore <copy> [folder], traces on|off|delete [folder]'); process.exitCode = 2 }
} catch (e) { console.error((e as Error).message); process.exitCode = 1 }
