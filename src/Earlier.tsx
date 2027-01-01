import { useEffect, useLayoutEffect, useRef } from 'react'
import type { Step, Talk } from '../shared/api.ts'
import type { Board } from '../shared/board/types.ts'
import { drewWords } from './board/marks.ts'
import type { Last } from './board/reply.ts'
import { useEditor } from './board/store.ts'
import { Close } from './icons.tsx'
import { Said } from './Words.tsx'

type Row = { key: string; asked: string[]; said: string[]; steps: Step[]; marks: Last['marks'] }
/** Each ask with what was said to it, oldest first. */
function rowsOf(talk: Talk | null, board: string): Row[] {
  const rows: Row[] = []
  for (const u of talk?.threads.flatMap((t) => t.turns) ?? []) {
    let row = u.entry ? rows.find((r) => r.key === u.entry) : undefined
    if (!row) rows.push(row = { key: u.entry ?? u.id, asked: [], said: [], steps: [], marks: [] })
    if (u.by === 'me') row.asked.push(...u.text)
    else { row.said.push(...u.text); row.steps.push(...(u.steps ?? [])); if (u.marks?.board === board) row.marks.push(...u.marks.ops) }
  }
  return rows
}
/** What was said on this board, beside it. Clicking a reply shows what Meno drew for it. */
export function Earlier({ talk, board, onPick, onClose }: { talk: Talk | null; board: Board; onPick: (l: Last & { entry: string }) => void; onClose: () => void }) {
  const lit = useEditor((s) => s.lit)
  const now = useEditor((s) => s.reply?.entry ?? null)
  const box = useRef<HTMLDivElement>(null)
  // The reply above the box is not here as well.
  const rows = rowsOf(talk, board.id).filter((r) => r.key !== now)
  const last = rows.at(-1)?.key
  useLayoutEffect(() => { const el = box.current; if (el) el.scrollTop = el.scrollHeight }, [last])
  useEffect(() => { if (lit) box.current?.querySelector(`[data-entry="${CSS.escape(lit)}"]`)?.scrollIntoView({ block: 'nearest' }) }, [lit])
  return (
    <aside className="earlier" aria-label="Earlier on this board">
      <button className="icon" aria-label="Close" title="Close" onClick={onClose}><Close /></button>
      <div ref={box} className="earlier-rows">
        {rows.map((r) => {
          const drew = drewWords(board, r.key, r.marks)
          const pick = () => { if (!window.getSelection()?.toString()) onPick({ entry: r.key, parts: r.said, marks: r.marks }) }
          return (
            <div key={r.key} data-entry={r.key} className="earlier-row">
              {r.asked.map((t, i) => <p key={i} className="asked">{t}</p>)}
              {(r.said.length > 0 || drew) && (
                <div role="button" tabIndex={0} aria-pressed={lit === r.key} className="turn by-meno" onClick={pick} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick({ entry: r.key, parts: r.said, marks: r.marks }) } }}>
                  {r.steps.map((s, i) => <p key={`s${i}`} className="drew">{s.text}</p>)}
                  {r.said.map((t, i) => <Said key={i} text={t} />)}
                  {drew && <p className="drew">{drew}</p>}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </aside>
  )
}
