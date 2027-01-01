/**
 * Makes Meno Highlights.app. What macOS allows it is allowed to exactly these bytes, because it is signed for this Mac only. It has the
 * mark of the one Meno.app in it that it talks to, so a new Meno.app needs a new one, and that has to be allowed again. Built once for
 * each version of both and kept.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const here = import.meta.dirname, NAME = 'Meno Highlights', run = (...a) => execFileSync(a[0], a.slice(1), { stdio: ['ignore', 'pipe', 'inherit'] })
const reads = 'To read the PDF that you highlight something in.'
const INFO = {
  CFBundleIdentifier: 'local.meno.highlights', CFBundleName: NAME, CFBundleDisplayName: NAME, CFBundleExecutable: NAME, CFBundlePackageType: 'APPL', CFBundleInfoDictionaryVersion: '6.0', CFBundleShortVersionString: '1.0', CFBundleVersion: '1', CFBundleIconFile: 'meno', LSMinimumSystemVersion: '14.0', LSUIElement: true,
  NSDocumentsFolderUsageDescription: reads, NSDesktopFolderUsageDescription: reads, NSDownloadsFolderUsageDescription: reads, NSRemovableVolumesUsageDescription: reads, NSNetworkVolumesUsageDescription: reads, NSFileProviderDomainUsageDescription: reads,
}

/** The mark of a signed app, which no other app can have. */
export const markOf = (app) => /^CDHash=([0-9a-f]{40})$/m.exec(spawnSync('codesign', ['-dvvv', app], { encoding: 'utf8' }).stderr)?.[1] ?? (() => { throw new Error(`${app} is not signed`) })()

/** Puts it in that folder. `meno`: the mark of the Meno.app it is for. `info`: for a test, another name, so that nothing that was allowed to the real one is touched. */
export function helper(into, meno, { kept = path.join(os.homedir(), 'Library/Application Support/Meno/highlights'), info = {} } = {}) {
  const all = { ...INFO, ...info }
  const swift = path.join(here, 'main.swift'), icon = path.join(here, 'meno.icns')
  const sum = createHash('sha256').update(JSON.stringify(all)).update(meno).update(process.arch).update(fs.readFileSync(swift)).update(fs.readFileSync(icon)).digest('hex').slice(0, 16), zip = path.join(kept, `${sum}.zip`)
  if (!fs.existsSync(zip)) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-highlights-')), app = path.join(dir, `${NAME}.app`), at = (...p) => path.join(app, 'Contents', ...p)
    fs.mkdirSync(at('MacOS'), { recursive: true })
    fs.mkdirSync(at('Resources'))
    fs.writeFileSync(at('Info.json'), JSON.stringify(all))
    run('plutil', '-convert', 'xml1', '-o', at('Info.plist'), at('Info.json'))
    fs.rmSync(at('Info.json'))
    fs.copyFileSync(icon, at('Resources', 'meno.icns'))
    const mark = path.join(dir, 'mark.swift')
    fs.writeFileSync(mark, `let MENO = "${meno}"\n`)
    run('swiftc', '-O', '-target', `${process.arch === 'arm64' ? 'arm64' : 'x86_64'}-apple-macos14.0`, '-o', at('MacOS', NAME), swift, mark, '-lbsm')
    // The hardened runtime keeps other programs from loading anything into it.
    run('codesign', '--force', '--options', 'runtime', '--sign', '-', app)
    fs.mkdirSync(kept, { recursive: true })
    run('ditto', '-c', '-k', '--keepParent', app, `${zip}.new`)
    fs.renameSync(`${zip}.new`, zip)
    fs.rmSync(dir, { recursive: true, force: true })
  }
  fs.mkdirSync(into, { recursive: true })
  run('ditto', '-x', '-k', zip, into)
  const app = path.join(into, `${NAME}.app`)
  run('codesign', '--verify', '--strict', app)
  return app
}
