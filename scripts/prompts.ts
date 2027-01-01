/** Says for the code which pieces and blanks each prompt has: `npm run prompts` writes server/promptShape.ts, and the guide to them. */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), DIR = path.join(ROOT, 'prompts'), SHAPE = path.join(ROOT, 'server/promptShape.ts')
const files = fs.readdirSync(DIR, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.md') && f.includes('/') && !f.startsWith('examples/')).map((f) => f.slice(0, -3)).sort()
const write = (file: string, text: string) => { if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) fs.writeFileSync(file, text) }
// The reader of the files imports the shape, so there has to be one before it can be asked.
if (!fs.existsSync(SHAPE)) fs.writeFileSync(SHAPE, 'export const SHAPE = {} as const\n')
const { blanksIn, readPrompt } = await import('../server/prompts.ts')
const q = (s: string) => `'${s.replace(/'/g, "\\'")}'`
const rows = files.map((f) => `  ${q(f)}: { ${Object.entries(readPrompt(fs.readFileSync(path.join(DIR, `${f}.md`), 'utf8')).pieces).map(([p, t]) => `${q(p)}: [${blanksIn(t).map(q).join(', ')}]`).join(', ')} },`)
write(SHAPE, `/** Written by \`npm run prompts\`. It says which pieces and blanks the code counts on in each file in prompts/. */\nexport const SHAPE = {\n${rows.join('\n')}\n} as const\n`)
if (process.argv.includes('examples')) {
  const { execFileSync } = await import('node:child_process'), os = await import('node:os')
  const to = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-calls-'))
  // Tests may fail here, because an old example is what one of them looks for.
  try { execFileSync('npx', ['vitest', 'run', '--reporter=dot'], { cwd: ROOT, env: { ...process.env, MENO_RECORD: to }, stdio: 'ignore' }) } catch { console.log('Some tests failed. The examples come from the ones that ran.') }
  const { writeExamples } = await import('./guide.ts')
  writeExamples(to)
  fs.rmSync(to, { recursive: true, force: true })
}
const { guide, stale, wanting } = await import('./guide.ts')
write(path.join(DIR, 'README.md'), guide())
if (stale().length || wanting().length) console.log(`These examples are old or missing, so run npm run prompts -- examples: ${[...stale(), ...wanting()].join(', ')}`)
