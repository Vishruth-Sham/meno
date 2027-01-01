/**
 * Runs the code of a lesson, so that what the page shows under it is what it really printed. The code was written by a
 * model that has read web pages, so it is treated as a stranger's: macOS keeps it off the network, away from every file
 * but its own libraries, and unable to start or reach another program.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { ModelError } from '../learn/gateway.ts'
import { plotFrom, type Plot } from '../../shared/plot.ts'
import { LESSONS } from '../settings.ts'

export class NoPython extends Error {}
export type Ran = { out: string; plots: Plot[]; error: string }
/** The parts run one after the other in the same place, so a later one can use what an earlier one made. */
export type Runner = (parts: string[], signal?: AbortSignal) => Promise<Ran[]>

/** Where `npm run python` puts Python and the libraries. */
export const pythonHome = (): string => process.env.MENO_PYTHON ?? path.join(os.homedir(), 'Library', 'Application Support', 'Meno', 'python')
export const hasPython = (home = pythonHome()): boolean => process.platform === 'darwin' && fs.existsSync(path.join(home, 'bin', 'python3'))

const MOST = LESSONS.printed, TIME = LESSONS.code
const MAIN = `import contextlib, io, json, math, os, sys, traceback, warnings
warnings.filterwarnings('ignore')
made = []
def plot(title='', x='', y='', points=(), lines=(), bars=(), notes=''):
    def num(v):
        v = float(v)
        if not math.isfinite(v): raise ValueError('a plot was given nan or inf')
        return round(v, 6)
    points, lines, bars = list(points), list(lines), list(bars)
    if len(points) + len(lines) > 3: raise ValueError('a plot holds at most three series. Draw two plots')
    if len(bars) > 40: raise ValueError('a plot holds at most 40 bars')
    points, lines = [[{'name': str(s.get('name', '')), 'at': [[num(a), num(b)] for a, b in s['at']]} for s in kind] for kind in (points, lines)]
    if any(len(s['at']) > 5000 for s in points + lines): raise ValueError('a series holds at most 5000 points')
    made.append({'title': str(title), 'x': str(x), 'y': str(y), 'notes': str(notes),
        'points': points, 'lines': lines,
        'bars': [{'name': str(b[0]), 'value': num(b[1])} for b in bars]})
space = {'__name__': '__main__', 'plot': plot}
done = []
for n, code in enumerate(json.load(open('parts.json'))):
    out, error = io.StringIO(), ''
    made.clear()
    if done and done[-1]['error']:
        done.append({'out': '', 'plots': [], 'error': 'an earlier block failed, so this one was not run'})
        continue
    try:
        with contextlib.redirect_stdout(out):
            exec(compile(code, 'lesson.py', 'exec'), space)
    except BaseException as e:
        lines = [f.lineno for f in traceback.extract_tb(e.__traceback__) if f.filename == 'lesson.py']
        error = f"{type(e).__name__}: {e}" + (f" (line {lines[-1]})" if lines else '')
    done.append({'out': out.getvalue(), 'plots': list(made), 'error': error[:1500]})
sys.stdout.write(json.dumps(done))
`
const quote = (p: string): string => JSON.stringify(p)
/** Everything is forbidden but reading the system and the libraries, and writing in one empty folder. */
const profile = (reads: string[], box: string, python: string): string => `(version 1)
(deny default)
(allow process-exec (literal ${quote(python)}))
(allow signal (target self))
(allow sysctl-read)
(allow file-read-metadata)
(allow file-read* (literal "/") ${['/usr/lib', '/usr/share', '/System/Library', '/System/Volumes/Preboot/Cryptexes', '/private/var/db/dyld', '/private/var/db/timezone', '/dev/null', '/dev/random', '/dev/urandom', '/dev/dtracehelper', ...reads, box].map((p) => `(subpath ${quote(p)})`).join(' ')})
(allow file-write* (subpath ${quote(box)}) (literal "/dev/null"))
`
const Done = z.array(z.object({ out: z.string(), plots: z.array(z.unknown()), error: z.string() }))

export const runner = (home = pythonHome(), time = TIME): Runner => async (parts, signal) => {
  if (!parts.length) return []
  if (signal?.aborted) throw new ModelError('cancelled')
  if (!hasPython(home)) throw new NoPython('Python for lessons is not set up. Run: npm run python')
  const box = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meno-run-')))
  try {
    const python = fs.realpathSync(path.join(home, 'bin', 'python3'))
    // The program inside the framework is what python3 starts, and its folder holds the standard library.
    const base = python.replace(/\/(?:Frameworks\/Python\.framework\/)?(?:Versions\/[\d.]+\/)?bin\/[^/]+$/, '')
    const app = [path.join(path.dirname(path.dirname(python)), 'Resources', 'Python.app', 'Contents', 'MacOS', 'Python'), python].find((p) => fs.existsSync(p))!
    const site = fs.readdirSync(path.join(home, 'lib')).map((v) => path.join(fs.realpathSync(home), 'lib', v, 'site-packages'))[0]!
    fs.writeFileSync(path.join(box, 'main.py'), MAIN)
    fs.writeFileSync(path.join(box, 'parts.json'), JSON.stringify(parts))
    fs.writeFileSync(path.join(box, 'rules.sb'), profile([base, fs.realpathSync(home), '/opt/homebrew/opt', '/opt/homebrew/Cellar', '/opt/homebrew/lib'], box, app))
    const out = await new Promise<{ code: number | null; text: string; err: string; late: boolean }>((ok, no) => {
      const p = spawn('/usr/bin/sandbox-exec', ['-f', path.join(box, 'rules.sb'), app, '-s', '-B', '-X', 'utf8', path.join(box, 'main.py')], { cwd: box, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
        // Nothing of this program's own environment goes with it.
        env: { PATH: '/usr/bin', HOME: box, TMPDIR: box, PYTHONPATH: site, PYTHONHASHSEED: '0', OMP_NUM_THREADS: '1', OPENBLAS_NUM_THREADS: '1', VECLIB_MAXIMUM_THREADS: '1', LOKY_MAX_CPU_COUNT: '1' } })
      let text = '', err = '', late = false
      const kill = () => { try { process.kill(-p.pid!, 'SIGKILL') } catch { /* already over */ } }
      const timer = setTimeout(() => { late = true; kill() }, time)
      signal?.addEventListener('abort', kill, { once: true })
      p.stdout.on('data', (d: Buffer) => { text += d.toString('utf8'); if (text.length > 4_000_000) kill() })
      p.stderr.on('data', (d: Buffer) => { if (err.length < 4000) err += d.toString('utf8') })
      const over = () => { clearTimeout(timer); signal?.removeEventListener('abort', kill) }
      p.on('error', (e) => { over(); no(e) })
      p.on('close', (code) => { over(); ok({ code, text, err, late }) })
    })
    if (signal?.aborted) throw new ModelError('cancelled')
    const all = (why: string): Ran[] => parts.map(() => ({ out: '', plots: [], error: why }))
    if (out.late) return all(`the code of this section did not finish in ${time / 1000} seconds`)
    let read: unknown
    try { read = JSON.parse(out.text) } catch { return all(`the code stopped Python: ${out.err.trim().split('\n').at(-1) || `it ended with ${out.code ?? 'a signal'}`}`) }
    const done = Done.safeParse(read)
    if (!done.success) return all('the code wrote where Meno reads its results')
    return done.data.map((r) => ({ ...r, plots: r.plots.flatMap((p) => plotFrom(p) ?? []) })).map((r) => (r.out.length > MOST ? { ...r, error: r.error || `it prints ${r.out.length} characters, which nobody reads. Print less` } : { ...r, out: r.out.trimEnd() }))
  } finally { fs.rmSync(box, { recursive: true, force: true }) }
}
