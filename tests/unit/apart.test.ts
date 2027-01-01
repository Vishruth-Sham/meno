import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http2 from 'node:http2'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { expect, test } from 'vitest'
import { client } from '../../server/lessons/models.ts'

/** Like the real API: it speaks HTTP/2 to whoever wants that, and begins to answer at once. */
test('questions asked at one time are all sent at once, also once a connection is open', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-apart-')), key = path.join(dir, 'k.pem'), cert = path.join(dir, 'c.pem')
  execFileSync('/usr/bin/openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost'], { stdio: 'ignore' })
  const ca = fs.readFileSync(cert, 'utf8')
  let open = 0, most = 0
  // Loading undici changes Node's own fetch for the better too, so how it is spoken to says whether the client has its own.
  const spoken = new Set<string>()
  const server = http2.createSecureServer({ key: fs.readFileSync(key), cert: ca, allowHTTP1: true }, (req, res) => {
    most = Math.max(most, ++open); spoken.add(req.httpVersion)
    req.resume().on('end', () => {
      const send = (type: string, x: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...x })}\n\n`)
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      send('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } })
      setTimeout(() => { send('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } }); send('message_stop', {}); open--; res.end() }, 300)
    })
  })
  await new Promise<void>((r) => server.listen(0, 'localhost', r))
  try {
    const url = `https://localhost:${(server.address() as AddressInfo).port}`
    // A new client for each, as it is done for each question.
    const ask = () => client('pretend', url, ca).messages.stream({ model: 'x', max_tokens: 1, messages: [{ role: 'user', content: 'x'.repeat(100_000) }] }).finalMessage()
    await ask()
    expect(most).toBe(1)
    await Promise.all([ask(), ask(), ask(), ask()])
    expect(most).toBe(4)
    expect([...spoken]).toEqual(['1.1'])
  } finally { server.close(); fs.rmSync(dir, { recursive: true, force: true }) }
}, 20_000)
