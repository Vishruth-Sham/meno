import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { around, esc, findDocs, groupsOf, readDocs } from '../guide/read.ts'
import sizes from '../guide/img/sizes.json'
import text from '../guide/pages.md?raw'
import { Close } from './icons.tsx'

/** A page of the docs, and where on it. With no `id` it is the list of them, with what was looked for there. */
export type InDocs = { id: string; part?: string; words?: string }
const urls = import.meta.glob<string>('../guide/img/*.webp', { eager: true, query: '?url', import: 'default' })
const { docs } = readDocs(text, (name, alt) => {
  const [w, h] = (sizes as Record<string, number[]>)[name] ?? []
  return `<button type="button" class="shot" aria-label="${esc(alt)} Show it larger.">${['light', 'dark'].map((t) => `<img class="${t}" src="${urls[`../guide/img/${name}-${t}.webp`]}" width="${w}" height="${h}" alt="${esc(alt)}" loading="lazy">`).join('')}</button>`
})
export const docName = (id: string): string | undefined => docs.find((d) => d.id === id)?.title

/** How Meno works, page by page. It comes with the app, so it is there without the internet too. */
export function DocsView({ at, onGo, onType }: { at: InDocs; onGo: (to: InDocs) => void; onType: (words: string) => void }) {
  const doc = docs.find((d) => d.id === at.id)
  return doc ? <DocPage key={`${doc.id} ${at.part}`} at={at} onGo={onGo} /> : <DocList first={at.words ?? ''} onGo={onGo} onType={onType} />
}

function DocList({ first, onGo, onType }: { first: string; onGo: (to: InDocs) => void; onType: (words: string) => void }) {
  const [q, setQ] = useState(first), found = useMemo(() => findDocs(docs, q), [q]), input = useRef<HTMLInputElement>(null)
  const look = (words: string) => { setQ(words); onType(words) }
  const open = (f: (typeof found)[number]) => onGo({ id: f.page.id, ...(f.id !== f.page.id && { part: f.id }) })
  useEffect(() => { input.current?.focus({ preventScroll: true }) }, [])
  return (
    <div className="scroll"><article className="page list docs">
      <h1 className="title">Docs</h1>
      <div className="find"><input ref={input} aria-label="Search the docs" placeholder="Search the docs" autoComplete="off" value={q} onChange={(e) => look(e.target.value)} onKeyDown={(e) => { if (e.nativeEvent.isComposing) return; if (e.key === 'Enter' && found[0]) open(found[0]); else if (e.key === 'Escape' && q) look('') }} />
        {q && <button className="icon" aria-label="Clear" title="Clear" onClick={() => { look(''); input.current?.focus() }}><Close /></button>}</div>
      {q.trim() ? <>
        {!found.length && <p className="nothing" role="status">Nothing found</p>}
        <ul aria-label="Found">{found.map((f) => <li key={f.id}><button onClick={() => open(f)}><b>{f.title}{f.id !== f.page.id && <i> in {f.page.title}</i>}</b><span>{around(f.text, q)}</span></button></li>)}</ul>
      </> : groupsOf(docs).map((g) => <section key={g.name}><h2>{g.name}</h2><ul aria-label={g.name}>{g.docs.map((d) => <li key={d.id}><button onClick={() => onGo({ id: d.id })}><b>{d.title}</b><span>{d.about}</span></button></li>)}</ul></section>)}
    </article></div>
  )
}

function DocPage({ at, onGo }: { at: InDocs; onGo: (to: InDocs) => void }) {
  const n = docs.findIndex((d) => d.id === at.id), doc = docs[n]!, before = docs[n - 1], after = docs[n + 1]
  const head = useRef<HTMLHeadingElement>(null), large = useRef<HTMLDialogElement>(null), [shot, setShot] = useState<{ src: string; alt: string } | null>(null)
  useEffect(() => {
    const part = at.part ? document.getElementById(at.part) : null
    if (part) { part.tabIndex = -1; part.focus({ preventScroll: true }); part.scrollIntoView() } else head.current?.focus({ preventScroll: true })
  }, [at.part])
  useEffect(() => { if (shot) large.current?.showModal() }, [shot])
  const html = useMemo(() => ({ __html: doc.html }), [doc])
  const pressed = (e: MouseEvent) => {
    const el = e.target as Element, link = el.closest('a'), copy = el.closest<HTMLElement>('.copy'), img = [...(el.closest('.shot')?.querySelectorAll('img') ?? [])].find((x) => getComputedStyle(x).display !== 'none')
    if (link) { e.preventDefault(); const to = link.hash.slice(1), d = docs.find((x) => x.parts.some((p) => p.id === to)); if (d) onGo({ id: d.id, ...(to !== d.id && { part: to }) }) }
    else if (copy) void navigator.clipboard.writeText(copy.parentElement!.querySelector('code')!.textContent ?? '').then(() => { copy.textContent = 'Copied' }, () => { copy.textContent = 'Not copied' }).then(() => setTimeout(() => { copy.textContent = 'Copy' }, 1500))
    else if (img) setShot({ src: img.src, alt: img.alt })
  }
  return (
    <div className="scroll"><article className="page docs">
      <h1 className="title" ref={head} tabIndex={-1}>{doc.title}</h1>
      <p className="lead">{doc.about}</p>
      <div className="doc" onClick={pressed} dangerouslySetInnerHTML={html} />
      <footer>{before ? <button onClick={() => onGo({ id: before.id })}><span>Previous</span>{before.title}</button> : <i />}{after && <button className="after" onClick={() => onGo({ id: after.id })}><span>Next</span>{after.title}</button>}</footer>
      {shot && <dialog ref={large} className="large" aria-label="Picture" onClose={() => setShot(null)} onClick={() => large.current?.close()}><img src={shot.src} alt={shot.alt} /></dialog>}
    </article></div>
  )
}
