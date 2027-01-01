/** A throwaway Meno with a made-up notebook and replies written by hand, only for the pictures in the docs. No model is called and no real note is read. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createServer } from '../../server/http.ts'
import { Files } from '../../server/learn/files.ts'
import { Gateway } from '../../server/learn/gateway.ts'
import { Tutor } from '../../server/learn/tutor.ts'
import { Store } from '../../server/store.ts'
import { scripted, type Script } from '../../tests/pretend.ts'
import { pretendMaker } from '../../tests/pretendLessons.ts'
import { world } from '../../tests/world.ts'

const said = (t: string) => /<person>([^<]*)<\/person>\s*$/.exec(t)?.[1] ?? ''
const ops = (...o: object[]) => o.map((x) => JSON.stringify(x)).join('\n')
const TREE = `No. A tree only asks which side of a cut a row falls on, such as “is salary above 40k?”. Scaling moves the numbers but keeps their order, so the same rows land on the same sides.

| Model | Needs scaling | Why |
| --- | --- | --- |
| Decision tree | No | Only the order counts |
| Random forest | No | It is many trees |
| Nearest neighbours | Yes | Distance adds the columns up |
| Neural network | Yes | Large inputs swamp the small ones |

If you mix models, scale anyway. It does the trees no harm.`
const script: Script = {
  talk: async (t, tools = {}) => {
    const s = said(t)
    if (/tree/i.test(s)) return TREE
    if (/internet/i.test(s)) { await tools.make_outline!({ what: s, count: 5 }); return 'Five lessons, from names to caches. Each one goes through the same five parts.' }
    if (/^draw/i.test(s)) { await tools.draw!({ what: s }); return '' }
    if (/understand machine learning|working towards/i.test(s)) {
      const row = (name: string, reason: string, learn: string[], able: string, builds_on: string[] = []) => ({ name, reason, learn, able, builds_on })
      await tools.make_plan!({ towards: 'Understand machine learning', end: 'Build a small machine learning project and explain each choice in it', subjects: [
        row('Scaling', 'Most models need it before anything else', ['why some models need it', 'why it is learned from the training rows only'], 'Prepare data without leaking the test set'),
        row('Missing values', 'Real data always has gaps', ['why a value is missing', 'when to fill it in'], 'Pick a way to fill gaps and say why', ['Scaling']),
        row('Trees', 'The usual first model for tables', ['what a cut asks', 'why depth overfits'], 'Say when a tree is the right choice', ['Missing values']),
        row('Gradient descent', 'Neural networks rest on it', ['what a step does', 'how to pick a step size'], 'Read a loss curve and fix the step size', ['Scaling']),
        row('Neural networks', 'They do what simpler models cannot', ['what a layer adds', 'why depth helps'], 'Sketch a small network and train it', ['Gradient descent']),
        row('Judging a model', 'It tells you whether any of it worked', ['which score to trust', 'what a validation set is for'], 'Choose a score and explain it', ['Trees', 'Neural networks']),
      ] })
      return 'Here is a plan in six subjects. Tell me what to change, or press Start.'
    }
    if (/a wall save/i.test(s)) return 'The text says a tenth to a fifth of the power in the first year. Most of it comes from slower fans.'
    if (/test data/i.test(s)) return 'Yes, but with the numbers you learned from the training rows. Use the same average and the same spread on the test rows.\n\nIf you work them out again on the test rows, your score says less about data the model has never seen.'
    return 'Ask me anything about it.'
  },
  reader: () => 'The racks end up breathing their own exhaust. The air that comes in is already warm, so the fans spin faster, but faster air that is still warm cools very little.',
  namer: (t) => JSON.stringify({ name: /test data/i.test(t) ? 'Scaling the test data' : /tree/i.test(t) ? 'Do trees need scaling' : /internet/i.test(t) ? 'How the internet works' : /understand machine/i.test(t) ? 'Machine learning plan' : 'How a request travels' }),
  outliner: () => {
    const DNS = { goal: 'Explain how a name such as example.com turns into an address, and why it is usually instant', depth: 'Fully: who is asked, in which order, and what is remembered. Only named: signed answers', example: 'Looking up example.com for the first time, and again a minute later', builds: '', leaves: 'How the connection is made once the address is known, which is in Connections' }
    const parts = ['The problem', 'How it works', 'A worked example', 'What goes wrong', 'Limits']
    const row = (name: string, group: string, line: string, covers: string[] = []) => ({ name, group, line, ...(covers.length && DNS), covers: Object.fromEntries(parts.map((p, i) => [p, { text: covers[i] ?? line, points: covers.length ? [covers[i]!] : [] }])) })
    return JSON.stringify({ title: 'How the internet works', one: false, kind: 'lesson', field: 'Networks', parts, rows: [
      row('Names and addresses', 'Getting there', 'How example.com becomes an address', ['People remember names, machines need numbers', 'Root, top level, then the server that knows', 'example.com, asked twice', 'A change that takes hours to show', 'What a name does not tell you']),
      row('Connections', 'Getting there', 'Packets that get lost, and how they still arrive in order'), row('Encryption', 'Staying private', 'How two strangers agree on a secret in public'), row('Requests', 'Fetching a page', 'What a browser asks for and what comes back'), row('Caches', 'Fetching a page', 'Why the second visit is faster'),
    ], left_out: [{ name: 'Wi-Fi' }, { name: 'Email' }] })
  },
  sorter: (t) => JSON.stringify({ wonders: false, as: /draw/i.test(t.slice(-300)) ? 'draw' : 'answer', about: null, confidence: 0.95 }),
  board: (t) => (/^MODE: draw/.test(t)
    ? ops({ op: 'graph', dir: 'right', nodes: [{ id: 'b', text: 'Browser' }, { id: 's', text: 'Server' }, { id: 'c', text: 'Cache' }, { id: 'd', text: 'Database' }], edges: [{ from: 'b', to: 's', label: 'asks' }, { from: 's', to: 'c', label: 'looks first' }, { from: 'c', to: 'd', label: 'if it is missing' }] }, { op: 'say', text: 'The server looks in the cache first. Only what is missing there goes on to the database.' })
    : /half lit/.test(t) ? ops({ op: 'say', text: 'Good. Now turn that around. Which half is lit when we see no Moon at all?' })
    : ops({ op: 'say', text: 'It throws out whatever was used longest ago. The next time someone asks for that, the server has to go back to the database.' })),
  sitting: (t) => { const at = (w: string) => Number(new RegExp(`^(\\d+)\\. .*${w}`, 'm').exec(t)?.[1] ?? 0), some = (w: string, line: string) => (at(w) ? [{ message: at(w), line }] : []); return JSON.stringify({ notes: [], pdf: {
    asked: [...some('Cold air comes up', 'why the floor has holes in it'), ...some('warm air is drawn in', 'why warm air gets drawn in again'), ...some('cube of the speed', 'why half the speed saves so much'), ...some('colder room', 'whether a colder room would fix it')],
    lines: [...SAYS.filter((l) => t.includes(`\nPage ${l[2]}:`)).map(([kind, line, page]) => ({ kind, line, page, quote: '' })), ...(at('the mixing') ? [{ kind: 'clicked', line: 'The mixing is the problem, not the temperature', message: at('the mixing'), quote: 'it is the mixing' }] : [])],
  } }) },
  meet: () => JSON.stringify({ edits: [
    { do: 'add', kind: 'you', text: 'Teaches biology, writes a little Python' }, { do: 'add', kind: 'teach', text: 'Learns best from worked examples' },
    { do: 'add', kind: 'goal', text: 'Understand machine learning' }, { do: 'add', kind: 'subject', text: 'Statistics', level: 'rusty', words: 'did it years ago' }, { do: 'add', kind: 'subject', text: 'Neural networks', level: 'new' },
  ], say: 'So you teach biology and want to understand machine learning, and statistics is rusty.', about: 'by', ask: 'Is there a date you’re working towards?', enough: false }),
}
// The same every time, so that a picture only changes when Meno does.
let seed = 7
Math.random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
/** A lesson with what a lesson has: a term, a figure, and sentences that rest on a page on the web. */
async function scaling(store: Store): Promise<void> {
  const chart = { title: 'How far apart two people are', x: 'Column', y: 'Difference', bars: [{ name: 'Age', value: 30 }, { name: 'Salary', value: 2000 }], notes: 'Thirty years of age hardly count next to a small gap in salary' }
  const usual = 'The usual way is to take away the column’s average and divide by its spread.', also = 'Fit the scaler on the training rows only.'
  const markdown = `## The idea\n\nA model that measures how far apart two people are hears only the biggest numbers. **Scaling** puts every column on a similar range, so each one gets a say.\n\n\`\`\`plot\n${JSON.stringify(chart)}\n\`\`\`\n\n${usual} Most values then land between −2 and 2.\n\n## Where people trip\n\n${also} The test rows use the same two numbers.`
  const page = await store.createPage('Scaling', null, { lesson: true })
  await store.submit(page, { kind: 'publish_lesson', version: 1, markdown, previous: null })
  await new Files(store, Date.now).putLesson(page, (l) => ({ ...l, topic: 'scaling', version: 1, status: 'review', made: true, markdown, region: 1, madeBy: { weighed: true },
    sources: [{ id: 's1', url: 'https://scikit-learn.org/stable/modules/preprocessing.html', title: 'Preprocessing data, scikit-learn', kind: 'primary', text: '', fetched: '2026-12-25' }],
    proofs: [['The idea', usual], ['Where people trip', also]].map(([where, text]) => ({ in: where, text, source: 's1', quotes: ['q'], step: '', wrong: false })) }) as never)
}
/** A made-up book, and what is kept of the pages they asked about. */
const SAYS: [string, string, number][] = [
  ['book', 'Cold air comes up through the floor and is drawn in at the front of each rack', 14], ['term', 'Hot aisle: the side where the racks blow out', 14],
  ['book', 'Without a wall between the aisles, warm air is drawn in again', 17],
  ['book', 'A fan at half speed needs only about an eighth of the power', 30],
]
async function rooms(tutor: Tutor): Promise<void> {
  const text = (n: number) => `Page ${n} of the book about server rooms goes on about air, racks and fans, and has words of its own such as number ${n * 7} and ${n * 13}.`
  const pages = Array.from({ length: 60 }, (_, i) => ({ n: i + 1, text: text(i + 1) }))
  tutor.pdfs.from = async () => ({ read: true, of: 60, to: 60, pages })
  tutor.jots.sitting = 0
  await tutor.books.use(true)
  const ask = async (page: number, quote: string) => { let chat = ''; await tutor.highlighted({ quote, name: 'Server rooms.pdf', path: '/tmp/Server rooms.pdf', page, near: [pages[page - 1]!] }, (e) => { if (e.type === 'chat') chat = e.page }); return chat }
  await ask(14, 'Cold air comes up through the floor')
  const chat = await ask(17, 'warm air is drawn in again')
  await tutor.box(chat, 'So a colder room fixes it?', () => {})
  await tutor.box(chat, 'Ah, it is the mixing, not the temperature', () => {})
  await ask(30, 'the power grows with the cube of the speed')
  for (let i = 0; i < 8; i++) { await new Promise((r) => setTimeout(r, 60)); await tutor.idle() }
}
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'meno-shots-')), first = process.env.FIRST === '1'
const store = await Store.open(root)
if (process.env.LESSON) { await store.change((db) => db.run("delete from setting where key = 'first'")); await scaling(store) }
else if (!first) {
  await store.change((db) => db.run("delete from setting where key = 'first'"))
  let clock = Date.now()
  const files = new Files(store, () => clock)
  await world(store, files, () => clock, (t) => { clock = t })
}
const tutor = new Tutor(store, new Gateway(scripted(script, 0)), Date.now, { ...pretendMaker({}, 40), settings: () => ({ ...pretendMaker({}).settings(), route: 'login' }) }, `${root}.home`, async () => {}, null)
await tutor.settle()
if (process.env.PDF) await rooms(tutor)
if (first) await tutor.notes.fresh.adopt()
const { server } = createServer(store, tutor, { dist: process.env.DIST! })
server.listen(0, '127.0.0.1', () => console.log(`ready ${(server.address() as { port: number }).port}`))
// Never left running when the one that began it is gone.
process.stdin.on('end', () => process.kill(process.pid, 'SIGTERM')).resume()
process.on('SIGTERM', () => { server.closeAllConnections(); void tutor.close().then(() => store.close()).then(() => { fs.rmSync(root, { recursive: true, force: true }); process.exit(0) }) })
