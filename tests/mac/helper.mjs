/** Stands in for Meno Highlights in the tests. What the test puts in the file `MENO_SAYS`, a line at a time, it says. What it is told is written to `MENO_HEARD`. */
import fs from 'node:fs'
import net from 'node:net'

const { MENO_SAYS, MENO_HEARD, MENO_PDF } = process.env, wire = net.connect(process.argv[2])
let at = 0, rest = '', slow = 0, shut = false
wire.on('close', () => process.exit(0)).on('error', () => process.exit(1))
wire.on('data', (d) => {
  const rows = (rest + d).split('\n')
  rest = rows.pop()
  for (const r of rows) {
    fs.appendFileSync(MENO_HEARD, `${r}\n`)
    const o = JSON.parse(r)
    if (o.do === 'whole') wire.write(`${JSON.stringify({ is: 'whole', id: o.id, read: true, of: 30, pages: [...JSON.parse(MENO_PDF), { n: 12, text: 'Positions are added to the words.' }, { n: 22, text: 'The wizard drops one word in ten.' }] })}\n`)
    if (o.do === 'read') setTimeout(() => wire.write(`${JSON.stringify(shut ? { is: 'pages', id: o.id, read: false } : { is: 'pages', id: o.id, read: true, of: 6, page: 4, pages: JSON.parse(MENO_PDF) })}\n`), slow)
  }
})
wire.write(`${JSON.stringify({ is: 'allowed', yes: false })}\n`)
setInterval(() => {
  const all = fs.existsSync(MENO_SAYS) ? fs.readFileSync(MENO_SAYS, 'utf8') : '', to = all.lastIndexOf('\n') + 1
  for (const r of all.slice(at, to).split('\n').filter(Boolean)) { const o = JSON.parse(r); if ('slow' in o) slow = o.slow; else if ('shut' in o) shut = o.shut; else wire.write(`${r}\n`) }
  at = Math.max(at, to)
}, 20)
