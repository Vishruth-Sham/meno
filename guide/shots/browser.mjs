/** The headless browser the tests use. Never the Chrome somebody works in. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const kept = path.join(os.homedir(), 'Library/Caches/ms-playwright')
export default fs.readdirSync(kept).filter((d) => d.startsWith('chromium_headless_shell-')).sort().reverse().flatMap((d) => fs.readdirSync(path.join(kept, d)).map((f) => path.join(kept, d, f, 'chrome-headless-shell'))).find((f) => fs.existsSync(f))
