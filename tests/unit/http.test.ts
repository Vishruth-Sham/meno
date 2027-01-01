import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createServer } from '../../server/http.ts'
import { Gateway } from '../../server/learn/gateway.ts'
import { Tutor } from '../../server/learn/tutor.ts'
import { scripted } from '../pretend.ts'
import { Store } from '../../server/store.ts'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-http-'))
const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-dist-'))
let store: Store, server: http.Server, secret: string, port: number
beforeAll(async () => {
  fs.mkdirSync(path.join(dist, 'assets'))
  fs.writeFileSync(path.join(dist, 'index.html'), '<meta content="%MENO_SECRET%">')
  fs.writeFileSync(path.join(dist, 'assets/a.js'), '1')
  fs.writeFileSync(path.join(dist, 'private.txt'), 'no')
  store = await Store.open(root, { sync: false })
  ;({ server, secret } = createServer(store, new Tutor(store, new Gateway(scripted())), { dist }))
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  port = (server.address() as { port: number }).port
})
afterAll(async () => {
  server.closeAllConnections()
  server.close()
  await store.close()
  for (const d of [root, dist]) fs.rmSync(d, { recursive: true, force: true })
})
type Reply = { status: number; body: string }
const ask = (method: string, url: string, headers: Record<string, string> = {}, body?: string) => new Promise<Reply>((done, bad) => {
  const r = http.request({ host: '127.0.0.1', port, method, path: url, headers: { Host: `127.0.0.1:${port}`, ...headers } }, (res) => {
    let s = ''
    res.on('data', (d) => { s += d })
    res.on('end', () => done({ status: res.statusCode!, body: s }))
  })
  r.on('error', bad)
  r.end(body)
})
const good = () => ({ 'x-meno-secret': secret, 'Content-Type': 'application/json' })

describe('the API', () => {
  it('answers only with the launch secret, from its own address', async () => {
    expect((await ask('GET', '/api/tree', good())).status).toBe(200)
    expect((await ask('GET', '/api/tree')).status).toBe(401)
    expect((await ask('GET', '/api/tree', { 'x-meno-secret': 'x'.repeat(48) })).status).toBe(401)
    expect((await ask('GET', '/api/tree', { 'x-meno-secret': 'é'.repeat(48) })).status).toBe(401)
    expect((await ask('GET', `/api/tree?k=${secret}`)).status).toBe(401)
    expect((await ask('GET', '/api/events?k=wrong&tab=tab-123')).status).toBe(401)
    expect((await ask('GET', '/api/tree', { ...good(), Host: 'evil.example' })).status).toBe(403)
    expect((await ask('GET', '/', { Host: `evil.example:${port}` })).status).toBe(403)
    expect((await ask('POST', '/api/pages', { ...good(), Origin: 'https://evil.example' }, '{}')).status).toBe(403)
    expect((await ask('POST', '/api/pages', { ...good(), Origin: `http://127.0.0.1:${port}` }, '{}')).status).toBe(200)
  })
  it('serves the app and nothing else on disk', async () => {
    expect((await ask('GET', '/')).body).toContain(secret)
    expect((await ask('GET', '/assets/a.js')).body).toBe('1')
    for (const p of ['/private.txt', '/assets/../private.txt', '/assets/%2e%2e/private.txt', '/../../etc/passwd', '/index.html']) expect((await ask('GET', p)).status, p).toBe(404)
  })
  it('turns away what it does not understand without falling over', async () => {
    expect((await ask('POST', '/api/pages', good(), '{')).status).toBe(400)
    expect((await ask('POST', '/api/pages', { 'x-meno-secret': secret }, '{}')).status).toBe(400)
    expect((await ask('POST', '/api/pages', good(), '{"title":5}')).status).toBe(400)
    expect((await ask('PUT', '/api/pages/p_none1', good(), '{"text":"x","baseHash":"y"}')).status).toBe(404)
    expect((await ask('POST', '/api/pages/..%2F..%2Fx/restore', good(), '{}')).status).toBe(400)
    expect((await ask('GET', '/api/%ff', good())).status).toBe(400)
    expect((await ask('GET', '/api/nothing', good())).status).toBe(404)
  })
  it('says which model does what, and takes another one', async () => {
    type Models = { parts: { id: string; now: string; own: string }[] }
    const now = (b: string) => (JSON.parse(b) as Models).parts.find((p) => p.id === 'board')!
    expect(now((await ask('GET', '/api/models', good())).body)).toMatchObject({ now: 'mid', own: 'mid' })
    expect(now((await ask('PUT', '/api/models', good(), '{"part":"board","to":"big"}')).body)).toMatchObject({ now: 'big', own: 'mid' })
    for (const b of ['{"part":"board","to":"gpt"}', '{"part":"all","to":"big"}']) expect((await ask('PUT', '/api/models', good(), b)).status).toBe(400)
    expect(now((await ask('GET', '/api/models', good())).body).now).toBe('big')
  })
  it('saves, says when a save is stale, and undoes', async () => {
    const { id } = JSON.parse((await ask('POST', '/api/pages', good(), '{"title":"A"}')).body) as { id: string }
    const page = JSON.parse((await ask('GET', `/api/pages/${id}`, good())).body) as { hash: string }
    const save = (text: string) => ask('PUT', `/api/pages/${id}`, good(), JSON.stringify({ text, baseHash: page.hash, tab: 'tab-123', save: '1' }))
    expect((await save('one')).status).toBe(200)
    const r = await save('two')
    expect(r.status).toBe(409)
    expect(JSON.parse(r.body)).toMatchObject({ code: 'STALE', text: 'one', applied: [], saved: '1' })
    await ask('PATCH', `/api/pages/${id}`, good(), '{"title":"B"}')
    expect(JSON.parse((await ask('POST', '/api/undo', good(), '{}')).body)).toMatchObject({ what: 'Renamed A to B', page: id, failed: [] })
    expect(JSON.parse((await ask('GET', `/api/pages/${id}`, good())).body)).toMatchObject({ title: 'A' })
  })
})

describe('the real program', () => {
  it('keeps every answered save when it is killed, again and again', async () => {
    const where = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-kill-'))
    let id = ''
    let last = ''
    try {
      for (let round = 0; round < 4; round++) {
        const at = 20000 + Math.floor(Math.random() * 20000)
        const p = spawn('node', ['--import', 'tsx', 'server/main.ts'], { env: { ...process.env, MENO_WORKSPACE: where, MENO_PORT: String(at), MENO_DEV: '1', MENO_SECRET: 'x'.repeat(48) }, stdio: 'ignore' })
        const call = async (method: string, url: string, body?: unknown) => {
          const r = await fetch(`http://127.0.0.1:${at}/api/${url}`, { method, headers: { 'x-meno-secret': 'x'.repeat(48), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
          return (await r.json()) as Record<string, string>
        }
        for (let i = 0; i < 200; i++) { try { await call('GET', 'state'); break } catch { await new Promise((r) => setTimeout(r, 50)) } }
        if (!id) id = (await call('POST', 'pages', { title: 'Kept' })).id!
        const now = await call('GET', `pages/${id}`)
        expect(now.text!.startsWith(last)).toBe(true)
        let hash = now.hash!
        let text = now.text!
        const until = Date.now() + 250 + round * 90
        const kill = setTimeout(() => p.kill('SIGKILL'), until - Date.now())
        try {
          for (let i = 0; ; i++) {
            text += `line ${round}.${i}\n`
            hash = (await call('PUT', `pages/${id}`, { text, baseHash: hash })).hash!
            last = text
          }
        } catch { }
        clearTimeout(kill)
        p.kill('SIGKILL')
        await new Promise((r) => setTimeout(r, 50))
      }
      const s = await Store.open(where, { sync: false })
      expect(s.read(id).text.startsWith(last)).toBe(true)
      expect(last).toContain('line 3.')
      expect(s.health().problems).toEqual([])
      await s.close()
    } finally { fs.rmSync(where, { recursive: true, force: true }) }
  }, 30_000)
})
