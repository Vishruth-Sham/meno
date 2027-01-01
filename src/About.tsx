import { useEffect, useRef, useState, type RefObject } from 'react'
import { AboutFiles } from './AboutFiles.tsx'
import { THEMES, type AboutFile, type FolderList, type Theme } from '../shared/api.ts'
import { api } from './api.ts'
import { Close, ToPage } from './icons.tsx'
import { Order, Rows, type Acts } from './Cards.tsx'
import { Memory, type LineActs } from './Remembered.tsx'
import { Model, type Picking } from './Model.tsx'
import { usePlan } from './Plan.tsx'
import { ReadingNotes, type BookActs } from './Reading.tsx'
import { Threads, type Live } from './Talk.tsx'

const get = async () => { const [about, folder, files, memory, books] = await Promise.all([api.about(), api.folder(), api.files(), api.lines(), api.books()]); return { ...about, folder, files, memory, books, talk: about.page } }

const COLOURS: Record<Theme, string> = { white: 'White', grey: 'Grey', dark: 'Dark' }

/** Only in the Mac app: whether Meno looks at what they highlight in Preview. macOS has to allow that as well. */
function Preview({ app }: { app: NonNullable<Window['menoApp']>['preview'] }) {
  const [now, setNow] = useState<InPreview | null>(null)
  useEffect(() => { void app.get().then(setNow); app.onChange(setNow); return () => app.onChange(null) }, [app])
  if (!now) return null
  return (
    <>
      <header><h2>Answer in Preview</h2><div role="radiogroup" aria-label="Answer in Preview">{([[false, 'Off'], [true, 'On']] as const).map(([on, says]) => <button key={says} className="pill" role="radio" aria-checked={now.on === on} onClick={() => { if (on !== now.on) void app.set(on).then(setNow) }}>{says}</button>)}</div></header>
      <section aria-label="Answer in Preview">
        <p>Select some words in a PDF and click the dot beside them, or press ⇧⌘J. Meno can see what you select and which PDF is open, only while Preview is in front. What you ask about goes to Claude with the pages around it, and other pages of that PDF when your question needs them. It works for as long as Meno is open, also with its window closed.</p>
        {now.state === 'waiting' && <p role="status">Your Mac has to allow it first. In System Settings, under Privacy & Security, Device Control and Data Access, turn on “Meno Highlights”.{now.stale && ' If it looks on already, select it, press the minus button to take it off the list, and press this again.'} <button className="pill" onClick={() => app.permit()}>Open System Settings</button></p>}
        {now.state === 'failed' && <p role="status">The part of Meno that looks at Preview does not start. Turn this off and on again.</p>}
        {now.state === 'ready' && <p role="status">Your Mac allows it. It is ready.</p>}
        {now.state === 'ready' && !now.key && <p>Another app has ⇧⌘J, so there is only the dot.</p>}
      </section>
    </>
  )
}

/** What Meno goes by, all of it, and how it looks. Each line can be changed right here. */
export function SettingsView({ picking, drop, onFile, onDeleteFile, theme, onTheme, version, again, live, acts, onEdit, onOff, onMeet, onRemove, onTrouble, lines, books }: { picking: Picking | null; lines: LineActs; books: BookActs; drop: RefObject<((files: File[]) => void) | null>; onFile: (id: string) => void; onDeleteFile: (f: AboutFile) => void; theme: Theme; onTheme: (t: Theme) => void; version: number; again: RefObject<() => Promise<void>>; live: Live[]; acts: Acts; onEdit: Acts['edit']; onOff: (row: string, idea?: string) => void; onMeet: (bring: boolean) => void; onRemove: (turn: string) => void; onTrouble: (t: string | null) => void }) {
  const now = usePlan(get, version, again, onTrouble), data = now?.data
  /** Only the last thing said since it was opened is shown. */
  const [last, setLast] = useState<string | null>(null), entry = live.at(-1)?.entry
  if (entry && entry !== last) setLast(entry)
  // Something is still on offer there, and they have not said yes or no.
  const offer = now?.talk?.threads.flatMap((t) => t.turns).findLast((u) => u.bits?.some((b) => b.kind === 'would'))?.entry
  const none = useRef(() => {})
  const [busy, setBusy] = useState(false), [places, setPlaces] = useState<FolderList | null>(null), folder = data?.folder
  const change = (fn: () => Promise<unknown>) => { setBusy(true); fn().then(() => { onTrouble(null); return again.current() }).catch((e: unknown) => onTrouble((e as Error).message)).finally(() => setBusy(false)) }
  const look = (path: string) => change(async () => setPlaces(await api.foldersIn(path)))
  const talk = now?.talk && { ...now.talk, waitable: null, threads: now.talk.threads.map((t) => ({ ...t, turns: t.turns.filter((u) => (last ?? offer) && u.entry === (last ?? offer)) })) }
  return (
    <div className="scroll chat about">
      <article>
        <h1>Settings</h1>
        <header><h2>About you</h2><button className="pill" onClick={() => onMeet(true)}>Bring in from another AI</button><button className="pill" onClick={() => onMeet(false)}>Run setup again</button></header>
        {data && (data.rows.length ? <Rows rows={data.rows} onEdit={onEdit} onFile={onFile} /> : <p>Nothing yet</p>)}
        {data && <AboutFiles data={data.files} again={() => again.current()} drop={drop} onOpen={onFile} onDelete={onDeleteFile} onTrouble={onTrouble} />}
        {data?.plans.map((p) => <section key={p.id} aria-label={data.plans.length > 1 ? `Plan for ${p.name}` : 'Plan'}><h3>{data.plans.length > 1 ? `Plan for ${p.name}` : 'Plan'}</h3>{p.end && <p>{p.end}</p>}<Order plan={p} onOff={onOff} /></section>)}
        <header><h2>Your folder</h2><button className="pill" disabled={busy} aria-expanded={!!places} onClick={() => (places ? setPlaces(null) : look('~'))}>{places ? 'Cancel' : folder ? 'Choose another folder' : 'Choose a folder'}</button></header>
        <section aria-label="Your folder">
          {places && <div className="places" role="group" aria-label="Choose a folder">
            <form onSubmit={(e) => { e.preventDefault(); look(String(new FormData(e.currentTarget).get('at'))) }}>
              <button type="button" className="icon" aria-label="Up" title="Up" disabled={busy || !places.up} onClick={() => look(places.up!)}><ToPage /></button>
              <input key={places.path} name="at" aria-label="Folder" defaultValue={places.path} autoComplete="off" spellCheck={false} />
              <button type="button" className="pill yes" disabled={busy} onClick={(e) => { const at = String(new FormData(e.currentTarget.form!).get('at')); change(async () => { await api.chooseFolder(at); setPlaces(null) }) }}>Choose</button>
            </form>
            <ul key={places.path}>{places.folders.map((f) => <li key={f.path}><button disabled={busy} onClick={() => look(f.path)}>{f.name}</button></li>)}</ul>
          </div>}
          {folder && <ul><li><div><b>{folder.name}</b> <span>{folder.trouble === 'gone' ? 'Cannot be found' : folder.trouble === 'shut' ? 'macOS does not let Meno read it' : folder.path}</span></div><button className="off" aria-label={`Remove ${folder.name}`} title="Remove" disabled={busy} onClick={() => change(api.removeFolder)}><Close size={12} /></button></li></ul>}
          <p>What Chat and whiteboards read there goes to Claude with your question.</p>
        </section>
        {data && <Memory data={data.memory} busy={busy} acts={lines} onUse={(use) => change(() => api.linesSet({ use }))} onOld={(old) => change(() => api.linesSet({ old }))} />}
        {window.menoApp?.preview && <Preview app={window.menoApp.preview} />}
        {data && (!!window.menoApp?.preview || data.books.on || data.books.books.length > 0) && <ReadingNotes data={data.books} busy={busy} acts={books} onUse={(use) => change(() => api.booksUse(use))} />}
        {picking && <><header><h2>Models</h2></header>
        <section aria-label="Models"><ul>{picking.models.parts.filter((p) => p.id !== 'pdf' || window.menoApp?.preview || data?.books.on || data?.books.books.length).map((p) => <li key={p.id}><div>{p.name}</div><Model {...picking} part={p.id} className="pill" /></li>)}</ul></section></>}
        <header><h2>Background</h2><div role="radiogroup" aria-label="Background">{THEMES.map((t) => <button key={t} className="pill" role="radio" aria-checked={t === theme} onClick={() => onTheme(t)}>{COLOURS[t]}</button>)}</div></header>
        <Threads chat talk={talk ?? null} live={live} acts={acts} onWait={none.current} onRemove={onRemove} />
      </article>
    </div>
  )
}
