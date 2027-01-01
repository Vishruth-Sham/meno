import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { groups, live, names, OTHER, place, size, type Topic } from './dotplan.ts'
import { useWide } from './Graph.tsx'
import { Lines, type LineActs } from './Remembered.tsx'

const CARD = 340

/** All that is kept from their chats, as dots gathered by subject. What is pointed at shows its lines, and a press keeps them there. */
export function Dots({ topics, acts }: { topics: Topic[]; acts: LineActs }) {
  const at = useRef<HTMLDivElement>(null), card = useRef<HTMLElement>(null), wide = useWide(at, 720)
  const [over, setOver] = useState<string | null>(null), [kept, setKept] = useState<string | null>(null), [group, setGroup] = useState<string | null>(null), [only, setOnly] = useState<string | null>(null), [here, setHere] = useState<string | null>(null), [words, setWords] = useState('')
  const all = groups(topics), one = all.find((g) => g.name === only), shown = one ? [one] : all, { dots, boxes, heads, tall, named } = place(shown, wide), flat = shown.flatMap((g) => g.topics)
  const want = words.toLowerCase().split(/\s+/).filter(Boolean)
  const has = (t: Topic) => { const text = `${t.name}\n${t.subject ?? ''}\n${t.lines.map((l) => l.line).join('\n')}`.toLowerCase(); return want.every((w) => text.includes(w)) }
  const found = want.length ? flat.filter(has) : null, told = found && !named && found.length <= 12 ? names(found, dots, wide) : null
  const open = flat.find((t) => t.id === kept) ?? flat.find((t) => t.id === over), spot = open && dots.get(open.id), pinned = !!open && open.id === kept, there = pinned ? kept : null
  const lit = (t: Topic, of: string) => (open ? t === open : group ? of === group : !found || found.includes(t))
  const narrow = wide < 620, first = (found?.length ? found : flat).find((t) => t.id === here) ?? found?.[0] ?? flat[0]
  useEffect(() => {
    if (!there) return
    const out = (e: Event) => { if (!(e.target as Element).closest?.('.recollect .spot, .recollect .says, .line')) setKept(null) }
    // Wherever the keys go by then: what was typed in may be gone.
    const key = (e: globalThis.KeyboardEvent) => { if (e.key !== 'Escape' || e.isComposing || (e.target as Element).closest?.('.says input')) return; e.preventDefault(); e.stopPropagation(); setKept(null); at.current?.querySelector<HTMLElement>(`[data-dot="${there}"]`)?.focus(); setOver(null) }
    document.addEventListener('pointerdown', out)
    document.addEventListener('keydown', key, true)
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', key, true) }
  }, [there])
  // All of it is to be seen, so it moves up when the window ends before it does.
  useLayoutEffect(() => {
    const el = card.current
    if (!el) return
    el.style.translate = ''
    const { top, bottom } = el.getBoundingClientRect(), low = el.closest('.scroll')?.getBoundingClientRect().bottom ?? innerHeight, up = Math.min(bottom + 12 - low, top - 12)
    if (up > 0 && !narrow) el.style.translate = `0 ${-up}px`
  }, [open?.id, wide, narrow])
  const focus = (id: string) => at.current?.querySelector<HTMLElement>(`[data-dot="${id}"]`)?.focus()
  const key = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing || (e.target as Element).closest('.says input')) return
    if (e.key === 'Escape') {
      if (over) setOver(null); else if (words) setWords(''); else if (one) setOnly(null); else return
      e.preventDefault()
      e.stopPropagation()
      return
    }
    const from = (e.target as HTMLElement).dataset['dot'], s = from && dots.get(from), way = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key]
    if (!s || !way) return
    e.preventDefault()
    // The nearest one that way. What is aside counts double.
    const next = (found?.length ? found : flat).flatMap((t) => { const p = dots.get(t.id)!, x = p.x - s.x, y = p.y - s.y, along = x * way[0]! + y * way[1]!, aside = Math.abs(x * way[1]!) + Math.abs(y * way[0]!); return along > 1 ? [{ id: t.id, far: along + 2 * aside }] : [] }).sort((a, b) => a.far - b.far)[0]
    if (next) focus(next.id)
  }
  // The lines stand beside the subject, so that none of its dots is under them. Without room for that they are beside the dot, or under the subject.
  const box = open && boxes.get(open.subject ?? OTHER), gap = 62
  const stand = spot && box && (() => {
    const top = Math.max(0, spot.y - 60), right = wide - box.right - 14, left = box.left - 14
    if (Math.max(right, left) >= 240) return right >= left ? { top, left: box.right + 14, width: Math.min(CARD, right) } : { top, right: wide - box.left + 14, width: Math.min(CARD, left) }
    if (narrow || !named) return { left: 0, right: 0, top: named ? spot.y + 44 : box.low + 8 }
    return spot.x < wide / 2 ? { top, left: spot.x + gap, width: Math.min(CARD, wide - spot.x - gap) } : { top, right: wide - spot.x + gap, width: Math.min(CARD, spot.x - gap) }
  })()
  return (
    <div className="recollect" onKeyDown={key}>
      <div className="seek">
        {one && <button className="pill" onClick={() => setOnly(null)}>All subjects</button>}
        <input type="search" aria-label="Search memory" placeholder="Search memory" value={words} autoComplete="off" spellCheck={false} onChange={(e) => { setWords(e.target.value); setKept(null); setOver(null) }} onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === 'ArrowDown') && !e.nativeEvent.isComposing && found?.[0]) { e.preventDefault(); focus(found[0].id) } }} />
        <span role="status">{found && (found.length ? `${found.length} topic${found.length === 1 ? '' : 's'}` : 'Nothing found')}</span>
      </div>
      <div className={`plane${open || group || found ? ' dim' : ''}`} ref={at} style={{ height: tall }}>
        {heads.map((h) => <button key={h.name} className={`of${(open ? h.topics.includes(open) : group ? group === h.name : !found || h.topics.some((t) => found.includes(t))) ? ' lit' : ''}`} style={{ left: h.x, top: h.y, maxWidth: Math.max(h.wide, 90) }} title={h.name} aria-pressed={!!one}
          onPointerEnter={() => setGroup(h.name)} onPointerLeave={() => setGroup(null)} onClick={() => { setGroup(null); setKept(null); setOver(null); setOnly(one ? null : h.name) }}>{h.name}</button>)}
        {shown.flatMap((g) => g.topics.map((t) => { const s = dots.get(t.id)!, on = lit(t, g.name); return (
          <button key={t.id} data-dot={t.id} className={`spot${on ? ' lit' : ''}${t === open ? ' on' : ''}`} style={{ left: s.x, top: s.y }} tabIndex={t === first ? 0 : -1} aria-label={`${t.name}, ${live(t)} line${live(t) === 1 ? '' : 's'}`} aria-expanded={kept === t.id}
            onPointerEnter={(e) => { if (e.pointerType === 'mouse') setOver(t.id) }} onPointerLeave={() => setOver(null)} onFocus={(e) => { setHere(t.id); if (e.currentTarget.matches(':focus-visible')) setOver(t.id) }} onBlur={() => setOver(null)}
            onClick={() => setKept(kept === t.id ? null : t.id)}>
            <i style={{ width: size(t), height: size(t) }} />{(named || told?.has(t.id)) && <span>{t.name}</span>}
          </button>
        ) }))}
        {open && <section ref={card} key={open.id} className={`says${pinned ? ' kept' : ''}`} aria-label={open.name} style={stand}><h3>{open.name}</h3><Lines lines={open.lines} acts={acts} /></section>}
      </div>
    </div>
  )
}
