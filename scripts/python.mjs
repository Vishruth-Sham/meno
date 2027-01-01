// Sets up the Python that runs the code in lessons, in a folder of Meno's own. Nothing else on the Mac is changed.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const home = process.env.MENO_PYTHON ?? path.join(os.homedir(), 'Library', 'Application Support', 'Meno', 'python')
const fits = (p) => { try { execFileSync(p, ['-c', 'import sys; sys.exit(sys.version_info < (3, 12))'], { stdio: 'ignore' }); return true } catch { return false } }
const python = ['/opt/homebrew/bin/python3', '/usr/local/bin/python3', '/usr/bin/python3'].find((p) => fs.existsSync(p) && fits(p))
if (!python) { console.error('Python 3.12 or newer was not found on this Mac. Get it from https://www.python.org/downloads/ and run this again.'); process.exit(1) }
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' })
if (!fs.existsSync(path.join(home, 'bin', 'python3'))) run(python, ['-m', 'venv', home])
// A download that breaks off is taken up again where it was. A pip too old for that passes the setting over.
const env = { ...process.env, PIP_RETRIES: '10', PIP_RESUME_RETRIES: '10' }
try { execFileSync(path.join(home, 'bin', 'pip'), ['install', '--quiet', '--disable-pip-version-check', '--only-binary', ':all:', 'numpy==2.5.5', 'scipy==1.18.1', 'pandas==3.1.2', 'scikit-learn==1.10.0', 'statsmodels==0.15.0'], { stdio: 'inherit', env }) } catch { console.error('\nNot everything could be downloaded. Run it again: npm run python'); process.exit(1) }
console.log(`Python for lessons is in ${home}`)
