/** What the Agent SDK says while a model answers, for the pretend models: only what a trace is made of. */
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import type { Rec } from '../server/traces/record.ts'

export type Wire = { text: (t: string) => void; tool: (id: string, name: string, given: unknown) => void; result: (id: string, text: string, bad: boolean) => void; end: () => void }
export function wire(rec: Rec | undefined, size: number): Wire {
  let open = false, block = -1, writing = false, out = 0, n = 0
  const say = (m: unknown) => rec?.sdk(m as SDKMessage), event = (e: unknown) => say({ type: 'stream_event', parent_tool_use_id: null, event: e })
  const begin = () => { if (open) return; open = true; block = -1; writing = false; out = 0; event({ type: 'message_start', message: { usage: { input_tokens: 10, cache_read_input_tokens: n ? Math.round(size / 4) : 0, cache_creation_input_tokens: n ? 40 : Math.round(size / 4), output_tokens: 1 } } }); n++ }
  const stop = (why: string) => { if (writing) event({ type: 'content_block_stop', index: block }); writing = false; event({ type: 'message_delta', delta: { stop_reason: why }, usage: { output_tokens: Math.max(1, Math.round(out / 4)) } }); event({ type: 'message_stop' }); open = false }
  return {
    text: (t) => { begin(); if (!writing) { writing = true; event({ type: 'content_block_start', index: ++block, content_block: { type: 'text', text: '' } }) } out += t.length; event({ type: 'content_block_delta', index: block, delta: { type: 'text_delta', text: t } }) },
    tool: (id, name, given) => {
      begin()
      if (writing) event({ type: 'content_block_stop', index: block })
      writing = false
      const json = JSON.stringify(given)
      out += json.length
      event({ type: 'content_block_start', index: ++block, content_block: { type: 'tool_use', id, name: `mcp__meno__${name}`, input: {} } })
      event({ type: 'content_block_delta', index: block, delta: { type: 'input_json_delta', partial_json: json } })
      event({ type: 'content_block_stop', index: block })
      stop('tool_use')
    },
    result: (id, text, bad) => say({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text }], is_error: bad }] } }),
    end: () => { begin(); stop('end_turn') },
  }
}
export const retried = (rec: Rec | undefined, attempt: number, ms: number): void => rec?.sdk({ type: 'system', subtype: 'api_retry', attempt, max_retries: 10, retry_delay_ms: ms, error_status: 529, error: 'overloaded' } as unknown as SDKMessage)
export const refused = (rec: Rec | undefined): void => rec?.sdk({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1_798_553_700, rateLimitType: 'five_hour' } } as unknown as SDKMessage)
