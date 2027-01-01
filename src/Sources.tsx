import { useEffect, useRef } from 'react'
import type { Sources as Rests } from '../shared/api.ts'
import type { Note } from '../shared/book.ts'
import { Close } from './icons.tsx'
import { words } from './Words.tsx'

const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url } }

const Out = ({ url, children }: { url: string; children: React.ReactNode }) => (/^https?:\/\//i.test(url) ? <a href={url} target="_blank" rel="noopener noreferrer">{children}</a> : <>{children}</>)

export const titled = (rests: Rests, url: string): string => rests.sources.find((s) => s.url === url)?.title || host(url)
/** The notes at the foot of a page of a lesson. */
export const Foot = ({ notes }: { notes: Note[] }) => (
  <aside className="foot-notes" aria-label="Sources of this page">
    {notes.map((n) => <p key={n.url}><span>{n.n}</span><span><Out url={n.url}>{n.title}</Out>{n.title !== host(n.url) && ` ${host(n.url)}`}</span></p>)}
  </aside>
)

/** What a lesson states, and beside each statement the words it rests on. */
export function Sources({ rests, onClose }: { rests: Rests; onClose: () => void }) {
  const top = useRef<HTMLElement>(null)
  useEffect(() => { top.current?.focus({ preventScroll: true }); top.current?.scrollIntoView({ block: 'start' }); top.current?.dispatchEvent(new Event('stay', { bubbles: true })) }, [rests])
  const parts = [...new Set(rests.proofs.map((p) => p.in))]
  return (
    <section className="sources" aria-label="Sources" tabIndex={-1} ref={top}>
      <header><h2>Sources</h2><button className="icon" aria-label="Close" title="Close" onClick={onClose}><Close size={14} /></button></header>
      <ul>{rests.sources.map((s) => <li key={s.url}><Out url={s.url}>{s.title || s.url}</Out><span>{host(s.url)}</span></li>)}</ul>
      {rests.known && (rests.status === 'review' || rests.status === 'ready') && <p className="step">{rests.proofs.length ? 'What is not listed here comes' : 'This lesson comes'} from what Claude knows, and a second Claude reviewed the draft.</p>}
      {rests.open.length > 0 && <div><h3>Still open</h3>{rests.open.map((x, i) => <div className="proof" key={i}><p>{words(x)}</p></div>)}</div>}
      {parts.map((part) => (
        <div key={part}>
          <h3>{part}</h3>
          {rests.proofs.filter((p) => p.in === part).map((p, i) => (
            <div className="proof" key={i}>
              <p>{p.wrong && <span>Not so: </span>}{words(p.text)}</p>
              {p.quotes.map((q, k) => <blockquote key={k}>{words(q)}</blockquote>)}
              {p.step && <p className="step">{words(p.step)}</p>}
              <Out url={p.source}>{host(p.source)}</Out>
            </div>
          ))}
        </div>
      ))}
    </section>
  )
}
