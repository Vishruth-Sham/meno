import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { answered, type Answer, type OffWhy, type PracticeData, type Question, type Sheet, type Spot } from '../shared/practice.ts'
import { api } from './api.ts'
import { Chart, Small } from './Graph.tsx'
import { Close, More, Plus, Tick } from './icons.tsx'
import { Mark } from './Mark.tsx'
import { Menu } from './Menu.tsx'
import { Pick, type GoalActs } from './Plan.tsx'
import { words } from './Words.tsx'

/** Everything there is to practise. A click on a topic is all it takes. */
export function PracticeView({ top, goals, version, onTopic, onRemove, onTrouble }: { top: HTMLElement | null; goals: GoalActs; version: number; onTopic: (of: { topic: string } | { name: string }) => void; onRemove: (topic: string) => void; onTrouble: (t: string | null) => void }) {
  const [now, setNow] = useState<PracticeData | null>(null), [naming, setNaming] = useState(false)
  const another = useRef<HTMLButtonElement>(null)
  useEffect(() => { let on = true; api.practice().then((d) => { if (on) { setNow(d); onTrouble(null) } }, (e: unknown) => { if (on) onTrouble((e as Error).message) }); return () => { on = false } }, [version, onTrouble])
  if (!now) return null
  const close = () => { setNaming(false); setTimeout(() => another.current?.focus()) }
  return (
    <div className="scroll">
      <article className="practice">
        <h1>Practice</h1>
        {now.groups.map((g) => (
          <section key={g.name} aria-label={g.name || 'Topics'}>
            {g.name && <h2>{g.name}</h2>}
            <div className="topics">{g.topics.map((t) => { const open = <button key={t.key} className="topic" onClick={() => onTopic({ topic: t.key })}>{t.title}</button>; return t.key.startsWith('practice:') ? <span key={t.key} className="mine">{open}<button className="icon" aria-label={`Remove ${t.title}`} title="Remove" onClick={() => onRemove(t.key)}><Close size={14} /></button></span> : open })}</div>
          </section>
        ))}
        <section aria-label="Another topic">
          {naming
            ? <form className="topic add" onSubmit={(e) => { e.preventDefault(); const name = new FormData(e.currentTarget).get('name') as string; if (name.trim()) onTopic({ name: name.trim() }) }}>
              <input name="name" aria-label="Another topic" placeholder="Name a topic" autoFocus autoComplete="off" maxLength={120} onKeyDown={(e) => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.preventDefault(); e.stopPropagation(); close() } }} onBlur={(e) => { if (!e.currentTarget.value.trim()) setNaming(false) }} />
              <button className="pill yes" type="submit">Go</button>
            </form>
            : <button ref={another} className="topic add" onClick={() => setNaming(true)}><Plus size={14} />Another topic</button>}
        </section>
      </article>
      {top && createPortal(<Pick goals={now.goals} shown={now.shown} acts={goals} title="What is here to practise" />, top)}
    </div>
  )
}

/** What they have answered and is not known to be kept yet. It is sent one after the other, and all of it at once when they leave. */
function useKept(id: string, onTrouble: (t: string | null) => void) {
  const waiting = useRef(new Map<string, Answer | null>()), timer = useRef(0), going = useRef<Promise<void> | null>(null)
  const send = useCallback((): Promise<void> => {
    clearTimeout(timer.current)
    return (going.current ??= (async () => {
      // Never over before it is known to be going.
      await null
      try {
        for (let next; (next = waiting.current.entries().next().value);) {
          const [q, a] = next
          await api.practiceAnswer(id, q, a)
          if (waiting.current.get(q) === a) waiting.current.delete(q)
          onTrouble(null)
        }
      // It is sent again with the next answer, and with all of them once they are checked.
      } catch (e) { onTrouble((e as Error).message) } finally { going.current = null }
    })())
  }, [id, onTrouble])
  useEffect(() => {
    const all = waiting.current, leave = () => { clearTimeout(timer.current); for (const [q, a] of all) void api.practiceAnswer(id, q, a, true).catch(() => {}) }
    window.addEventListener('pagehide', leave)
    return () => { window.removeEventListener('pagehide', leave); leave() }
  }, [id])
  return { send, keep: (q: string, a: Answer | null, soon: boolean) => { waiting.current.set(q, a); clearTimeout(timer.current); if (soon) timer.current = window.setTimeout(() => void send(), 400); else void send() } }
}

const n = (count: number, of: number) => `${count} of ${of} right`
export function SheetView({ id, version, handle, onSheet, onDone, onTrouble }: { id: string; version: number; /** Keeps at once what they have answered. */ handle?: (save: (() => Promise<void>) | null) => void; /** What is on the screen, whenever that has changed. */ onSheet: (s: Sheet) => void; onDone: (s: Sheet) => void; onTrouble: (t: string | null) => void }) {
  const [sheet, setSheet] = useState<Sheet | null>(null), [given, setGiven] = useState<Record<string, Answer | null>>({}), [checking, setChecking] = useState(false)
  const kept = useKept(id, onTrouble), box = useRef<HTMLDivElement>(null), head = useRef<HTMLHeadingElement>(null), asked = useRef(0), told = useRef(onSheet)
  useEffect(() => { told.current = onSheet })
  const { send } = kept
  useEffect(() => { handle?.(send); return () => handle?.(null) }, [handle, send])
  const take = useCallback((s: Sheet) => { setSheet(s); told.current(s) }, [])
  const load = useCallback(async () => { const mine = ++asked.current, s = await api.sheet(id); if (mine === asked.current) take(s) }, [id, take])
  useEffect(() => { load().then(() => onTrouble(null), (e: unknown) => onTrouble((e as Error).message)) }, [load, version, onTrouble])
  /** An answer to one of these requests is newer than anything that was asked for before it. */
  const act = (fn: () => Promise<Sheet>, then?: () => void) => { const mine = ++asked.current; fn().then((s) => { if (mine === asked.current) take(s); else void load(); onTrouble(null); then?.() }, (e: unknown) => onTrouble((e as Error).message)).finally(() => setChecking(false)) }
  const [turned, setTurned] = useState(0)
  // The number stands at the top, so that is where they look.
  useLayoutEffect(() => { if (turned) { box.current!.scrollTop = 0; head.current?.focus({ preventScroll: true }) } }, [turned])
  if (!sheet) return <div className="scroll" />
  const { questions: all, state } = sheet, done = state === 'checked', value = (q: Question) => (done || given[q.id] === undefined ? q.answer : given[q.id]!)
  const counted = all.filter((q) => q.mark && !q.mark.off), waits = all.some((q) => q.mark?.points === null)
  const title = done && all.length > 1 && !waits && counted.length ? n(counted.filter((q) => q.mark!.right).length, counted.length) : sheet.title
  const answer = (q: Question, a: Answer, soon = false) => { setGiven((g) => ({ ...g, [q.id]: a })); kept.keep(q.id, a, soon) }
  const check = () => { setChecking(true); act(async () => { await kept.send(); return api.practiceCheck(id, Object.fromEntries(all.map((q) => [q.id, value(q)]))) }, () => setTurned((t) => t + 1)) }
  return (
    <div className="scroll" ref={box}>
      <article className="practice sheet">
        <h1 ref={head} tabIndex={-1}>{title}</h1>
        {state === 'failed' ? <div className="soon"><p role="status">{sheet.note}</p><button className="pill" onClick={() => act(() => api.practiceAgain(id))}>Try again</button></div> : <>
          <ol>{all.map((q, i) => <li key={q.id}><One q={q} i={i} n={sheet.chat && all.length > 1 ? i + 1 : null} value={value(q)} done={done} reading={sheet.reading} onAnswer={(a, soon) => answer(q, a, soon)} onOff={(why) => act(() => api.practiceOff(id, q.id, why))} /></li>)}</ol>
          {state === 'making' && <p className="soon" role="status"><Mark mood="answering" size={20} />{all.length ? 'More on the way' : 'Writing your questions'}</p>}
          {done && !sheet.reading && waits && <div className="soon"><p role="status">{sheet.note}</p><button className="pill" onClick={() => act(() => api.practiceAgain(id))}>Try again</button></div>}
          {done ? <button className="pill yes" onClick={() => onDone(sheet)}>Done</button> : all.length > 0 && <button className="pill yes" disabled={state === 'making' || checking || !all.every((q) => answered(q.ask, value(q)))} onClick={check}>{all.length > 1 || state === 'making' ? 'Check all' : 'Check'}</button>}
        </>}
      </article>
    </div>
  )
}

const OFF: Record<OffWhy, string> = { misread: 'I misread the question', lucky: 'I got lucky', wrong: 'This question is wrong' }
function One({ q, i, n: number, value, done, reading, onAnswer, onOff }: { q: Question; i: number; /** Shown where they may talk about it. */ n: number | null; value: Answer | null; done: boolean; reading: boolean; onAnswer: (a: Answer, soon?: boolean) => void; onOff: (why: OffWhy | null) => void }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null), opener = useRef<HTMLButtonElement>(null)
  const { ask, mark } = q, right = mark?.key
  const sign = (yes: boolean) => <span className={`m${yes ? ' yes' : ''}`}>{yes ? <Tick /> : <Close size={14} />}<span className="sr">{yes ? 'right' : 'not right'}</span></span>
  const shows = (k: number) => mark && (k === right || k === value) && sign(k === right)
  const cls = (k: number) => `${value === k ? 'on' : ''}${mark && k === right ? ' ok' : ''}`
  const pick = (k: number, label?: string) => ({ className: `opt ${cls(k)}`, 'aria-pressed': value === k, 'aria-label': label, disabled: done, onClick: () => onAnswer(k) })
  const hit = ask.form === 'sort' && mark ? ask.rows.filter((_, k) => (value as number[])[k] === (right as number[])[k]).length : 0
  const verdict = !mark || mark.points === null ? '' : mark.right ? 'Right.' : ask.form === 'sort' ? `${n(hit, ask.rows.length)}.` : mark.points?.some((p) => p.met) ? 'Not all of it.' : 'Not that.'
  return (
    <section aria-label={`Question ${i + 1}`}>
      <div className="q">{number && <span className="nr">{number}</span>}{words(q.text)}</div>
      {ask.form === 'graphs' && <><div className="pics">{ask.options.map((o, k) => <button key={k} {...pick(k, `Graph ${k + 1}`)}><Small of={o} all={ask.options} axes={ask.axes} id={`${q.id}-${k}`} />{shows(k)}</button>)}</div>{(ask.axes.x || ask.axes.y) && <p className="axes">{[ask.axes.x && `Along: ${ask.axes.x}`, ask.axes.y && `Up: ${ask.axes.y}`].filter(Boolean).join('. ')}</p>}</>}
      {ask.form === 'chart' && <Chart of={ask.picture} axes={ask.axes} id={q.id} label={q.text} value={value as number | null} band={mark ? right as Spot : null} onPick={done ? null : (v) => onAnswer(v, true)} />}
      {ask.form === 'pick' && <div className="opts">{ask.options.map((o, k) => <button key={k} {...pick(k)}><span>{words(o)}</span>{shows(k)}</button>)}</div>}
      {ask.form === 'code' && <div className="lines">{ask.lines.map((l, k) => <button key={k} className={cls(k)} aria-pressed={value === k} disabled={done} onClick={() => onAnswer(k)}><span>{l || ' '}</span>{shows(k)}</button>)}</div>}
      {ask.form === 'sort' && <ul className="sort">{ask.rows.map((r, k) => { const now = (value as (number | null)[] | null) ?? []; return <li key={k}><span>{words(r)}</span>{mark && sign(now[k] === (right as number[])[k])}<span className="seg" role="group" aria-label={r}>{ask.sides.map((s, side) => <button key={s} aria-pressed={now[k] === side} disabled={done} onClick={() => onAnswer(ask.rows.map((_, j) => (j === k ? side : now[j] ?? null)))}>{s}</button>)}</span></li> })}</ul>}
      {ask.form === 'write' && <textarea aria-label="Your answer" rows={3} maxLength={4000} value={(value as string | null) ?? ''} readOnly={done} onChange={(e) => onAnswer(e.target.value, true)} />}
      {mark?.points && <ul className="points">{mark.points.map((p, k) => <li key={k} className={p.met ? undefined : 'no'}>{p.met ? <Tick /> : <Plus size={14} />}<span>{!p.met && 'Missing: '}{words(p.text)}</span></li>)}</ul>}
      {mark?.points === null && reading && <p className="why wait" role="status"><Mark mood="reading" size={18} />Reading what you wrote</p>}
      {mark && mark.points !== null && <div className="why">
        <p>{mark.off ? <span className="not">Not counted. </span> : <b>{verdict} </b>}{words(mark.why)}</p>
        {mark.off ? <button className="count" onClick={() => onOff(null)}>Count it</button>
          : <button ref={opener} className="icon" aria-label={`More for question ${i + 1}`} title="More" aria-haspopup="menu" aria-expanded={!!menu} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu(menu ? null : { x: r.right - 210, y: r.bottom + 4 }) }}><More /></button>}
      </div>}
      {menu && createPortal(<Menu x={menu.x} y={menu.y} items={[mark?.right ? 'lucky' as const : 'misread' as const, 'wrong' as const].map((w) => ({ says: OFF[w], run: () => onOff(w) }))} onClose={(keys) => { setMenu(null); if (keys) opener.current?.focus() }} />, document.body)}
    </section>
  )
}
