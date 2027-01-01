/** The calls to the models, for whoever builds Meno: one of them step by step, and the list of all. Only there while the flag `traces` is on. */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ServerEvent } from '../shared/api.ts'
import { contextOf, FILTERS, gens, retries, tokens, type Filter, type Part, type Span, type Trace, type TraceCall, type TraceList, type TraceText } from '../shared/traces.ts'
import { api } from './api.ts'
import { Close } from './icons.tsx'

const n = (x: number) => x.toLocaleString('en-US')
const ms = (x: number) => (x < 1000 ? `${Math.round(x)} ms` : `${(x / 1000).toFixed(2)} s`)
const pct = (x: number, all: number) => (all ? `${((x / all) * 100).toFixed(x / all < 0.0995 ? 1 : 0)}%` : '')
const json = (x: unknown) => JSON.stringify(x, null, 2)
const words = (e: unknown) => (e as Error).message
/** For a text that is not the one that was sent. */
const IS: Partial<Record<TraceText['is'], string>> = { changed: 'changed since', gone: 'source deleted', apart: 'not stored' }

const ears = new Set<(e: ServerEvent) => void>()
/** What the server says of a trace that is open. */
export const heardTrace = (e: ServerEvent): void => { for (const f of ears) f(e) }

/** What is told of one step, taken in. */
function taken(t: Trace, e: Extract<ServerEvent, { type: 'trace' }>): Trace {
  const had = t.calls.find((c) => c.id === e.call.id), spans = [...(had?.spans ?? [])]
  for (const s of e.spans) { const i = spans.findIndex((x) => x.n === s.n); if (i < 0) spans.push(s); else spans[i] = s }
  const now: TraceCall = { ...e.call, spans: spans.sort((a, b) => a.n - b.n) }
  return { ...t, calls: had ? t.calls.map((c) => (c.id === now.id ? now : c)) : [...t.calls, now].sort((a, b) => a.at - b.at) }
}
type Raw = { sent: unknown; received: { span: number }[]; [k: string]: unknown }
const rawOf = async (c: TraceCall, s: Span | null): Promise<unknown> => {
  const all = (await api.traceRaw(c.id)) as Raw
  if (!s) return all
  const { span: _, ...got } = all.received.find((x) => x.span === s.n) ?? { span: 0, name: s.name, start_ms: s.from, end_ms: s.to }
  return s.kind === 'gen' ? { sent: all.sent, received: got } : got
}

/** A text of a call, asked for when it is seen. */
function Text({ call, of, code }: { call: string; of: string; code?: boolean }) {
  const [t, setT] = useState<TraceText | { fails: string } | null>(null)
  useEffect(() => { let on = true; api.traceText(call, of).then((x) => { if (on) setT(x) }, (e: unknown) => { if (on) setT({ fails: words(e) }) }); return () => { on = false } }, [call, of])
  if (!t) return <pre className={code ? 'code' : undefined}>…</pre>
  if ('fails' in t) return <pre className="bad">{t.fails}</pre>
  return <>{IS[t.is] && <p className="lab">{IS[t.is]} · {n(t.chars)} characters · sha256 {t.hash.slice(0, 12)}</p>}{(t.text || !IS[t.is]) && <pre className={code ? 'code' : undefined}>{t.text}</pre>}</>
}
const Kv = ({ rows }: { rows: [string, ReactNode][] }) => <dl className="kv">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>

const look = (p: Part) => (p.fixed ? 'fix' : p.name.startsWith('tool_result') ? 'tool' : '')
/** What the model was given, by size. */
function Context({ call, parts }: { call: string; parts: Part[] }) {
  const [open, setOpen] = useState<string | null>(null), all = parts.reduce((s, p) => s + p.chars, 0)
  return (
    <>
      <p className="lab">{n(all)} characters</p>
      <div className="stack" aria-hidden>{parts.map((p) => <i key={p.key} className={look(p)} style={{ width: `${(p.chars / (all || 1)) * 100}%` }} />)}</div>
      <ul>{parts.map((p) => <li key={p.key}><button className="part" aria-expanded={open === p.key} onClick={() => setOpen(open === p.key ? null : p.key)}><i className={look(p)} /><span>{p.name}</span><span>{n(p.chars)}</span><span>{pct(p.chars, all)}</span></button>{open === p.key && <Text call={call} of={p.key} />}</li>)}</ul>
    </>
  )
}

const TABS = { gen: ['Context', 'Output', 'Raw'], tool: ['Input', 'Output', 'Raw'], error: ['Error'], build: ['Context'], wait: ['Info'], backoff: ['Info'] } as const
function RawText({ call, span }: { call: TraceCall; span: Span | null }) {
  const [t, setT] = useState('…'), at = span ? span.to : call.ms
  // eslint-disable-next-line react-hooks/exhaustive-deps -- what is received by then is known when the step ends.
  useEffect(() => { let on = true; rawOf(call, span).then((x) => { if (on) setT(json(x)) }, (e: unknown) => { if (on) setT(words(e)) }); return () => { on = false } }, [call.id, span?.n, at])
  return <pre className="code">{t}</pre>
}
function Inspector({ call, span, now }: { call: TraceCall; span: Span | null; now: number }) {
  const tabs: readonly string[] = span ? TABS[span.kind] : ['Summary', 'Raw'], [asked, setTab] = useState('Context'), tab = tabs.includes(asked) ? asked : tabs[0]!
  const [copied, setCopied] = useState(false)
  useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(false), 1500); return () => clearTimeout(t) }, [copied])
  const copy = () => void rawOf(call, span).then((x) => navigator.clipboard.writeText(json(x))).then(() => setCopied(true), () => {})
  const body = (): ReactNode => {
    if (tab === 'Raw') return <RawText key={`${call.id} ${span?.n}`} call={call} span={span} />
    if (!span) {
      const g = gens(call), last = g.at(-1)
      return <>
        <Kv rows={[['Role', <code key="r">{call.role}</code>], ['Model', call.model], ['Generations', g.length], ['Tool calls', call.spans.filter((s) => s.kind === 'tool').length], ['Retries', retries(call)], ['Status', call.status && call.status !== 'ok' ? <b className="bad">{call.status}</b> : call.status ?? 'running'], ...(call.kept ? [['Earlier calls in process', call.kept] as [string, ReactNode]] : [])]} />
        <p className="lab">Output</p>
        {last && last.to !== null ? <Text key={last.n} call={call.id} of={`g${last.n}`} /> : <pre>{call.status ? 'None' : '…'}</pre>}
      </>
    }
    if (span.kind === 'gen') {
      const u = span.use, took = (span.to ?? now) - (span.first ?? span.from)
      return <>
        {span.to !== null && u && <Kv rows={[['Input tokens', n(u.in)], ['Cache read', `${n(u.read)}${u.in ? ` (${Math.round((u.read / u.in) * 100)}%)` : ''}`], ['Cache write', n(u.write)], ['Output tokens', n(u.out)], ['TTFT', span.first === undefined ? '' : ms(span.first - span.from)], ['Output speed', took > 0 && span.first !== undefined ? `${Math.round(u.out / (took / 1000))} tok/s` : ''], ['Stop reason', span.stop ?? <span key="s" className="bad">{span.note ?? 'none'}</span>], ['Thinking', call.thinking ? 'on' : 'off']]} />}
        {tab === 'Context' ? <Context key={`${call.id} ${span.n}`} call={call.id} parts={contextOf(call, span)} /> : span.to === null ? <pre>…</pre> : <Text key={span.n} call={call.id} of={`g${span.n}`} />}
      </>
    }
    if (span.kind === 'tool') return tab === 'Input' ? <Text key={`i${span.n}`} call={call.id} of={`i${span.n}`} code /> : span.to === null ? <pre>…</pre> : span.chars === undefined ? <pre>None</pre> : <Text key={`o${span.n}`} call={call.id} of={`o${span.n}`} />
    if (span.kind === 'error') return <pre className="code">{json(span.raw)}</pre>
    if (span.kind === 'build') return <Context key={call.id} call={call.id} parts={call.parts.filter((p) => !p.fixed)} />
    return <pre>Waited {ms((span.to ?? now) - span.from)} {span.kind === 'wait' ? 'for a process' : 'before the next attempt'}</pre>
  }
  return (
    <div className="insp">
      <div className="tabs">{tabs.map((t) => <button key={t} aria-pressed={t === tab} onClick={() => setTab(t)}>{t}</button>)}<button className="copy" onClick={copy}>{copied ? 'Copied' : 'Copy JSON'}</button></div>
      <div className="body">{body()}</div>
    </div>
  )
}

/** One reply, one lesson being made, or one call in the background. `head`: what stands over it, given its name. */
export function TraceView({ id, head, onName }: { id: string; head?: ReactNode; onName?: (name: string) => void }) {
  const [trace, setTrace] = useState<Trace | null>(null), [fails, setFails] = useState<string | null>(null), [now, setNow] = useState(() => Date.now())
  const [sel, setSel] = useState<{ call: string; n: number } | null>(null)
  const read = useCallback(() => api.trace(id).then((t) => { setTrace(t); setFails(null) }, (e: unknown) => setFails(words(e))), [id])
  const there = useRef(false)
  useEffect(() => { there.current = !!trace }, [trace])
  useEffect(() => {
    // Told from here on, and then read, so that nothing falls in between.
    const begin = () => void api.watch(id).catch(() => {}).then(read)
    const hear = (e: ServerEvent) => { if (e.type === 'hello') begin(); if (e.type !== 'trace' || e.id !== id) return; if (there.current) setTrace((t) => t && taken(t, e)); else void read() }
    ears.add(hear)
    begin()
    return () => { ears.delete(hear); void api.watch(null).catch(() => {}) }
  }, [id, read])
  const name = trace?.name
  useEffect(() => { if (name) onName?.(name) }, [name]) // eslint-disable-line react-hooks/exhaustive-deps -- only its name is told.
  const running = !!trace?.calls.some((c) => c.ms === null)
  useEffect(() => { if (!running) return; const t = setInterval(() => setNow(Date.now()), 150); return () => clearInterval(t) }, [running])
  const calls = useMemo(() => trace?.calls ?? [], [trace])
  // One that went wrong opens where it did.
  const bad = calls.find((c) => c.status && c.status !== 'ok' && c.spans.some((s) => s.kind === 'error'))
  const at = sel ?? (bad ? { call: bad.id, n: bad.spans.findLast((s) => s.kind === 'error')!.n } : { call: calls.at(-1)?.id ?? '', n: 0 })
  const call = calls.find((c) => c.id === at.call) ?? calls.at(-1), span = call?.spans.find((s) => s.n === at.n) ?? null
  const t0 = calls[0]?.at ?? 0, endOf = (c: TraceCall) => c.at - t0 + (c.ms ?? Math.max(0, now - c.at, ...c.spans.map((s) => s.to ?? s.from))), whole = Math.max(1, ...calls.map(endOf))
  const use = tokens(calls.flatMap((c) => c.spans)), end = calls.at(-1), reply = end && !end.job && !(running && end.role === 'router') ? end : undefined, first = reply && gens(reply).at(-1)?.first
  const tries = calls.reduce((s, c) => s + retries(c), 0), notes = [...new Set(calls.flatMap((c) => c.spans.flatMap((s, i) => (s.kind === 'error' && c.spans[i + 1]?.kind === 'backoff' ? [s.note] : []))))].join(', '), wrong = calls.findLast((c) => c.status && c.status !== 'ok')?.status
  const row = (c: TraceCall, s: Span | null) => {
    const from = c.at - t0 + (s?.from ?? 0), to = s ? c.at - t0 + (s.to ?? (c.ms ?? now - c.at)) : endOf(c), left = (x: number) => `${Math.min((x / whole) * 100, 99.5)}%`, wide = (x: number) => `${Math.max(0, (x / whole) * 100)}%`
    const kind = !s ? '' : s.kind === 'error' || (s.bad && s.kind === 'gen') ? 'err' : s.kind === 'gen' ? 'gen' : s.kind === 'tool' ? (s.bad ? 'err' : 'tool') : '', one = s?.kind === 'gen' && s.first !== undefined ? c.at - t0 + s.first : null, on = call === c && (s?.n ?? 0) === (span?.n ?? 0)
    return (
      <button key={`${c.id} ${s?.n ?? 0}`} className={`span ${kind}`} aria-pressed={on} onClick={() => setSel({ call: c.id, n: s?.n ?? 0 })}>
        <span className="nm" style={{ paddingLeft: s ? 16 : 0 }}><i /><span>{s?.name ?? c.role}</span>{s?.note ? <small>{s.note}</small> : s?.kind === 'gen' && s.to !== null && s.use && <small>{n(s.use.in)} → {n(s.use.out)}</small>}</span>
        <span className="lane" aria-hidden>{one !== null && one < to ? <><u className="wait" style={{ left: left(from), width: wide(one - from) }} /><u style={{ left: left(one), width: wide(to - one) }} /></> : <u className={s?.kind === 'gen' ? 'wait' : ''} style={{ left: left(from), width: wide(to - from) }} />}</span>
        <span className="ms">{ms(to - from)}</span>
      </button>
    )
  }
  return (
    <div className="tv">
      {head}
      {!trace || !call ? <p className="lab none">{fails}</p> : <>
        <div className="stat">
          <span><b>{ms(whole)}</b> {running ? 'running' : 'total'}</span>
          {trace.progress && <span><b>{trace.progress.done}/{trace.progress.of}</b> steps</span>}
          {!!reply && first !== undefined && <span><b>{ms(reply.at - t0 + first)}</b> {reply.behind ? 'to first token' : 'to first token of reply'}</span>}
          <span><b>{n(use.in)}</b> in{use.in > 0 && `, ${Math.round((use.read / use.in) * 100)}% cached`}</span>
          <span><b>{n(use.out)}</b> out</span>
          {tries > 0 && <span className="bad">{tries} {tries === 1 ? 'retry' : 'retries'} ({notes})</span>}
          {wrong && <span className="bad">{wrong === 'limit' ? 'limit reached' : wrong}</span>}
        </div>
        <div className="two">
          <div className="spans">{calls.map((c) => [row(c, null), ...c.spans.map((s) => row(c, s))])}</div>
          <Inspector call={call} span={span} now={now - call.at} />
        </div>
      </>}
    </div>
  )
}
/** Over a trace beside its chat. */
export const TraceHead = ({ full, onFull, onClose }: { full: boolean; /** Null when it has the whole width anyway. */ onFull: (() => void) | null; onClose: () => void }) => (
  <header className="tv-top"><b>Trace</b>{onFull && <button onClick={onFull}>{full ? 'Beside chat' : 'Full width'}</button>}<button aria-label="Close" title="Close" onClick={onClose}><Close size={15} /></button></header>
)

const when = (at: number): string => { const d = new Date(at), t = d.toLocaleTimeString('en-GB'); return d.toDateString() === new Date().toDateString() ? t : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${t.slice(0, 5)}` }
/** What was looked for there, for as long as Meno is open. */
const was: { filter: Filter; q: string } = { filter: 'All', q: '' }
export function TracesView({ version, onOpen, onTrouble }: { version: number; onOpen: (id: string) => void; onTrouble: (m: string | null) => void }) {
  const [filter, setFilter] = useState<Filter>(was.filter), [q, setQ] = useState(was.q), [list, setList] = useState<TraceList | null>(null)
  useEffect(() => { was.filter = filter; was.q = q }, [filter, q])
  const size = useRef(1)
  const read = useCallback(async () => {
    const pages: TraceList[] = []
    for (let i = 0; i < size.current && (!i || pages[i - 1]!.more); i++) pages.push(await api.traces(filter, q, i * 100))
    return { ...pages[0]!, rows: pages.flatMap((p) => p.rows), more: pages.at(-1)!.more }
  }, [filter, q])
  useEffect(() => { let on = true; const t = setTimeout(() => read().then((l) => { if (on) setList(l) }, (e: unknown) => { if (on) onTrouble(words(e)) }), 120); return () => { on = false; clearTimeout(t) } }, [read, version, onTrouble])
  return (
    <div className="tv">
      <h1 className="sr">Traces</h1>
      <div className="tv-bar">{FILTERS.map((f) => <button key={f} aria-pressed={f === filter} onClick={() => { size.current = 1; setFilter(f) }}>{f}</button>)}<input placeholder="Search" aria-label="Search traces" value={q} onChange={(e) => { size.current = 1; setQ(e.target.value) }} /></div>
      {list && <>
        <div className="stat"><span><b>{n(list.count)}</b> traces</span>{list.count > 0 && <><span><b>{ms(list.p50)}</b> p50</span><span><b>{ms(list.p95)}</b> p95</span></>}<span><b>{n(list.in)}</b> in</span><span><b>{n(list.out)}</b> out</span>{!!list.failed && <span className="bad">{n(list.failed)} recorder errors</span>}</div>
        <div className="rows">
          <table>
            <thead><tr>{['Time', 'Name', 'Role', 'Model', 'Spans', 'In', 'Out', 'First token', 'Total', 'Status'].map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{list.rows.map((r) => (
              <tr key={r.id} onClick={() => onOpen(r.id)}>
                <td>{when(r.at)}</td><td><button title={r.where} onClick={(e) => { e.stopPropagation(); onOpen(r.id) }}>{r.name || r.role}</button></td><td className="mono" title={r.role}>{r.role}</td><td title={r.model}>{r.model.replaceAll('claude-', '')}</td>
                <td>{r.spans}</td><td>{n(r.in)}</td><td>{n(r.out)}</td><td>{r.first === null ? '' : ms(r.first)}</td><td>{ms(r.ms)}</td>
                <td className={r.status !== 'ok' || r.retries ? 'bad' : ''}>{r.status !== 'ok' ? r.status : r.retries ? `${r.retries} ${r.retries === 1 ? 'retry' : 'retries'}` : r.progress && r.progress.done < r.progress.of ? `${r.progress.done}/${r.progress.of}` : 'ok'}</td>
              </tr>
            ))}</tbody>
          </table>
          {list.more && <button className="more" onClick={() => { size.current++; void read().then(setList, (e: unknown) => onTrouble(words(e))) }}>Load more</button>}
        </div>
      </>}
    </div>
  )
}
