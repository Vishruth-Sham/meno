/** Draws meno.icns: the pen line of src/Logo.tsx on a white tile. `node icon.mjs`, only when the icon is to change. */
import { chromium } from 'playwright-core'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import browserAt from '../guide/shots/browser.mjs'

/** How much of the width of the tile the line fills, and the tile of the whole picture, which is Apple's own measure. */
const FILLS = 0.78, TILE = 824 / 1024
const here = import.meta.dirname, src = fs.readFileSync(path.join(here, '../src/Logo.tsx'), 'utf8')
const line = /const LINE = '([^']+)'/.exec(src)[1], thick = Number(/strokeWidth="([\d.]+)"/.exec(src)[1])
const set = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'meno-icon-')), 'meno.iconset')
fs.mkdirSync(set)
const browser = await chromium.launch({ executablePath: browserAt }), page = await browser.newPage()
for (const size of [16, 32, 128, 256, 512]) for (const x of [1, 2]) {
  const px = size * x
  // macOS does not know a tile this small for its own shape, and would put it in a grey frame. It makes these from the larger ones.
  if (px < 128 && x === 1) continue
  await page.setViewportSize({ width: px, height: px })
  await page.setContent(`<style>*{margin:0}svg{display:block}</style><svg width="${px}" height="${px}" viewBox="0 0 1024 1024"><rect x="100" y="100" width="824" height="824" rx="185" fill="#fff" stroke="#e3e6ea" stroke-width="6"/><path d="${line}" fill="none" stroke="#2459b3" stroke-width="${thick}" stroke-linecap="round" stroke-linejoin="round"/></svg>`)
  await page.evaluate(([w, thick]) => { const p = document.querySelector('path'), b = p.getBBox(), s = w / (Math.max(b.width, b.height) + thick); p.setAttribute('transform', `translate(512 512) scale(${s}) translate(${-b.x - b.width / 2} ${-b.y - b.height / 2})`) }, [1024 * TILE * FILLS, thick])
  await page.screenshot({ path: path.join(set, `icon_${size}x${size}${x === 2 ? '@2x' : ''}.png`), omitBackground: true })
}
await browser.close()
execFileSync('iconutil', ['-c', 'icns', set, '-o', path.join(here, 'meno.icns')])
console.log(set)
