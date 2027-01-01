import { useCallback, useEffect, useRef, useState } from 'react'
import type { OutlineData, OutlineRow, Plan } from '../shared/outline.ts'
import { api } from './api.ts'
import { Close, Plus, Tick } from './icons.tsx'

const ends = (t: string) => t.replace(/[.\s]+$/, '')
/** What stands under a row that is shut: what sets it apart, or what is in it. */
const under = (r: OutlineRow) => r.line || r.cells.filter((c) => !c.none).map((c) => c.part).join(' · ')
const SAYS: [keyof Plan, string][] = [['goal', 'Goal'], ['depth', 'Depth'], ['example', 'Main example'], ['owns', 'Taught only here'], ['builds', 'Builds on'], ['leaves', 'Not in it']]
const says = (p: Plan | undefined) => SAYS.flatMap(([k, name]) => (p?.[k] ? [<div key={k}><dt>{name}</dt><dd>{p[k]}</dd></div>] : []))
const Points = ({ all }: { all: string[] | undefined }) => (all?.length ? <ul>{all.map((p) => <li key={p}>{p}</li>)}</ul> : null)
const STILL = 'Stopped before it was finished.'

const other = (id: string) => (all: ReadonlySet<string>): ReadonlySet<string> => { const next = new Set(all); if (!next.delete(id)) next.add(id); return next }

/** What the lessons they asked for will cover. Nothing of it is written before they press Write, and all of it is after that. */
export function OutlineView({ id, version, onLesson, onOutline, onTrouble }: { id: string; version: number; /** Opens a lesson, on one of its pages. */ onLesson: (page: string, n?: number) => void; onOutline?: (o: OutlineData) => void; onTrouble: (t: string | null) => void }) {
  const [now, setNow] = useState<OutlineData | null>(null), [open, setOpen] = useState<ReadonlySet<string>>(new Set()), /** Rows whose every point is shown. */ [full, setFull] = useState<ReadonlySet<string>>(new Set()), [busy, setBusy] = useState(false)
  const asked = useRef(0), told = useRef(onOutline)
  useEffect(() => { told.current = onOutline })
  const take = useCallback((o: OutlineData) => { setNow(o); told.current?.(o) }, [])
  const load = useCallback(async () => { const mine = ++asked.current, o = await api.outline(id); if (mine === asked.current) take(o) }, [id, take])
  useEffect(() => { load().then(() => onTrouble(null), (e: unknown) => onTrouble((e as Error).message)) }, [load, version, onTrouble])
  /** An answer to one of these is newer than anything that was asked for before it. */
  const act = (what: 'out' | 'in' | 'write' | 'stop', row?: string) => { const mine = ++asked.current; setBusy(true); api.outlineDo(id, what, row).then((o) => { if (mine === asked.current) take(o); else void load(); onTrouble(null) }, (e: unknown) => onTrouble((e as Error).message)).finally(() => setBusy(false)) }
  if (!now) return <div className="scroll" />
  const { rows, written } = now
  const tag = (r: OutlineRow) => r.state === 'have' ? <span className="is"><Tick />You have this</span> : r.state === 'ready' ? <span className="is"><Tick />Ready</span> : r.state === 'writing' ? <span className="is meno">Writing</span>
    : r.state === 'stopped' ? <span className="is">{r.why?.startsWith('Paused') ? 'Paused' : !r.why || r.why === STILL ? 'Stopped' : 'Not finished'}</span> : r.fresh && r.state === 'plan' ? <span className="is meno">{r.fresh === 'new' ? 'New' : 'Changed'}</span> : null
  const press = (r: OutlineRow) => {
    if (r.page && (r.state === 'ready' || r.state === 'have')) return onLesson(r.page, r.at)
    setOpen(other(r.id))
  }
  const more = (id: string) => <button className="more-of" aria-expanded={full.has(id)} onClick={() => setFull(other(id))}>{full.has(id) ? 'Less detail' : 'More detail'}</button>
  return (
    <>
      <div className="scroll">
        <article className="outline">
          <h1>{now.title}</h1>
          {now.plan && <>{now.plan.goal && <p className="goal-of">{now.plan.goal}</p>}{full.has(now.id) && <dl>{says({ ...now.plan, goal: '' })}</dl>}{more(now.id)}</>}
          {now.parts.length > 0 && <section aria-label={`Every ${now.kind} covers`}>
            <h2>{`Every ${now.kind} covers`}</h2>
            <ol className="parts-of">{now.parts.map((p) => <li key={p.name} className={p.fresh && 'meno'}>{p.name}</li>)}</ol>
          </section>}
          <ol className={`rows${rows.some((r) => r.cells.length > 2) && rows.length > 14 ? ' many' : ''}`}>{rows.map((r, i) => {
            const leads = !!r.page && (r.state === 'ready' || r.state === 'have'), opens = !leads && (r.cells.length > 0 || !!r.points), shown = opens && open.has(r.id), deep = full.has(r.id)
            const inside = <><span className="nr">{i + 1}</span><span className="row-what"><b>{r.name}</b>{(!shown || now.one) && under(r) && <span>{under(r)}</span>}</span></>
            return (
              <li key={r.id} className={r.state === 'have' ? 'had' : undefined}>
                {r.group && r.group !== rows[i - 1]?.group && <h2>{r.group}</h2>}
                <div className="line-of">
                  {leads || opens ? <button className="one-of" aria-expanded={opens ? shown : undefined} onClick={() => press(r)}>{inside}</button> : <div className="one-of">{inside}</div>}
                  {tag(r)}
                  {r.off && <button className="icon" aria-label={`Take out ${r.name}`} title="Take out" disabled={busy} onClick={() => act('out', r.id)}><Close size={14} /></button>}
                </div>
                {shown && (now.one ? <div className="points-of"><Points all={r.points} /></div> : <>
                  <dl>{says(deep ? r.plan : r.plan && { goal: r.plan.goal, depth: '', example: '', builds: '', leaves: '' })}{r.cells.map((c) => <div key={c.part} className={[c.none && 'none', c.fresh && 'meno'].filter(Boolean).join(' ') || undefined}><dt>{c.part}</dt><dd>{c.text}{deep && <Points all={c.points} />}</dd></div>)}</dl>
                  {(r.plan || r.cells.some((c) => c.points)) && more(r.id)}
                </>)}
              </li>
            )
          })}</ol>
          {now.out.length > 0 && <section className="left-out" aria-label="Left out"><h2>Left out</h2>{now.out.map((r) => <button key={r.id} className="pill" aria-label={`Add ${r.name}`} disabled={busy || !now.free} onClick={() => act('in', r.id)}><Plus size={13} />{r.name}</button>)}</section>}
        </article>
      </div>
      {(written || now.can) && <div className="outline-end">
        <p role="status">{[written && `${written.done} of ${written.of} written`, now.why && now.why !== STILL && ends(now.why), now.costs && 'This uses some of the money set aside for lessons'].filter(Boolean).join('. ')}</p>
        {now.going && <button className="pill" disabled={busy} onClick={() => act('stop')}>Stop</button>}
        {now.can && <button className="pill yes" disabled={busy} onClick={() => act('write')}>Write</button>}
      </div>}
    </>
  )
}
