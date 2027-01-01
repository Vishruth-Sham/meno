import { useState } from 'react'
import type { Step } from '../shared/api.ts'
import { Close, Tick, Turn } from './icons.tsx'

/** What Meno did for a reply. Each is a line as it happens, and they fold into one once what follows them is there. */
export function Steps({ steps, folded }: { steps: Step[]; folded: boolean }) {
  const [open, setOpen] = useState(false)
  if (!steps.length) return null
  const fold = folded && steps.length > 1
  return (
    <div className="steps">
      {fold && <button aria-expanded={open} onClick={() => setOpen(!open)}><Turn />{steps.length} steps</button>}
      {(!fold || open) && <ul>{steps.map((s, i) => <li key={i} className={s.state}><i>{s.state === 'done' ? <Tick /> : s.state === 'on' ? null : <Close size={12} />}</i><span>{s.text}{s.state === 'on' ? (s.text.endsWith('…') ? '' : '…') : s.state === 'stopped' ? ', stopped' : ''}</span></li>)}</ul>}
    </div>
  )
}
