/** Writes GUIDE.md, the docs as GitHub can show them, out of pages.md. `npx tsx guide/github.ts`, and `update.mjs` does it too. */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const own = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
/** What GitHub calls a heading. */
const theirs = (t: string) => t.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\p{L}\p{N} _-]/gu, '').replace(/ /g, '-')

export function github(md: string): string {
  const at = new Map<string, string>(), met = new Map<string, number>(), groups: [string, string[]][] = []
  let page = ''
  for (const l of md.split('\n')) {
    const p = /^<!-- page: (\S+) \| (.+?) \| (.+?) -->$/.exec(l), h = /^###? (.+?)(?: \(site\))?$/.exec(l)
    if (p) { page = p[1]!; if (groups.at(-1)?.[0] !== p[2]) groups.push([p[2]!, []]); groups.at(-1)![1].push(page) }
    if (!h || !page) continue
    const name = theirs(h[1]!), n = met.get(name) ?? 0
    met.set(name, n + 1)
    const to = n ? `${name}-${n}` : name
    if (l.startsWith('### ')) at.set(`${page}-${own(h[1]!)}`, to)
    else { at.set(page, to); at.set(`${page} name`, h[1]!) }
  }
  const list = groups.map(([g, ids]) => `**${g}:** ${ids.map((id) => `[${at.get(`${id} name`)}](#${at.get(id)})`).join(' · ')}`).join('<br>\n')
  const [head = '', ...rest] = md.replace(/^<!--[\s\S]*?-->\n+/, '').split(/^(?=<!-- page: )/m)
  const words = rest.join('').replace(/^<!-- page: .+\n/gm, '').replace(/^(### .+) \(site\)$/gm, '$1')
    .replace(/\]\(#([a-z0-9-]+)\)/g, (_, id: string) => { const to = at.get(id); if (!to) throw new Error(`Nothing is called ${id}.`); return `](#${to})` })
    .replace(/^!\[(.*?)\]\(img\/(.+?)\.webp\)$/gm, (_, alt: string, n: string) => `<picture><source media="(prefers-color-scheme: dark)" srcset="img/${n}-dark.webp"><img src="img/${n}-light.webp" alt="${alt.replace(/"/g, '&quot;')}"></picture>`)
  return `<!-- Written by guide/github.ts out of pages.md. Change that one. -->\n\n${head.trim()}\n\n${list}\n\n${words.trim()}\n`
}
if (process.argv[1] === fileURLToPath(import.meta.url)) fs.writeFileSync(path.join(here, 'GUIDE.md'), github(fs.readFileSync(path.join(here, 'pages.md'), 'utf8')))
