/** Writes down every prompt that the tests lead to, with pretend models: `MENO_RECORD=<folder> npm test`. The examples in prompts/examples come from that, and two such folders show what a change does to what Claude is given. */
import fs from 'node:fs'
import path from 'node:path'
import { expect } from 'vitest'
import { z } from 'zod'
import { Gateway, withRule } from '../server/learn/gateway.ts'
import { watch } from './pretendLessons.ts'

const to = process.env.MENO_RECORD!, out = path.join(to, `${process.pid}-${Math.random().toString(36).slice(2)}.jsonl`)
fs.mkdirSync(to, { recursive: true })
type Tools = { name: string; says: string; shape: z.ZodRawShape }[]
const put = (x: { role: string; system?: string; text: string; tools?: Tools | undefined }) => fs.appendFileSync(out, `${JSON.stringify({ role: x.role, from: path.basename(expect.getState().testPath ?? '', '.test.ts'), system: x.system, text: x.text, tools: x.tools?.map((t) => ({ name: t.name, says: t.says, shape: z.toJSONSchema(z.object(t.shape), { io: 'input' }) })) })}\n`)
const run = Gateway.prototype.run
Gateway.prototype.run = function (call) { put({ role: call.role, system: withRule(call.system), text: call.text, tools: this.tools[call.role] }); return run.call(this, call) }
watch(put)
