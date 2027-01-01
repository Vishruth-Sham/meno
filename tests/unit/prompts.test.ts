import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import ts from 'typescript'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ROLES } from '../../server/learn/gateway.ts'
import { PLAIN } from '../../server/learn/prompts.ts'
import { SHAPE } from '../../server/promptShape.ts'
import { guide, stale, wanting } from '../../scripts/guide.ts'
import { JOBS, MODELS, PRICES } from '../../server/settings.ts'
import { PROMPTS, blanksIn, copyOf, fill, load, misfit, prompt, readPrompt, type PromptName } from '../../server/prompts.ts'

const SERVER = path.join(PROMPTS, '../server')
const names = Object.keys(SHAPE) as PromptName[]
const raw = (n: string) => fs.readFileSync(path.join(PROMPTS, `${n}.md`), 'utf8')
const code = fs.readdirSync(SERVER, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && f !== 'promptShape.ts').map((f) => ({ f, tree: ts.createSourceFile(f, fs.readFileSync(path.join(SERVER, f), 'utf8'), ts.ScriptTarget.Latest, true) }))
const each = (n: ts.Node, see: (n: ts.Node) => void): void => { see(n); ts.forEachChild(n, (c) => each(c, see)) }

describe('the files in prompts/', () => {
  it('are all known to the code, with the pieces and blanks they have', () => {
    const there = fs.readdirSync(PROMPTS, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.md') && f.includes(path.sep) && !f.startsWith('examples')).map((f) => f.slice(0, -3).split(path.sep).join('/')).sort()
    expect(there, 'after adding or taking away a file: npm run prompts').toEqual([...names].sort())
    for (const n of names) expect(misfit(n, readPrompt(raw(n)).pieces), `${n}. When the code changed with it: npm run prompts`).toBeNull()
  })
  it('say for people what each one is for, when it runs, and what fills each blank', () => {
    const jobs = new Set([...Object.keys(ROLES), 'search', 'review', 'final', 'part', 'all', 'none'])
    for (const n of names) {
      const { title, head, blanks, pieces } = readPrompt(raw(n)), used = new Set(Object.values(pieces).flatMap(blanksIn))
      expect(title && head.does && head.when, n).toBeTruthy()
      expect(jobs.has(head.job), `${n}: ${head.job}`).toBe(true)
      expect(Object.keys(blanks).sort(), n).toEqual([...used].sort())
    }
  })
  it('have a guide that is up to date, and an example of every whole prompt', () => {
    expect(raw('README') === guide(), 'after a change of a head, a blank or a setting: npm run prompts').toBe(true)
    // While the calls are being written down for new examples, the old ones may be out of date.
    if (!process.env.MENO_RECORD) expect([...stale(), ...wanting()], 'npm run prompts -- examples').toEqual([])
  })
  it('hold no piece that nothing uses', () => {
    const said = new Map<string, Set<string>>()
    for (const { tree } of code) {
      const by = new Map<string, string>()
      each(tree, (n) => { if (ts.isVariableDeclaration(n) && n.initializer && ts.isCallExpression(n.initializer) && n.initializer.expression.getText() === 'prompt') by.set(n.name.getText(), (n.initializer.arguments[0] as ts.StringLiteral).text) })
      each(tree, (n) => {
        if (!ts.isCallExpression(n) || !n.arguments[0]) return
        const file = by.get(n.expression.getText()) ?? (ts.isCallExpression(n.expression) && n.expression.expression.getText() === 'prompt' ? (n.expression.arguments[0] as ts.StringLiteral).text : null)
        if (file) each(n.arguments[0], (x) => { if (ts.isStringLiteral(x)) said.set(file, (said.get(file) ?? new Set()).add(x.text)) })
      })
    }
    for (const n of names) expect(Object.keys(SHAPE[n]).filter((p) => !said.get(n)?.has(p)), n).toEqual([])
  })
})

describe('the code', () => {
  it('gives an outline time to think, and the chat that waits for it longer still', () => { expect(JOBS.outliner).toMatchObject({ size: 'big', effort: 'high' }); expect(JOBS.talk.ms).toBeGreaterThan(JOBS.outliner.ms) })
  it('names the models in one place', () => {
    const named = code.filter(({ f, tree }) => f !== 'settings.ts' && /claude-(opus|sonnet|haiku|fable)/.test(tree.text)).map((x) => x.f)
    expect(named).toEqual([])
    for (const id of Object.values(MODELS)) expect(PRICES.models[id], id).toBeDefined()
  })
  /** Programs, and pages that come with the app. */
  const APART = new Set(['db.ts', 'lessons/run.ts', 'reading/preview.ts', 'learn/samples.ts'])
  /** Said to the person, and never to a model. */
  const SHOWN = ['Say it for one small example of your own. What happens there, step by step?', '? Say it again with its name.']
  it('holds no words for Claude of its own', () => {
    const found: string[] = []
    for (const { f, tree } of code) if (!APART.has(f.split(path.sep).join('/'))) each(tree, (n) => {
      if (ts.isPropertyAssignment(n) && ['system', 'says', 'description'].includes(n.name.getText()) && (ts.isStringLiteralLike(n.initializer) || ts.isTemplateExpression(n.initializer)) && /[a-z] [a-z]/.test(n.initializer.getText())) found.push(`${f}: ${n.getText().slice(0, 100)}`)
      if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'describe' && n.arguments[0] && ts.isStringLiteralLike(n.arguments[0])) found.push(`${f}: ${n.arguments[0].text.slice(0, 100)}`)
      if (!ts.isStringLiteralLike(n) && !ts.isTemplateHead(n) && !ts.isTemplateMiddle(n) && !ts.isTemplateTail(n)) return
      const t = n.text
      // A heading over a part of a message, or words that tell somebody how to go about it.
      if (!SHOWN.includes(t) && (/(^|\n)[A-Z][A-Z ,]{7,}[^\n]{0,80}:\n/.test(t) || (t.split(/\s+/).length > 45 && t.includes('. ')) || /\b(You are Meno|JSON object|Write nothing|Return one|Do not (say|list|use|ask)|Say (it|so|plainly|in)\b)/.test(t))) found.push(`${f}:${tree.getLineAndCharacterOfPosition(n.getStart()).line + 1}: ${t.slice(0, 140)}`)
    })
    expect(found).toEqual([])
  })
  it('takes what a tool of Chat is for, and why it cannot do something, from a prompt', () => {
    const found: string[] = [], said = (n?: ts.Node): boolean => !!n && (ts.isConditionalExpression(n) ? said(n.whenTrue) || said(n.whenFalse) : ts.isStringLiteralLike(n) || (ts.isTemplateExpression(n) && /[a-z]{2,} [a-z]{2,}/.test([n.head, ...n.templateSpans.map((s) => s.literal)].map((x) => x.text).join('|'))))
    for (const { f, tree } of code.filter((x) => /^(chat|know)[\\/]/.test(x.f))) each(tree, (n) => {
      if (ts.isNewExpression(n) && n.expression.getText() === 'No' && said(n.arguments?.[0])) found.push(`${f}: ${n.getText().slice(0, 100)}`)
      if (ts.isCallExpression(n) && n.expression.getText() === 'add' && said(n.arguments[1])) found.push(`${f}: ${n.getText().slice(0, 100)}`)
    })
    expect(found).toEqual([])
  })
  it('adds no sentence of its own to a prompt', () => {
    const found: string[] = [], NEVER_TOLD = Object.values(PLAIN)
    for (const { f, tree } of code.filter((x) => /(^|[\\/])prompts\.ts$/.test(x.f) && x.f !== 'prompts.ts')) each(tree, (n) => {
      if (!ts.isStringLiteralLike(n) && !ts.isTemplateHead(n) && !ts.isTemplateMiddle(n) && !ts.isTemplateTail(n)) return
      if (ts.isCallExpression(n.parent) || ts.isImportDeclaration(n.parent)) return
      if (/[A-Z][a-z]* [^.?]*[a-z] [^.?]*[.?](\s|$)/.test(n.text) && !(NEVER_TOLD as string[]).includes(n.text)) found.push(`${f}: ${n.text}`)
    })
    expect(found).toEqual([])
  })
})

describe('reading a prompt', () => {
  let dir = '', copy = ''
  const one = 'chat/name-a-chat', way = () => path.join(dir, `${one}.md`)
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prompts-')); copy = path.join(dir, 'copy.json'); fs.mkdirSync(path.join(dir, 'chat')); vi.spyOn(console, 'error').mockImplementation(() => {}) })
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); vi.restoreAllMocks() })

  it('fills each blank once, and never one that a person wrote', () => {
    expect(fill('{{a}} and {{b}}', { a: '{{b}} $& $1', b: 2 })).toBe('{{b}} $& $1 and 2')
    expect(() => fill('{{a}}')).toThrow('Nothing fills {{a}}')
    expect(prompt('chat/message')('they say now', { words: '{{words}}' })).toBe('THEY SAY NOW:\n{{words}}')
  })
  it('takes what stands in the file, whatever its line ends', () => {
    fs.writeFileSync(way(), '# X\r\n\r\n---- instructions ----\r\nName it.\r\n\r\nNow.  \r\n')
    expect(load(one, dir, copy)).toEqual({ instructions: 'Name it.\n\nNow.' })
    expect(console.error).not.toHaveBeenCalled()
  })
  it('goes on with the copy from when the app was built when a file is broken or gone, and says so', () => {
    fs.writeFileSync(copy, JSON.stringify({ [one]: { instructions: 'The copy.' } }))
    for (const bad of [null, '', '# X\n---- instruction ----\nName it.', '# X\n---- instructions ----\n', '# X\n---- instructions ----\nName {{it}}.', '# X\n---- instructions ----\nName {{ It }}.', '# X\n---- instructions ----\na\n---- instructions ----\nb', '# X\n---- instructions ----\na\n---- more ----\nb']) {
      if (bad === null) fs.rmSync(way(), { force: true }); else fs.writeFileSync(way(), bad)
      expect(load(one, dir, copy)).toEqual({ instructions: 'The copy.' })
    }
    expect(console.error).toHaveBeenCalledTimes(8)
  })
  it('stops when there is no copy either, and names the file', () => { expect(() => load(one, dir, copy)).toThrow('prompts/chat/name-a-chat.md cannot be used') })
  it('makes a copy that fits', () => { const all = JSON.parse(copyOf()) as Record<string, Record<string, string>>; for (const n of names) expect(misfit(n, all[n]!)).toBeNull() })
})
