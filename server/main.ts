import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from './http.ts'
import { localModel } from './know/embed.ts'
import { Gateway } from './learn/gateway.ts'
import { maker } from './lessons/jobs.ts'
import { moveAllWords } from './lessons/words.ts'
import { firstLesson } from './learn/samples.ts'
import { askApp } from './pdf.ts'
import { Tutor } from './learn/tutor.ts'
import { Store } from './store.ts'
import { Traces } from './traces/traces.ts'
import { bringOver, chooseWorkspace } from './workspace.ts'
import { keepCopies, snapshot } from './backup.ts'

const dev = process.env.MENO_DEV === '1'
const port = Number(process.env.MENO_PORT ?? 5180)
try {
  const root = chooseWorkspace()
  const brought = await bringOver(root)
  if (brought) console.log(`\n  Your notebook is in one file now: ${brought.pages} pages, ${brought.trashed} in the trash, ${brought.drawings} drawings, ${brought.versions} earlier versions.${brought.kept ? `\n  ${brought.kept} other files are in export/Other files.` : ''}${brought.lost ? `\n  ${brought.lost} pages or drawings that are only in the old history stayed there.` : ''}\n  The old folder is still where it was, and nothing in it was changed.`)
  const store = await Store.open(root, { beforeChange: (db) => { snapshot(db, root) } })
  const enough = keepCopies(store.db, store.root)
  // A test never reaches a model, and never reads the key.
  const test = process.env.MENO_TEST === '1' ? await import('../tests/pretend.ts') : null
  const tutor = new Tutor(store, new Gateway(test?.pretend), test?.clock ?? Date.now, test ? process.env.MENO_CREDITS ? await (await import('../tests/pretendCredits.ts')).pretendCredits(process.env.MENO_CREDITS) : (await import('../tests/pretendLessons.ts')).pretendMaker({}, 250) : maker(), test ? process.env.MENO_HOME : undefined, test ? test.shown : undefined, test ? null : localModel())
  // Off unless it was turned on by hand, with `npm run notebook -- traces on`.
  tutor.trace(Traces.open(store.root, store.setting('traces') === true))
  if (test) tutor.jots.sitting = 200
  await tutor.settle()
  // Only the tests that are about it begin with it.
  if (test && process.env.MENO_FIRST !== '1') await store.change((db) => db.run("delete from setting where key = 'first'"))
  if (!test || process.env.MENO_FIRST === '1') await tutor.notes.fresh.adopt()
  // A notebook that began by getting to know them has what they asked for in it, and no example.
  if (process.env.MENO_BARE !== '1' && store.setting('first') === null) await firstLesson(store, tutor.files)
  tutor.lessons?.resume()
  await moveAllWords(store, tutor.files, tutor.notes, (page) => !!tutor.lessons?.working(page))
  const { server } = createServer(store, tutor, dev ? { secret: process.env.MENO_SECRET, alsoPort: 5180 } : { dist: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist') })
  let stopping = false
  const stop = async () => {
    if (stopping) return
    stopping = true
    server.close()
    server.closeAllConnections()
    await tutor.close()
    enough()
    await store.close()
    process.exit(0)
  }
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(s, () => void stop())
  // Started by the Mac app. When that ends, however it does, this pipe closes. What the page still sends gets a moment to come in.
  if (process.env.MENO_WITH_APP === '1') process.stdin.on('error', () => {}).on('close', () => setTimeout(() => void stop(), 700)).resume()
  if (process.env.MENO_WITH_APP === '1' && process.send) tutor.pdfs.from = askApp()
  server.on('error', async (e: NodeJS.ErrnoException) => {
    console.error(e.code === 'EADDRINUSE' ? `Port ${port} is taken. Is Meno already running?` : e.message)
    await store.close()
    process.exit(1)
  })
  server.listen(port, '127.0.0.1', () => {
    if (!dev) console.log(`\n  Meno is open at http://127.0.0.1:${port}\n  Everything is kept in ${store.root}\n  Ctrl+C closes it.\n`)
  })
} catch (e) {
  console.error((e as Error).message)
  process.exit(1)
}
