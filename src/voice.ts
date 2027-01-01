/**
 * Speech into words. Everything else in Meno knows only `Ear`, so what does the listening can be changed here alone: today it is the
 * browser's own recognition, which in Chrome sends the sound to Google. Meno's server gets the words and never the sound.
 */
export type Listening = {
  /** No more is said. What was heard so far is finished, and then `done` is called. */
  stop(): void
  /** Forget it. Nothing more is called. */
  cancel(): void
}
export type Ear = {
  listen(on: { /** `unsure`: how much of the end may still turn out to be something else. */ heard(words: string, unsure: number): void; done(words: string): void; failed(why: string): void }): Listening
}

type Result = { readonly isFinal: boolean; readonly 0: { readonly transcript: string } }
type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean
  start(): void; stop(): void; abort(): void
  onresult: ((e: { results: ArrayLike<Result> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
}
const WHY: Record<string, string> = {
  'not-allowed': 'The microphone is not allowed for this page.', 'service-not-allowed': 'The microphone is not allowed for this page.',
  'audio-capture': 'No microphone was found.', network: 'Speech could not be turned into words. Is the internet there?',
}
/** How long the last words may take to come after the button is let go. */
const LAST_MS = 2500

const browserEar = (Recognizer: new () => Recognition): Ear => ({
  listen(on) {
    let before = '', now = '', stopping = false, over = false, late: ReturnType<typeof setTimeout> | undefined
    /** How many times in a row it ended at once, or on an error, with nothing heard. */
    let bad = 0, began = 0, wrong = false
    const all = () => `${before} ${now}`.replace(/\s+/g, ' ').trim()
    const finish = () => { if (over) return; over = true; clearTimeout(late); on.done(all()) }
    const fail = (why: string) => { if (over) return; over = true; clearTimeout(late); on.failed(why) }
    let rec: Recognition
    const begin = () => {
      rec = new Recognizer()
      rec.lang = navigator.language || 'en-US'
      rec.continuous = true
      rec.interimResults = true
      rec.onresult = (e) => { if (over) return; now = Array.from(e.results, (r) => r[0].transcript).join(' '); const loose = Array.from(e.results).findIndex((r) => !r.isFinal); on.heard(all(), loose < 0 ? 0 : Array.from(e.results, (r) => r[0].transcript).slice(loose).join(' ').replace(/\s+/g, ' ').trim().length) }
      rec.onerror = (e) => { if (WHY[e.error]) fail(WHY[e.error]!); else if (e.error !== 'no-speech') wrong = true }
      rec.onend = () => {
        if (over) return
        if (stopping) { finish(); return }
        bad = now || (!wrong && performance.now() - began > 1500) ? 0 : bad + 1
        wrong = false
        if (bad > 3) { fail('This browser cannot turn speech into words right now.'); return }
        // The browser stops by itself after a silence. It is still being spoken to, so it starts again.
        before = all()
        now = ''
        setTimeout(() => { if (over) return; if (stopping) finish(); else begin() }, 150)
      }
      began = performance.now()
      try { rec.start() } catch { fail('Speech could not be started.') }
    }
    begin()
    return {
      stop() { if (over || stopping) return; stopping = true; late = setTimeout(() => { rec.abort(); finish() }, LAST_MS); rec.stop() },
      cancel() { over = true; clearTimeout(late); rec.abort() },
    }
  },
})

/** Null when this browser cannot listen. The window of the Mac app has the names for it, but nothing behind them. */
export function ear(): Ear | null {
  if (window.menoApp) return null
  const w = window as unknown as Record<'SpeechRecognition' | 'webkitSpeechRecognition', (new () => Recognition) | undefined>
  const R = w.SpeechRecognition ?? w.webkitSpeechRecognition
  return R ? browserEar(R) : null
}
