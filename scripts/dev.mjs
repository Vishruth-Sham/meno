// The API server (8790) and Vite (5180) together, sharing one secret. Ctrl+C stops both.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Never the real notebook, unless asked.
const env = { MENO_WORKSPACE: join(tmpdir(), 'meno-dev'), ...process.env, MENO_SECRET: randomBytes(24).toString('hex'), MENO_PORT: '8790', MENO_DEV: '1' }
const procs = [spawn('npx', ['tsx', 'watch', 'server/main.ts'], { stdio: 'inherit', env }), spawn('npx', ['vite'], { stdio: 'inherit', env })]
const stop = () => { for (const p of procs) p.kill('SIGTERM') }
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
for (const p of procs) p.on('exit', stop)
