import type { ServerEvent } from '../shared/api.ts'

export type Tab = { id: string; page: string | null; dirty: boolean; since: number; send: (e: ServerEvent) => void }

/** The browser tabs that are open, which page each one shows, and whether it holds typing that is not saved yet. */
export class Tabs {
  private readonly open = new Map<string, Tab>()
  private waiting: (() => void)[] = []
  /** Told when no tab shows a page any more. */
  onLeft: (page: string) => void = () => {}

  add(id: string, send: Tab['send']): Tab {
    const was = this.open.get(id)
    const tab = { id, page: was?.page ?? null, dirty: was?.dirty ?? false, since: was?.since ?? Date.now(), send }
    this.open.set(id, tab)
    return tab
  }
  drop(tab: Tab): void {
    if (this.open.get(tab.id) === tab) { this.open.delete(tab.id); this.left(tab.page) }
    this.wake()
  }
  update(id: string, now: { page?: string | null; dirty?: boolean }): void {
    const t = this.open.get(id)
    if (!t) return
    if (now.page !== undefined && now.page !== t.page) { const was = t.page; t.page = now.page; t.dirty = false; t.since = Date.now(); this.left(was) }
    if (now.dirty !== undefined) t.dirty = now.dirty
    this.wake()
  }
  /** The one tab that applies operations to this page: the first that opened it. */
  owner(page: string): Tab | null {
    return [...this.open.values()].filter((t) => t.page === page).sort((a, b) => a.since - b.since)[0] ?? null
  }
  has(id: string): boolean { return this.open.has(id) }
  /** Whether another tab than this one shows the page. */
  elsewhere(page: string, tab: string | null): boolean { return [...this.open.values()].some((t) => t.page === page && t.id !== tab) }
  private left(page: string | null): void { if (page && !this.owner(page)) this.onLeft(page) }
  /** Whether a tab holds typing on this page that is not saved yet. */
  typing(page: string): boolean { return [...this.open.values()].some((t) => t.page === page && t.dirty) }
  all(e: ServerEvent): void {
    for (const t of this.open.values()) t.send(e)
  }
  to(id: string, e: ServerEvent): void { this.open.get(id)?.send(e) }
  /** Ask the tabs showing these pages to save. False if one still has unsaved typing when the time is up. */
  async settle(pages: string[], ms: number): Promise<boolean> {
    const dirty = () => [...this.open.values()].filter((t) => t.dirty && t.page && pages.includes(t.page))
    for (const t of dirty()) t.send({ type: 'save_now', pages })
    const until = Date.now() + ms
    while (dirty().length && Date.now() < until) {
      await new Promise<void>((done) => {
        const timer = setTimeout(done, until - Date.now())
        this.waiting.push(() => { clearTimeout(timer); done() })
      })
    }
    return !dirty().length
  }
  private wake(): void {
    const w = this.waiting
    this.waiting = []
    for (const f of w) f()
  }
}
