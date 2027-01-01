import fs from 'node:fs'
import path from 'node:path'
/** Models that follow a script, so a whole turn can be tested without calling one. */
import { sortLine, withHole, wonders } from './pretendBoard.ts'
import { checker, maker } from './pretendPractice.ts'
import { notAnAnswer, readLine } from './pretendReader.ts'
import { refused, retried, wire } from './pretendWire.ts'
import { ModelError, type Backend, type Role, type Tool } from '../server/learn/gateway.ts'

export type Say = (text: string, tools?: Record<string, (args: Record<string, unknown>) => Promise<string>>) => string | Error | Promise<string | Error>
export type Script = Partial<Record<Role, Say>>
const inside = (tag: string, t: string) => new RegExp(`<${tag}>([\\s\\S]*)</${tag}>\\s*$`).exec(t)?.[1] ?? ''
const between = (t: string, from: string, to: string) => t.split(from)[1]?.split(to)[0] ?? ''

/** Marks for a reply: "right …" meets every essential point, "half …" the first, "no idea" is no try, "aside …" and "banana" are themselves. */
export const marks = (text: string, more: object = {}): string => {
  const reply = inside('reply', text)
  const ids = [...between(text, 'ESSENTIAL:\n', '\nEXTRA:').matchAll(/^- ([\w:]+):/gm)].map((m) => m[1]!)
  const kind = /^(no idea|idk|i don.t know)/i.test(reply) ? 'no_attempt' : /^aside/i.test(reply) ? 'aside' : /^banana, enough/i.test(reply) ? 'stop' : /^banana/i.test(reply) ? 'off_topic' : /just tell me/i.test(reply) ? 'tell_me' : notAnAnswer(reply) ?? 'attempt'
  const met = /^right|train|order/i.test(reply) ? ids.length : /^half/i.test(reply) ? 1 : 0
  return JSON.stringify({ kind, points: kind === 'attempt' ? ids.map((id, i) => ({ id, mark: i < met ? 'met' : 'not_met', evidence: i < met ? reply : '' })) : [], wrong: null, assertive: /certainly/i.test(reply), false_claim: '', misconception: met ? '' : 'they would leave the test set alone', confidence: 0.95, ...more })
}
const lessonOf = (name: string) => ({ what: `lesson ${name} in Machine learning` })
export const PARTS = ['Requirements', 'Scaling', 'Trade-offs']
/** "lesson X in F" is one, whose parts are those of the pretend lesson. "lessons A, B in F" are several with the same parts, and "basics" is one with parts of its own. "besides C" is left out. */
export const outlined = (t: string): string => {
  const what = inside('what', t.split('\nThey asked for')[0]!), [, some, list, field, also] = /^lesson(s?) (.+?) in (.+?)(?: besides (.+))?$/i.exec(what) ?? [], had = [...t.split('THE CHAT SO FAR')[0]!.matchAll(/^- (\S+): (.+?)(?: \(in (.+)\))?$/gm)].filter((m) => !m[3] || m[3] === field)
  const row = (name: string) => ({ name, goal: `Can explain ${name}.`, depth: 'All of it', example: `Four rows of ${name}`, builds: '', leaves: `Nothing of ${name}`, group: name === 'Basics' ? 'First' : '', line: `What sets ${name} apart`, covers: name === 'Basics' ? { Words: 'The words of it', Measures: 'How it is measured' } : Object.fromEntries(PARTS.map((p) => [p, name === 'Clustering' && p === 'Scaling' ? { none: 'Nothing to scale' } : { text: `${p} of ${name}`, points: [`First of ${p} of ${name}`, `Then the rest of ${p}`] }])), have: had.find((m) => m[2] === name)?.[1] ?? null })
  const outs = also?.split(', ') ?? []
  if (!some) return JSON.stringify({ title: list ?? what, one: true, kind: 'lesson', field: field ?? '', hard: 'As hard as an exam.', goal: `Can explain ${list ?? what}`, example: 'Ten rows with small numbers', leaves: 'Speed', parts: [], rows: ['The idea', 'Where people trip', 'In real work'].map((name) => ({ name, line: `What ${name} says`, points: [`First of ${name}`] })), left_out: outs.map((name) => ({ name, line: `What ${name} says` })) })
  const names = list!.split(', ')
  return JSON.stringify({ title: `${names.length} ${field} exercises`, one: false, kind: 'exercise', field, hard: 'As hard as an exam.', parts: PARTS, rows: names.map(row), left_out: outs.map(row) })
}
/** "add X to all", "deeper on X", "out X", "X instead of Y", "write only nothing". */
const changed = (t: string): string => {
  const what = inside('what', t), rows = [...inside('outline', t.split('WHAT THEY WANT DIFFERENT')[0]!.trimEnd()).matchAll(/^\d+\. (.+?)(?: \[.*?\])?(?::.*)?$/gm)].map((m) => m[1]!), all = /^add (.+) to all$/i.exec(what)?.[1], out = /^out (.+)$/i.exec(what)?.[1], swap = /^(.+) instead of (.+)$/i.exec(what), deep = /^deeper on (.+)$/i.exec(what)?.[1]
  const cover = (n: string, p: string) => (n === 'Clustering' ? { none: `No ${p} here` } : `${p} of ${n}`)
  if (all) return JSON.stringify({ parts: [...PARTS, all], rows: rows.filter((n) => n !== 'Basics').map((name) => ({ name, covers: { [all]: cover(name, all) } })), note: rows.includes('Clustering') ? `${all} does not fit Clustering.` : '' })
  if (out) return JSON.stringify({ order: rows.filter((n) => n !== out) })
  if (swap) return JSON.stringify({ order: rows.map((n) => (n === swap[2] ? swap[1] : n)), rows: [{ name: swap[1], line: `What sets ${swap[1]} apart`, group: '', covers: Object.fromEntries(PARTS.map((p) => [p, `${p} of ${swap[1]}`])) }] })
  if (deep) return JSON.stringify({ rows: [{ name: deep, line: `More on ${deep}` }] })
  return JSON.stringify({ note: 'That does not fit here.' })
}
export const usual: Record<Role, Say> = {
  reader: (t) => `Pretend meaning of: ${inside('highlight', t)}${t.includes('YOUR NOTES ON THIS PDF') ? '\n\nNOTES: 1, 2' : ''}`,
  // Two chapters, the second from the middle on. Each page gives one line, and each highlight is asked about.
  // One note for each page that was asked about, and one for each highlight.
  sitting: (t) => {
    const [mine, rest] = t.split('\n\nTHE PDF: ') as [string, string], five = (x: string, n = 5) => x.trim().split(/\s+/).slice(0, n).join(' ')
    return JSON.stringify({ ...JSON.parse(usual.jotter!(mine, {}) as string), pdf: {
      asked: [...mine.split('MESSAGES:\n')[1]!.matchAll(/^(\d+)\. <person>\(Highlighted in .*?: “([\s\S]*?)”\)<\/person>/gm)].map((m) => ({ message: Number(m[1]), line: `what ${five(m[2]!, 4)} means` })),
      lines: [...rest.matchAll(/^Page (\d+):\n<pdf>([\s\S]*?)<\/pdf>/gm)].map((m) => ({ kind: 'book', line: `Page ${m[1]} says ${five(m[2]!)}`, page: Number(m[1]), quote: five(m[2]!) })),
    } })
  },
  maker: (t) => maker(t),
  checker: (t) => checker(t),
  grader: (t) => marks(t),
  second: (t) => marks(t),
  guard: (t) => JSON.stringify({ answer: 'the point', gives: /LEAK|HANDS/.test(t.split('REPLY:')[1]!) }),
  watch: (t) => JSON.stringify({ gives: t.split('TEXT:')[1]!.includes('LEAK') }),
  router: (t) => {
    const e = inside('entry', t)
    const about = /scale the test/i.test(e) ? 'k_fit_on_train' : /tree/i.test(e) ? 'k_scaling_keeps_order' : null
    const learn = /^(?:i want to learn|get me into|let's go deep into) (.+)$/i.exec(e)?.[1], write = /^i would like a written lesson about (.+)$/i.exec(e)?.[1]
    if (learn || write) return JSON.stringify({ intent: learn ? 'teach' : 'lesson', topic: /^(this|that)$/.test(learn ?? '') ? null : learn ?? write, confidence: 0.9 })
    if (/^banana, enough/i.test(e)) return JSON.stringify({ intent: 'chat', stop: true, confidence: 0.9 })
    if (/^i have \d+ minutes$/i.test(e)) return JSON.stringify({ intent: 'chat', confidence: 0.9 })
    const known = readLine(e)
    if (known) return JSON.stringify({ about, ...known })
    return JSON.stringify({ do: /^(put .+ first|plan)/i.test(e) ? 'plan' : 'organise', intent: /\?$/.test(e) ? 'question' : /^(move|put|make a|trash|save that|write a|quiz me|can you|plan:?|date|instead) |^[\w ]+ is (new|some|rusty|solid)$/i.test(e) ? 'command' : /^my exam is/i.test(e) ? 'goal' : 'note', lookup: /syntax/i.test(e), own: false, about, confidence: 0.9 })
  },
  identity: () => '{"same":null}',
  outliner: (t) => outlined(t),
  reviser: (t) => changed(t),
  proof: () => '{"gives":[]}',
  // A new note is called by its first words, and goes to the subject whose name is in it.
  filer: (t) => {
    const note = `${inside('title', t.split('CORRECTIONS:')[0]!.split('\nNAME: ')[1] ? `<title>${t.split('\nNAME: ')[1]!.split('</title>')[0]!.replace('<title>', '')}</title>` : '')} ${inside('note', t.slice(t.lastIndexOf('\nNOTE: ')))}`.trim().toLowerCase()
    const at = [...t.matchAll(/^(\d+)\. <name>(.*?)<\/name>/gm)].find((m) => note.includes(m[2]!.toLowerCase().replace(/s$/, ''))), name = note.replace(/\s+/g, ' ').split(' ').slice(0, 4).join(' ')
    return JSON.stringify({ name: name.charAt(0).toUpperCase() + name.slice(1), subject: at ? Number(at[1]) : null, confidence: at ? 0.9 : 0.2 })
  },
  about: (t) => { const n = inside('new', t); return JSON.stringify({ kind: /know|every day|never learned|rusty/i.test(n) ? 'claim' : /show|picture|formula|short/i.test(n) ? 'teach' : 'background', pictures: /no picture/i.test(n) ? 'off' : /picture/i.test(n) ? 'on' : null, subject: /sql/i.test(n) ? 'SQL' : null, knows: !/never/i.test(n), replaces: /picture/i.test(n) ? Number(/^(\d+)\. <line>[^\n]*picture/im.exec(t)?.[1]) || null : null }) },
  // One fact for each message, read by the same rules as a line on the page.
  memory: (t) => {
    const n = inside('said', t), about = JSON.parse(usual.about(t.replace('SAID: <said>', 'NEW: <new>').replace(/<\/said>\s*$/, '</new>')) as string) as { kind: string; replaces: number | null }
    const same = [...t.matchAll(/^(\d+)\. <line>(.*)<\/line>/gm)].find((m) => m[2]!.toLowerCase() === n.toLowerCase())?.[1]
    return JSON.stringify({ facts: /^i am tired/i.test(n) ? [] : [{ ...about, line: n, replaces: about.replaces ? [about.replaces] : [], same: same ? Number(same) : null }] })
  },
  traces: () => '{"parts":[]}',
  // Everything that begins with the same letter is one subject.
  gather: (t) => JSON.stringify({ topics: [...t.split('TOPICS:')[1]!.matchAll(/^(\d+)\. <topic>(.)/gm)].map((m) => ({ n: Number(m[1]), subject: `Subject ${m[2]!.toUpperCase()}` })) }),
  sweep: () => '{"lines":[],"messages":[]}',
  // Keeps each thing they said that begins with "on <topic>, i <words>", as a place where they got stuck.
  jotter: (t) => JSON.stringify({ notes: [...t.split('MESSAGES:\n')[1]!.matchAll(/^(\d+)\. <person>(on ([\w ]+), (.+))<\/person>/gim)].map((m) => ({ topic: null, name: m[3], kind: 'stuck', line: `They ${m[4]}`, from: [{ message: Number(m[1]), quote: m[2] }] })) }),
  // Each line of a file that begins with "* " is one about them. On another reading, one with the same first word takes the place of the old one.
  file: (t) => {
    const mine = [...t.split('OTHER LINES:')[0]!.matchAll(/^(\d+)\. <line>(.*)<\/line>/gm)].map((m) => ({ n: Number(m[1]), text: m[2]! })), now = [...inside('file', t).matchAll(/^\* (.+)$/gm)].map((m) => m[1]!), first = (x: string) => x.split(' ')[0]
    const change = mine.flatMap((m) => { const to = now.find((x) => first(x) === first(m.text)); return to === m.text ? [] : [{ n: m.n, to: to ?? null }] })
    return JSON.stringify({ add: now.filter((x) => !mine.some((m) => first(m.text) === first(x))), change })
  },
  scan: (t) => `* Scanned page ${/page (\d+)/.exec(t)?.[1]} says Larch`,
  // "The forest note belongs in Trees, not Scaling", "merge A into B", "forget that ...".
  order: (t) => {
    const said = inside('order', t).trim().toLowerCase().replace(/[.!?]+$/, ''), pages = [...t.matchAll(/^(\d+)\. <title>(.*?)<\/title>/gm)].map((m) => ({ n: Number(m[1]), title: m[2]!.toLowerCase() })), n = (x?: string) => pages.find((p) => p.title === x?.replace(/^(the|my) | (page|notes?)$/g, ''))?.n
    const fix = /^(?:no,? )?(.*?)\s*\b(?:belongs?|should (?:be|go|have gone)|goes) (?:in(?:to)?|on|under|to|with) (.+?)(?:,? (?:and )?not (?:in |on )?(.+))?$/.exec(said), into = /^merge (.+) into (.+)$/.exec(said), forget = /^forget (?:that )?(.+)$/.exec(said)?.[1]
    if (fix && (/\bnotes?\b/.test(fix[1]!) || /^(that|this|it)( one)?$/.test(fix[1]!) || fix[3])) return JSON.stringify({ do: 'belongs', words: fix[1]!.replace(/\b(the|that|this|one|my|note|notes|about|on|it|i wrote)\b/g, ' ').replace(/\s+/g, ' ').trim(), to: n(fix[2]) ?? null, title: n(fix[2]) ? null : fix[2], pages: fix[3] && n(fix[3]) ? [n(fix[3])] : [], sure: 0.95 })
    if (into && n(into[1]) && n(into[2])) return JSON.stringify({ do: 'merge', pages: [n(into[2]), n(into[1])], to: n(into[2]), sure: 0.95 })
    const lines = forget ? [...t.matchAll(/^(\d+)\. <line>(.*?)<\/line>/gm)].filter((m) => m[2]!.toLowerCase().includes(forget)).map((m) => Number(m[1])) : []
    return JSON.stringify(lines.length ? { do: 'forget', pages: [], lines, sure: 0.95 } : { do: 'none', pages: [], sure: 0.9 })
  },
  terms: () => '{"terms":[]}',
  quotes: (t) => JSON.stringify({ quotes: [...t.matchAll(/^(\d+)\. <title>.*?<\/title> <passage>([\s\S]*?)<\/passage>/gm)].map((m) => ({ n: Number(m[1]), quote: m[2] })) }),
  merge: (t) => JSON.stringify({ title: 'One page', order: [...t.split('\nLOOSE:')[0]!.matchAll(/^(\d+)\. <piece>/gm)].map((m) => Number(m[1])).reverse() }),
  folders: (t) => JSON.stringify({ groups: [...t.matchAll(/^(\d+)\. <title>/gm)].slice(0, 2).map((m, i) => ({ name: `Folder ${i + 1}`, pages: [Number(m[1])] })) }),
  profile: (t) => JSON.stringify({ items: [...t.matchAll(/SAID: "(.+)"/g)].map((m) => ({ text: m[1], kind: 'teach', basis: 'said', quote: m[1] })) }),
  planner: (t) => {
    const topic = /put (.+) first/i.exec(inside('line', t))?.[1]?.toLowerCase()
    const n = topic && [...t.matchAll(/^(\d+)\. <title>(.*?)<\/title>/gm)].find((m) => m[2]!.toLowerCase() === topic)?.[1]
    return JSON.stringify({ calls: n ? [{ do: 'first', topics: [Number(n)] }] : /exam is in (\d) days/i.test(t) ? [{ do: 'goal', text: 'ML exam', date: new Date(Date.now() + 3 * 86_400_000).toLocaleDateString('sv') }] : [] })
  },
  write: () => '{"title":"From the board","text":"A box."}',
  // Nothing is clear about a subject unless a name in it is in the note, or the note says what it is on: "on chess: ...".
  shelf: (t) => {
    const note = (inside('note', t) || inside('topic', t)).toLowerCase(), on = /^on ([\w ]+):/.exec(note)?.[1]
    const at = [...t.matchAll(/^(\d+)\. <name>(.*?)<\/name>/gm)].find((m) => note.includes(m[2]!.toLowerCase()))
    return JSON.stringify({ subject: at ? Number(at[1]) : null, name: on ? on.charAt(0).toUpperCase() + on.slice(1) : at ? 'Odds and ends' : null, confidence: at || on ? 0.9 : 0.2 })
  },
  namer: (t) => JSON.stringify({ name: `About ${/Person: (.*)/.exec(inside('chat', t))?.[1]?.split(' ').slice(0, 3).join(' ') ?? ''}` }),
  // Does what it is told in fixed words, and says what came of it.
  talk: async (t, tools = {}) => {
    const said = inside('person', t.slice(t.lastIndexOf('THEY SAY NOW:'))), make = /^make a subject (.+)$/i.exec(said), bin = /^trash (.+)$/i.exec(said), save = /^save that as (.+)$/i.exec(said)
    if (make) return tools.make_subject!({ name: make[1] })
    // "trash A, B and folder F". "ask Which one?: this, that". "yes but A": only A of what was asked.
    if (bin) { const all = bin[1]!.split(/, | and /), folders = all.filter((x) => x.startsWith('folder ')).map((x) => x.slice(7)); await tools.trash!({ pages: all.filter((x) => !x.startsWith('folder ')), ...(folders.length && { subjects: folders, stays: 'I left the rest.' }) }); return 'Asked.' }
    const which = /^ask (.+\?): (.+)$/i.exec(said), but = /^yes but (.+)$/i.exec(said)
    if (which) { await tools.ask_them!({ question: which[1], options: which[2]!.split(', ') }); return 'Asked.' }
    if (but) { const got = await tools.trash!({ pages: [but[1]], agreed: true }); return got.startsWith('Done') ? got : 'Asked.' }
    if (save) return tools.save_answer!({ title: save[1] })
    // "notes called A: the text", "add to A: more", "in A put x for y", "on the board: draw ...", "find a place for A: Folder", "... : new Folder".
    const notes = /^notes called ([^:]+): ([\s\S]+)$/i.exec(said), more = /^add to ([^:]+): (.+)$/i.exec(said), swap = /^in (.+) put (.+) for (.+)$/i.exec(said), onto = /^on the board: (.+)$/i.exec(said), place = /^find a place for ([^:]+): (new )?(.+)$/i.exec(said)
    if (notes) { await tools.write_page!({ title: notes[1], text: notes[2] }); return 'Here are your notes.' }
    if (more) return tools.change_page!({ page: more[1], changes: [{ put: more[2] }] })
    if (swap) return tools.change_page!({ page: swap[1], changes: [{ find: swap[3], put: swap[2] }] })
    if (onto) { await tools.on_board!({ what: onto[1] }); return '' }
    if (place) { await tools.place_page!({ page: place[1], ...(place[2] ? { new_folder: place[3] } : { subject: place[3] }) }); return 'Asked.' }
    // "plan A, B, C": reasons and detail by a fixed rule. "plan: end X", "plan: drop A", "plan: drop X from A", "plan: put X in A", "plan: A before B", "plan: add A". "date 2027-03-20", "instead X". "more detail".
    const plan = /^plan ([^:]+)$/i.exec(said), change = /^plan: (.+)$/i.exec(said), date = /^date (\S+)$/i.exec(said), other = /^(?:instead|I now work towards) (.+)$/i.exec(said), level = /^(.+) is (new|some|rusty|solid)$/i.exec(said)
    if (plan) { const [, list, goal] = /^(.+?)(?: for (.+))?$/.exec(plan[1]!)!; plan[1] = list!; await tools.make_plan!({ ...(goal && { towards: goal }), end: `Explain ${plan[1]}`, subjects: plan[1]!.split(', ').map((name, i, all) => ({ name, reason: `number ${i + 1}`, learn: [`what ${name} is for`, `where ${name} goes wrong`], able: `Explain ${name}`, builds_on: i ? [all[i - 1]] : [] })) }); return 'That is a plan.' }
    if (change) { await tools.edit_plan!({ edits: change[1]!.split(' and ').map((c) => { const end = /^end (.+)$/.exec(c), out = /^drop (.+) from (.+)$/.exec(c), put = /^put (.+) in (.+)$/.exec(c), d = /^drop (.+)$/.exec(c), b = /^(.+) before (.+)$/.exec(c), a = /^add (.+)$/.exec(c); return end ? { do: 'end', end: end[1] } : out ? { do: 'remove_idea', subject: out[2], idea: out[1] } : put ? { do: 'add_ideas', subject: put[2], learn: [put[1]] } : d ? { do: 'remove', subject: d[1] } : b ? { do: 'move', subject: b[1], before: b[2] } : { do: 'add', subject: a?.[1] ?? c, reason: 'asked for', learn: [`what ${a?.[1] ?? c} is for`] } }) }); return 'That is changed.' }
    if (/^more detail$/i.test(said)) { await tools.detail_plan!({ end: 'Explain all of it', subjects: (/^THEIR STUDY PLAN: [\s\S]*/m.exec(String(await tools.about_them!({})))?.[0].match(/^\d+\. .+$/gm) ?? []).map((l) => ({ subject: l.replace(/^\d+\. /, ''), learn: ['one more thing'], able: 'Do it' })) }); return 'It has more now.' }
    if (date) { await tools.set_about!({ what: 'by', words: `Exams on ${date[1]}`, date: date[1] }); return 'That is more time.' }
    if (level) return tools.set_about!({ what: 'subject', name: level[1], level: level[2], words: said }).then(() => 'Noted.')
    if (other) { await tools.suggest_change!({ goal: other[1], add: [{ name: 'Experiments', reason: 'they ask for it', learn: ['what a control group is for'], able: 'Plan an experiment' }], move_up: [{ name: 'SQL', reason: 'asked far more' }], take_off: ['Classical ML'] }); return 'Nothing is changed yet.' }
    // Plain wordings of what the tools are for, as the real one would take them.
    const line = readLine(said), topic = line?.topic as string | undefined, learn = /^(?:i want to learn|get me into|let's go deep into) (.+)$/i.exec(said)?.[1], write = /^i would like a written lesson about (.+)$/i.exec(said)?.[1]
    if ((line?.intent === 'teach' || learn) && tools.teach) { const [, what, asking] = /^(.+?)( by asking)?$/.exec(learn ?? topic ?? '') ?? []; await tools.teach({ topic: what, ...(asking && { asking: true }) }); return '' }
    // While it is explained, what they say to steer it goes on with it.
    if (/^(the next part|i know .+ already|smaller please)$/i.test(said)) { await tools.teach!({ topic: 'hashing', further: true }); return '' }
    if ((line?.intent === 'lesson' || write) && tools.make_outline) { await tools.make_outline(lessonOf(String(write ?? topic))); return 'Here it is.' }
    if (line?.do === 'more' && t.slice(t.lastIndexOf('\nMeno: ')).includes('Say “go on”')) { await tools.teach!({ topic: 'this', further: true }); return '' }
    if (line?.do === 'sources' && tools.lesson_sources) return tools.lesson_sources({})
    if ((line?.do === 'test' || line?.do === 'next') && tools.start_test) { await tools.start_test(topic ? { topic } : {}); return '' }
    if (['fair', 'lucky', 'wrong_question'].includes(String(line?.do)) && tools.fix_result) { await tools.fix_result({ what: line!.do }); return '' }
    if ((line?.do === 'draw' || line?.do === 'blank') && tools.draw) { await tools.draw(line.do === 'draw' ? { what: said } : {}); return '' }
    if (line?.do === 'plan' && tools.change_plan) return tools.change_plan({ line: said })
    // "write a lesson on X", "lessons A, B in F", "ten: lessons ...". "in the outline, X" changes it, "take that back" and "write them" do as they say.
    const single = /^write a lesson on (.+)$/i.exec(said), several = /^(?:(\d+): )?(lessons .+ in .+)$/i.exec(said), change_ = /^in the outline, (.+)$/i.exec(said)
    if (single) { const got = await tools.make_outline!(lessonOf(single[1]!)); return got.startsWith('It is beside') ? 'Here it is.' : got.split('\n')[0]! }
    if (several) { const got = await tools.make_outline!({ what: several[2], ...(several[1] && { count: Number(several[1]) }) }); return got.startsWith('It is beside') ? 'Here they are.' : got }
    if (change_) return (await tools.change_outline!({ change: change_[1] })).split('\n')[0]!
    if (/^take that back$/i.test(said) && tools.change_outline) return (await tools.change_outline({ take_back: true })).split('\n')[0]!
    if (/^write them$/i.test(said)) return tools.write_outline!({})
    if (/^show the outline of (.+)$/i.test(said)) { await tools.read_outline!({ lesson: said.slice(20), show: true }); return 'There it is.' }
    if (/^(stop|carry on with) the lessons$/i.test(said)) return tools.lesson_writing!({ do: said.toLowerCase().startsWith('stop') ? 'stop' : 'go_on' })
    // About a quiz: "tell me the answer to 2", "question 3 is wrong", "count 3 after all".
    const tell = /^tell me the answer to (\d+)$/i.exec(said), off = /^question (\d+) is wrong$/i.exec(said), count = /^count (\d+) after all$/i.exec(said)
    if (tell) return tools.quiz_answer!({ question: Number(tell[1]) })
    if (off) return tools.quiz_result!({ question: Number(off[1]), why: 'question_is_wrong' })
    if (count) return tools.quiz_result!({ question: Number(count[1]), why: 'count_it' })
    if (/^quiz me properly$/i.test(said)) { await tools.start_test!({}); return '' }
    // Two things one after the other, of which the second may not be there: "look up Trees".
    const look = /^look up (.+)\?$/i.exec(said)
    if (look) { await tools.search_notebook!({ query: look[1] }); await tools.read_page!({ page: look[1] }); return `This is what there is on ${look[1]}, as far as I can see.` }
    const file = /^look in my files for (.+)\?$/i.exec(said)
    if (file) { await tools.search_folder!({ query: file[1] }); await tools.read_file!({ file: file[1] }); return `This is what the file says on ${file[1]}.` }
    if (/at length\?$/.test(said)) return `${'Really so, and more of it.\n\n'.repeat(80)}That is all of it.`
    return `Pretend answer to: ${said}\n\nThat is all of it.`
  },
  you: (t, tools) => usual.talk(t, tools),
  // Reads lines in fixed words: "i am X", "for X", "by X", "time X", "learn A, B", "A is rusty", "drop A". One question at a time, about the first thing that is open.
  meet: (t) => {
    const tail = t.slice(Math.max(t.lastIndexOf('THEY SAY NOW:'), t.lastIndexOf('THEY PASTED'))), now = inside('person', tail) || inside('paste', tail), edits: object[] = [], paste = /THEY PASTED/.test(t)
    const list = [...between(t, 'LIST:\n', '\n\n').matchAll(/^(\d+)\. (\w+)(?: \(a guess\))?: ([^,\n(]*)/gm)].map((m) => ({ n: Number(m[1]), kind: m[2]!, text: m[3]!.trim() }))
    const open = between(t, 'OPEN: ', '\n').split(', '), done = new Set<string>()
    for (const raw of now.split(/\n|[.;] /)) {
      const l = raw.replace(/^(SAID|GUESS):? ?/, '').trim(), from = /^GUESS/.test(raw) ? { from: 'guess' } : {}
      const add = (slot: string, e: object) => { done.add(slot); edits.push({ do: 'add', ...e, ...from }) }
      const m = (re: RegExp) => re.exec(l)?.[1]?.trim()
      const who = m(/^i am (.+)/i), goal = m(/^for (.+)/i), by = m(/^by (.+)/i), learn = m(/^learn (.+)/i), drop = m(/^drop (.+)/i), level = /^(.+) is (new|some|rusty|solid)$/i.exec(l)
      if (who) add('who', { kind: 'you', text: who })
      if (goal) add('goal', { kind: 'goal', text: goal })
      if (by) add('by', { kind: 'by', text: by, date: /\d{4}-\d\d-\d\d/.exec(by)?.[0] ?? null })
      for (const s of learn?.split(/, | and /) ?? []) add('subjects', { kind: 'subject', text: s })
      const row = (x: string) => list.find((r) => r.kind === 'subject' && r.text.toLowerCase() === x.toLowerCase())
      if (level) { done.add('levels'); const had = row(level[1]!); edits.push(had ? { do: 'change', n: had.n, level: level[2]!.toLowerCase(), words: l } : { do: 'add', kind: 'subject', text: level[1], level: level[2]!.toLowerCase(), words: l, ...from }) }
      if (drop && row(drop)) edits.push({ do: 'remove', n: row(drop)!.n })
    }
    const next = open.find((x) => x && !done.has(x)) ?? null
    return JSON.stringify({ edits, say: paste ? 'So that is what it knows.' : 'So that is that.', about: next, ask: next && next !== '(nothing)' ? `Pretend question about ${next}?` : null, enough: /enough|that's it|done$/i.test(now) })
  },
  draft: (t) => usual.teacher(t),
  teacher: (t) => {
    const move = /MOVE: ([A-Z' ]+)/.exec(t)?.[1]?.trim() ?? ''
    if (move.startsWith('ANSWER') && t.includes('compare')) return 'Side by side:\n\n| Model | cost $c$ |\n| --- | ---: |\n| Ridge | **2** |\n| Lasso | 3 |\n\nTwo things:\n- first\n- second\n\nThat is all.'
    if (move.startsWith('ANSWER') && t.includes('how rows split')) return `Rows go two ways.\n\n\`\`\`diagram\n${JSON.stringify({ op: 'graph', nodes: [{ id: 'a', text: 'Rows' }, { id: 'b', text: 'Training' }, { id: 'c', text: 'Test' }], edges: [{ from: 'a', to: 'b', label: '80%' }, { from: 'a', to: 'c' }] })}\n\`\`\`\n\nThe test rows wait.`
    if (move.startsWith('ANSWER') && t.includes('softmax')) return 'Softmax turns scores \\(z\\) into shares.\n\n\\[\n\\text{softmax}(z_i) =\n\\frac{e^{z_i}}{\\sum_j e^{z_j}}\n\\]\n\nIt costs $5 to $10.'
    if (move.startsWith('START AGAIN') && !t.includes('End with one small question')) return 'A scaler holds two numbers: a mean and a spread.'
    if (move.startsWith('START AGAIN')) return `A scaler holds two numbers.\n\nWhich two?\n===\n${JSON.stringify({ essential: ['a mean and a spread'], wrong: [], askBack: 'What is a mean?', hints: ['Think of an average.', 'And how far apart things are.'], answer: 'A mean and a spread.' })}`
    return `Pretend: ${move.toLowerCase()}.\n\nThat is all of it.`
  },
  // “Teach me”: explained at once. What they say next goes on with it.
  explain: (t) => { const topic = /THE SUBJECT: <topic>(.+)<\/topic>/.exec(t)?.[1] ?? 'this', on = /^SO FAR:[\s\S]*Meno: Starting with/m.test(t); return on ? `Pretend: the next part of ${topic}.` : `Starting with what ${topic} rests on.\n\nPretend: ${topic}, explained.` },
  sorter: (t) => { const e = inside('entry', t); return JSON.stringify({ wonders: wonders(e), as: /OPEN QUESTION:/.test(t) ? 'other' : sortLine(e) ?? (/scaler|box|this/i.test(e) ? 'answer' : /draw|then/i.test(e) ? 'draw' : 'other'), about: null, confidence: 0.9 }) },
  holes: (t) => {
    const ids = [...t.matchAll(/^\{"id":"(\w+)","kind":"(?:rect|ellipse|text|ink)"/gm)].map((m) => m[1]!)
    if (/FIND$/.test(t)) return JSON.stringify({ holes: [{ ask: 'What is the scaler doing?', ids: ids.slice(0, 1) }, { ask: 'What if a row is empty?', ids: ids.slice(1, 2) }] })
    const reply = inside('reply', t), wants = withHole(reply)
    if (wants !== 'reply') return JSON.stringify({ wants, say: '', done: false })
    return JSON.stringify({ wants, say: /nothing/i.test(reply) ? 'Right, it does nothing here.' : 'Not quite.', done: /nothing/i.test(reply) })
  },
  board: async (t, tools = {}) => {
    // "draw Trees from my files" looks there first.
    const from = /^(?:draw|is this) (.+) from my files\??$/i.exec(inside('said', t))?.[1]
    if (from) { await tools.search_folder!({ query: from }); await tools.read_file!({ file: from }) }
    const mode = /^MODE: (\w+)/.exec(t)![1]!
    const items = [...t.matchAll(/^\{"id":.*\}$/gm)].map((m) => JSON.parse(m[0]) as { id: string; kind: string; by: string })
    const theirs = items.filter((i) => i.by === 'you')
    const say = { op: 'say', text: 'A score on the test set.' }
    const out: object[] = mode === 'trace' ? [{ op: 'say', text: 'It goes from left to right.' }, ...theirs.slice(0, 4).map((i, n) => ({ op: 'number', id: i.id, n: n + 1 }))]
      : mode === 'draw' ? [{ op: 'frame', w: 400, h: 80 }, { op: 'box', id: 'a', x: 0, y: 0, w: 140, h: 60, text: 'Scores' }, { op: 'box', id: 'b', x: 240, y: 0, w: 140, h: 60, text: 'Softmax' }, { op: 'arrow', from: 'a', to: 'b' }, ...(theirs[0] ? [{ op: 'delete', id: theirs[0].id }] : []), { op: 'say', text: 'The scores go in here.' }]
      : mode === 'edit' ? [...(theirs[0] ? [{ op: 'edit', id: (theirs.find((i) => i.kind === 'text') ?? theirs[0]).id, text: 'Renamed' }] : [])]
      : [say, ...(theirs[0] ? [{ op: 'delete', id: theirs[0].id }] : [])]
    return out.map((o) => JSON.stringify(o)).join('\n')
  },
  match: () => '{"lesson":null}',
  // Two steps on the subject, and other ones when they go on.
  course: (t) => {
    const topic = inside('topic', t.split('\n\n<learner>')[0]!) || 'this', n = (t.match(/- Picture/g) ?? []).length
    return [{ label: `The heart of ${topic}`, statement: `What ${topic} rests on`, lead: `We begin with what ${topic} rests on.` },
      ...[1, 2].map((i) => ({ prompt: `Picture ${topic}. Step ${n + i} of ${topic}?`, essential: [`point ${n + i}`], extra: [], wrong: [], askBack: 'What do you see?', hints: ['Look at one part.', 'Look at the other part.'], answer: `It is point ${n + i}.` }))].map((x) => JSON.stringify(x)).join('\n')
  },
  chain: () => [
    { label: 'Dropout', statement: 'Dropout switches off random units while training', lead: 'Let’s work it out.' },
    { prompt: 'What does a unit learn to lean on?', essential: ['its neighbours'], extra: [], wrong: [], askBack: 'What is a unit?', hints: ['Look at one unit.', 'Look at the others.'], answer: 'It leans on its neighbours.' },
    { prompt: 'So what does switching some off do?', essential: ['stops them leaning on each other'], extra: [], wrong: [], askBack: 'What is left?', hints: ['One is gone.', 'Two are gone.'], answer: 'It stops them leaning on each other.' },
  ].map((x) => JSON.stringify(x)).join('\n'),
}
export const scripted = (script: Script = {}, slow = 0): Backend => (_model, system, role, tools = []) => ({
  ask: async (text, onText, _image, onDid, rec) => {
    let n = 0, before = ''
    const w = wire(rec, system.length + text.length)
    // Words that come before a tool is used.
    const say = async ({ text: t }: Record<string, unknown>) => { before += `${String(t)}\n\n`; w.text(`${String(t)}\n\n`); onText(`${String(t)}\n\n`); return '' }
    // Each use of a tool is told the way the real one tells it.
    const watched = (t: Tool) => async (given: Record<string, unknown>) => {
      const id = `${t.name}${++n}`
      let state: 'done' | 'failed' = 'done'
      onDid?.({ id, name: t.name, state: 'on' })
      onDid?.({ id, name: t.name, given, state: 'on' })
      w.tool(id, t.name, given)
      if (slow) await new Promise((r) => setTimeout(r, slow * 12))
      const got = await t.run(given, () => { state = 'failed' })
      w.result(id, got, state !== 'done')
      onDid?.({ id, state })
      return got
    }
    const out = await (script[role] ?? usual[role])(text, Object.fromEntries([['say', say], ...tools.map((t) => [t.name, watched(t)] as const)]))
    if (out instanceof Error) throw out
    for (const piece of out.match(/[\s\S]{1,12}/g) ?? []) { if (slow) await new Promise((r) => setTimeout(r, slow)); w.text(piece); onText(piece) }
    w.end()
    return before + out
  },
  clear: async () => {},
  close: () => {},
})
/** What the browser tests run on. A few words in the box make the models misbehave. */
export const pretend: Backend = (m, s, role, tools) => {
  const line = scripted({}, 25)(m, s, role, tools)
  return { ...line, ask: async (text, onText, image, onDid, rec) => {
    if (text.includes('OFFLINE')) throw new ModelError('offline')
    if (text.includes('OVERLOADED') && role === 'talk') for (const n of [1, 2]) { await new Promise((r) => setTimeout(r, 400)); retried(rec, n, 300 * n); await new Promise((r) => setTimeout(r, 300 * n)) }
    if (text.includes('LIMIT')) refused(rec)
    if (text.includes('LIMIT')) throw new ModelError('limit', undefined, Date.now() + 3600_000)
    if (text.includes('SLOWLY')) await new Promise((r) => setTimeout(r, 1500))
    if (/pondering/i.test(text) && (role === 'outliner' || role === 'course' || role === 'explain')) await new Promise((r) => setTimeout(r, 7000))
    // An answer that takes a while to write, about ten seconds.
    if (role === 'talk' && /at great length/i.test(inside('person', text.slice(text.lastIndexOf('THEY SAY NOW:'))))) return scripted({ talk: () => `${'A long story goes on and on. '.repeat(170)}The end.` }, 25)(m, s, role, tools).ask(text, onText, image, onDid, rec)
    return line.ask(text, onText, image, onDid, rec)
  } }
}

/** Hours later, when a test has written so many into `later` in its home folder. */
export const clock = (): number => { const f = path.join(process.env.MENO_HOME ?? '', 'later'); return Date.now() + (process.env.MENO_HOME && fs.existsSync(f) ? Number(fs.readFileSync(f, 'utf8')) * 3600_000 : 0) }
/** Nothing is opened on this Mac. What would have been is written down, for the test to look at. */
export const shown = async (args: string[]): Promise<void> => { const home = process.env.MENO_HOME; if (home) { fs.mkdirSync(home, { recursive: true }); fs.appendFileSync(path.join(home, 'shown'), `${JSON.stringify(args)}\n`) } }
