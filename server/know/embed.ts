/** The model that search by meaning goes by. It is fetched once, checked, and runs on this Mac: nothing that is searched leaves it. */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { Worker } from 'node:worker_threads'

export const SIZE = 256
export type Embedder = {
  /** By this name it is known which numbers can be compared. */
  readonly model: string
  /** Everything it needs is here. */
  has(): boolean
  /** Fetches what is missing. */
  get(signal: AbortSignal): Promise<void>
  /** `asks`: these are looked for. Otherwise they are what is found. */
  embed(texts: string[]): Promise<Float32Array[]>
  close(): Promise<void>
}
export const asQuery = (t: string): string => `task: search result | query: ${t}`
export const asText = (title: string, t: string): string => `title: ${title || 'none'} | text: ${t}`

const FROM = 'https://huggingface.co/onnx-community/embeddinggemma-300m-ONNX/resolve/5090578d9565bb06545b4552f76e6bc2c93e4a66'
/** What it is made of, with what each has to add up to, so that nothing else is ever run. */
const FILES = [
  { name: 'tokenizer_config.json', at: 'tokenizer_config.json', sum: '3ca953eea6c3c9fcda9cf3df22949ff18b216f7c74bd6459230f3f1013953f3a' },
  { name: 'tokenizer.json', at: 'tokenizer.json', sum: '4dda02faaf32bc91031dc8c88457ac272b00c1016cc679757d1c441b248b9c47' },
  { name: 'model_q4.onnx', at: 'onnx/model_q4.onnx', sum: 'ad1dfee81a70f7944b9b9d1cc6e48075b832881cf33fab2f2b248be78f3f0043' },
  { name: 'model_q4.onnx_data', at: 'onnx/model_q4.onnx_data', sum: '599962c3143b040de2dd05e5975be3e9091dd067cacc6a8f7186e3203bab9e02' },
]
/** It takes half a gigabyte while it is there, so it goes when nobody needs it. */
const REST = 5 * 60_000

/** After so long without a byte it is tried again later. */
const STILL = 60_000
const sumOf = async (file: string): Promise<string> => { const sum = createHash('sha256'); for await (const b of fs.createReadStream(file)) sum.update(b as Buffer); return sum.digest('hex') }

export const modelHome = (): string => process.env.MENO_MODELS?.trim() || path.join(os.homedir(), 'Library', 'Application Support', 'Meno', 'models')

export function localModel(home = modelHome()): Embedder {
  const dir = path.join(home, 'embeddinggemma-300m-q4')
  let worker: Worker | null = null, rest: NodeJS.Timeout | undefined, n = 0, /** It would not run, so what is here is checked again. */ bad = false
  const waiting = new Map<number, { ok: (v: Float32Array[]) => void; no: (e: Error) => void }>()
  const drop = (why: Error) => { worker = null; for (const w of waiting.values()) w.no(why); waiting.clear() }
  const end = async () => { clearTimeout(rest); const w = worker; drop(new Error('closed')); await w?.terminate() }
  const start = (): Worker => {
    const w = new Worker(new URL('./worker.mjs', import.meta.url), { workerData: { dir, size: SIZE }, execArgv: [] })
    w.unref()
    w.on('message', (m: { n: number; all?: Float32Array[]; error?: string }) => { const x = waiting.get(m.n); waiting.delete(m.n); if (m.all) x?.ok(m.all); else x?.no(new Error(m.error)) })
    w.on('error', (e) => { bad = true; if (worker === w) drop(e as Error) })
    w.on('exit', () => { if (worker === w) drop(new Error('The search model stopped.')) })
    return w
  }
  return {
    model: 'embeddinggemma-300m-q4/256',
    has: () => !bad && FILES.every((f) => fs.existsSync(path.join(dir, f.name))),
    async get(signal) {
      fs.mkdirSync(dir, { recursive: true })
      for (const f of FILES) {
        const to = path.join(dir, f.name), part = `${to}.part`
        if (fs.existsSync(to) && (!bad || (await sumOf(to)) === f.sum)) continue
        const still = new AbortController(), all = AbortSignal.any([signal, still.signal])
        let t = setTimeout(() => still.abort(new Error('Nothing came any more.')), STILL)
        const more = () => { clearTimeout(t); t = setTimeout(() => still.abort(new Error('Nothing came any more.')), STILL) }
        try {
          const r = await fetch(`${FROM}/${f.at}`, { signal: all, headers: { 'user-agent': 'meno' } })
          if (!r.ok || !r.body) throw new Error(`The search model could not be fetched (${r.status}).`)
          const sum = createHash('sha256')
          await pipeline(Readable.fromWeb(r.body as never), async function* (all: AsyncIterable<Buffer>) { for await (const b of all) { more(); sum.update(b); yield b } }, fs.createWriteStream(part), { signal: all })
          if (sum.digest('hex') !== f.sum) { fs.rmSync(part); throw new Error('The search model that came is not the right one.') }
          fs.renameSync(part, to)
        } finally { clearTimeout(t) }
      }
      bad = false
    },
    embed(texts) {
      clearTimeout(rest)
      rest = setTimeout(() => { if (!waiting.size) void end() }, REST)
      rest.unref()
      worker ??= start()
      return new Promise((ok, no) => { waiting.set(++n, { ok, no }); worker!.postMessage({ n, texts }) })
    },
    close: end,
  }
}
