/** Works out a formula of one variable, such as `130 - 0.004*(x-210)^2`, for the graphs of a question. Nothing in it can run. */
const FUNCS: Record<string, (...a: number[]) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, exp: Math.exp, ln: Math.log, log: Math.log, log2: Math.log2, log10: Math.log10, sqrt: Math.sqrt, abs: Math.abs, tanh: Math.tanh,
  min: Math.min, max: Math.max, step: (v) => (v >= 0 ? 1 : 0),
}
const NAMES: Record<string, number> = { pi: Math.PI, e: Math.E }
type Run = (x: number) => number
/** Null when it cannot be read. */
export function formula(text: string): Run | null {
  if (text.length > 300) return null
  const all = text.replace(/\*\*/g, '^').match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|[a-z]\w*|[-+*/^(),]|\S/gi) ?? []
  let i = 0, deep = 0
  const eat = (t: string) => { if (all[i] !== t) return false; i++; return true }
  const sum = (): Run => { if (++deep > 60) throw new Error('too deep'); let a = product(); for (;;) { const plus = eat('+'); if (!plus && !eat('-')) { deep--; return a } const l = a, r = product(); a = plus ? (x) => l(x) + r(x) : (x) => l(x) - r(x) } }
  const product = (): Run => { let a = signed(); for (;;) { const times = eat('*'); if (!times && !eat('/')) return a; const l = a, r = signed(); a = times ? (x) => l(x) * r(x) : (x) => l(x) / r(x) } }
  const signed = (): Run => { if (++deep > 60) throw new Error('too deep'); const minus = eat('-'); if (!minus && !eat('+')) { deep--; return power() } const a = signed(); deep--; return minus ? (x) => -a(x) : a }
  const power = (): Run => { const a = one(); if (!eat('^')) return a; const b = signed(); return (x) => a(x) ** b(x) }
  const one = (): Run => {
    const t = all[i++]
    if (t === undefined) throw new Error('it ends too soon')
    if (t === '(') { const a = sum(); if (!eat(')')) throw new Error('not closed'); return a }
    if (/^[\d.]/.test(t)) { const n = Number(t); if (!Number.isFinite(n)) throw new Error(t); return () => n }
    if (t === 'x') return (x) => x
    if (Object.hasOwn(NAMES, t)) { const n = NAMES[t]!; return () => n }
    const f = Object.hasOwn(FUNCS, t) ? FUNCS[t]! : null
    if (!f || !eat('(')) throw new Error(t)
    const a = [sum()]
    while (eat(',')) a.push(sum())
    if (!eat(')')) throw new Error('not closed')
    return (x) => f(...a.map((g) => g(x)))
  }
  try { const run = sum(); return i === all.length ? run : null } catch { return null }
}
