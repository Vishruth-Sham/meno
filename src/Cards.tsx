import { useEffect, useRef, useState, type ReactNode } from 'react'
import { LEVELS, type AboutRow, type Bit, type Level, type StudyPlan } from '../shared/api.ts'
import { Close, NewBoard, Paper, Tick, Ticked, Listed } from './icons.tsx'
import { api } from './api.ts'
import { onDrawing } from './drawn.ts'
import { Before, Used } from './Reading.tsx'

type Of<K extends Bit['kind']> = Extract<Bit, { kind: K }>
/** What can be done to what stands with a reply. `turn` is that reply. */
export type Acts = {
  undo: (what: NonNullable<Of<'did'>['undo']>) => void
  about: () => void
  map: () => void
  edit: (row: string, to: { text?: string; level?: Level | null } | null) => void
  /** A line that was left out goes on the list after all. */
  again: (row: string) => void
  press: (what: 'more' | 'save') => void
  start: () => void
  aside: () => void
  off: (row: string, idea?: string) => void
  apply: (turn: string) => void
  not: (turn: string) => void
  /** A page that was made, or that a reply led to. */
  page: (id: string) => void
  /** The page that is open beside this chat. */
  beside?: string | null
  trash: () => void
  /** One of the files about them. */
  file: (id: string) => void
  /** Shows the PDF that something was highlighted in. */
  pdf: (turn: string) => void
  /** Shows the place a note on a PDF is about. */
  note: (id: string) => void
  /** The chat in which something was asked before. */
  chat: (id: string) => void
  /** The answer of before is not enough. Only where the pages are at hand. */
  anew?: () => void
  /** A copy of a file of theirs becomes a page. */
  bring: (path: string) => void
  /** One of the answers under a question. It is said as if they had typed it. */
  say: (words: string) => void
  /** Something is under way, so nothing can be pressed. */
  busy: boolean
}
const FROM = { said: 'You said', import: 'From another AI', guess: 'My guess' } as const
const GROUPS = [['you', 'You'], ['towards', 'Working towards'], ['subjects', 'Subjects']] as const

/** What was changed, each with its own way back. */
export function Dids({ bits, acts }: { bits: Bit[]; acts: Acts }) {
  return bits.map((b, i) => b.kind === 'did' ? (
    <div className={`did${b.done ? ' undone' : ''}`} key={i}><Tick /><span>{b.text}</span>{b.open && !b.done && <button onClick={b.open === 'map' ? acts.map : acts.about}>Open</button>}{b.undo ? <button onClick={() => acts.undo(b.undo!)}>Undo</button> : b.done && <i>Undone</i>}</div>
  ) : b.kind === 'before' ? <Before key={i} of={b} onOpen={acts.chat} onAnew={acts.anew} /> : b.kind === 'took' ? <Took key={i} rows={b.rows} out={b.out} acts={acts} /> : null)
}
function Took({ rows, out, acts }: { rows: string[]; out: Of<'took'>['out']; acts: Acts }) {
  // What was left out is there to be seen without looking for it.
  const [open, setOpen] = useState(out.length > 0)
  return (
    <div className="did"><Tick /><span>{rows.length ? `Took ${rows.length} thing${rows.length === 1 ? '' : 's'} from that answer` : 'Took nothing from that answer'}</span>{rows.length + out.length > 0 && <button aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'See them'}</button>}
      {open && <ul>{rows.map((r) => <li key={r}>{r}</li>)}{out.map((r) => <li key={r.id} className="out"><span>{r.text}<small>Left out, because you removed it from About you before</small></span><button disabled={acts.busy} aria-label={`Add ${r.text} anyway`} onClick={() => acts.again(r.id)}>Add anyway</button></li>)}</ul>}
    </div>
  )
}

/** A line that is typed over where it stands. */
export function Words({ row, onEdit }: { row: { text: string }; onEdit: (text: string) => void }) {
  const [on, setOn] = useState(false), over = useRef(false), input = useRef<HTMLInputElement>(null)
  useEffect(() => { if (on) { over.current = false; input.current?.focus(); input.current?.select() } }, [on])
  const done = (keep: boolean) => { if (over.current) return; over.current = true; const v = input.current?.value.replace(/\s+/g, ' ').trim(); setOn(false); if (keep && v && v !== row.text) onEdit(v) }
  if (on) return <input ref={input} aria-label={`Change ${row.text}`} defaultValue={row.text} maxLength={300} autoComplete="off" onBlur={() => done(true)} onKeyDown={(e) => { if (e.nativeEvent.isComposing) return; if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(e.key === 'Enter') } }} />
  return <button className="words" title="Change" onClick={() => setOn(true)}>{row.text}</button>
}
/** What Meno goes by, or would: what they said, in three groups. */
export function Rows({ rows, onEdit, onFile }: { rows: AboutRow[]; onEdit: Acts['edit']; onFile?: (id: string) => void }) {
  return GROUPS.map(([group, says]) => { const some = rows.filter((r) => r.group === group); return some.length > 0 && (
    <section key={group} aria-label={says}>
      <h3>{says}</h3>
      <ul>{some.map((r) => (
        <li key={r.id} className={r.what === 'subject' ? 'subject' : undefined}>
          <div><Words row={r} onEdit={(text) => onEdit(r.id, { text })} />{r.what === 'subject' && <>
            <select aria-label={`Where you stand on ${r.text}`} value={r.level ?? ''} onChange={(e) => onEdit(r.id, { level: (e.target.value || null) as Level | null })}>{!r.level && <option value="">not said</option>}{LEVELS.map((l) => <option key={l}>{l}</option>)}</select>
            {r.words && <q>{r.words}</q>}
          </>}</div>
          {r.file && onFile ? <button className="from" title={`Open ${r.file.name}`} onClick={() => onFile(r.file!.id)}>{r.file.name}</button> : <span className="from">{FROM[r.from]}</span>}
          <button className="off" aria-label={`Remove ${r.text}`} title="Remove" onClick={() => onEdit(r.id, null)}><Close size={12} /></button>
        </li>
      ))}</ul>
    </section>
  ) })
}

type PlanRow = StudyPlan['rows'][number]
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)
/** One subject: its name and what is in it in a line, and all of it when it is opened. */
function Subject({ row: r, n, only, onOff }: { row: PlanRow; n: number; /** It is the last one there. */ only: boolean; onOff: (row: string, idea?: string) => void }) {
  const [open, setOpen] = useState(false), more = r.learn.length > 0 || !!r.able || r.on.length > 0, line = r.known ? 'You know this' : r.learn.map((l) => cap(l.text)).join(' · ') || r.reason
  return (
    <li className={r.known ? 'known' : undefined}>
      <span className="nth">{n}</span>
      <div>
        {more ? <button className="opens" aria-expanded={open} onClick={() => setOpen(!open)}><b>{r.name}</b>{!open && <span>{line}</span>}</button> : <><b>{r.name}</b>{line && <span> · {line}</span>}</>}
        {open && more && <dl>
          {r.learn.length > 0 && <><dt>You’ll learn</dt><dd><ul>{r.learn.map((l) => <li key={l.id}><span>{cap(l.text)}</span><button className="off" aria-label={`Take out ${l.text}`} title="Take out" onClick={() => onOff(r.id, l.id)}><Close size={12} /></button></li>)}</ul></dd></>}
          {r.able && <><dt>Then you can</dt><dd>{cap(r.able)}</dd></>}
          {r.reason && !r.known && <><dt>Why</dt><dd>{r.reason}</dd></>}
          {r.on.length > 0 && <><dt>Builds on</dt><dd>{r.on.join(', ')}</dd></>}
        </dl>}
      </div>
      {!only && <button className="off" aria-label={`Take ${r.name} off the plan`} title="Take off the plan" onClick={() => onOff(r.id)}><Close size={12} /></button>}
    </li>
  )
}
export function Order({ plan, onOff }: { plan: StudyPlan; onOff: (row: string, idea?: string) => void }) {
  return <ol className="order">{plan.rows.map((r, i) => <Subject key={r.id} row={r} n={i + 1} only={plan.rows.length === 1} onOff={onOff} />)}</ol>
}
const Foot = ({ no, yes, busy, onNo, onYes }: { no: string; yes: string; busy: boolean; onNo: () => void; onYes: () => void }) => <footer><button className="pill" disabled={busy} onClick={onNo}>{no}</button><button className="pill yes" disabled={busy} onClick={onYes}>{yes}</button></footer>
const Card = ({ says, children }: { says: string; children: ReactNode }) => <div className="card" role="group" aria-label={says}>{children}</div>
const DOES = { add: 'Add', up: 'Move up', off: 'Take off' } as const

export function Cards({ turn, bits, acts }: { turn: string; bits: Bit[]; acts: Acts }) {
  return bits.map((b, i) => {
    if (b.kind === 'plan') { const { plan } = b; return (
      <Card key="plan" says="Plan">
        {plan.goal && <section><h3>Working towards</h3><p>{plan.goal}</p></section>}
        {plan.end && <section><h3>By the end</h3><p>{plan.end}</p></section>}
        <section><h3>In this order</h3><Order plan={plan} onOff={acts.off} /></section>
        {!plan.on && <Foot no="Not now" yes="Start" busy={acts.busy} onNo={acts.aside} onYes={acts.start} />}
      </Card>
    ) }
    if (b.kind === 'would') return (
      <Card key={i} says="Would change">
        <section><h3>Would change</h3><ul><li><div><b>Work towards</b> {b.goal}</div></li>{b.rows.map((r) => <li key={`${r.do}${r.name}`}><div><b>{DOES[r.do]}</b> {r.name}{r.reason && <span> · {r.reason}</span>}</div></li>)}</ul></section>
        <Foot no="Not now" yes="Apply" busy={acts.busy} onNo={() => acts.not(turn)} onYes={() => acts.apply(turn)} />
      </Card>
    )
    if (b.kind === 'set') return <Card key="set" says="What I have"><Rows rows={b.rows} onEdit={acts.edit} /><Foot no="Keep talking" yes="Save" busy={acts.busy} onNo={() => acts.press('more')} onYes={() => acts.press('save')} /></Card>
    if (b.kind === 'files') return <ul key={`files${i}`} className="read" aria-label="Files read">{b.files.map((f) => f.about ? <li key={f.about}><Paper /><button className="file" onClick={() => acts.file(f.about!)}>{f.name}</button></li> : <li key={f.path} title={f.path}><Paper /><span>{f.name}{f.in && <i>{f.in}</i>}</span>{b.on && <button aria-label={`Bring ${f.name} into Meno`} onClick={() => acts.bring(f.path)}>Bring into Meno</button>}</li>)}</ul>
    if (b.kind === 'page' && (b.made || b.gone)) return <Made key={b.page} bit={b} on={acts.beside === b.page} onOpen={() => (b.gone ? acts.trash() : acts.page(b.page))} />
    if (b.kind === 'page') return <ul key={b.page} className="read" aria-label="Pages"><li><Paper /><button className="file" aria-current={acts.beside === b.page ? 'true' : undefined} onClick={() => acts.page(b.page)}>{b.title}</button></li></ul>
    if (b.kind === 'choose') return <div key="choose" className="choose" role="group" aria-label="Answers">{b.options.map((o) => <button key={o} className="pill" disabled={acts.busy} onClick={() => acts.say(o)}>{o}</button>)}</div>
    if (b.kind === 'pdf') return <figure key="pdf" className="quoted"><blockquote>{b.quote}</blockquote><button title={`Open in Preview\n${b.path}`} onClick={() => acts.pdf(turn)}><Paper /><span>{b.name}{b.page && `, page ${b.page}`}</span></button></figure>
    if (b.kind === 'used') return <Used key="used" notes={b.notes} onGo={acts.note} />
    if (b.kind === 'prompt') return <Prompt key={i} text={b.text} />
    return null
  })
}
/** Something that was made for this reply. A whiteboard shows its picture as it is now, and a page how it begins. */
function Made({ bit, on, onOpen }: { bit: Of<'page'>; on: boolean; onOpen: () => void }) {
  return (
    <button className={`made${on ? ' on' : ''}`} aria-current={on ? 'true' : undefined} onClick={onOpen}>
      {bit.board && <Picture board={bit.board} />}
      {bit.begins && <span className="begins">{bit.begins}</span>}
      <span className="named">{bit.board ? <NewBoard size={16} /> : bit.quiz ? <Ticked size={16} /> : bit.outline ? <Listed size={16} /> : <Paper />}<b>{bit.title}</b>{(bit.quiz ?? bit.outline) && <i>{bit.quiz ?? bit.outline}</i>}{bit.gone && <i>In the trash</i>}</span>
    </button>
  )
}
function Picture({ board }: { board: string }) {
  const at = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let gone = false, n = 0, show = () => {}, offFonts = () => {}
    const draw = async () => {
      const mine = ++n
      const [{ still }, { onFontsChanged }, got] = await Promise.all([import('./board/still.ts'), import('./board/measure.ts'), api.board(board).catch(() => null)])
      if (gone || mine !== n) return
      show = () => { if (at.current) still(at.current, got?.board ?? null) }
      show()
      offFonts()
      offFonts = onFontsChanged(show)
    }
    void draw()
    const size = new ResizeObserver(() => show())
    size.observe(at.current!)
    const off = onDrawing(board, () => void draw())
    return () => { gone = true; size.disconnect(); off(); offFonts() }
  }, [board])
  return <span className="picture" ref={at} aria-hidden />
}
function Prompt({ text }: { text: string }) {
  const [copied, setCopied] = useState(false), box = useRef<HTMLPreElement>(null)
  useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(false), 2000); return () => clearTimeout(t) }, [copied])
  // Where it may not be copied for them, it is marked, so that they can.
  const copy = () => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => { getSelection()?.selectAllChildren(box.current!) })
  return <Card says="Ask the other AI this"><header><span>Ask the other AI this</span><button onClick={copy}>{copied ? 'Copied' : 'Copy'}</button></header><pre ref={box} tabIndex={0}>{text}</pre></Card>
}
export const Pasted = ({ lines }: { lines: number }) => <p className="pasted"><Paper />Pasted answer · {lines} line{lines === 1 ? '' : 's'}</p>
