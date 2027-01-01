// Sets up the Python that runs the code in lessons, in a folder of Meno's own. Nothing else on the Mac is changed.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const home = process.env.MENO_PYTHON ?? path.join(os.homedir(), 'Library', 'Application Support', 'Meno', 'python')
const python = ['/opt/homebrew/bin/python3', '/usr/local/bin/python3', '/usr/bin/python3'].find((p) => fs.existsSync(p))
if (!python) { console.error('No Python 3 was found on this Mac.'); process.exit(1) }
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' })
if (!fs.existsSync(path.join(home, 'bin', 'python3'))) run(python, ['-m', 'venv', home])
run(path.join(home, 'bin', 'pip'), ['install', '--quiet', '--disable-pip-version-check', '--only-binary', ':all:', 'numpy==2.5.5', 'scipy==1.18.1', 'pandas==3.1.2', 'scikit-learn==1.10.0', 'statsmodels==0.15.0'])
console.log(`Python for lessons is in ${home}`)
