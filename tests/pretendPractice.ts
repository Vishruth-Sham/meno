/** Who writes and who checks the questions of Practice, by fixed rules. A few words in the name of the topic make them misbehave. */
const DOTS = [[1, 1], [2, 3], [3, 3.2], [4, 5], [5, 4.500], [6, 5.6], [7, 5], [8, 5.400]]
const right = 'With no effect, data at least this extreme would turn up 3% of the time'
/** One of each form, and what is right in it. */
export const SAMPLES: Record<string, object> = {
  graphs: { ask: 'The same eight points, fitted three ways. Which fit would change the most if you collected eight new points?', x: 'size', y: 'price', from: 1, to: 8, options: [{ dots: DOTS, curves: [{ f: '1.6 + 0.55*x' }] }, { dots: DOTS, curves: [{ f: '6 - 6*exp(-x/3)' }] }, { dots: DOTS, curves: [{ at: DOTS }] }], ok: 3, why: 'It goes through every point, noise included, so new noise gives a new shape.' },
  chart: { ask: 'Click where you would stop making the model more flexible.', x: 'more flexible', y: 'error', from: 0, to: 10, curves: [{ name: 'error on new data', f: '3 + 0.25*(x-4)^2' }, { name: 'training error', f: '7*exp(-x/3)' }], band: [3, 5], why: 'Past this point training error still falls, but the error on new data goes up.' },
  sort: { ask: 'Does each of these raise or lower variance?', sides: ['Raises', 'Lowers'], rows: [{ text: 'More training data', side: 2 }, { text: 'A deeper tree', side: 1 }, { text: 'A stronger L2 penalty', side: 2 }], why: 'A deeper tree can follow noise. The other two make each point matter less.' },
  code: { ask: 'One line makes the test score look better than it should. Which one?', lines: ['scaler = StandardScaler().fit(X)', 'X_train, X_test, y_train, y_test = train_test_split(X, y)', 'model = Ridge().fit(scaler.transform(X_train), y_train)', 'model.score(scaler.transform(X_test), y_test)'], ok: 1, why: 'The scaler has seen the test rows. Split first, then fit it on the training rows only.' },
  write: { ask: 'Averaging many deep trees lowers variance and leaves bias about the same. Explain both halves.', points: ['The trees make different errors, and averaging cancels part of them', 'Each tree is wrong in the same direction on average, so the average keeps that bias'], why: 'Their errors differ, so they partly cancel. What they all get wrong stays.' },
  pick: { ask: 'A test gives p = 0.03. Which of these does that say?', options: ['There is a 3% chance that there is no effect', right, 'The result would repeat 97% of the time'], ok: 2, why: 'It is about the data if there were no effect, not about whether there is one.' },
}
const FORMS = Object.keys(SAMPLES)

export const maker = (t: string): string => {
  const topic = /TOPIC: <topic>([\s\S]*?)<\/topic>/.exec(t)?.[1] ?? '', known = [...(t.split('KNOWN IDEAS:\n')[1]?.split('\n\n')[0] ?? '').matchAll(/^(\d+)\. (.*?): /gm)]
  if (/^asdf/i.test(topic)) return '{"parts":[]}'
  const first = /list them as parts: ([\d, ]+)\./.exec(t)?.[1]?.split(', ').map(Number) ?? [], wants = [...(t.split('PARTS:\n')[1]?.split('\n\n')[0] ?? '').matchAll(/^(\d+)\. (.*)$/gm)]
  const all = wants.length ? wants.map((m) => ({ n: Number(m[1]), only: m[2]!.includes(' Only "write"'), not: / Not "(\w+)"/.exec(m[2]!)?.[1] })) : Array.from({ length: 5 }, (_, i) => ({ n: i + 1, only: false, not: undefined }))
  const turn = /^choosing/i.test(topic) ? 3 : 0, none = t.includes('They want no pictures'), used = new Set<string>()
  const lines = all.map((w, i) => {
    const can = [...FORMS.slice((i + turn) % FORMS.length), ...FORMS].filter((f) => f !== w.not && !(none && ['graphs', 'chart'].includes(f)) && (f !== 'write' || !used.has(f)) && (!w.only || ['write', 'chart'].includes(f)))
    const form = can.find((f) => !used.has(f)) ?? can[0]!
    used.add(form)
    return JSON.stringify({ part: w.n, form, ...SAMPLES[form] })
  })
  if (wants.length) return lines.join('\n')
  const parts = [...first.map((idea) => ({ idea })), ...(/sees what it knows/i.test(topic) && known[0] ? [{ idea: Number(known[0][1]) }] : []), ...Array.from({ length: 7 }, (_, i) => ({ label: `Part ${i + 1} of ${topic}`, statement: `What part ${i + 1} of ${topic} says` }))]
  return [JSON.stringify({ parts }), ...lines].join('\n')
}
/** Knows what is right by the words of the question. */
export const checker = (t: string): string => {
  const all = t.split('\n').slice(1).map((l) => JSON.parse(l) as { n: number; form: string; statements?: string[]; graphs?: { curves?: { at?: unknown }[] }[]; rows?: string[] })
  return JSON.stringify({ answers: all.map((q) => ({ n: q.n, fit: true, answer: q.form === 'graphs' ? q.graphs!.findIndex((g) => g.curves?.[0]?.at) + 1 : q.form === 'pick' ? q.statements!.indexOf(right) + 1 : q.form === 'chart' ? 4 : q.form === 'sort' ? q.rows!.map((r) => (r === 'A deeper tree' ? 1 : 2)) : q.form === 'code' ? 1 : null })) })
}
