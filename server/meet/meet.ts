/**
 * Meno gets to know somebody: they talk, it asks one thing at a time, and what it has understood is a list that both of them
 * change line by line. A model reads what they said and words the question. Code keeps the list, decides what is still open
 * and when it is enough. Nothing is kept about them until they press Save.
 */
import { z } from 'zod'
import { LEVELS, type AboutRow, type Bit, type Talk } from '../../shared/api.ts'
import { MenoError } from '../errors.ts'
import { newId } from '../ids.ts'
import type { Files } from '../learn/files.ts'
import type { Gateway } from '../learn/gateway.ts'
import { topicKey } from '../lessons/jobs.ts'
import { applyOp, type PageOp } from '../../shared/pageOps.ts'
import { adding, JUDGES, PRIVATE, alike, answerTo, flat, looksLikeProfile, marked, oneLine, subjectLine } from '../notes/about.ts'
import { knowsOf } from '../notes/memory.ts'
import type { Asked, Notes } from '../notes/notes.ts'
import { ASK_ANOTHER } from '../notes/prompts.ts'
import { GOAL, LINE, NAME, byIs, goalIs, markOf, realDate, short, type You } from '../notes/you.ts'
import { dateOf, type Decisions } from '../plan/route.ts'
import type { Act, Store } from '../store.ts'
import { UNSAVED, type Turn } from '../side.ts'
import { MEET, meetMsg } from './prompts.ts'
import { GETTING_TO_KNOW } from '../settings.ts'

const KINDS = ['you', 'teach', 'goal', 'by', 'subject'] as const
type Kind = (typeof KINDS)[number]
/** `was`: the row on About you it came from. `touched`: it is no longer what stands there. */
type Row = { id: string; kind: Kind; /** Where it stands on About you, when that is not where its kind would put it. */ group?: AboutRow['group']; text: string; from: AboutRow['from']; level?: AboutRow['level']; words?: string | null; date?: string | null; pictures?: 'off' | 'on' | null; was?: string; line?: string; /** They had taken this off before, and want it after all. */ again?: string; touched?: boolean }
const SLOTS = ['who', 'goal', 'subjects', 'by', 'levels'] as const
type Slot = (typeof SLOTS)[number]
type Step = { text: string; rows: { at: number; from: Row | null; to: Row | null }[]; done: boolean }
type State = { /** 1: one from before, which stands among the chats whether it was saved or not. */ v: 1 | 2; /** They went away without saving, then. It is gone soon. */ left?: string; first: boolean; at: string; rows: Row[]; had: { id: string; line?: string }[]; asked: Slot[]; most: number; /** The list is before them. */ set: boolean; /** They were given what to ask another AI. */ bring: boolean; refused: boolean; steps: Step[]; /** What was taken from each paste, in words. */ took: string[][]; /** Of each paste, what was left out because they had taken it off About you before. `gone`: the line they took off. */ out?: Record<number, Out[]>; /** Rows from About you that they took off the list with their own hand. */ off?: string[] }
type Out = { row: Row; gone: string }
/** Something that was done in the notebook, and can be taken back. */
export type Acted = { kind: 'acted'; text: string; action: string; open?: 'about' | 'map' }
/** What is kept in the conversation: only what stands there for good. The list itself is not in it. */
export type Kept = Acted | { kind: 'step'; step: number } | { kind: 'set' } | { kind: 'prompt' } | { kind: 'took'; n: number }

/** So many questions, and then the list. */
const { questions: QUESTIONS, more: MORE, rows: ROWS, imported: IMPORTED, guesses: GUESSES } = GETTING_TO_KNOW
const DAY_MS = 24 * 3600_000, WEEK_MS = 7 * DAY_MS
/** For so long they can go back to one they left. */
const BACK_MS = 60_000
const old = (page: string) => `.meno/local/meets/${page}.json`, at = (page: string) => `${UNSAVED}${page}.json`
const Edit = z.object({ do: z.enum(['add', 'change', 'remove']), n: z.number().nullish(), kind: z.enum(KINDS).nullish().catch(null), text: z.string().nullish(), level: z.enum(LEVELS).nullish().catch(null), words: z.string().nullish(), date: z.string().nullish(), pictures: z.enum(['off', 'on']).nullish().catch(null), from: z.string().nullish(), forgot: z.number().nullish().catch(null) })
type Edit = z.infer<typeof Edit>
const Reply = z.object({ edits: z.array(z.unknown()).nullish().transform((a) => (a ?? []).flatMap((e) => Edit.safeParse(e).data ?? [])), say: z.string().nullish(), about: z.enum(SLOTS).nullish().catch(null), ask: z.string().nullish(), enough: z.boolean().nullish(), save: z.boolean().nullish() })
const and = (a: string[]) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`)

export class Meet {
  private readonly open = new Map<string, State | null>()
  private readonly going = new Map<string, NodeJS.Timeout>()
  constructor(private readonly store: Store, private readonly files: Files, private readonly models: Gateway, private readonly notes: Notes, private readonly you: You, private readonly now: () => number) {}

  // ---------------------------------------------------------------- what is going on

  private state(page: string): State | null {
    if (!this.open.has(page)) { const raw = this.store.isChat(page) ? this.store.text(at(page)) ?? this.store.text(old(page)) : null; this.open.set(page, raw === null ? null : Meet.now(JSON.parse(raw) as State)) }
    return this.open.get(page) ?? null
  }
  /** One from before may hold their time, which is not asked for any more. What stands about it elsewhere is left alone. */
  private static now(s: State): State { const is = (k: string) => k !== 'time'; return { ...s, rows: s.rows.filter((r) => is(r.kind)), had: s.had.filter((h) => is(h.id)), asked: s.asked.filter(is) } }
  /** From here on it is what counts, so that two changes right after each other are both in it. */
  private async put(page: string, s: State | null): Promise<void> {
    const was = this.state(page)
    this.open.set(page, s)
    try { await this.store.change((db) => {
      if (s) db.run('insert into blob(id, body) values (?, ?) on conflict(id) do update set body = excluded.body', s.v === 1 ? old(page) : at(page), JSON.stringify({ ...s, at: new Date(this.now()).toISOString() }))
      else db.run('delete from blob where id in (?, ?)', at(page), old(page))
      db.after(() => { if (!s) db.flush() })
    }) } catch (e) { if (this.open.get(page) === s) this.open.set(page, was); throw e }
    this.store.tabs.all({ type: 'talk', page })
  }
  active(page: string): boolean { const s = this.state(page); return !!s && !s.left }
  /** A new notebook, in which nobody has been asked yet. */
  first(): boolean { return this.store.setting<boolean>('first') === true }
  private over(): Promise<void> { return this.store.change(() => { if (this.first()) this.store.keepSetting('first', false) }) }
  /** What was never saved is not kept for ever. */
  async settle(): Promise<void> {
    for (const p of this.store.all()) if (p.role === 'chat') {
      const s = this.state(p.id), age = s ? this.now() - Date.parse(s.at) : 0
      if (!s || (s.first && this.first())) continue
      if (s.v === 1) { if (age > WEEK_MS) await this.put(p.id, null) } else if (s.left ? !this.going.has(p.id) : age > DAY_MS) await this.erase(p.id)
    }
  }
  close(): void { for (const t of this.going.values()) clearTimeout(t); this.going.clear() }
  /** Begins with what is known already. In a new notebook the one that was begun goes on. */
  async begin(bring = false): Promise<string> {
    await this.settle()
    const first = this.first()
    const had = first ? this.store.all().find((p) => p.role === 'chat' && this.state(p.id)?.first)?.id : undefined
    const page = had ?? (await this.store.newChat())
    if (!had) {
      const rows = this.known()
      await this.put(page, { v: 2, first, at: '', rows, had: rows.map((r) => ({ id: r.was!, line: r.line })), asked: [], most: QUESTIONS, set: false, bring: false, refused: false, steps: [], took: [] })
    }
    if (bring) await this.bring(page)
    return page
  }
  /** The goal that what they say here is about. */
  private at(): string { return this.you.goals.here() ?? '' }
  private known(): Row[] {
    // With several goals and none chosen, the goals stay as they are, and what is said here stands for itself.
    const at = this.at(), p = this.store.plan(at), own = (id: string) => (id.split(':')[1] ?? '') === at
    return this.you.rows().flatMap((r): Row[] => {
      const id = newId('r')
      if ((r.what === 'goal' || r.what === 'by') && !own(r.id)) return []
      if (r.what === 'goal') return [{ id, was: r.id, kind: 'goal', text: r.text, from: r.from }]
      if (r.what === 'by') return [{ id, was: r.id, kind: 'by', text: r.text, from: r.from, date: typeof p['goal.date'] === 'string' ? p['goal.date'] : null }]
      if (r.what === 'time') return []
      const l = this.you.lineOf(r.id)
      if (!l) return []
      return [r.what === 'subject' ? { id, was: r.id, line: l.line, kind: 'subject', text: r.text, level: r.level ?? null, words: r.words ?? null, from: r.from } : { id, was: r.id, line: l.line, group: r.group, kind: l.read?.kind === 'teach' ? 'teach' : 'you', text: r.text, from: r.from }]
    })
  }
  /** They went somewhere else without saving. Nothing of it is kept, and for a moment they can go back. False when there is nothing to go back to. */
  async leave(page: string): Promise<boolean> {
    const s = this.state(page), said = !!s && this.files.turns(page).some((u) => u.by === 'me')
    if (s?.left) return true
    if (s && (s.v === 1 || !said)) await (s.v === 1 ? this.put(page, null) : this.erase(page))
    else if (s) {
      await this.put(page, { ...s, left: new Date(this.now()).toISOString() })
      const t = setTimeout(() => { this.going.delete(page); void this.erase(page).catch((e: unknown) => console.error('setup:', (e as Error).message)) }, BACK_MS)
      t.unref()
      this.going.set(page, t)
    }
    await this.over()
    return s?.v === 2 && said
  }
  left(page: string): boolean { return !!this.state(page)?.left }
  async back(page: string): Promise<void> {
    const s = this.state(page)
    if (s && !s.left) return
    if (!s?.left) throw new MenoError('CONFLICT', 'That is not there any more.')
    clearTimeout(this.going.get(page))
    this.going.delete(page)
    const { left: _, ...rest } = s
    await this.put(page, { ...rest, first: false })
  }
  /** Every word of it, and what stood in the list. The page is empty then, and is the next new chat. */
  private async erase(page: string): Promise<void> {
    await this.files.forget(page)
    await this.store.nameChat(page, '')
    await this.put(page, null)
  }
  talk(page: string): Talk['meet'] | undefined {
    const s = this.state(page)
    return s && !s.left ? { first: s.first && this.first(), begun: this.files.turns(page).some((u) => u.by === 'me' && !u.removed), set: s.set } : undefined
  }
  /** Text that is another AI's answer, and so is not kept with what was said. */
  pastes(page: string, text: string): boolean { return looksLikeProfile(text) || (!!this.state(page)?.bring && (text.length > 600 || text.trim().split('\n').length > 3)) }

  // ---------------------------------------------------------------- the list

  rows(page: string): AboutRow[] {
    const all = this.state(page)?.rows ?? [], group = (k: Kind): AboutRow['group'] => (k === 'you' || k === 'teach' ? 'you' : k === 'subject' ? 'subjects' : 'towards')
    const of = (kinds: Kind[]) => kinds.flatMap((k) => all.filter((r) => r.kind === k))
    return [...all.filter((r) => r.kind === 'you' || r.kind === 'teach'), ...of(['goal', 'by', 'subject'])].map((r) => ({ id: r.id, group: r.group ?? group(r.kind), what: r.kind === 'you' || r.kind === 'teach' ? 'line' : r.kind, text: r.text, ...(r.kind === 'subject' && { level: r.level ?? null, words: r.words ?? null }), from: r.from }))
  }
  private slots(s: State): Slot[] {
    const has = (k: Kind) => s.rows.some((r) => r.kind === k), subjects = s.rows.filter((r) => r.kind === 'subject')
    const known: Record<Slot, boolean> = { who: has('you'), goal: has('goal'), /* One alone is most likely what they began with, so what else there is gets asked. */ subjects: subjects.length > 1 || (!!subjects.length && s.asked.includes('subjects')), by: has('by'), levels: !subjects.length || subjects.every((r) => r.level) }
    // Without these three there is nothing to go by, so they are asked for once more.
    return SLOTS.filter((x) => !known[x] && s.asked.filter((a) => a === x).length < (x === 'who' || x === 'goal' || x === 'subjects' ? 2 : 1))
  }
  private question(s: State, slot: Slot): string {
    const open = s.rows.filter((r) => r.kind === 'subject' && !r.level).map((r) => r.text)
    // Each stands by itself: the reply before it may have been about something else.
    const goal = s.rows.find((r) => r.kind === 'goal')?.text, learn = s.rows.filter((r) => r.kind === 'subject').map((r) => r.text)
    return { who: 'What do you do now?', goal: learn.length && learn.length < 4 ? `What do you want to learn ${and(learn)} for?` : 'What are you working towards?', subjects: 'What do you want to learn?', by: goal ? `Do you have a date for “${short(goal)}”?` : 'Do you have a date to be ready by, such as an exam?', levels: `What have you done with ${and(open)} so far?` }[slot]
  }
  /** Applies what the reader made of a message, and says what changed. What does not hold up is left out. */
  private apply(s: State, listed: Row[], edits: Edit[], said: string, paste: boolean, gone: string[] = [], out: Out[] = []): Step['rows'] {
    const source = flat(said), changes: Step['rows'] = []
    const quote = (w: string | null | undefined): string | null => { const t = oneLine(w ?? '').replace(/^["“']+|["”'.,]+$/g, '').slice(0, 200); return t && source.includes(flat(t)) ? t : null }
    const put = (row: Row | null, old: Row | null) => {
      const i = old ? s.rows.indexOf(old) : s.rows.length
      if (old && row) s.rows[i] = row; else if (old) s.rows.splice(i, 1); else if (row) s.rows.push(row)
      changes.push({ at: i, from: old, to: row })
    }
    const same = (k: Kind, text: string) => s.rows.find((r) => r.kind === k && (k === 'subject' ? topicKey(r.text) === topicKey(text) : k === 'goal' || k === 'by' || flat(r.text) === flat(text)))
    let taken = 0
    for (const e of edits.slice(0, ROWS)) {
      const old = e.do === 'add' ? undefined : listed[(e.n ?? 0) - 1], row = old && s.rows.find((r) => r.id === old.id)
      // They have taken that line off themselves in the meantime.
      if (old && !row) continue
      if (e.do === 'remove') { if (row && !paste) { if (row.kind === 'subject' && row.from === 'guess') s.refused = true; put(null, row) } continue }
      const kind = row?.kind ?? e.kind
      if (!kind) continue
      const text = e.text ? oneLine(e.text).replace(/\.$/, '').slice(0, kind === 'subject' ? NAME : kind === 'you' || kind === 'teach' ? LINE : GOAL) : row?.text ?? ''
      if (!text || PRIVATE.test(text)) continue
      const guess = e.from === 'guess' || e.from === 'guessed'
      if (paste && guess && JUDGES.test(text)) continue
      const target = row ?? same(kind, text)
      // What they told Meno themselves holds against what another AI says.
      if (paste && target && target.from === 'said' && (kind !== 'subject' || target.level)) continue
      // What they took off before does not come back from another AI by itself. It is shown, and they can have it after all.
      const was = !paste || (target && kind !== 'goal') ? null : gone[(e.forgot ?? 0) - 1] ?? this.notes.memory.isForgotten(text, kind === 'subject' ? text : null, kind === 'subject' ? knowsOf(e.level) : null)
      if (was) {
        if (!out.some((o) => flat(o.row.text) === flat(text))) out.push({ gone: was, row: { id: newId('r'), kind, text, from: guess ? 'guess' : 'import', again: was, touched: true, ...(kind === 'subject' && { level: e.level ?? null, words: quote(e.words) }), ...(kind === 'by' && { date: e.date && realDate(e.date) ? e.date : null }), ...(kind === 'teach' && { pictures: e.pictures ?? null }) } })
        continue
      }
      if (!target && (s.rows.length >= ROWS || (paste && taken >= IMPORTED))) continue
      if (!target && guess && !paste && (kind !== 'subject' || s.refused || s.rows.filter((r) => r.kind === 'subject' && r.from === 'guess').length >= GUESSES)) continue
      // What they work towards has a line of its own, and does not stand among what they are as well.
      if (!target && (kind === 'you' || kind === 'teach') && s.rows.some((r) => r.kind === 'goal' && alike(r.text, text))) continue
      if (kind === 'goal') for (const r of s.rows.filter((x) => x.kind === 'you' && x.from !== 'import' && !x.was && alike(x.text, text))) put(null, r)
      const from: Row['from'] = guess ? 'guess' : paste ? 'import' : 'said', words = quote(e.words)
      const next: Row = {
        ...(target ?? { id: newId('r') }), kind, text, from: target && guess ? target.from : from,
        ...(kind === 'subject' && { level: e.level ?? target?.level ?? null, words: e.level && e.level !== target?.level ? words : words ?? target?.words ?? null }),
        ...(kind === 'by' && { date: e.date === undefined && target && flat(target.text) === flat(text) ? target.date ?? null : e.date && realDate(e.date) ? e.date : null }),
        ...(kind === 'teach' && { pictures: e.pictures ?? null }),
      }
      if (target && next.text === target.text && next.level === target.level && next.words === target.words && next.date === target.date) continue
      next.touched = true
      if (!target) taken++
      put(next, target ?? null)
    }
    return changes
  }
  private static words(c: Step['rows'][number]): string {
    const name = (r: Row) => (r.kind === 'subject' ? r.text : `“${short(r.text)}”`)
    if (!c.from) return `Added ${name(c.to!)}`
    if (!c.to) return `Removed ${name(c.from)}`
    if (c.to.kind === 'subject' && c.from.text === c.to.text) return `Changed ${c.to.text} to ${c.to.level ?? 'no level'}`
    return `Changed ${{ you: name(c.from), teach: name(c.from), goal: 'what you work towards', by: 'the date', subject: c.from.text }[c.to.kind]} to ${c.to.kind === 'subject' ? c.to.text : `“${short(c.to.text)}”`}`
  }
  private step(s: State, c: Step['rows'][number]): Kept { s.steps.push({ text: Meet.words(c), rows: [c], done: true }); return { kind: 'step', step: s.steps.length - 1 } }

  // ---------------------------------------------------------------- what they say

  private async say(t: Pick<Asked, 'page' | 'thread' | 'entry' | 'emit'>, parts: string[], bits: Kept[] = []): Promise<void> {
    if (!this.store.read(t.page).title) await this.store.nameChat(t.page, this.state(t.page)?.first ? 'Getting to know you' : `Getting to know you, ${new Date(this.now()).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`)
    await this.files.say(t.page, t.thread, { text: parts, entry: t.entry, move: 'meet', exercise: null, bits }, null)
    t.emit({ type: 'reply', parts })
  }
  private copy(page: string): State { const s = this.state(page); if (!s) throw new MenoError('CONFLICT', 'That is finished already.'); return structuredClone(s) }
  /** One message in the conversation. */
  async take(t: Asked, paste: boolean): Promise<void> {
    await this.files.took(t.entry, { takenAs: paste ? 'profile_import' : 'meet', by: 'rule', rule: 'getting to know them' })
    const was = this.copy(t.page)
    if (!paste && was.set && answerTo(t.text, 0)?.do === 'yes') return this.save(t)
    t.emit({ type: 'writing' })
    const turns = this.files.turns(t.page).filter((u) => !u.removed), here = turns.findIndex((u) => u.entry === t.entry), before = turns.slice(0, here < 0 ? undefined : here)
    // What could not be read when it was said is read now.
    const last = before.findLastIndex((u) => u.by === 'meno'), missed = before.slice(last + 1).flatMap((u) => (u.pasted || !u.entry ? [] : [this.files.wordsOf(u.entry) ?? '']))
    const said = [...missed, t.text].filter(Boolean).join('\n\n')
    const gone = paste ? this.notes.memory.forgotten() : []
    let r: z.infer<typeof Reply>
    try {
      r = await this.models.json({ role: 'meet', system: MEET, signal: t.signal, fresh: true, text: meetMsg({
        today: `${new Date(this.now()).toLocaleDateString('en-GB', { weekday: 'long' })} ${dateOf(this.now())}`,
        rows: was.rows.map((x, i) => `${i + 1}. ${x.kind}${x.from === 'guess' ? ' (a guess)' : ''}: ${x.text}${x.level ? `, ${x.level}` : ''}${x.words ? ` (“${x.words}”)` : ''}${x.date ? ` ${x.date}` : ''}`),
        known: this.notes.claims().filter((c) => c.id).map((c) => c.said), open: this.slots(was),
        said: before.slice(0, last + 1).slice(-16).map((u) => ({ by: u.by, text: Array.isArray(u.text) ? u.text.join(' ') : u.text })), now: paste ? t.text : said, paste, shown: was.set, forgotten: gone,
      }) }, Reply)
    } finally {
      // Another AI's words are never kept, whatever became of them.
      if (paste) await this.notes.forgetPaste(t.entry)
    }
    if (t.signal.aborted) return
    // They may have changed the list by hand while this was read.
    const s = this.copy(t.page), wasSet = s.set, out: Out[] = [], changes = this.apply(s, was.rows, r.edits, said, paste, gone, out), bits: Kept[] = []
    // They agree in words of their own, and change nothing.
    if (wasSet && !paste && r.save && !changes.length) return this.save(t)
    if (paste) { s.bring = false; const ids = new Set(changes.flatMap((c) => c.to?.id ?? [])), got = s.rows.filter((x) => ids.has(x.id)).map(Meet.brief), n = s.took.push(got) - 1; if (out.length) s.out = { ...s.out, [n]: out }; bits.push({ kind: 'took', n }) }
    else if (wasSet) for (const c of changes) bits.push(this.step(s, c))
    const say = oneLine(r.say ?? '').slice(0, 600), open = this.slots(s)
    if (wasSet || r.enough || !open.length || s.asked.length >= s.most) {
      s.set = true
      await this.put(t.page, s)
      return this.say(t, [say || (wasSet && !changes.length ? 'Nothing on the list is changed.' : 'This is what I have.')], [...bits, { kind: 'set' }])
    }
    // The question is about something that is really open. Otherwise it is one of the prepared ones.
    const fits = r.about && open.includes(r.about) && r.ask?.includes('?'), slot = fits ? r.about! : open[0]!
    s.asked.push(slot)
    await this.put(t.page, s)
    await this.say(t, [say, fits ? oneLine(r.ask!).slice(0, 400) : this.question(s, slot)].filter(Boolean), bits)
  }
  private async show(t: Asked): Promise<void> {
    const s = this.copy(t.page)
    s.set = true
    await this.put(t.page, s)
    return this.say(t, [s.rows.length ? 'This is what I have.' : 'I have nothing about you yet.'], [{ kind: 'set' }])
  }
  /** The buttons. */
  async press(t: Asked, what: 'enough' | 'more' | 'save' | 'bring'): Promise<void> {
    if (what === 'save') return this.save(t)
    if (what === 'enough') return this.show(t)
    const s = this.copy(t.page)
    if (what === 'bring') { s.bring = true; await this.put(t.page, s); return this.say(t, ['Paste this into ChatGPT, Claude or Gemini, then paste its answer back here.'], [{ kind: 'prompt' }]) }
    s.set = false
    s.most = s.asked.length + MORE
    const slot = this.slots(s)[0]
    if (slot) s.asked.push(slot)
    await this.put(t.page, s)
    return this.say(t, [slot ? this.question(s, slot) : 'What else should I know?'])
  }
  private async bring(page: string): Promise<void> {
    const s = this.copy(page)
    s.bring = true
    await this.put(page, s)
    if (!this.files.turns(page).some((u) => !u.removed && u.move === 'meet')) await this.say({ page, thread: newId('t'), entry: newId('e'), emit: () => {} }, ['Paste this into ChatGPT, Claude or Gemini, then paste its answer back here.'], [{ kind: 'prompt' }])
  }

  // ---------------------------------------------------------------- the list, by hand

  /** A line changed or removed on the list itself. What was done stands with the reply that shows the list. */
  async edit(page: string, id: string, to: { text?: string; level?: AboutRow['level'] } | null): Promise<void> {
    const kind = this.copy(page).rows.find((r) => r.id === id)?.kind, date = to?.text && kind === 'by' ? await this.you.readDate(to.text) : null
    const s = this.copy(page), row = s.rows.find((r) => r.id === id)
    if (!row) throw new MenoError('CONFLICT', 'That line has been changed since.')
    let next: Row | null = null
    if (to) {
      const text = to.text === undefined ? row.text : oneLine(to.text).slice(0, LINE)
      if (!text) throw new MenoError('BAD_REQUEST', 'That line is empty.')
      if (text === row.text && (to.level === undefined || to.level === row.level)) return
      if (row.kind === 'subject' && s.rows.some((r) => r !== row && r.kind === 'subject' && topicKey(r.text) === topicKey(text))) throw new MenoError('CONFLICT', `${text} is there already.`)
      next = { ...row, text, from: 'said', touched: true, ...(to.level !== undefined && { level: to.level, words: null }) }
      if (row.kind === 'by') next.date = date
      if (row.kind === 'teach') next.pictures = null
    } else {
      if (row.kind === 'subject' && row.from === 'guess') s.refused = true
      if (row.was) s.off = [...(s.off ?? []), row.was]
    }
    const i = s.rows.indexOf(row)
    if (next) s.rows[i] = next; else s.rows.splice(i, 1)
    const bit = this.step(s, { at: i, from: row, to: next })
    await this.put(page, s)
    await this.files.changeTurn(page, (u) => !!(u.bits as Kept[] | undefined)?.some((b) => b.kind === 'set'), (u) => ({ ...u, bits: [...(u.bits as Kept[]).filter((b) => b.kind !== 'set'), bit, { kind: 'set' }] }))
    this.store.tabs.all({ type: 'talk', page })
  }
  private static brief(r: Row): string { return `${r.text}${r.level ? `, ${r.level}` : ''}` }
  /** A line of a paste that was left out, because they had taken it off before, is wanted after all. */
  async again(page: string, id: string): Promise<void> {
    const s = this.copy(page), n = Object.keys(s.out ?? {}).map(Number).find((k) => s.out![k]!.some((o) => o.row.id === id))
    if (n === undefined) throw new MenoError('CONFLICT', 'That line is on the list already.')
    const { row } = s.out![n]!.find((o) => o.row.id === id)!, i = s.rows.findIndex((r) => r.kind === row.kind && (row.kind === 'goal' || row.kind === 'by' || (row.kind === 'subject' ? topicKey(r.text) === topicKey(row.text) : flat(r.text) === flat(row.text))))
    s.out![n] = s.out![n]!.filter((o) => o.row.id !== id)
    s.took[n]!.push(Meet.brief(row))
    const has = s.rows[i], own = row.kind === 'subject' && has?.from === 'said' && !!has.level
    // What they have said since holds. There is one goal and one date, so it takes the place of the one that is there.
    if (has) s.rows[i] = own ? { ...has, again: row.again } : { ...has, ...row, id: has.id }; else s.rows.push(row)
    await this.put(page, s)
  }
  /** What it did is still there as it was, so that it can be taken back. */
  private static stands(s: State, step: Step): boolean { return step.done && step.rows.every((c) => !c.to || JSON.stringify(s.rows.find((r) => r.id === c.to!.id)) === JSON.stringify(c.to)) }
  async undo(page: string, n: number): Promise<void> {
    const s = this.copy(page), step = s.steps[n]
    if (!step?.done) throw new MenoError('CONFLICT', 'That was taken back already.')
    if (!Meet.stands(s, step)) throw new MenoError('CONFLICT', 'That line has been changed since.')
    for (const c of [...step.rows].reverse()) {
      const i = c.to ? s.rows.findIndex((r) => r.id === c.to!.id) : -1
      if (c.to && c.from) s.rows[i] = c.from; else if (c.to) s.rows.splice(i, 1); else if (c.from) { s.rows.splice(Math.min(c.at, s.rows.length), 0, c.from); s.off = s.off?.filter((x) => x !== c.from!.was) }
    }
    step.done = false
    await this.put(page, s)
  }
  /** What stands with a reply, as it is now. `newest`: the list is shown once, with the newest reply that has it. */
  bits(page: string, u: Turn, newest: boolean): Bit[] {
    const s = this.state(page)
    return ((u.bits as Kept[] | undefined) ?? []).flatMap((b): Bit[] => {
      if (b.kind === 'step') { const x = s?.steps[b.step]; return x ? [{ kind: 'did', text: x.text, undo: Meet.stands(s!, x) ? { step: b.step } : null, done: !x.done }] : [] }
      if (b.kind === 'set') return s?.set && newest ? [{ kind: 'set', rows: this.rows(page) }] : []
      if (b.kind === 'prompt') return [{ kind: 'prompt', text: ASK_ANOTHER }]
      if (b.kind === 'acted') { const done = this.store.undone(b.action); return [{ kind: 'did', text: b.text, undo: done || !this.store.stands(b.action) ? null : { action: b.action }, done, ...(b.open && { open: b.open }) }] }
      if (b.kind === 'took') return s ? [{ kind: 'took', rows: s.took[b.n] ?? [], out: (s.out?.[b.n] ?? []).map((o) => ({ id: o.row.id, text: Meet.brief(o.row) })) }] : []
      return []
    })
  }

  // ---------------------------------------------------------------- save

  private async saveAll(page: string, acts: () => Act[], entry: string, off: ReturnType<Notes['lines']>, forget: typeof off, over: (readonly [string, string])[]): Promise<string> {
    const action = await this.store.act('Saved what you said about yourself', page, acts, entry)
    for (const [from, to] of over) await this.notes.memory.became(from, to)
    await this.notes.gone(off, action, forget)
    return action
  }
  private async save(t: Asked): Promise<void> {
    const s = this.copy(t.page), today = this.notes.today(), page = await this.notes.aboutPage()
    const here = new Set(this.notes.lines().map((l) => l.line)), stay = new Set(s.rows.flatMap((r) => (r.was ? [r.was] : [])))
    const set: Decisions = {}, acts: Act[] = []
    let text = this.store.read(page).text
    const off = this.notes.lines().filter((l) => s.had.some((h) => !stay.has(h.id) && h.line === l.line)), over = s.rows.flatMap((r) => { const l = r.touched && r.line ? this.notes.lines().find((x) => x.line === r.line) : undefined; return l ? [[l.words, r.text] as const] : [] })
    const edit = (op: PageOp) => { text = applyOp(text, op); acts.push({ op: 'edit', page, edit: op }) }
    const goal = this.at(), study = this.you.study.of(goal)
    let left = study.state() === 'on' ? study.rows().length : 0
    for (const h of s.had) {
      if (stay.has(h.id)) continue
      // A subject they take off goes from the plan too, as it does in Settings.
      const name = this.notes.lines().find((l) => l.line === h.line)?.read?.subject, off = name && left > 1 ? study.without(name) : {}
      if (Object.keys(off).length) { left--; Object.assign(set, off) }
      if (h.line !== undefined) { if (here.has(h.line)) edit({ kind: 'set_line', line: h.line, to: null }) }
      else Object.assign(set, h.id.startsWith('goal') ? goal ? { 'goal.away': 1 } : { 'goal.text': null, 'goal.from': null } : { 'by.words': null, 'by.from': null, 'goal.date': null })
    }
    for (const r of s.rows) {
      if (r.was && !r.touched) continue
      if (r.kind === 'goal') Object.assign(set, goalIs(r.text, r.from))
      else if (r.kind === 'by') Object.assign(set, byIs(r.text, r.date ?? null, r.from))
      else {
        const there = r.kind !== 'subject' && r.line ? this.notes.lines().find((l) => l.line === r.line) : undefined
        const line = there ? await this.notes.lineFor(there, r.text) : r.kind === 'subject' ? subjectLine(r.text, r.level ?? null, r.words ?? null, today, markOf(r.from)) : marked(r.text, today, { kind: r.kind === 'teach' ? 'teach' : 'background', pictures: r.pictures, from: markOf(r.from) })
        edit(r.line && here.has(r.line) ? { kind: 'set_line', line: r.line, to: line } : adding(text, line))
      }
    }
    const all = () => [...acts, ...this.you.setAct(set, goal)], bits: Kept[] = []
    if (all().length) bits.push({ kind: 'acted', text: 'Saved to About you', action: await this.saveAll(page, all, t.entry, off, off.filter((l) => s.had.some((h) => h.line === l.line && s.off?.includes(h.id))), over), open: 'about' })
    await this.notes.memory.again(s.rows.flatMap((r) => r.again ?? []))
    const names = s.rows.filter((r) => r.kind === 'subject' && !r.was).map((r) => r.text)
    const made = await this.notes.side.createAll(names, t.entry)
    if (made) bits.push({ kind: 'acted', text: `Made ${made.names.length === 1 ? 'an empty subject' : `${made.names.length} empty subjects`} in your notebook`, action: made.action })
    await this.put(t.page, null)
    await this.over()
    this.store.tabs.all({ type: 'tree' })
    return this.say(t, ['That’s everything.'], bits)
  }
}
