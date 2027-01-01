/** Turns words into numbers that lie close together when they mean the same. It runs on this Mac, beside everything else. */
import fs from 'node:fs'
import path from 'node:path'
import { parentPort, workerData } from 'node:worker_threads'
import { Tokenizer } from '@huggingface/tokenizers'
import * as ort from 'onnxruntime-node'

const read = (/** @type {string} */ name) => JSON.parse(fs.readFileSync(path.join(workerData.dir, name), 'utf8'))
const words = new Tokenizer(read('tokenizer.json'), read('tokenizer_config.json'))
const model = await ort.InferenceSession.create(path.join(workerData.dir, 'model_q4.onnx'), { intraOpNumThreads: 2 })

/** One after another, so that nothing else on this Mac gets slow. */
async function numbers(/** @type {string} */ text) {
  const ids = words.encode(text).ids.slice(0, 1500), of = (/** @type {number[]} */ a) => new ort.Tensor('int64', BigInt64Array.from(a, BigInt), [1, a.length])
  const out = await model.run({ input_ids: of(ids), attention_mask: of(ids.map(() => 1)) })
  // The first part says nearly as much as the whole, once it has the length 1 again.
  const v = Float32Array.from(/** @type {Float32Array} */ (out.sentence_embedding.data).subarray(0, workerData.size)), long = Math.hypot(...v)
  return v.map((x) => x / long)
}
parentPort.on('message', async ({ n, texts }) => {
  try { const all = []; for (const t of texts) all.push(await numbers(t)); parentPort.postMessage({ n, all }) } catch (e) { parentPort.postMessage({ n, error: String(e) }) }
})
