import { useEffect, useRef, useState } from 'react'
import type { Hit } from '../shared/api.ts'
import { api } from './api.ts'
import { Close } from './icons.tsx'

/** Where to go: a page, and the words or the line of the conversation to show there. */
export type Spot = { page: string; title: string; text: string; entry: string | null; /** Then it is not a page, but a file about them. */ file?: Hit['file'] }

const plain = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
/** The words they looked for stand out in the line. A word that only begins like one of them does too. */
function marked(text: string, q: string): React.ReactNode[] {
  const want = plain(q).match(/[\p{L}\p{N}]+/gu) ?? []
  return text.split(/([\p{L}\p{N}\p{M}]+)/u).map((w, i) => (i % 2 && want.some((x) => plain(w).startsWith(x)) ? <mark key={i}>{w}</mark> : w))
}
function Row({ text, title, of, meno, onOpen }: { text: string; title: string; of: string; meno?: boolean; onOpen: () => void }) {
  return <li><button onClick={onOpen}><span className={`what${meno ? ' by-meno' : ''}`}>{marked(text, of)}</span><span className="where">{title}</span></button></li>
}

/** A box, and what is found. Nothing is under it until something is typed. */
export function Search({ first, onOpen, onTrouble, onType }: { first: string; onOpen: (s: Spot) => void; onTrouble: (m: string) => void; onType: (q: string) => void }) {
  const [q, setQ] = useState(first)
  /** What was found, and for which words. It stays until the next answer is there. */
  const [{ of, hits }, setFound] = useState<{ of: string; hits: Hit[] }>({ of: '', hits: [] })
  /** Enter was pressed before the answer to these words was there. Then its first one opens when it comes. */
  const early = useRef<string | null>(null), go = useRef(onOpen)
  useEffect(() => { go.current = onOpen })
  const input = useRef<HTMLInputElement>(null)
  /** An empty box forgets what was found, so that it is not there again under the next word. */
  const look = (words: string) => { early.current = null; setQ(words); onType(words); if (!words.trim()) setFound({ of: '', hits: [] }) }
  useEffect(() => { input.current?.focus(); input.current?.select() }, [])
  useEffect(() => {
    const words = q.trim()
    if (!words) return
    let gone = false
    const t = setTimeout(() => api.search(words).then((h) => { if (gone) return; setFound({ of: words, hits: h }); if (early.current === words && h[0]) go.current(h[0]); early.current = null }, (e: Error) => { if (gone) return; early.current = null; onTrouble(e.message) }), 120)
    return () => { gone = true; clearTimeout(t) }
  }, [q, onTrouble])
  return (
    <div className="scroll">
      <article className="page list">
        <div className="find"><input ref={input} className="title" aria-label="Search" placeholder="Search" autoComplete="off" value={q} onChange={(e) => look(e.target.value)}
          onKeyDown={(e) => { const words = q.trim(); if (e.key !== 'Enter' || e.nativeEvent.isComposing || !words) return; if (of !== words) early.current = words; else if (hits[0]) onOpen(hits[0]) }} />
          {q && <button className="icon" aria-label="Clear" title="Clear" onClick={() => { look(''); input.current?.focus() }}><Close /></button>}</div>
        {q.trim() && of && !hits.length && <p className="nothing" role="status">Nothing found</p>}
        {q.trim() && <ul aria-label="Found">{hits.map((h, i) => <Row key={`${h.file?.id ?? h.page}${h.at}${h.entry}${i}`} of={of} text={h.text || h.title || 'Untitled'} title={h.file ? (h.text ? `${h.title} · File${h.file.page > 1 ? `, page ${h.file.page}` : ''}` : 'File') : h.text ? h.title || 'Untitled' : ''} meno={h.by === 'meno'} onOpen={() => onOpen(h)} />)}</ul>}
      </article>
    </div>
  )
}
