/**
 * Makes Meno.app, and the Meno Highlights.app that goes with it, in out.noindex. Spotlight passes over a folder with that ending, so only
 * the one in Applications is found. `node build.mjs`. With `try` it is one for the tests, in `try.noindex`: that one can be looked into from
 * outside, which the real one must never be, because it is told what they highlight.
 */
import { packager } from '@electron/packager'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { flipFuses, FuseV1Options as Fuse, FuseVersion } from '@electron/fuses'
import { helper, markOf } from './highlights/build.mjs'

const here = import.meta.dirname, trying = process.argv[2] === 'try', out = path.join(here, trying ? 'try.noindex' : 'out.noindex'), FILES = ['main.mjs', 'server.mjs', 'highlights.mjs', 'place.mjs', 'preload.cjs', 'beside.cjs', 'dot.cjs', 'dot.html', 'find.cjs', 'find.html', 'wait.html', 'package.json']
const { version, devDependencies: { electron } } = JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8'))
const reads = 'Meno reads the folder you choose for it in Settings.'
const [dir] = await packager({
  dir: here, out, overwrite: true, name: 'Meno', platform: 'darwin', arch: process.arch, electronVersion: electron, appVersion: version, icon: path.join(here, 'meno.icns'), quiet: true, prune: false, asar: true, afterCopy: [async ({ buildPath }) => { if (trying) fs.writeFileSync(path.join(buildPath, 'try'), '') }],
  appBundleId: 'local.meno.app', appCategoryType: 'public.app-category.education', ignore: (f) => f !== '' && !FILES.includes(f.slice(1)),
  extendInfo: { NSDocumentsFolderUsageDescription: reads, NSDesktopFolderUsageDescription: reads, NSDownloadsFolderUsageDescription: reads, NSRemovableVolumesUsageDescription: reads, NSNetworkVolumesUsageDescription: reads },
})
const at = path.join(dir, 'Meno.app'), plist = path.join(at, 'Contents/Info.plist')
// It never uses these, so macOS need never offer them.
for (const k of ['NSMicrophoneUsageDescription', 'NSCameraUsageDescription', 'NSAudioCaptureUsageDescription', 'NSBluetoothAlwaysUsageDescription', 'NSBluetoothPeripheralUsageDescription']) try { execFileSync('/usr/libexec/PlistBuddy', ['-c', `Delete :${k}`, plist], { stdio: 'ignore' }) } catch { /* It was not in there. */ }
// The few lines that Electron has no words for. Its own Node finds the rest of what they need when they are loaded.
const node = path.join(path.dirname(fs.realpathSync(process.execPath)), '..', 'include', 'node')
execFileSync('clang++', ['-std=c++17', '-fobjc-arc', '-O2', '-Wall', '-Werror', '-bundle', '-undefined', 'dynamic_lookup', '-framework', 'AppKit', '-mmacosx-version-min=14.0', '-I', node, '-o', path.join(at, 'Contents/Resources/float.node'), path.join(here, 'float.mm')], { stdio: 'inherit' })
// Nobody can start it as a plain Node with a script of their own, or have it load other code than what is sealed in it.
await flipFuses(at, { version: FuseVersion.V1, [Fuse.RunAsNode]: false, [Fuse.EnableNodeOptionsEnvironmentVariable]: false, [Fuse.EnableNodeCliInspectArguments]: trying, [Fuse.EnableEmbeddedAsarIntegrityValidation]: true, [Fuse.OnlyLoadAppFromAsar]: true })
// The hardened runtime keeps other programs from loading anything into it. `app.entitlements` has what Electron cannot do without.
execFileSync('codesign', ['--force', '--deep', '--options', 'runtime', '--entitlements', path.join(here, 'app.entitlements'), '--sign', '-', at], { stdio: 'ignore' })
execFileSync('codesign', ['--verify', '--deep', '--strict', at])
// It stands beside this app and not in it: it knows this one by its mark, which would change with anything that is put in.
helper(dir, markOf(at), trying ? { kept: out, info: { CFBundleIdentifier: 'local.meno.highlights-try' } } : {})
console.log(at)
