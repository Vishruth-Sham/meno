/** Makes the docs site in guide/out from pages.md. `node guide/site/build.mjs` */
import fs from 'node:fs'
import path from 'node:path'
import { esc, groupsOf, readDocs } from '../read.ts'
const here = path.join(import.meta.dirname, '..'), out = path.join(here, 'out')
const sizes = JSON.parse(fs.readFileSync(path.join(here, 'img/sizes.json'), 'utf8')), used = new Set()
const shot = (name, alt) => {
  const [w, h] = sizes[name] ?? []
  const imgs = ['light', 'dark'].map((t) => { const f = `${name}-${t}.webp`; if (!w || !fs.existsSync(path.join(here, 'img', f))) throw new Error(`There is no picture ${f}`); used.add(f); return `<img class="${t}" src="img/${f}" width="${w}" height="${h}" alt="${esc(alt)}" loading="lazy">` })
  return `<figure><button class="shot" type="button" aria-label="${esc(alt)} Show it larger.">${imgs.join('')}</button></figure>`
}
const { intro, docs } = readDocs(fs.readFileSync(path.join(here, 'pages.md'), 'utf8'), shot, true), groups = groupsOf(docs)
const link = (d) => `<a href="#${d.id}">${esc(d.title)}</a>`
const body = docs.map((d, i) => {
  const a = docs[i - 1], b = docs[i + 1], parts = d.parts.slice(1)
  return `<article id="${d.id}" data-page hidden><div class="text"><p class="group">${esc(d.group)}</p><h1>${esc(d.title)}</h1><p class="lead">${esc(d.about)}</p>${d.html}<footer>${a ? `<a href="#${a.id}"><span>Previous</span>${esc(a.title)}</a>` : '<i></i>'}${b ? `<a class="next" href="#${b.id}"><span>Next</span>${esc(b.title)}</a>` : ''}</footer></div>${parts.length > 1 ? `<nav class="toc" aria-label="On this page"><h2>On this page</h2>${parts.map(link).join('')}</nav>` : ''}</article>`
}).join('\n')
const put = {
  INTRO: esc(intro), PAGES: body, NAV: groups.map((g) => `<section><h2>${esc(g.name)}</h2>${g.docs.map(link).join('')}</section>`).join(''),
  HOME: groups.map((g) => `<section><h2>${esc(g.name)}</h2><ul>${g.docs.map((d) => `<li><a href="#${d.id}"><strong>${esc(d.title)}</strong><span>${esc(d.about)}</span></a></li>`).join('')}</ul></section>`).join(''),
  LOGO: /const LINE = '([^']+)'/.exec(fs.readFileSync(path.join(here, '../src/Logo.tsx'), 'utf8'))[1], HERO: shot('board-answer', 'A whiteboard in Meno. The cache in a drawing is circled, and Meno answers a question about it.'),
}
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(path.join(out, 'img'), { recursive: true })
fs.writeFileSync(path.join(out, 'index.html'), fs.readFileSync(path.join(here, 'site/template.html'), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, k) => put[k]))
for (const f of used) fs.copyFileSync(path.join(here, 'img', f), path.join(out, 'img', f))
console.log(`${docs.length} pages, ${used.size} pictures`)
