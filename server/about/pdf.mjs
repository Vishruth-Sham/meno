/**
 * Reads a PDF, in a process of its own: one that is broken or made to do harm can only take that down.
 * `text <file>` gives the words of each page. `image <file> <page>` gives a picture of one page, as a PNG in base64.
 */
import path from 'node:path'
import { createRequire } from 'node:module'
import { getDocument, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs'

const [what, file, nth] = process.argv.slice(2)
const home = path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))
const from = (dir) => `${path.join(home, dir)}/`
const out = (x) => new Promise((ok) => process.stdout.write(JSON.stringify(x), ok))

/** The words in the order they stand in the file. A line that is further down than the next one would be begins a new paragraph. */
function wordsOf(items) {
  let text = '', last = null, high = 0
  for (const i of items) {
    if (typeof i.str !== 'string') continue
    const y = i.transform[5], tall = i.height || high
    if (i.str.trim()) {
      if (last !== null && text.endsWith('\n') && !text.endsWith('\n\n') && Math.abs(last - y) > 1.7 * Math.max(tall, high)) text += '\n'
      last = y
      high = tall
    }
    text += i.str + (i.hasEOL ? '\n' : '')
  }
  return text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}
try {
  const doc = await getDocument({ url: file, verbosity: VerbosityLevel.ERRORS, isEvalSupported: false, cMapUrl: from('cmaps'), cMapPacked: true, standardFontDataUrl: from('standard_fonts'), wasmUrl: from('wasm'), iccUrl: from('iccs') }).promise
  if (what === 'text') {
    const pages = []
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      pages.push(wordsOf((await page.getTextContent()).items))
      page.cleanup()
    }
    await out({ pages })
  } else {
    const page = await doc.getPage(Number(nth)), size = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: Math.min(3, 1500 / Math.max(size.width, size.height)) })
    const { canvas, context } = doc.canvasFactory.create(Math.ceil(viewport.width), Math.ceil(viewport.height))
    await page.render({ canvas, canvasContext: context, viewport }).promise
    await out({ png: canvas.toBuffer('image/png').toString('base64') })
  }
} catch (e) { await out({ wrong: e?.name === 'PasswordException' ? 'locked' : 'broken', says: String(e?.message ?? e) }) }
process.exit(0)
