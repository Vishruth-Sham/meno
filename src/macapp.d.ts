/** `off`, or on: waiting for macOS to allow it, ready, or gone wrong. */
type InPreview = { on: boolean; state: 'off' | 'waiting' | 'ready' | 'failed'; /** Whether ⇧⌘J could be had. */ key: boolean; /** What macOS had of an older helper could not be taken away. */ stale: boolean }
type Highlighted = { id: number; quote: string; name: string; path: string; page: number | null; near: { n: number; text: string }[]; /** The pages are not there. `asking`: macOS may be asking about the folder. */ without?: 'asking' | 'shut' }
/** What the page knows of the Mac app it is in. */
interface Window {
  menoApp?: { /** A note was asked for. `away`: from another app. */ onNote(fn: ((away: boolean) => void) | null): void; theme(name: string): void
    /** A chat that was begun beside a PDF is to be opened here. */ onChat(fn: ((chat: string) => void) | null): void
    preview: { get(): Promise<InPreview>; set(on: boolean): Promise<InPreview>; /** Shows where macOS has the switch for it. */ permit(): void; onChange(fn: ((now: InPreview) => void) | null): void } }
  /** Only in the small window beside Preview. */
  menoBeside?: { /** Something was highlighted and asked about. `begin` is at once, `ask` once the pages are there or are not coming. */ on(fn: (what: { is: 'begin'; id: number } | ({ is: 'ask' } & Highlighted) | { is: 'pages'; id: number; page: number | null; near: Highlighted['near'] } | { is: 'warm' } | /** macOS does not let it look at Preview. */ { is: 'blocked' }) => void): void
    size(height: number): void; close(): void; open(chat: string): void; /** Asks macOS again, and shows where. */ permit(): void }
}
