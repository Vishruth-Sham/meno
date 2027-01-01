/** One after another, whoever asks for it. Somebody who stops while they still wait is let go at once, and what they wanted is never begun. */
export class InTurn {
  private last: Promise<unknown> = Promise.resolve()
  run<T>(work: () => Promise<T>, signal: AbortSignal, stopped: () => T): Promise<T> {
    let begun = false
    const p = this.last.then(() => { if (signal.aborted) return stopped(); begun = true; return work() })
    this.last = p.catch(() => {})
    return new Promise<T>((ok, no) => {
      const off = () => { if (!begun) try { ok(stopped()) } catch (e) { no(e as Error) } }
      signal.addEventListener('abort', off, { once: true })
      p.then(ok, no).finally(() => signal.removeEventListener('abort', off))
    })
  }
}
