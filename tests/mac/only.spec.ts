/** Meno Highlights talks to the one Meno.app it was built with. Here with a name of its own, so nothing that was allowed to the real one is used, and a small program in Meno's place. */
import { expect, test } from '@playwright/test'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { helper, markOf } from '../../mac/highlights/build.mjs'

/** Waits at the socket, starts the helper and says what came. */
const LISTENS = `import Foundation
let a = CommandLine.arguments
func hears(_ f: Int32) -> Never {
  let c = accept(f, nil, nil); var b = [UInt8](repeating: 0, count: 300)
  write(c, "{}\\n", 3)
  let n = read(c, &b, 300)
  print(n > 0 ? "told" : "nothing"); fflush(stdout); close(c); exit(0)
}
if a[1] == "takes" { hears(Int32(a[2])!) }
let f = socket(AF_UNIX, SOCK_STREAM, 0); var to = sockaddr_un(); to.sun_family = sa_family_t(AF_UNIX)
withUnsafeMutableBytes(of: &to.sun_path) { $0.copyBytes(from: a[1].utf8) }
_ = withUnsafePointer(to: &to) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(f, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) } }
listen(f, 1)
let p = Process(); p.executableURL = URL(fileURLWithPath: a[2]); p.arguments = [a[1], "no such.pdf"]
try! p.run()
if a.count > 3 {
  // Another program takes the call at the socket that this one made.
  var pid = pid_t(), args: [UnsafeMutablePointer<CChar>?] = [strdup(a[3]), strdup("takes"), strdup(String(f)), nil], s = Int32(0)
  posix_spawn(&pid, a[3], nil, nil, &args, environ); waitpid(pid, &s, 0); exit(0)
}
hears(f)
`
test('Meno Highlights says nothing to any program but the Meno it was built with', () => {
  test.setTimeout(120_000)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-only-')), run = (...a: string[]) => execFileSync(a[0]!, a.slice(1), { stdio: 'pipe' })
  const make = (name: string) => {
    const app = path.join(dir, name, 'Meno.app'), at = (...p: string[]) => path.join(app, 'Contents', ...p)
    for (const d of ['MacOS', 'Resources']) fs.mkdirSync(at(d), { recursive: true })
    fs.writeFileSync(at('Info.plist'), `<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>local.meno.${name}</string><key>CFBundleExecutable</key><string>Meno</string></dict></plist>`)
    fs.writeFileSync(at('Resources', 'page.txt'), 'as it was')
    fs.writeFileSync(path.join(dir, 'main.swift'), LISTENS)
    run('swiftc', '-o', at('MacOS', 'Meno'), path.join(dir, 'main.swift'))
    run('codesign', '--force', '--options', 'runtime', '--sign', '-', app)
    return app
  }
  try {
    const meno = make('real'), other = make('other')
    const lights = helper(path.join(dir, 'lights'), markOf(meno), { kept: dir, info: { CFBundleIdentifier: 'local.meno.highlights-test' } })
    let n = 0
    const told = (app: string, by = lights, takes: string[] = []) => spawnSync(path.join(app, 'Contents/MacOS/Meno'), [path.join(dir, `s${n++}`), path.join(by, 'Contents/MacOS/Meno Highlights'), ...takes], { encoding: 'utf8', timeout: 20_000 }).stdout.trim()
    expect(told(meno)).toBe('told')
    // The same when it hands the call to another of itself, and not when somebody else takes it.
    expect(told(meno, lights, [path.join(meno, 'Contents/MacOS/Meno')])).toBe('told')
    expect(told(meno, lights, [path.join(other, 'Contents/MacOS/Meno')])).toBe('nothing')
    // Another program, also one that has Meno's name and has the helper inside of it.
    expect(told(other)).toBe('nothing')
    const inside = path.join(other, 'Contents/Helpers')
    fs.mkdirSync(inside)
    run('ditto', lights, path.join(inside, 'Meno Highlights.app'))
    expect(told(other, path.join(inside, 'Meno Highlights.app'))).toBe('nothing')
    // Meno itself, with something in it changed.
    fs.writeFileSync(path.join(meno, 'Contents/Resources/page.txt'), 'as somebody else wants it')
    expect(told(meno)).toBe('nothing')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
